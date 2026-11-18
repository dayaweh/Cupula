import { and, asc, desc, eq, gte, inArray, lte, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { LIMITS, MONEY_MAX_CENTS } from '@cupula/contracts';
import type {
  FinanceCardStatements,
  FinanceEditScope,
  FinanceStatement,
  FinanceStatementItem,
  FinanceStatementPaymentResult,
  FinanceStatementSummary,
  FinanceTransaction,
  FinanceTransactionClearInput,
  FinanceTransactionCreateInput,
  FinanceTransactionExportQuery,
  FinanceTransactionList,
  FinanceTransactionListQuery,
  FinanceTransactionTotals,
  FinanceTransactionUpdateInput,
  FinanceTransactionKind,
} from '@cupula/contracts';
import {
  attachments,
  financeAccounts,
  financeCategories,
  financeTransactions,
  newId,
  scoped,
  softDelete,
  taggings,
  tags,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  Attachment,
  FinanceAccount as FinanceAccountRow,
  FinanceCategory as FinanceCategoryRow,
  FinanceTransaction as FinanceTransactionRow,
  JsonObject,
  Tagging,
} from '@cupula/db';
import { formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import {
  installmentMonths,
  statementDates,
  statementFor,
  statementState,
} from '../finance/card.ts';
import { exportTransactionsCsv } from '../finance/export-csv.ts';
import type { CsvExportRow } from '../finance/export-csv.ts';
import { splitInstallments, SUM_OVERFLOW_MESSAGE } from '../finance/money.ts';
import {
  addMonths,
  dayOfMonth,
  daysInMonth,
  monthIndex,
  monthOfDay,
  monthsBetween,
} from '../finance/months.ts';
import { EntityRegistry, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { createTagsService } from './tags.ts';
import { userTimeZone } from './settings.ts';
import { findLive } from './pages-tree.ts';

/**
 * `FinanceTransactionsService` (contrato da fase 5, seções 2.1, 2.3, 2.4, 4.3, 6.2, 6.4 e I6–I8).
 *
 * Regras que valem para o arquivo inteiro:
 *
 * - dinheiro é centavo inteiro (2.1): valor positivo em receita, despesa e transferência;
 *   `adjustment` tem sinal e nunca é zero;
 * - `status` nasce `cleared` para o dia de hoje ou passado e `planned` para o futuro, no fuso
 *   do usuário; `autoClear` é só um sinalizador do job diário (4.7);
 * - transferência é **uma linha** (2.3), com origem e destino;
 * - categoria é obrigatória em receita/despesa e precisa ser do mesmo `kind`; proibida em
 *   transferência e ajuste;
 * - compra no cartão grava `statement_month` calculado em `finance/card.ts`; o valor enviado
 *   pelo dono é a edição explícita que move a compra de fatura (2.4);
 * - parcelada só existe em despesa no cartão: N linhas na mesma transação, com
 *   `installment_group_id`, `splitInstallments` e `installmentMonths` (resto na primeira);
 * - `scope = following` atinge a parcela e as seguintes do grupo, com desfazer do conjunto;
 * - lista por cursor estável `(day desc, created_at desc, id)`, com os filtros da 4.3;
 * - tags pela tabela `taggings`; anexos pela tabela `attachments` (até 5 por lançamento) e o
 *   anexo vivo conta como referência de arquivo (`file-refs.ts`);
 * - toda escrita passa por `Core.mutate` com o desfazer do conjunto (`finance_transaction_edit`),
 *   que devolve lançamentos, anexos e tags ao estado anterior (I8). Nenhum valor, descrição ou
 *   nome de conta vai para log;
 * - a soma que passaria do inteiro seguro é recusada **na escrita** (SEG-5-09): criar, editar,
 *   efetivar e importar conferem o saldo das contas tocadas e respondem o `409` fechado de
 *   `SUM_OVERFLOW_MESSAGE`, em vez de deixar a leitura de saldo presa num `400` depois.
 */

const MISSING_MESSAGE = 'Lançamento não encontrado.';
const ACCOUNT_MESSAGE = 'Conta não encontrada.';
const CATEGORY_MESSAGE = 'Categoria não encontrada.';
const CONFLICT_MESSAGE = 'O lançamento mudou em outra aba. Recarregue antes de salvar.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.financeTransactions)} lançamentos.`;
const INSTALLMENTS_NEED_CARD_MESSAGE = 'Só despesa em cartão de crédito pode ser parcelada.';
const INSTALLMENT_CHANGE_MESSAGE =
  'Não dá para mudar a quantidade de parcelas de um lançamento já criado.';
const STATEMENT_SCOPE_MESSAGE =
  'Para mover a fatura, edite uma parcela por vez (escopo "só esta").';
const STATEMENT_ACCOUNT_MESSAGE =
  'Só cartão de crédito (ou o pagamento da fatura) tem mês de fatura.';
const AMOUNT_MESSAGE = 'Valor inválido para este tipo de lançamento.';
const DESCRIPTION_MESSAGE = `A descrição precisa ter de 1 a ${String(LIMITS.financeDescription)} caracteres.`;
const NOTE_MESSAGE = `A nota vai até ${String(LIMITS.financeNote)} caracteres.`;
const STATEMENT_RANGE_MESSAGE = `A lista traz no máximo ${String(LIMITS.financeStatements)} faturas.`;
const CARD_MESSAGE = 'A conta não é cartão de crédito.';
const SAME_ACCOUNT_MESSAGE = 'A conta de destino precisa ser diferente da conta de origem.';
const CARD_DAYS_MESSAGE = 'O cartão está sem dia de fechamento ou de vencimento.';
const PAYMENT_MESSAGE = 'Pagamento da fatura';
const PAYMENT_CEILING_MESSAGE =
  'O pagamento passa do que falta da fatura. Pague o restante ou um valor menor.';

/** Tipo da escrita de lançamento, com retrato de mais de uma linha (I8). */
export const FINANCE_TRANSACTION_EDIT_TYPE = 'finance_transaction_edit';

/** Entidade das linhas tocadas pelo retrato: mesma tabela, registros só para o retrato. */
const undoRegistry = new EntityRegistry();
undoRegistry.register({
  type: 'finance_transaction_edit',
  table: financeTransactions,
  linkable: false,
  undoable: true,
});
undoRegistry.register({
  type: 'finance_attachment_edit',
  table: attachments,
  linkable: false,
  undoable: true,
});
undoRegistry.register({
  type: 'finance_tagging_edit',
  table: taggings,
  linkable: false,
  undoable: true,
});

/* ------------------------------------------------------------------------------------------------
 * Leitura de linhas e mapeamento do contrato
 * ---------------------------------------------------------------------------------------------- */

function findRow(
  db: CupulaDatabase,
  userId: string,
  id: string,
): FinanceTransactionRow | undefined {
  return db
    .select()
    .from(financeTransactions)
    .where(and(scoped(financeTransactions, userId), eq(financeTransactions.id, id)))
    .get();
}

function findTransaction(db: CupulaDatabase, userId: string, id: string): FinanceTransactionRow {
  const row = findRow(db, userId, id);
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

function findAccount(db: CupulaDatabase, userId: string, id: string): FinanceAccountRow {
  const row = db
    .select()
    .from(financeAccounts)
    .where(and(scoped(financeAccounts, userId), eq(financeAccounts.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(ACCOUNT_MESSAGE);
  }
  return row;
}

function findCategory(db: CupulaDatabase, userId: string, id: string): FinanceCategoryRow {
  const row = db
    .select()
    .from(financeCategories)
    .where(and(scoped(financeCategories, userId), eq(financeCategories.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(CATEGORY_MESSAGE);
  }
  return row;
}

function toTransaction(
  row: FinanceTransactionRow,
  tagIds: readonly string[],
  attachmentCount: number,
): FinanceTransaction {
  return {
    id: row.id,
    kind: row.kind,
    day: row.day,
    amountCents: row.amountCents,
    accountId: row.accountId,
    transferAccountId: row.transferAccountId,
    categoryId: row.categoryId,
    description: row.description,
    note: row.note,
    paymentMethod: row.paymentMethod,
    status: row.status,
    statementMonth: row.statementMonth,
    installmentGroupId: row.installmentGroupId,
    installmentIndex: row.installmentIndex,
    installmentCount: row.installmentCount,
    recurrenceId: row.recurrenceId,
    occurrenceDay: row.occurrenceDay,
    importBatchId: row.importBatchId,
    autoClear: row.autoClear,
    pageId: row.pageId,
    revision: row.revision,
    tagIds: [...tagIds],
    attachmentCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/** Tags vivas de vários lançamentos numa consulta só (I6), sem N+1. */
function tagIdsOf(
  db: CupulaDatabase,
  userId: string,
  ids: readonly string[],
): Map<string, string[]> {
  const result = new Map<string, string[]>();
  if (ids.length === 0) {
    return result;
  }
  const rows = db
    .select({ entityId: taggings.entityId, tagId: taggings.tagId })
    .from(taggings)
    .innerJoin(tags, and(eq(tags.id, taggings.tagId), scoped(tags, userId)))
    .where(
      and(
        scoped(taggings, userId),
        eq(taggings.entityType, 'finance_transaction'),
        inArray(taggings.entityId, [...ids]),
      ),
    )
    .orderBy(asc(taggings.tagId))
    .all();
  for (const row of rows) {
    const list = result.get(row.entityId) ?? [];
    list.push(row.tagId);
    result.set(row.entityId, list);
  }
  return result;
}

function attachmentCountsOf(
  db: CupulaDatabase,
  userId: string,
  ids: readonly string[],
): Map<string, number> {
  const result = new Map<string, number>();
  if (ids.length === 0) {
    return result;
  }
  const rows = db
    .select({ entityId: attachments.entityId, n: sql<number>`count(*)` })
    .from(attachments)
    .where(
      and(
        scoped(attachments, userId),
        eq(attachments.entityType, 'finance_transaction'),
        inArray(attachments.entityId, [...ids]),
      ),
    )
    .groupBy(attachments.entityId)
    .all();
  for (const row of rows) {
    result.set(row.entityId, row.n);
  }
  return result;
}

function toTransactions(
  db: CupulaDatabase,
  userId: string,
  rows: readonly FinanceTransactionRow[],
): FinanceTransaction[] {
  const ids = rows.map((row) => row.id);
  const tagsById = tagIdsOf(db, userId, ids);
  const attachmentsById = attachmentCountsOf(db, userId, ids);
  return rows.map((row) =>
    toTransaction(row, tagsById.get(row.id) ?? [], attachmentsById.get(row.id) ?? 0),
  );
}

/* ------------------------------------------------------------------------------------------------
 * Exportação CSV (2.9)
 * ---------------------------------------------------------------------------------------------- */

/** Nomes de conta e categoria do usuário, em mapas: a exportação não faz N+1 nem `join`. */
function financeNames(
  db: CupulaDatabase,
  userId: string,
): { accounts: Map<string, string>; categories: Map<string, string> } {
  const accounts = new Map<string, string>(
    db
      .select({ id: financeAccounts.id, name: financeAccounts.name })
      .from(financeAccounts)
      .where(scoped(financeAccounts, userId))
      .all()
      .map((row): [string, string] => [row.id, row.name]),
  );
  const categories = new Map<string, string>(
    db
      .select({ id: financeCategories.id, name: financeCategories.name })
      .from(financeCategories)
      .where(scoped(financeCategories, userId))
      .all()
      .map((row): [string, string] => [row.id, row.name]),
  );
  return { accounts, categories };
}

/**
 * Uma linha do extrato para o CSV. O valor sai com o sinal do extrato — despesa e transferência
 * negativas, receita positiva, ajuste com o próprio sinal —, e a transferência mostra as duas
 * pontas no nome da conta (2.9).
 */
function exportRow(
  row: FinanceTransactionRow,
  names: {
    readonly accounts: ReadonlyMap<string, string>;
    readonly categories: ReadonlyMap<string, string>;
  },
): CsvExportRow {
  const origin = names.accounts.get(row.accountId) ?? '';
  const destination =
    row.kind === 'transfer' && row.transferAccountId !== null
      ? (names.accounts.get(row.transferAccountId) ?? '')
      : null;
  return {
    day: row.day,
    description: row.description,
    category: row.categoryId === null ? null : (names.categories.get(row.categoryId) ?? null),
    account: destination === null ? origin : `${origin} → ${destination}`,
    kind: row.kind,
    amountCents:
      row.kind === 'income' || row.kind === 'adjustment' ? row.amountCents : -row.amountCents,
    status: row.status,
    note: row.note,
  };
}

/**
 * Condições dos filtros da lista e da exportação (4.3 e 2.9). O filtro de tag usa a tabela
 * `taggings` do próprio usuário, e a busca escapa `%` e `_` (6.1).
 */
function transactionFilterConditions(
  db: CupulaDatabase,
  userId: string,
  query: FinanceTransactionExportQuery,
) {
  return [
    scoped(financeTransactions, userId),
    gte(financeTransactions.day, query.from),
    lte(financeTransactions.day, query.to),
    query.kind === undefined ? undefined : eq(financeTransactions.kind, query.kind),
    query.status === undefined ? undefined : eq(financeTransactions.status, query.status),
    query.categoryId === undefined
      ? undefined
      : eq(financeTransactions.categoryId, query.categoryId),
    query.accountId === undefined
      ? undefined
      : or(
          eq(financeTransactions.accountId, query.accountId),
          eq(financeTransactions.transferAccountId, query.accountId),
        ),
    query.tagId === undefined
      ? undefined
      : inArray(
          financeTransactions.id,
          db
            .select({ entityId: taggings.entityId })
            .from(taggings)
            .where(
              and(
                scoped(taggings, userId),
                eq(taggings.entityType, 'finance_transaction'),
                eq(taggings.tagId, query.tagId),
              ),
            ),
        ),
    query.q === undefined || query.q.trim().length === 0
      ? undefined
      : sql`(${financeTransactions.description} like ${likePattern(query.q)} escape '\\'
          or ${financeTransactions.note} like ${likePattern(query.q)} escape '\\')`,
  ];
}

/* ------------------------------------------------------------------------------------------------
 * Cursor próprio: `(day desc, created_at desc, id)`
 * ---------------------------------------------------------------------------------------------- */

interface TransactionCursor {
  readonly day: string;
  readonly createdAt: number;
  readonly id: string;
}

function encodeTransactionCursor(cursor: TransactionCursor): string {
  return Buffer.from(`${cursor.day}.${cursor.createdAt}.${cursor.id}`, 'utf8').toString(
    'base64url',
  );
}

function decodeTransactionCursor(raw: string): TransactionCursor {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const match = /^(\d{4}-\d{2}-\d{2})\.(\d{1,16})\.([0-9a-f-]{36})$/.exec(text);
  const day = match?.[1];
  const createdAt = Number(match?.[2]);
  const id = match?.[3];
  if (day === undefined || id === undefined || !Number.isSafeInteger(createdAt)) {
    throw new ValidationError('Cursor de paginação inválido.');
  }
  parseDay(day);
  return { day, createdAt, id };
}

function afterTransactionCursor(cursor: TransactionCursor) {
  return sql`(${financeTransactions.day} < ${cursor.day}
    or (${financeTransactions.day} = ${cursor.day} and ${financeTransactions.createdAt} < ${cursor.createdAt})
    or (${financeTransactions.day} = ${cursor.day} and ${financeTransactions.createdAt} = ${cursor.createdAt} and ${financeTransactions.id} < ${cursor.id}))`;
}

/**
 * Totais do filtro inteiro (7.1), somados no índice `(user_id, day)`: receita menos despesa,
 * sem transferência nem ajuste, como nos painéis (2.8). A soma pode passar do teto de um
 * valor isolado, então o resultado é conferido em `Number.isSafeInteger` (2.1 e 6.6).
 */
function transactionTotals(
  db: CupulaDatabase,
  userId: string,
  conditions: readonly (SQL | undefined)[],
): FinanceTransactionTotals {
  const row = db
    .select({
      incomeCents: sql<number>`coalesce(sum(case when ${financeTransactions.kind} = 'income' then ${financeTransactions.amountCents} else 0 end), 0)`,
      expenseCents: sql<number>`coalesce(sum(case when ${financeTransactions.kind} = 'expense' then ${financeTransactions.amountCents} else 0 end), 0)`,
    })
    .from(financeTransactions)
    .where(and(scoped(financeTransactions, userId), ...conditions))
    .get();
  const incomeCents = row?.incomeCents ?? 0;
  const expenseCents = row?.expenseCents ?? 0;
  const netCents = incomeCents - expenseCents;
  if (
    !Number.isSafeInteger(incomeCents) ||
    !Number.isSafeInteger(expenseCents) ||
    !Number.isSafeInteger(netCents)
  ) {
    throw new ConflictError('O total do filtro passa do limite seguro de centavos.');
  }
  return { incomeCents, expenseCents, netCents };
}

/* ------------------------------------------------------------------------------------------------
 * Desfazer do conjunto (lançamento, grupo de parcelas, anexos e tags)
 * ---------------------------------------------------------------------------------------------- */

interface EditRow {
  readonly [key: string]: string | JsonObject;
  readonly id: string;
  readonly row: JsonObject;
}

interface EditState {
  readonly transactions: readonly EditRow[];
  readonly attachments: readonly EditRow[];
  readonly taggings: readonly EditRow[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Linhas **vivas** do alvo: o próprio lançamento (id) ou o grupo de parcelas
 * (`installment_group_id`). Anexos e marcações vêm junto porque apagar um lançamento
 * também solta o anexo, e o desfazer precisa devolvê-lo.
 */
function liveEditState(
  db: CupulaDatabase,
  userId: string,
  entityId: string,
): {
  transactions: FinanceTransactionRow[];
  attachments: Attachment[];
  taggings: Tagging[];
} {
  const transactions = db
    .select()
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        or(
          eq(financeTransactions.id, entityId),
          eq(financeTransactions.installmentGroupId, entityId),
        ),
      ),
    )
    .orderBy(asc(financeTransactions.id))
    .all();
  if (transactions.length === 0) {
    return { transactions, attachments: [], taggings: [] };
  }
  const ids = transactions.map((row) => row.id);
  const attachmentRows = db
    .select()
    .from(attachments)
    .where(
      and(
        scoped(attachments, userId),
        eq(attachments.entityType, 'finance_transaction'),
        inArray(attachments.entityId, ids),
      ),
    )
    .orderBy(asc(attachments.id))
    .all();
  const taggingRows = db
    .select()
    .from(taggings)
    .where(
      and(
        scoped(taggings, userId),
        eq(taggings.entityType, 'finance_transaction'),
        inArray(taggings.entityId, ids),
      ),
    )
    .orderBy(asc(taggings.id))
    .all();
  return { transactions, attachments: attachmentRows, taggings: taggingRows };
}

function editRow(row: object): EditRow {
  const snapshot = toJsonObject(row);
  return { id: typeof snapshot.id === 'string' ? snapshot.id : '', row: snapshot };
}

function transactionEditSnapshot(db: CupulaDatabase, userId: string, entityId: string): JsonObject {
  const state = liveEditState(db, userId, entityId);
  return {
    transactions: state.transactions.map(editRow),
    attachments: state.attachments.map(editRow),
    taggings: state.taggings.map(editRow),
  };
}

function readEditRows(value: unknown, label: string): EditRow[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(`Retrato do lançamento inválido (${label}).`);
  }
  return value.map((entry: unknown) => {
    if (!isRecord(entry) || typeof entry.id !== 'string' || !isRecord(entry.row)) {
      throw new ValidationError(`Retrato do lançamento inválido (${label}).`);
    }
    return { id: entry.id, row: toJsonObject(entry.row) };
  });
}

function readEditState(snapshot: JsonObject): EditState {
  return {
    transactions: readEditRows(snapshot.transactions, 'lançamentos'),
    attachments: readEditRows(snapshot.attachments, 'anexos'),
    taggings: readEditRows(snapshot.taggings, 'tags'),
  };
}

/**
 * Aplica o estado anterior: as linhas que voltam recebem o retrato inteiro (inclusive
 * `deleted_at` nulo); as que nasceram depois dele são recolhidas. Anexos e marcações seguem
 * a mesma regra, então desfazer a exclusão de um lançamento devolve o comprovante e as tags.
 */
function restoreEditState(
  db: CupulaDatabase,
  userId: string,
  entityId: string,
  snapshot: JsonObject,
  now: number,
): void {
  const before = readEditState(snapshot);
  const current = liveEditState(db, userId, entityId);
  const beforeTransactions = new Set(before.transactions.map((row) => row.id));
  const beforeAttachments = new Set(before.attachments.map((row) => row.id));
  const beforeTaggings = new Set(before.taggings.map((row) => row.id));
  const transactionDefinition = undoRegistry.get('finance_transaction_edit');
  const attachmentDefinition = undoRegistry.get('finance_attachment_edit');
  const taggingDefinition = undoRegistry.get('finance_tagging_edit');

  for (const row of current.transactions) {
    if (!beforeTransactions.has(row.id)) {
      undoRegistry.setDeleted(db, transactionDefinition, userId, row.id, now, now);
    }
  }
  for (const item of before.transactions) {
    undoRegistry.applySnapshot(db, transactionDefinition, userId, item.id, item.row, now);
  }

  for (const row of current.attachments) {
    if (!beforeAttachments.has(row.id)) {
      undoRegistry.setDeleted(db, attachmentDefinition, userId, row.id, now, now);
    }
  }
  for (const item of before.attachments) {
    undoRegistry.applySnapshot(db, attachmentDefinition, userId, item.id, item.row, now);
  }

  for (const row of current.taggings) {
    if (!beforeTaggings.has(row.id)) {
      undoRegistry.setDeleted(db, taggingDefinition, userId, row.id, now, now);
    }
  }
  for (const item of before.taggings) {
    undoRegistry.applySnapshot(db, taggingDefinition, userId, item.id, item.row, now);
  }
}

function syncTransactionSearch(core: Core, userId: string, ids: Iterable<string>): void {
  const { db } = core;
  for (const id of new Set(ids)) {
    const row = db
      .select()
      .from(financeTransactions)
      .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.id, id)))
      .get();
    core.syncSearch(
      userId,
      'finance_transaction',
      id,
      row === undefined ? null : toJsonObject(row),
    );
  }
}

/** Ids do alvo, vivos **ou** apagados: o desfazer precisa recolher do índice o que sumiu. */
function transactionIdsMatching(db: CupulaDatabase, userId: string, entityId: string): string[] {
  return db
    .select({ id: financeTransactions.id })
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, userId),
        or(
          eq(financeTransactions.id, entityId),
          eq(financeTransactions.installmentGroupId, entityId),
        ),
      ),
    )
    .all()
    .map((row) => row.id);
}

export const financeTransactionEditUndo: UndoHandler = {
  type: FINANCE_TRANSACTION_EDIT_TYPE,
  snapshot(db, userId, entityId) {
    return transactionEditSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    restoreEditState(db, userId, entityId, snapshot, now);
  },
  resync(db, userId, entityId, snapshot, core) {
    const before = readEditState(snapshot);
    const ids = new Set(before.transactions.map((row) => row.id));
    for (const id of transactionIdsMatching(db, userId, entityId)) {
      ids.add(id);
    }
    syncTransactionSearch(core, userId, ids);
  },
};

/* ------------------------------------------------------------------------------------------------
 * Validação do estado final (2.3, 2.4 e 6.2)
 * ---------------------------------------------------------------------------------------------- */

interface TransactionState {
  readonly kind: FinanceTransactionKind;
  readonly day: string;
  readonly amountCents: number;
  readonly accountId: string;
  readonly transferAccountId: string | null;
  readonly categoryId: string | null;
  readonly description: string;
  readonly note: string | null;
  readonly status: 'cleared' | 'planned';
  readonly statementMonth: string | null;
}

function assertAmount(kind: FinanceTransactionKind, amountCents: number): void {
  if (!Number.isSafeInteger(amountCents)) {
    throw new ValidationError(AMOUNT_MESSAGE);
  }
  if (kind === 'adjustment') {
    if (amountCents === 0 || Math.abs(amountCents) > MONEY_MAX_CENTS) {
      throw new ValidationError(AMOUNT_MESSAGE);
    }
    return;
  }
  if (amountCents < 1 || amountCents > MONEY_MAX_CENTS) {
    throw new ValidationError(AMOUNT_MESSAGE);
  }
}

function assertText(description: string, note: string | null): void {
  if (description.trim().length === 0 || description.length > LIMITS.financeDescription) {
    throw new ValidationError(DESCRIPTION_MESSAGE);
  }
  if (note !== null && note.length > LIMITS.financeNote) {
    throw new ValidationError(NOTE_MESSAGE);
  }
}

function assertStatementMonth(month: string | null): void {
  if (month !== null) {
    // Valida o formato e o calendário no mesmo caminho do módulo de meses.
    monthIndex(month);
  }
}

/** Conta e categoria já resolvidas do dono: o caminho em lote lê cada uma **uma vez**. */
interface ReferenceLookups {
  readonly account: (id: string) => FinanceAccountRow;
  readonly category: (id: string) => FinanceCategoryRow;
}

function databaseLookups(db: CupulaDatabase, userId: string): ReferenceLookups {
  const accounts = new Map<string, FinanceAccountRow>();
  const categories = new Map<string, FinanceCategoryRow>();
  return {
    account: (id) => {
      const cached = accounts.get(id);
      if (cached !== undefined) {
        return cached;
      }
      const row = findAccount(db, userId, id);
      accounts.set(id, row);
      return row;
    },
    category: (id) => {
      const cached = categories.get(id);
      if (cached !== undefined) {
        return cached;
      }
      const row = findCategory(db, userId, id);
      categories.set(id, row);
      return row;
    },
  };
}

/** Contas que o estado final toca: o saldo delas é quem não pode passar do inteiro seguro. */
interface ValidatedReferences {
  readonly account: FinanceAccountRow;
  readonly transferAccount: FinanceAccountRow | null;
}

/**
 * Conta, destino e categoria do mesmo usuário (404), e coerência entre tipo, valor,
 * categoria e fatura (2.3 e 2.4). Recebe as consultas já resolvidas para o lote da
 * materialização não repetir a leitura da mesma conta ou categoria a cada ocorrência.
 */
function assertState(state: TransactionState, lookups: ReferenceLookups): ValidatedReferences {
  parseDay(state.day);
  assertAmount(state.kind, state.amountCents);
  assertText(state.description, state.note);
  assertStatementMonth(state.statementMonth);

  const account = lookups.account(state.accountId);
  let transferAccount: FinanceAccountRow | null = null;
  if (state.kind === 'transfer') {
    if (state.transferAccountId === null) {
      throw new ValidationError('Transferência exige a conta de destino.');
    }
    if (state.transferAccountId === state.accountId) {
      throw new ValidationError(SAME_ACCOUNT_MESSAGE);
    }
    transferAccount = lookups.account(state.transferAccountId);
    if (state.categoryId !== null) {
      throw new ValidationError('Transferência não tem categoria.');
    }
  } else if (state.transferAccountId !== null) {
    throw new ValidationError('Só transferência tem conta de destino.');
  }

  if (state.kind === 'adjustment') {
    if (state.categoryId !== null) {
      throw new ValidationError('Ajuste não tem categoria.');
    }
  } else if (state.kind === 'income' || state.kind === 'expense') {
    if (state.categoryId === null) {
      throw new ValidationError('Receita e despesa exigem a categoria.');
    }
    const category = lookups.category(state.categoryId);
    if (category.kind !== state.kind) {
      throw new ValidationError('A categoria precisa ser do mesmo tipo do lançamento.');
    }
  }

  // `statement_month` só existe em compra/venda no cartão ou no pagamento da fatura.
  if (state.statementMonth !== null) {
    const onCard = account.kind === 'credit_card' && state.kind !== 'adjustment';
    const paysCard = transferAccount?.kind === 'credit_card';
    if (!onCard && !paysCard) {
      throw new ValidationError(STATEMENT_ACCOUNT_MESSAGE);
    }
  }
  return { account, transferAccount };
}

/** Mês da fatura da compra, ou nulo fora do cartão (2.4). */
function statementMonthOf(
  card: FinanceAccountRow,
  day: string,
  explicit: string | null | undefined,
): string {
  if (explicit !== undefined && explicit !== null) {
    return explicit;
  }
  if (card.closingDay === null || card.dueDay === null) {
    throw new ValidationError(CARD_DAYS_MESSAGE);
  }
  return statementFor(day, card.closingDay, card.dueDay);
}

/**
 * Dia da parcela `offset` meses depois do dia escolhido para a parcela-alvo (2.4, REV-5-04).
 *
 * "Esta e as próximas" com dia novo desloca o dia junto com as faturas: cada parcela seguinte
 * mantém o deslocamento de um mês por índice, então a fatura de cada uma continua seguida em
 * vez de todas caírem na mesma. O dia não estoura o fim do mês: 31/01 mais um mês é 28/02.
 */
function shiftDayByMonths(day: string, offset: number): string {
  if (offset === 0) {
    return day;
  }
  const month = addMonths(monthOfDay(day), offset);
  const date = Math.min(dayOfMonth(day), daysInMonth(month));
  return `${month}-${String(date).padStart(2, '0')}`;
}

/* ------------------------------------------------------------------------------------------------
 * Teto da soma por conta (SEG-5-09)
 * ---------------------------------------------------------------------------------------------- */

/** Conta como a conferência de soma segura a vê: o saldo inicial e a janela do movimento. */
export interface FinanceAccountCeiling {
  readonly id: string;
  readonly openingDay: string;
  readonly openingBalanceCents: number;
}

/**
 * Recusa a escrita que levaria o saldo de alguma das contas além do inteiro seguro (SEG-5-09).
 *
 * Roda **dentro** da transação do lançamento ou do lote: a exceção desfaz tudo o que ainda
 * não foi confirmado, então a soma que a leitura de saldo não saberia fazer nunca é gravada.
 * É o mesmo `409` fechado das somas da leitura (`addCents` e os totais do filtro): o dado é
 * legal, o estado (a soma) é que não cabe.
 *
 * Duas consultas por chamada, como `signedTotalsByAccount` de `finance-accounts.ts`: a saída
 * (lançamentos da conta, com o sinal da regra 2.2) e a entrada das transferências. O corte de
 * `opening_day` espelha a leitura — o que veio antes já está no saldo inicial.
 */
export function assertAccountSumsSafe(
  db: CupulaDatabase,
  userId: string,
  accounts: readonly FinanceAccountCeiling[],
): void {
  if (accounts.length === 0) {
    return;
  }
  const ranges = (column: AnySQLiteColumn) =>
    accounts.map((account) =>
      and(eq(column, account.id), gte(financeTransactions.day, account.openingDay)),
    );

  const outgoing = db
    .select({
      accountId: financeTransactions.accountId,
      totalCents: sql<number>`coalesce(sum(case
        when ${financeTransactions.kind} = 'expense' then -${financeTransactions.amountCents}
        when ${financeTransactions.kind} = 'transfer' then -${financeTransactions.amountCents}
        else ${financeTransactions.amountCents} end), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        or(...ranges(financeTransactions.accountId)),
      ),
    )
    .groupBy(financeTransactions.accountId)
    .all();

  const incoming = db
    .select({
      accountId: financeTransactions.transferAccountId,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        eq(financeTransactions.kind, 'transfer'),
        or(...ranges(financeTransactions.transferAccountId)),
      ),
    )
    .groupBy(financeTransactions.transferAccountId)
    .all();

  const totals = new Map<string, number>();
  for (const row of outgoing) {
    totals.set(row.accountId, row.totalCents);
  }
  for (const row of incoming) {
    if (row.accountId !== null) {
      totals.set(row.accountId, (totals.get(row.accountId) ?? 0) + row.totalCents);
    }
  }
  for (const account of accounts) {
    if (!Number.isSafeInteger(account.openingBalanceCents + (totals.get(account.id) ?? 0))) {
      throw new ConflictError(SUM_OVERFLOW_MESSAGE);
    }
  }
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

/**
 * Mudança de despesa que os alertas de orçamento escutam, com o mês em que ela entra (2.6).
 */
export interface FinanceExpenseChange {
  readonly categoryId: string;
  readonly month: string;
}

/**
 * Item do caminho interno de criação em lote, usado **só** pela materialização das
 * recorrências (4.4 e 4.7): uma linha por ocorrência, opcionalmente já ligada ao par
 * `(recurrence_id, occurrence_day)` que o índice único protege.
 */
export interface FinanceTransactionBatchItem extends FinanceTransactionCreateInput {
  readonly recurrenceId?: string;
  readonly occurrenceDay?: string;
}

/** Resultado do lote: as linhas criadas e os pares categoria × mês que o orçamento escuta. */
export interface FinanceTransactionBatchResult {
  readonly items: readonly FinanceTransaction[];
  /** Sem repetição: o gancho de orçamento é uma chamada por categoria × mês da rodada. */
  readonly expenses: readonly FinanceExpenseChange[];
}

export interface FinanceTransactionsServiceOptions {
  /**
   * Gancho chamado a cada criação ou edição de **despesa**, com o mês em que ela entra no
   * orçamento (o da fatura, quando houver; senão o do dia). Está ligado em `createServices`
   * (`services/index.ts`), que avalia os alertas de 80 % e 100 % (2.6). A materialização das
   * recorrências não o chama linha a linha: o lote devolve os pares categoria × mês e a rodada
   * chama uma vez por par (5.6 das medições).
   */
  readonly onExpenseChanged?: (ctx: Ctx, change: FinanceExpenseChange) => void;
  /**
   * Teto de lançamentos vivos por usuário. O padrão é `LIMITS.financeTransactions` (200 000,
   * 6.4); a fábrica aceita outro valor para o teste do teto rodar em milissegundos, com a
   * mesma regra e sem semear o banco inteiro.
   */
  readonly transactionLimit?: number;
}

/** CSV pronto e o nome do arquivo, com o dia local da exportação (2.9). */
export interface FinanceCsvExport {
  readonly csv: string;
  /** `lancamentos-AAAA-MM-DD.csv`, no fuso do usuário. */
  readonly fileName: string;
}

export interface FinanceTransactionsService {
  /** `GET /finance/transactions`: página por cursor com os filtros da 4.3. */
  list(ctx: Ctx, query: FinanceTransactionListQuery): FinanceTransactionList;
  /** `GET /finance/transactions/export.csv`: o CSV do filtro atual (2.9). */
  exportCsv(ctx: Ctx, query: FinanceTransactionExportQuery): FinanceCsvExport;
  get(ctx: Ctx, id: string): FinanceTransaction;
  /** Cria uma linha ou o grupo inteiro de parcelas, na mesma transação (2.4). */
  create(ctx: Ctx, input: FinanceTransactionCreateInput): FinanceTransaction;
  /**
   * Caminho interno da materialização (4.4 e 4.7): cria várias linhas numa transação, com
   * conta e categoria lidas uma vez, uma atividade por linha e a conferência da soma segura
   * feita uma vez por lote. Não é rota nem aceita parcelamento nem tags.
   */
  createMany(
    ctx: Ctx,
    items: readonly FinanceTransactionBatchItem[],
  ): FinanceTransactionBatchResult;
  /** Edição de uma parcela ou da parcela e as seguintes (`scope = following`). */
  update(
    ctx: Ctx,
    id: string,
    input: FinanceTransactionUpdateInput,
    scope: FinanceEditScope,
  ): FinanceTransaction;
  /** Exclusão lógica, com o mesmo escopo; anexos saem junto e o desfazer devolve tudo. */
  remove(ctx: Ctx, id: string, scope: FinanceEditScope): void;
  /** `POST /finance/transactions/:id/clear`: previsto vira efetivado, com valor opcional. */
  clear(ctx: Ctx, id: string, input: FinanceTransactionClearInput): FinanceTransaction;
  /** `POST /finance/cards/:id/statements/:month/pay`: transferência para o cartão (2.4). */
  payStatement(
    ctx: Ctx,
    cardId: string,
    month: string,
    fromAccountId: string,
    amountCents: number,
    day: string,
  ): FinanceStatementPaymentResult;
  statement(ctx: Ctx, cardId: string, month: string): FinanceStatement;
  statements(ctx: Ctx, cardId: string, fromMonth: string, toMonth: string): FinanceCardStatements;
}

export function createFinanceTransactionsService(
  core: Core,
  options: FinanceTransactionsServiceOptions = {},
): FinanceTransactionsService {
  const { db } = core;
  const tagsService = createTagsService(core);
  const onExpenseChanged = options.onExpenseChanged;
  const transactionLimit = options.transactionLimit ?? LIMITS.financeTransactions;
  if (!Number.isInteger(transactionLimit) || transactionLimit < 1) {
    throw new Error('O teto de lançamentos precisa ser um inteiro positivo.');
  }

  if (core.registry.findUndoHandler(FINANCE_TRANSACTION_EDIT_TYPE) === undefined) {
    core.registry.registerUndoHandler(financeTransactionEditUndo);
  }

  function todayOf(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function statusFor(ctx: Ctx, day: string): 'cleared' | 'planned' {
    return day <= todayOf(ctx) ? 'cleared' : 'planned';
  }

  function assertBelowTransactionLimit(ctx: Ctx, adding: number): void {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(financeTransactions)
      .where(scoped(financeTransactions, ctx.userId))
      .get();
    if ((row?.n ?? 0) + adding > transactionLimit) {
      throw new ConflictError(TOO_MANY_MESSAGE);
    }
  }

  function assertPage(ctx: Ctx, pageId: string | null): void {
    if (pageId === null) {
      return;
    }
    findLive(db, ctx.userId, pageId);
  }

  /** Notifica o gancho de orçamento com o mês em que a despesa entra (fatura ou dia). */
  function notifyExpense(ctx: Ctx, categoryId: string | null, day: string, month: string | null) {
    if (onExpenseChanged === undefined || categoryId === null) {
      return;
    }
    onExpenseChanged(ctx, { categoryId, month: month ?? monthOfDay(day) });
  }

  function detailOf(ctx: Ctx, id: string): FinanceTransaction {
    const row = findTransaction(db, ctx.userId, id);
    return toTransactions(db, ctx.userId, [row])[0] as FinanceTransaction;
  }

  /**
   * Escrita de lançamento com o retrato do conjunto. O `before` é lido pela mesma função que
   * o desfazer usa, então a comparação de estado do `activity.undo` enxerga exatamente as
   * linhas que esta operação tocou.
   */
  function writeTransactions<T>(
    ctx: Ctx,
    action: 'create' | 'update' | 'delete',
    entityId: string,
    summary: string,
    run: () => T,
  ): T {
    const beforeIds = liveEditState(db, ctx.userId, entityId).transactions.map((row) => row.id);
    return core.mutate(
      ctx,
      {
        action,
        entityType: FINANCE_TRANSACTION_EDIT_TYPE,
        entityId,
        summary,
        snapshot: () => transactionEditSnapshot(db, ctx.userId, entityId),
      },
      () => {
        const result = run();
        const afterIds = liveEditState(db, ctx.userId, entityId).transactions.map((row) => row.id);
        syncTransactionSearch(core, ctx.userId, [...beforeIds, ...afterIds]);
        return result;
      },
    );
  }

  /** Alvo da edição/exclusão: só a linha, ou ela e as seguintes do grupo (2.4). */
  function targetsOf(
    ctx: Ctx,
    row: FinanceTransactionRow,
    scope: FinanceEditScope,
  ): FinanceTransactionRow[] {
    if (scope !== 'following' || row.installmentGroupId === null) {
      return [row];
    }
    return db
      .select()
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.installmentGroupId, row.installmentGroupId),
          gte(financeTransactions.installmentIndex, row.installmentIndex ?? 1),
        ),
      )
      .orderBy(asc(financeTransactions.installmentIndex), asc(financeTransactions.id))
      .all();
  }

  /** Linha completa como o banco a guarda: serve de `INSERT` e de retrato da atividade. */
  function rowOf(
    ctx: Ctx,
    id: string,
    state: TransactionState,
    extra: {
      readonly paymentMethod: FinanceTransactionCreateInput['paymentMethod'];
      readonly installmentGroupId: string | null;
      readonly installmentIndex: number | null;
      readonly installmentCount: number | null;
      readonly autoClear: boolean;
      readonly pageId: string | null;
      readonly recurrenceId?: string | null;
      readonly occurrenceDay?: string | null;
    },
  ): FinanceTransactionRow {
    const now = ctx.now();
    return {
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      kind: state.kind,
      day: state.day,
      amountCents: state.amountCents,
      accountId: state.accountId,
      transferAccountId: state.transferAccountId,
      categoryId: state.categoryId,
      description: state.description,
      note: state.note,
      paymentMethod: extra.paymentMethod ?? null,
      status: state.status,
      statementMonth: state.statementMonth,
      installmentGroupId: extra.installmentGroupId,
      installmentIndex: extra.installmentIndex,
      installmentCount: extra.installmentCount,
      recurrenceId: extra.recurrenceId ?? null,
      occurrenceDay: extra.occurrenceDay ?? null,
      importBatchId: null,
      externalId: null,
      autoClear: extra.autoClear,
      pageId: extra.pageId,
      revision: 1,
    };
  }

  function insertRow(row: FinanceTransactionRow): void {
    db.insert(financeTransactions).values(row).run();
  }

  /** Uma linha no banco a partir do estado validado. */
  function insertOne(
    ctx: Ctx,
    id: string,
    state: TransactionState,
    extra: Parameters<typeof rowOf>[3],
  ): void {
    insertRow(rowOf(ctx, id, state, extra));
  }

  /** Atividade e índice de busca de uma linha recém-criada, sem reler o banco. */
  function recordCreatedRow(ctx: Ctx, row: FinanceTransactionRow): void {
    const snapshot = toJsonObject(row);
    // O `mutate` chama o retrato duas vezes: antes (a linha não existia — o id é novo) e
    // depois (o próprio objeto inserido). Nenhuma leitura extra por ocorrência.
    let taken = 0;
    core.mutate(
      ctx,
      {
        action: 'create',
        entityType: 'finance_transaction',
        entityId: row.id,
        summary: 'Lançamento criado',
        snapshot: () => (taken++ === 0 ? null : snapshot),
      },
      () => undefined,
    );
    core.syncSearch(ctx.userId, 'finance_transaction', row.id, snapshot);
  }

  /** Contas que a escrita toca, sem repetir: a conferência de soma roda uma vez por lote. */
  function collectAccount(target: Map<string, FinanceAccountRow>, refs: ValidatedReferences): void {
    target.set(refs.account.id, refs.account);
    if (refs.transferAccount !== null) {
      target.set(refs.transferAccount.id, refs.transferAccount);
    }
  }

  /** Teto da soma por conta (SEG-5-09), dentro da transação: a exceção desfaz a escrita. */
  function assertSumsSafe(ctx: Ctx, accounts: ReadonlyMap<string, FinanceAccountRow>): void {
    assertAccountSumsSafe(db, ctx.userId, [...accounts.values()]);
  }

  /**
   * Mês da fatura de um item do lote (2.4): mesma regra do `create`, sem parcelamento.
   */
  function statementMonthForInput(
    account: FinanceAccountRow,
    input: FinanceTransactionCreateInput,
  ): string | null {
    if (input.kind === 'income' || input.kind === 'expense') {
      if (account.kind === 'credit_card') {
        return statementMonthOf(account, input.day, input.statementMonth);
      }
      if (input.statementMonth !== undefined && input.statementMonth !== null) {
        throw new ValidationError(STATEMENT_ACCOUNT_MESSAGE);
      }
      return null;
    }
    if (input.kind === 'transfer') {
      return input.statementMonth === undefined ? null : input.statementMonth;
    }
    if (input.statementMonth !== undefined && input.statementMonth !== null) {
      throw new ValidationError(STATEMENT_ACCOUNT_MESSAGE);
    }
    return null;
  }

  /**
   * Caminho interno da materialização (4.4 e 4.7): várias linhas numa transação, com conta e
   * categoria lidas **uma vez** por lote, uma atividade por linha e o teto da soma conferido
   * uma vez no fim. Cada linha carrega o par `(recurrence_id, occurrence_day)` quando vier do
   * job, e é o índice único que mantém a idempotência.
   */
  function createBatch(
    ctx: Ctx,
    items: readonly FinanceTransactionBatchItem[],
  ): FinanceTransactionBatchResult {
    if (items.length === 0) {
      return { items: [], expenses: [] };
    }
    return core.transaction(() => {
      const accountIds = new Set<string>();
      const categoryIds = new Set<string>();
      for (const item of items) {
        if (item.installmentCount !== undefined && item.installmentCount !== null) {
          throw new Error('O lote interno da materialização não aceita parcelamento.');
        }
        accountIds.add(item.accountId);
        if (item.transferAccountId !== undefined && item.transferAccountId !== null) {
          accountIds.add(item.transferAccountId);
        }
        if (item.categoryId !== undefined && item.categoryId !== null) {
          categoryIds.add(item.categoryId);
        }
      }

      const accountRows = new Map<string, FinanceAccountRow>(
        db
          .select()
          .from(financeAccounts)
          .where(
            and(scoped(financeAccounts, ctx.userId), inArray(financeAccounts.id, [...accountIds])),
          )
          .all()
          .map((row): [string, FinanceAccountRow] => [row.id, row]),
      );
      const categoryRows = new Map<string, FinanceCategoryRow>(
        categoryIds.size === 0
          ? []
          : db
              .select()
              .from(financeCategories)
              .where(
                and(
                  scoped(financeCategories, ctx.userId),
                  inArray(financeCategories.id, [...categoryIds]),
                ),
              )
              .all()
              .map((row): [string, FinanceCategoryRow] => [row.id, row]),
      );
      const lookups: ReferenceLookups = {
        account: (id) => {
          const row = accountRows.get(id);
          if (row === undefined) {
            throw new NotFoundError(ACCOUNT_MESSAGE);
          }
          return row;
        },
        category: (id) => {
          const row = categoryRows.get(id);
          if (row === undefined) {
            throw new NotFoundError(CATEGORY_MESSAGE);
          }
          return row;
        },
      };

      for (const pageId of new Set(items.map((item) => item.pageId ?? null))) {
        assertPage(ctx, pageId);
      }
      assertBelowTransactionLimit(ctx, items.length);

      const touched = new Map<string, FinanceAccountRow>();
      const seenExpenses = new Set<string>();
      const expenses: FinanceExpenseChange[] = [];
      const created: FinanceTransaction[] = [];
      for (const item of items) {
        const account = lookups.account(item.accountId);
        const state: TransactionState = {
          kind: item.kind,
          day: item.day,
          amountCents: item.amountCents,
          accountId: item.accountId,
          transferAccountId: item.transferAccountId ?? null,
          categoryId: item.categoryId ?? null,
          description: item.description,
          note: item.note ?? null,
          status: item.status ?? statusFor(ctx, item.day),
          statementMonth: statementMonthForInput(account, item),
        };
        collectAccount(touched, assertState(state, lookups));

        const row = rowOf(ctx, newId(), state, {
          paymentMethod: item.paymentMethod,
          installmentGroupId: null,
          installmentIndex: null,
          installmentCount: null,
          autoClear: item.autoClear ?? false,
          pageId: item.pageId ?? null,
          recurrenceId: item.recurrenceId ?? null,
          occurrenceDay: item.occurrenceDay ?? null,
        });
        insertRow(row);
        recordCreatedRow(ctx, row);
        created.push(toTransaction(row, [], 0));

        if (state.kind === 'expense' && state.categoryId !== null) {
          const month = state.statementMonth ?? monthOfDay(state.day);
          const key = `${state.categoryId}\u0000${month}`;
          if (!seenExpenses.has(key)) {
            seenExpenses.add(key);
            expenses.push({ categoryId: state.categoryId, month });
          }
        }
      }

      assertSumsSafe(ctx, touched);
      return { items: created, expenses };
    });
  }

  /**
   * Cria um lançamento ou o grupo de parcelas. Parcelada: só despesa no cartão; cada parcela
   * nasce `cleared` na fatura seguinte, com a divisão de `splitInstallments` (2.4).
   */
  function createTransaction(ctx: Ctx, input: FinanceTransactionCreateInput): FinanceTransaction {
    const count = input.installmentCount ?? null;
    const firstId = newId();
    const groupId = count === null ? null : newId();
    const entityId = groupId ?? firstId;

    return writeTransactions(ctx, 'create', entityId, 'Lançamento criado', () => {
      assertPage(ctx, input.pageId ?? null);

      const account = findAccount(db, ctx.userId, input.accountId);
      const parcels = count ?? 1;
      assertBelowTransactionLimit(ctx, parcels);

      let statementMonth: string | null = null;
      if (input.kind === 'income' || input.kind === 'expense') {
        if (account.kind === 'credit_card') {
          statementMonth = statementMonthOf(account, input.day, input.statementMonth);
        } else if (input.statementMonth !== undefined && input.statementMonth !== null) {
          throw new ValidationError(STATEMENT_ACCOUNT_MESSAGE);
        }
      } else if (input.kind === 'transfer') {
        statementMonth = input.statementMonth === undefined ? null : input.statementMonth;
      } else if (input.statementMonth !== undefined && input.statementMonth !== null) {
        throw new ValidationError(STATEMENT_ACCOUNT_MESSAGE);
      }
      if (
        count !== null &&
        (input.kind !== 'expense' ||
          account.kind !== 'credit_card' ||
          (input.transferAccountId !== undefined && input.transferAccountId !== null))
      ) {
        throw new ValidationError(INSTALLMENTS_NEED_CARD_MESSAGE);
      }

      const parts =
        count === null ? [input.amountCents] : splitInstallments(input.amountCents, count);
      const months =
        count === null || statementMonth === null ? null : installmentMonths(statementMonth, count);

      const status =
        count === null ? (input.status ?? statusFor(ctx, input.day)) : ('cleared' as const);
      const lookups = databaseLookups(db, ctx.userId);
      const ids: string[] = [];
      const touched = new Map<string, FinanceAccountRow>();
      for (let index = 0; index < parts.length; index += 1) {
        const id = index === 0 ? firstId : newId();
        ids.push(id);
        const amount = parts[index];
        if (amount === undefined) {
          throw new ValidationError(AMOUNT_MESSAGE);
        }
        const month = months === null ? statementMonth : (months[index] ?? null);
        const state: TransactionState = {
          kind: input.kind,
          day: input.day,
          amountCents: amount,
          accountId: input.accountId,
          transferAccountId: input.transferAccountId ?? null,
          categoryId: input.categoryId ?? null,
          description: input.description,
          note: input.note ?? null,
          status,
          statementMonth: month,
        };
        collectAccount(touched, assertState(state, lookups));
        insertOne(ctx, id, state, {
          paymentMethod: input.paymentMethod,
          installmentGroupId: groupId,
          installmentIndex: count === null ? null : index + 1,
          installmentCount: count,
          autoClear: input.autoClear ?? false,
          pageId: input.pageId ?? null,
        });
      }
      // SEG-5-09: a soma que passaria do inteiro seguro é recusada antes de confirmar.
      assertSumsSafe(ctx, touched);

      if (input.tagIds !== undefined) {
        for (const id of ids) {
          tagsService.setTaggings(ctx, {
            entityType: 'finance_transaction',
            entityId: id,
            tagIds: input.tagIds,
          });
        }
      }
      if (input.kind === 'expense') {
        for (const id of ids) {
          const row = findTransaction(db, ctx.userId, id);
          notifyExpense(ctx, row.categoryId, row.day, row.statementMonth);
        }
      }
      return detailOf(ctx, firstId);
    });
  }

  /**
   * Total e pagamentos por fatura. O total é **líquido**: estorno lançado como receita no
   * cartão abate a fatura do mês dele, com o mesmo sinal da dívida em `finance/balances.ts`
   * (2.4, REV-5-22). Estorno maior que as compras zera a fatura, nunca vira crédito negativo.
   */
  function statementTotals(
    ctx: Ctx,
    cardId: string,
    fromMonth: string,
    toMonth: string,
  ): { totalByMonth: Map<string, number>; paidByMonth: Map<string, number> } {
    const totalByMonth = new Map<string, number>();
    const paidByMonth = new Map<string, number>();
    const movements = db
      .select({
        month: financeTransactions.statementMonth,
        total: sql<number>`coalesce(sum(case when ${financeTransactions.kind} = 'expense' then ${financeTransactions.amountCents} else -${financeTransactions.amountCents} end), 0)`,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.accountId, cardId),
          inArray(financeTransactions.kind, ['expense', 'income']),
          gte(financeTransactions.statementMonth, fromMonth),
          lte(financeTransactions.statementMonth, toMonth),
        ),
      )
      .groupBy(financeTransactions.statementMonth)
      .all();
    for (const row of movements) {
      if (row.month !== null) {
        totalByMonth.set(row.month, Math.max(0, row.total));
      }
    }
    const payments = db
      .select({
        month: financeTransactions.statementMonth,
        total: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.transferAccountId, cardId),
          eq(financeTransactions.kind, 'transfer'),
          eq(financeTransactions.status, 'cleared'),
          gte(financeTransactions.statementMonth, fromMonth),
          lte(financeTransactions.statementMonth, toMonth),
        ),
      )
      .groupBy(financeTransactions.statementMonth)
      .all();
    for (const row of payments) {
      if (row.month !== null) {
        paidByMonth.set(row.month, row.total);
      }
    }
    return { totalByMonth, paidByMonth };
  }

  function summaryFor(
    card: FinanceAccountRow,
    month: string,
    today: string,
    totals: { totalByMonth: Map<string, number>; paidByMonth: Map<string, number> },
  ): FinanceStatementSummary {
    if (card.closingDay === null || card.dueDay === null) {
      throw new ValidationError(CARD_DAYS_MESSAGE);
    }
    const dates = statementDates(month, card.closingDay, card.dueDay);
    const totalCents = totals.totalByMonth.get(month) ?? 0;
    const paidCents = totals.paidByMonth.get(month) ?? 0;
    return {
      month,
      closingDate: dates.closingDate,
      dueDate: dates.dueDate,
      totalCents,
      paidCents,
      state: statementState({
        totalCents,
        paidCents,
        closingDate: dates.closingDate,
        dueDate: dates.dueDate,
        today,
      }),
    };
  }

  function cardOf(ctx: Ctx, cardId: string): FinanceAccountRow {
    const card = findAccount(db, ctx.userId, cardId);
    if (card.kind !== 'credit_card') {
      throw new ValidationError(CARD_MESSAGE);
    }
    return card;
  }

  function statementOf(ctx: Ctx, cardId: string, month: string): FinanceStatement {
    const card = cardOf(ctx, cardId);
    monthIndex(month);
    const today = todayOf(ctx);
    const totals = statementTotals(ctx, cardId, month, month);
    const summary = summaryFor(card, month, today, totals);
    const rows = db
      .select()
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.accountId, cardId),
          eq(financeTransactions.kind, 'expense'),
          eq(financeTransactions.statementMonth, month),
        ),
      )
      .orderBy(
        asc(financeTransactions.day),
        asc(financeTransactions.createdAt),
        asc(financeTransactions.id),
      )
      .limit(LIMITS.financeTransactions)
      .all();
    const items: FinanceStatementItem[] = rows.map((row) => ({
      transactionId: row.id,
      day: row.day,
      description: row.description,
      amountCents: row.amountCents,
      categoryId: row.categoryId,
      installmentIndex: row.installmentIndex,
      installmentCount: row.installmentCount,
    }));
    // Os itens são as compras; o estorno entra só no total líquido (REV-5-22).
    return { ...summary, items };
  }

  return {
    list(ctx, query) {
      const conditions = transactionFilterConditions(db, ctx.userId, query);
      // Os totais são do filtro **inteiro**, então a consulta deles roda antes do cursor.
      const totals = transactionTotals(db, ctx.userId, conditions);
      if (query.cursor !== undefined) {
        conditions.push(afterTransactionCursor(decodeTransactionCursor(query.cursor)));
      }
      const rows = db
        .select()
        .from(financeTransactions)
        .where(and(...conditions))
        .orderBy(
          desc(financeTransactions.day),
          desc(financeTransactions.createdAt),
          desc(financeTransactions.id),
        )
        .limit(query.limit + 1)
        .all();
      const pageRows = rows.slice(0, query.limit);
      const last = pageRows.at(-1);
      return {
        items: toTransactions(db, ctx.userId, pageRows),
        nextCursor:
          rows.length > query.limit && last !== undefined
            ? encodeTransactionCursor({
                day: last.day,
                createdAt: last.createdAt,
                id: last.id,
              })
            : null,
        totals,
      };
    },

    get(ctx, id) {
      return detailOf(ctx, id);
    },

    exportCsv(ctx, query) {
      const rows = db
        .select()
        .from(financeTransactions)
        .where(and(...transactionFilterConditions(db, ctx.userId, query)))
        .orderBy(
          asc(financeTransactions.day),
          asc(financeTransactions.createdAt),
          asc(financeTransactions.id),
        )
        .limit(LIMITS.financeTransactions)
        .all();
      const names = financeNames(db, ctx.userId);
      return {
        csv: exportTransactionsCsv(rows.map((row) => exportRow(row, names))),
        fileName: `lancamentos-${todayOf(ctx)}.csv`,
      };
    },

    create(ctx, input) {
      return createTransaction(ctx, input);
    },

    createMany(ctx, items) {
      return createBatch(ctx, items);
    },

    update(ctx, id, input, scope) {
      if (input.installmentCount !== undefined && input.installmentCount !== null) {
        throw new ValidationError(INSTALLMENT_CHANGE_MESSAGE);
      }
      const anchor = findTransaction(db, ctx.userId, id);
      if (anchor.revision !== input.baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: anchor.revision,
          updatedAt: anchor.updatedAt,
        });
      }
      const entityId =
        scope === 'following' && anchor.installmentGroupId !== null
          ? anchor.installmentGroupId
          : id;
      return writeTransactions(ctx, 'update', entityId, 'Lançamento alterado', () => {
        // A nota é conferida como na criação (6.2, REV-5-09/SEG-5-02): 404 para nota
        // inexistente, na lixeira ou de outro dono; sem isso a FK barra com 500 e um vínculo
        // alheio trava a purga da nota do dono.
        assertPage(ctx, input.pageId ?? null);
        const row = findTransaction(db, ctx.userId, id);
        if (row.revision !== input.baseRevision) {
          throw new ConflictError(CONFLICT_MESSAGE, {
            currentRevision: row.revision,
            updatedAt: row.updatedAt,
          });
        }
        const targets = targetsOf(ctx, row, scope);
        if (input.statementMonth !== undefined && targets.length > 1) {
          throw new ValidationError(STATEMENT_SCOPE_MESSAGE);
        }
        const anchorIndex = row.installmentIndex ?? 1;
        const anchorDay = input.day ?? row.day;
        const touched = new Map<string, FinanceAccountRow>();
        const lookups = databaseLookups(db, ctx.userId);

        for (const target of targets) {
          // A parcela-alvo recebe o dia escolhido; as seguintes mantêm o deslocamento de mês
          // do grupo, então cada uma continua na sua fatura (2.4, REV-5-04).
          const offset = (target.installmentIndex ?? 1) - anchorIndex;
          const kind = input.kind ?? target.kind;
          const day = input.day === undefined ? target.day : shiftDayByMonths(input.day, offset);
          const accountId = input.accountId ?? target.accountId;
          const amountCents = input.amountCents ?? target.amountCents;
          const account = findAccount(db, ctx.userId, accountId);
          const transferAccountId =
            kind === 'transfer'
              ? input.transferAccountId !== undefined
                ? input.transferAccountId
                : target.transferAccountId
              : null;
          const categoryId =
            kind === 'transfer' || kind === 'adjustment'
              ? null
              : input.categoryId !== undefined
                ? input.categoryId
                : target.categoryId;
          const description = input.description ?? target.description;
          const note = input.note === undefined ? target.note : input.note;
          const status = input.status ?? target.status;

          // A fatura é recalculada só quando o dia, a conta ou o tipo mudam: mudar o
          // fechamento do cartão não reescreve compra antiga (2.4).
          let statementMonth: string | null;
          if (input.statementMonth !== undefined) {
            statementMonth = input.statementMonth;
          } else if (day !== target.day || accountId !== target.accountId || kind !== target.kind) {
            const firstStatement =
              account.kind === 'credit_card' && (kind === 'income' || kind === 'expense')
                ? statementMonthOf(account, anchorDay, undefined)
                : null;
            statementMonth = firstStatement === null ? null : addMonths(firstStatement, offset);
          } else {
            statementMonth = target.statementMonth;
          }

          const state: TransactionState = {
            kind,
            day,
            amountCents,
            accountId,
            transferAccountId,
            categoryId,
            description,
            note,
            status,
            statementMonth,
          };
          collectAccount(touched, assertState(state, lookups));

          db.update(financeTransactions)
            .set({
              kind: state.kind,
              day: state.day,
              amountCents: state.amountCents,
              accountId: state.accountId,
              transferAccountId: state.transferAccountId,
              categoryId: state.categoryId,
              description: state.description,
              note: state.note,
              paymentMethod:
                input.paymentMethod === undefined ? target.paymentMethod : input.paymentMethod,
              status: state.status,
              statementMonth: state.statementMonth,
              autoClear: input.autoClear === undefined ? target.autoClear : input.autoClear,
              pageId: input.pageId === undefined ? target.pageId : input.pageId,
              revision: target.revision + 1,
              ...touch(ctx.now()),
            })
            .where(
              and(scoped(financeTransactions, ctx.userId), eq(financeTransactions.id, target.id)),
            )
            .run();

          if (input.tagIds !== undefined) {
            tagsService.setTaggings(ctx, {
              entityType: 'finance_transaction',
              entityId: target.id,
              tagIds: input.tagIds,
            });
          }
          if (state.kind === 'expense') {
            notifyExpense(ctx, state.categoryId, state.day, state.statementMonth);
          }
        }
        // SEG-5-09: só as contas do estado **novo** precisam da conferência — tirar valor de
        // uma conta ou excluir linha nunca estoura a soma.
        assertSumsSafe(ctx, touched);
        return detailOf(ctx, id);
      });
    },

    remove(ctx, id, scope) {
      const anchor = findTransaction(db, ctx.userId, id);
      const entityId =
        scope === 'following' && anchor.installmentGroupId !== null
          ? anchor.installmentGroupId
          : id;
      writeTransactions(ctx, 'delete', entityId, 'Lançamento excluído', () => {
        const row = findTransaction(db, ctx.userId, id);
        for (const target of targetsOf(ctx, row, scope)) {
          const now = ctx.now();
          db.update(financeTransactions)
            .set(softDelete(now))
            .where(
              and(scoped(financeTransactions, ctx.userId), eq(financeTransactions.id, target.id)),
            )
            .run();
          // O anexo deixa de ser referência viva: sem esta exclusão o blob ficaria preso
          // para sempre no job de órfãos (I7).
          db.update(attachments)
            .set(softDelete(now))
            .where(
              and(
                scoped(attachments, ctx.userId),
                eq(attachments.entityType, 'finance_transaction'),
                eq(attachments.entityId, target.id),
              ),
            )
            .run();
        }
      });
    },

    clear(ctx, id, input) {
      const row = findTransaction(db, ctx.userId, id);
      if (row.status === 'cleared') {
        return detailOf(ctx, id);
      }
      return writeTransactions(ctx, 'update', id, 'Lançamento efetivado', () => {
        const target = findTransaction(db, ctx.userId, id);
        if (target.status === 'cleared') {
          return detailOf(ctx, id);
        }
        const amountCents = input.amountCents ?? target.amountCents;
        const account = findAccount(db, ctx.userId, target.accountId);
        const statementMonth =
          target.statementMonth ??
          (account.kind === 'credit_card' && (target.kind === 'income' || target.kind === 'expense')
            ? statementMonthOf(account, target.day, undefined)
            : null);
        const state: TransactionState = {
          kind: target.kind,
          day: target.day,
          amountCents,
          accountId: target.accountId,
          transferAccountId: target.transferAccountId,
          categoryId: target.categoryId,
          description: target.description,
          note: target.note,
          status: 'cleared',
          statementMonth,
        };
        const refs = assertState(state, databaseLookups(db, ctx.userId));
        db.update(financeTransactions)
          .set({
            amountCents: state.amountCents,
            status: 'cleared',
            statementMonth: state.statementMonth,
            revision: target.revision + 1,
            ...touch(ctx.now()),
          })
          .where(and(scoped(financeTransactions, ctx.userId), eq(financeTransactions.id, id)))
          .run();
        // SEG-5-09: efetivar muda o saldo (o previsto não entra nele), então também confere.
        const touched = new Map<string, FinanceAccountRow>();
        collectAccount(touched, refs);
        assertSumsSafe(ctx, touched);
        if (state.kind === 'expense') {
          notifyExpense(ctx, state.categoryId, state.day, state.statementMonth);
        }
        return detailOf(ctx, id);
      });
    },

    payStatement(ctx, cardId, month, fromAccountId, amountCents, day) {
      const card = cardOf(ctx, cardId);
      parseDay(day);
      monthIndex(month);
      if (fromAccountId === cardId) {
        throw new ValidationError(SAME_ACCOUNT_MESSAGE);
      }
      findAccount(db, ctx.userId, fromAccountId);
      // Dois cliques (ou duas abas) não podem pagar duas vezes: o teto é o que falta da
      // fatura, e o pagamento parcial continua permitido (2.4, SEG-5-05).
      const current = summaryFor(
        card,
        month,
        todayOf(ctx),
        statementTotals(ctx, cardId, month, month),
      );
      const remainingCents = current.totalCents - current.paidCents;
      if (amountCents > remainingCents) {
        throw new ConflictError(PAYMENT_CEILING_MESSAGE, {
          totalCents: current.totalCents,
          paidCents: current.paidCents,
          remainingCents: Math.max(remainingCents, 0),
        });
      }
      const transaction = createTransaction(ctx, {
        kind: 'transfer',
        day,
        amountCents,
        accountId: fromAccountId,
        transferAccountId: cardId,
        description: PAYMENT_MESSAGE,
        statementMonth: month,
      });
      return { transaction, statement: statementOf(ctx, cardId, month) };
    },

    statement(ctx, cardId, month) {
      return statementOf(ctx, cardId, month);
    },

    statements(ctx, cardId, fromMonth, toMonth) {
      const card = cardOf(ctx, cardId);
      const months = monthsBetween(fromMonth, toMonth);
      if (months.length > LIMITS.financeStatements) {
        throw new ValidationError(STATEMENT_RANGE_MESSAGE);
      }
      const today = todayOf(ctx);
      const totals = statementTotals(ctx, cardId, fromMonth, toMonth);
      return {
        items: months.map((month) => summaryFor(card, month, today, totals)),
      };
    },
  };
}

/**
 * Padrão de `LIKE` com `%` e `_` escapados: busca por texto do dono nunca vira curinga
 * (6.1). O escape usado na consulta é a barra invertida.
 */
function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}
