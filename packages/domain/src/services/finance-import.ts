import { randomBytes } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNotNull, lte, or, sql } from 'drizzle-orm';
import { FINANCE_IMPORT_MAX_ROWS, financeCsvMappingSchema, LIMITS } from '@cupula/contracts';
import type {
  FinanceCsvMapping,
  FinanceDuplicateState,
  FinanceImportBatch,
  FinanceImportCommitRow,
  FinanceImportFormat,
  FinanceImportPreview,
  FinanceImportPreviewRow,
  FinanceImportRowError,
  FinanceTransactionKind,
} from '@cupula/contracts';
import {
  financeAccounts,
  financeCategories,
  financeImportBatches,
  financeTransactions,
  newId,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  FinanceAccount as FinanceAccountRow,
  FinanceCsvMappingJson,
  FinanceImportBatch as FinanceImportBatchRow,
  FinanceTransaction as FinanceTransactionRow,
  JsonObject,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  InvalidStateError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { statementFor } from '../finance/card.ts';
import { applyMapping, detectMapping, parseCsv } from '../finance/import/csv.ts';
import { decodeImportText, ImportFileError } from '../finance/import/decode.ts';
import { markDuplicates, normalizeDescription } from '../finance/import/dedupe.ts';
import type { DedupeCandidate } from '../finance/import/dedupe.ts';
import { parseOfx } from '../finance/import/ofx.ts';
import { EntityRegistry, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import type { FinanceExpenseChange } from './finance-transactions.ts';
import { assertAccountSumsSafe } from './finance-transactions.ts';

/**
 * `FinanceImportService` (contrato da fase 5, seções 2.9, 4.5, 6.3 e 6.4).
 *
 * Fluxo em dois passos, com o arquivo **sempre** na memória:
 *
 * 1. `preview` decodifica os bytes (`finance/import/decode.ts`), lê as linhas pelos módulos
 *    puros de CSV e OFX, aplica o mapeamento — o enviado, o salvo na conta ou o proposto por
 *    `detectMapping`, nessa ordem —, marca duplicados contra os lançamentos da conta no
 *    intervalo de dias do arquivo (nunca a conta inteira) e sugere a categoria pela última
 *    usada para a mesma descrição normalizada. A prévia fica **só na memória** deste
 *    processo, ligada à sessão e ao usuário, com teto de prévias por sessão e expiração de
 *    15 minutos; nada é gravado em disco e nenhum conteúdo do extrato vai para log.
 * 2. `commit` grava o lote (`finance_import_batches`) e os lançamentos `cleared` com
 *    `import_batch_id` e `external_id` numa única transação, salva o mapeamento na conta e
 *    apaga a prévia. O desfazer do lote (`undoBatch`) apaga logicamente o lote e os
 *    lançamentos dele; a entrada de atividade tem retrato próprio
 *    (`finance_import_batch_edit`), como o conjunto de parcelas do lançamento (I8).
 *
 * Regras escritas:
 *
 * - a sessão de autenticação não vive no `Ctx`: a rota monta `FinanceImportCtx` com o id da
 *   sessão, e a prévia só é entregue a quem tem o token **e** a mesma sessão e o mesmo
 *   usuário (outro dono ou outra sessão responde 404, como toda referência alheia — 6.2);
 * - token desconhecido ou expirado responde `invalid_state` (409), o mesmo código que a tela
 *   já trata como "a prévia expirou"; o token é aleatório de criptografia (256 bits);
 * - duplicado **certo** (`FITID` repetido na conta, inclusive dentro do próprio arquivo)
 *   nunca entra, nem quando marcado; duplicado **provável** entra só quando marcado (2.9);
 * - valor negativo vira despesa e positivo vira receita; o valor gravado é o módulo, porque
 *   receita, despesa e transferência são sempre positivas (2.3);
 * - conta de cartão grava `statement_month` pela regra de `finance/card.ts`; os lançamentos
 *   importados nascem `cleared` (o extrato é fato consumado);
 * - tetos: 10 000 linhas por lote (409), 200 000 lançamentos vivos por usuário (409) e 5 MB
 *   de arquivo (413, conferido antes de decodificar);
 * - a soma do lote não pode passar do inteiro seguro: o commit confere o saldo da conta depois
 *   de inserir e, se estourar, responde o `409` fechado `SUM_OVERFLOW_MESSAGE` e desfaz tudo
 *   (SEG-5-09);
 * - o mapeamento aplicado volta na prévia (`mapping`, nulo no OFX) e o salvo na conta é
 *   validado pelo schema fechado antes de usar: JSON fora do schema responde `400` em vez de
 *   ser aplicado às cegas (itens 2 e 3 da rodada 2);
 * - a conta arquivada é recusada já na prévia, com a mesma mensagem e o mesmo 409 do commit
 *   (REV-5-23): o trabalho de mapear e escolher linhas não se perde no último passo;
 * - despesas gravadas pelo commit avisam o orçamento uma vez por categoria × mês, depois da
 *   transação, pelo gancho `onExpenseChanged` (REV-5-07; 2.6 e I10);
 * - o nome do arquivo vira nome seguro, sem caminho e sem caractere de controle (6.3).
 */

/** Erro de prévia que não existe mais: a tela volta ao envio (409, como o job da tela). */
const PREVIEW_EXPIRED_MESSAGE = 'A prévia da importação expirou. Envie o arquivo de novo.';
/** Token de outra pessoa ou de outra sessão responde o mesmo 404 de referência alheia (6.2). */
const PREVIEW_MISSING_MESSAGE = 'Prévia da importação não encontrada.';
const ACCOUNT_MESSAGE = 'Conta não encontrada.';
const ARCHIVED_MESSAGE = 'A conta está arquivada. Desarquive antes de importar o extrato.';
const BATCH_MESSAGE = 'Importação não encontrada.';
const CATEGORY_MESSAGE = 'Categoria não encontrada.';
const CATEGORY_KIND_MESSAGE = 'A categoria precisa ser do mesmo tipo do lançamento.';
const DESCRIPTION_MESSAGE = `A descrição precisa ter de 1 a ${String(LIMITS.financeDescription)} caracteres.`;
const TOO_MANY_ROWS_MESSAGE = `A importação aceita no máximo ${String(FINANCE_IMPORT_MAX_ROWS)} linhas.`;
const TOO_MANY_TRANSACTIONS_MESSAGE = `Você já tem ${String(LIMITS.financeTransactions)} lançamentos.`;
const NOTHING_TO_IMPORT_MESSAGE = 'Nenhuma linha nova para importar. Confira os duplicados.';
const REPEATED_LINE_MESSAGE = 'A confirmação tem linhas repetidas.';
const FILE_TOO_LARGE_MESSAGE = 'O arquivo passa do limite de 5 MB.';
const BINARY_MESSAGE = 'O arquivo não é um extrato de texto.';
const MAPPING_ONLY_CSV_MESSAGE = 'O mapeamento de colunas só vale para CSV.';
const SAVED_MAPPING_MESSAGE =
  'O mapeamento salvo nesta conta é inválido. Envie o mapeamento de novo.';
const EMPTY_FILE_NAME = 'extrato';

/** Validade da prévia em memória (4.5). */
export const FINANCE_IMPORT_PREVIEW_TTL_MS = 15 * 60_000;
/** Teto de prévias guardadas por sessão; a mais antiga cai. */
export const FINANCE_IMPORT_PREVIEWS_PER_SESSION = 3;
/** Teto geral de prévias, para o mapa não crescer com sessões esquecidas. */
export const FINANCE_IMPORT_PREVIEWS_TOTAL = 20;
/** Janela de categorizações lidas na sugestão (uma consulta, da mais recente para trás). */
export const FINANCE_IMPORT_SUGGESTION_SCAN = 5_000;
/** Nome de arquivo guardado no lote (texto do contrato). */
const MAX_FILE_NAME = 255;

/**
 * Tipo da atividade da importação: o retrato cobre o lote **e** os lançamentos dele, então
 * ele precisa de um tipo próprio, como `finance_transaction_edit` no conjunto de parcelas.
 */
export const FINANCE_IMPORT_BATCH_EDIT_TYPE = 'finance_import_batch_edit';

/**
 * Contexto da importação: o `Ctx` do domínio não carrega a sessão de autenticação, e a
 * prévia precisa estar amarrada a ela (4.5). A rota monta este contexto com
 * `sessionOf(c).sessionId`.
 */
export interface FinanceImportCtx extends Ctx {
  readonly sessionId: string;
}

/** Entrada de `preview`: os bytes já lidos pela rota, nunca um caminho de arquivo (6.3). */
export interface FinanceImportPreviewRequest {
  readonly accountId: string;
  readonly format: FinanceImportFormat;
  readonly bytes: Uint8Array;
  readonly fileName: string;
  /** Só no CSV; ausente, vale o mapeamento salvo na conta ou o detectado (2.9). */
  readonly mapping?: FinanceCsvMapping;
}

/** Entrada de `commit`: o token opaco e as linhas escolhidas na tela (2.9). */
export interface FinanceImportCommitRequest {
  readonly previewToken: string;
  readonly rows: readonly FinanceImportCommitRow[];
}

export interface FinanceImportService {
  /** Lê o arquivo e devolve a prévia; não grava nada em disco e nada em banco. */
  preview(ctx: FinanceImportCtx, input: FinanceImportPreviewRequest): FinanceImportPreview;
  /** Grava o lote e os lançamentos numa transação e apaga a prévia. */
  commit(ctx: FinanceImportCtx, input: FinanceImportCommitRequest): FinanceImportBatch;
  /** `DELETE /finance/imports/:id`: apaga logicamente o lote e os lançamentos dele. */
  undoBatch(ctx: Ctx, id: string): void;
}

export interface FinanceImportServiceOptions {
  /**
   * Gancho de orçamento (REV-5-07; 2.6 e I10), o mesmo tipo que o serviço de lançamentos
   * recebe. Chamado **uma vez por par categoria × mês** das despesas gravadas no commit,
   * depois da transação, para o alerta de 80 %/100 % não ficar só no caminho de uma linha
   * por vez. `createServices` liga em `financeBudgets.checkBudgetAlerts`.
   *
   * O desfazer do lote **não** "descruza" o alerta, como o contrato manda: o aviso já dado
   * fica, e o gasto recalculado é o que a tela de orçamento mostra.
   */
  readonly onExpenseChanged?: (ctx: Ctx, change: FinanceExpenseChange) => void;
}

/* ------------------------------------------------------------------------------------------------
 * Linha lida e prévia em memória
 * ---------------------------------------------------------------------------------------------- */

/** Linha da prévia como o serviço a guarda: as mesmas colunas que a tela recebe (2.9). */
interface StoredRow {
  readonly line: number;
  readonly day: string | null;
  readonly description: string | null;
  readonly amountCents: number | null;
  readonly externalId: string | null;
  readonly duplicate: FinanceDuplicateState;
  readonly suggestedCategoryId: string | null;
  readonly error: FinanceImportRowError | null;
}

/** Prévia guardada em memória, ligada ao usuário e à sessão que enviou o arquivo (4.5). */
interface PreviewEntry {
  readonly token: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly accountId: string;
  readonly format: FinanceImportFormat;
  readonly fileName: string;
  /** Mapeamento aplicado no CSV; nulo no OFX. É ele que o lote salva na conta (2.9). */
  readonly mapping: FinanceCsvMapping | null;
  readonly rows: readonly StoredRow[];
  readonly expiresAt: number;
}

/** Linha crua devolvida pelos leitores puros, já sem o formato de origem. */
interface ReadRow {
  readonly line: number;
  readonly day: string | null;
  readonly description: string | null;
  readonly amountCents: number | null;
  readonly externalId: string | null;
  readonly error: FinanceImportRowError | null;
}

/* ------------------------------------------------------------------------------------------------
 * Utilidades de arquivo (6.3)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Nome seguro: só o último segmento do que veio, sem caractere de controle e com espaços
 * colapsados. Nenhum caminho do nome é usado para ler ou gravar nada.
 */
export function safeImportFileName(raw: string): string {
  const base = raw.split(/[\\/]/u).pop() ?? '';
  const cleaned = base
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return cleaned.length === 0 ? EMPTY_FILE_NAME : cleaned.slice(0, MAX_FILE_NAME);
}

/**
 * Erro de arquivo do módulo puro traduzido para a resposta certa: 413 no arquivo grande
 * demais e 409 no teto de linhas (6.3 e 6.4). Texto binário continua erro de entrada (400).
 */
function translateFileError(error: unknown): never {
  if (error instanceof ImportFileError) {
    if (error.reason === 'too_large') {
      throw new PayloadTooLargeError(FILE_TOO_LARGE_MESSAGE);
    }
    if (error.reason === 'too_many_rows') {
      throw new ConflictError(TOO_MANY_ROWS_MESSAGE);
    }
    // O único motivo restante é `binary`: só texto binário é erro de entrada (400).
    throw new ValidationError(BINARY_MESSAGE);
  }
  throw error;
}

/** Mapeamento do contrato para o JSON da coluna, sem `undefined` (padrão da conta, 3.1). */
function mappingJson(value: FinanceCsvMapping): FinanceCsvMappingJson {
  return {
    separator: value.separator,
    decimal: value.decimal,
    dateFormat: value.dateFormat,
    headerRows: value.headerRows,
    dateColumn: value.dateColumn,
    descriptionColumn: value.descriptionColumn,
    ...(value.amountColumn === undefined ? {} : { amountColumn: value.amountColumn }),
    ...(value.debitColumn === undefined ? {} : { debitColumn: value.debitColumn }),
    ...(value.creditColumn === undefined ? {} : { creditColumn: value.creditColumn }),
  };
}

/** O caminho inverso: o JSON da conta vira o mapeamento do contrato, **validado**. */
function mappingFromJson(value: FinanceCsvMappingJson): FinanceCsvMapping {
  // O JSON vem do banco e pode ter sido gravado por versão antiga ou edição por fora: a
  // prévia não pode confiar nele só porque o tipo diz que é um mapeamento (item 2 da rodada).
  const parsed = financeCsvMappingSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(SAVED_MAPPING_MESSAGE);
  }
  return parsed.data;
}

/** Descrição escolhida na tela, em uma linha e no teto do contrato (2.3). */
function cleanDescription(text: string): string {
  return text.replace(/\s+/gu, ' ').trim().slice(0, LIMITS.financeDescription);
}

/* ------------------------------------------------------------------------------------------------
 * Leitura do extrato (2.9)
 * ---------------------------------------------------------------------------------------------- */

function readCsvRows(
  text: string,
  saved: FinanceCsvMapping | null,
  provided: FinanceCsvMapping | undefined,
): { mapping: FinanceCsvMapping; rows: ReadRow[] } {
  try {
    if (provided !== undefined) {
      const parsed = parseCsv(text, { separator: provided.separator });
      return {
        mapping: provided,
        rows: applyMapping(parsed.records, provided).map((row) => ({
          line: row.line,
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          externalId: null,
          error: row.error,
        })),
      };
    }
    if (saved !== null) {
      const parsed = parseCsv(text, { separator: saved.separator });
      return {
        mapping: saved,
        rows: applyMapping(parsed.records, saved).map((row) => ({
          line: row.line,
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          externalId: null,
          error: row.error,
        })),
      };
    }
    const parsed = parseCsv(text);
    const detected = detectMapping(parsed);
    return {
      mapping: detected,
      rows: applyMapping(parsed.records, detected).map((row) => ({
        line: row.line,
        day: row.day,
        description: row.description,
        amountCents: row.amountCents,
        externalId: null,
        error: row.error,
      })),
    };
  } catch (error) {
    translateFileError(error);
  }
}

function readOfxRows(text: string): ReadRow[] {
  try {
    return parseOfx(text).map((row) => ({
      line: row.line,
      day: row.day,
      description: row.description,
      amountCents: row.amountCents,
      externalId: row.externalId,
      error: row.error,
    }));
  } catch (error) {
    translateFileError(error);
  }
}

/* ------------------------------------------------------------------------------------------------
 * Consultas de apoio (2.9)
 * ---------------------------------------------------------------------------------------------- */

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

/**
 * Lançamentos da conta **no intervalo de dias do arquivo**, inclusive as transferências em
 * que ela é o destino, com só as colunas que a comparação usa. Nada de carregar a conta
 * inteira (6.4). O sinal segue a regra 2.2: saída da conta é negativa e entrada é positiva —
 * a transferência enviada sai negativa e a recebida entra positiva, que é como o extrato da
 * conta de destino a mostra (2.9).
 */
function existingCandidates(
  db: CupulaDatabase,
  userId: string,
  accountId: string,
  fromDay: string,
  toDay: string,
): DedupeCandidate[] {
  return db
    .select({
      externalId: financeTransactions.externalId,
      day: financeTransactions.day,
      amountCents: financeTransactions.amountCents,
      description: financeTransactions.description,
      kind: financeTransactions.kind,
      accountId: financeTransactions.accountId,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        or(
          eq(financeTransactions.accountId, accountId),
          and(
            eq(financeTransactions.kind, 'transfer'),
            eq(financeTransactions.transferAccountId, accountId),
          ),
        ),
        gte(financeTransactions.day, fromDay),
        lte(financeTransactions.day, toDay),
      ),
    )
    .all()
    .map((row) => ({
      externalId: row.externalId,
      day: row.day,
      amountCents:
        row.accountId === accountId
          ? row.kind === 'income' || row.kind === 'adjustment'
            ? row.amountCents
            : -row.amountCents
          : row.amountCents,
      description: row.description,
    }));
}

/**
 * Sugestão de categoria: a última usada para a mesma descrição normalizada, numa consulta
 * só, das categorizações mais recentes para trás e com teto de varredura (2.9). A chave leva
 * o tipo da categoria para nunca sugerir receita em despesa.
 */
function suggestionMap(db: CupulaDatabase, userId: string): Map<string, string> {
  const rows = db
    .select({
      description: financeTransactions.description,
      categoryId: financeTransactions.categoryId,
      categoryKind: financeCategories.kind,
    })
    .from(financeTransactions)
    .innerJoin(
      financeCategories,
      and(
        eq(financeCategories.id, financeTransactions.categoryId),
        scoped(financeCategories, userId),
      ),
    )
    .where(
      and(
        scoped(financeTransactions, userId),
        isNotNull(financeTransactions.categoryId),
        inArray(financeTransactions.kind, ['income', 'expense']),
      ),
    )
    .orderBy(
      desc(financeTransactions.day),
      desc(financeTransactions.createdAt),
      desc(financeTransactions.id),
    )
    .limit(FINANCE_IMPORT_SUGGESTION_SCAN)
    .all();

  const result = new Map<string, string>();
  for (const row of rows) {
    if (row.categoryId === null) {
      continue;
    }
    const description = normalizeDescription(row.description);
    if (description.length === 0) {
      continue;
    }
    const key = `${row.categoryKind}\u0000${description}`;
    if (!result.has(key)) {
      result.set(key, row.categoryId);
    }
  }
  return result;
}

/** Categoria sugerida para a linha, só quando o tipo dela casa com o do valor (2.9). */
function suggestionFor(suggestions: ReadonlyMap<string, string>, row: ReadRow): string | null {
  if (row.error !== null || row.description === null || row.amountCents === null) {
    return null;
  }
  const kind: FinanceTransactionKind = row.amountCents > 0 ? 'income' : 'expense';
  const description = normalizeDescription(row.description);
  if (description.length === 0) {
    return null;
  }
  return suggestions.get(`${kind}\u0000${description}`) ?? null;
}

function toPreviewRow(row: StoredRow): FinanceImportPreviewRow {
  return {
    line: row.line,
    day: row.day,
    description: row.description,
    amountCents: row.amountCents,
    externalId: row.externalId,
    duplicate: row.duplicate,
    suggestedCategoryId: row.suggestedCategoryId,
    error: row.error,
  };
}

function toBatch(row: FinanceImportBatchRow): FinanceImportBatch {
  return {
    id: row.id,
    accountId: row.accountId,
    format: row.format,
    fileName: row.fileName,
    rowCount: row.rowCount,
    importedCount: row.importedCount,
    duplicateCount: row.duplicateCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Desfazer do lote (lote + lançamentos, I8)
 * ---------------------------------------------------------------------------------------------- */

/** Entidade das linhas tocadas pelo retrato: mesma tabela, registros só para o retrato. */
const undoRegistry = new EntityRegistry();
undoRegistry.register({
  type: 'finance_import_batch_edit_row',
  table: financeImportBatches,
  linkable: false,
  undoable: true,
});
undoRegistry.register({
  type: 'finance_import_transaction_edit_row',
  table: financeTransactions,
  linkable: false,
  undoable: true,
});

interface SnapshotRow {
  readonly id: string;
  readonly row: JsonObject;
}

interface BatchState {
  readonly batch: JsonObject | null;
  readonly transactions: readonly SnapshotRow[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Linha do lote **inclusive apagada**: o desfazer precisa ver o estado que ele deixou. */
function batchRowOf(
  db: CupulaDatabase,
  userId: string,
  batchId: string,
): FinanceImportBatchRow | undefined {
  return db
    .select()
    .from(financeImportBatches)
    .where(and(eq(financeImportBatches.userId, userId), eq(financeImportBatches.id, batchId)))
    .get();
}

/** Lançamentos do lote, inclusive apagados logicamente, para o retrato ser comparável. */
function batchTransactions(
  db: CupulaDatabase,
  userId: string,
  batchId: string,
): FinanceTransactionRow[] {
  return db
    .select()
    .from(financeTransactions)
    .where(
      and(eq(financeTransactions.userId, userId), eq(financeTransactions.importBatchId, batchId)),
    )
    .all();
}

function importBatchSnapshot(db: CupulaDatabase, userId: string, batchId: string): JsonObject {
  const batch = batchRowOf(db, userId, batchId);
  return {
    batch: batch === undefined ? null : toJsonObject(batch),
    transactions: batchTransactions(db, userId, batchId).map((row) => ({
      id: row.id,
      row: toJsonObject(row),
    })),
  };
}

function readSnapshotRow(entry: unknown, label: string): SnapshotRow {
  if (!isRecord(entry) || typeof entry.id !== 'string' || !isRecord(entry.row)) {
    throw new ValidationError(`Retrato da importação inválido (${label}).`);
  }
  return { id: entry.id, row: toJsonObject(entry.row) };
}

function readBatchState(snapshot: JsonObject): BatchState {
  const batch = snapshot.batch;
  if (batch !== null && !isRecord(batch)) {
    throw new ValidationError('Retrato da importação inválido (lote).');
  }
  const transactions = snapshot.transactions;
  if (!Array.isArray(transactions)) {
    throw new ValidationError('Retrato da importação inválido (lançamentos).');
  }
  return {
    batch: batch === null ? null : toJsonObject(batch),
    transactions: transactions.map((entry) => readSnapshotRow(entry, 'lançamentos')),
  };
}

/**
 * Aplica o estado anterior ao lote e aos lançamentos dele: o que nasceu depois é recolhido e
 * o que existia volta inteiro (inclusive `deleted_at` nulo ao desfazer a exclusão do lote).
 */
function restoreBatchState(
  db: CupulaDatabase,
  userId: string,
  batchId: string,
  snapshot: JsonObject,
  now: number,
): void {
  const before = readBatchState(snapshot);
  const current = batchTransactions(db, userId, batchId);
  const beforeIds = new Set(before.transactions.map((row) => row.id));
  const batchDefinition = undoRegistry.get('finance_import_batch_edit_row');
  const transactionDefinition = undoRegistry.get('finance_import_transaction_edit_row');

  for (const row of current) {
    if (!beforeIds.has(row.id)) {
      undoRegistry.setDeleted(db, transactionDefinition, userId, row.id, now, now);
    }
  }
  for (const item of before.transactions) {
    undoRegistry.applySnapshot(db, transactionDefinition, userId, item.id, item.row, now);
  }

  if (before.batch === null) {
    if (batchRowOf(db, userId, batchId) !== undefined) {
      undoRegistry.setDeleted(db, batchDefinition, userId, batchId, now, now);
    }
    return;
  }
  undoRegistry.applySnapshot(db, batchDefinition, userId, batchId, before.batch, now);
}

export const financeImportBatchUndo: UndoHandler = {
  type: FINANCE_IMPORT_BATCH_EDIT_TYPE,
  snapshot(db, userId, entityId) {
    return importBatchSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    restoreBatchState(db, userId, entityId, snapshot, now);
  },
  resync(db, userId, entityId, snapshot, core) {
    // O retrato anterior lista o que voltou; o atual cobre o que foi recolhido.
    const ids = new Set(readBatchState(snapshot).transactions.map((row) => row.id));
    for (const row of batchTransactions(db, userId, entityId)) {
      ids.add(row.id);
    }
    for (const id of ids) {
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
  },
};

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

export function createFinanceImportService(
  core: Core,
  options: FinanceImportServiceOptions = {},
): FinanceImportService {
  const { db } = core;
  const onExpenseChanged = options.onExpenseChanged;
  /** Prévias vivas: só neste processo, só na memória (4.5). */
  const previews = new Map<string, PreviewEntry>();

  if (core.registry.findUndoHandler(FINANCE_IMPORT_BATCH_EDIT_TYPE) === undefined) {
    core.registry.registerUndoHandler(financeImportBatchUndo);
  }

  /** Tira as prévias vencidas e mantém o mapa no teto geral (a mais antiga cai). */
  function prune(now: number): void {
    for (const [token, entry] of previews) {
      if (entry.expiresAt <= now) {
        previews.delete(token);
      }
    }
    while (previews.size > FINANCE_IMPORT_PREVIEWS_TOTAL) {
      const oldest = previews.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      previews.delete(oldest);
    }
  }

  /** Garante o teto por sessão antes de guardar a prévia nova. */
  function trimSession(userId: string, sessionId: string): void {
    const mine: string[] = [];
    for (const [token, entry] of previews) {
      if (entry.userId === userId && entry.sessionId === sessionId) {
        mine.push(token);
      }
    }
    while (mine.length >= FINANCE_IMPORT_PREVIEWS_PER_SESSION) {
      const oldest = mine.shift();
      if (oldest === undefined) {
        break;
      }
      previews.delete(oldest);
    }
  }

  /**
   * Prévia do dono e da sessão, ou o erro certo: token desconhecido/expirado responde
   * `invalid_state` (409) e token de outra pessoa ou sessão responde 404 (6.2).
   */
  function entryFor(ctx: FinanceImportCtx, token: string, now: number): PreviewEntry {
    const entry = previews.get(token);
    if (entry === undefined) {
      throw new InvalidStateError(PREVIEW_EXPIRED_MESSAGE);
    }
    if (entry.userId !== ctx.userId || entry.sessionId !== ctx.sessionId) {
      throw new NotFoundError(PREVIEW_MISSING_MESSAGE);
    }
    if (entry.expiresAt <= now) {
      previews.delete(token);
      throw new InvalidStateError(PREVIEW_EXPIRED_MESSAGE);
    }
    return entry;
  }

  /** Reindexa a busca dos lançamentos do lote: um `SELECT` e um `upsert` por linha (I5). */
  function syncBatchSearch(userId: string, batchId: string): void {
    for (const row of batchTransactions(db, userId, batchId)) {
      core.syncSearch(userId, 'finance_transaction', row.id, toJsonObject(row));
    }
  }

  return {
    preview(ctx, input) {
      const now = ctx.now();
      prune(now);
      const account = findAccount(db, ctx.userId, input.accountId);
      // REV-5-23: o commit recusa a conta arquivada; a prévia recusa antes, com o mesmo 409,
      // para o trabalho de mapear e escolher linhas não se perder no último passo.
      if (account.archivedAt !== null) {
        throw new ConflictError(ARCHIVED_MESSAGE);
      }
      if (input.format !== 'csv' && input.mapping !== undefined) {
        throw new ValidationError(MAPPING_ONLY_CSV_MESSAGE);
      }

      const text = (() => {
        try {
          return decodeImportText(input.bytes);
        } catch (error) {
          translateFileError(error);
        }
      })();

      const read =
        input.format === 'csv'
          ? readCsvRows(
              text,
              account.csvMapping === null ? null : mappingFromJson(account.csvMapping),
              input.mapping,
            )
          : { mapping: null, rows: readOfxRows(text) };

      if (read.rows.length > FINANCE_IMPORT_MAX_ROWS) {
        throw new ConflictError(TOO_MANY_ROWS_MESSAGE);
      }

      let fromDay: string | null = null;
      let toDay: string | null = null;
      for (const row of read.rows) {
        if (row.day === null || row.error !== null) {
          continue;
        }
        if (fromDay === null || row.day < fromDay) {
          fromDay = row.day;
        }
        if (toDay === null || row.day > toDay) {
          toDay = row.day;
        }
      }
      const existing =
        fromDay === null || toDay === null
          ? []
          : existingCandidates(db, ctx.userId, account.id, fromDay, toDay);
      const duplicates = markDuplicates(
        read.rows.map((row) => ({
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          externalId: row.externalId,
          error: row.error,
        })),
        existing,
      );
      const suggestions = suggestionMap(db, ctx.userId);

      const rows: StoredRow[] = read.rows.map((row, index) => ({
        line: row.line,
        day: row.day,
        description: row.description,
        amountCents: row.amountCents,
        externalId: row.externalId,
        duplicate: duplicates[index] ?? 'none',
        suggestedCategoryId: suggestionFor(suggestions, row),
        error: row.error,
      }));

      const token = randomBytes(32).toString('base64url');
      const fileName = safeImportFileName(input.fileName);
      trimSession(ctx.userId, ctx.sessionId);
      previews.set(token, {
        token,
        userId: ctx.userId,
        sessionId: ctx.sessionId,
        accountId: account.id,
        format: input.format,
        fileName,
        mapping: read.mapping,
        rows,
        expiresAt: now + FINANCE_IMPORT_PREVIEW_TTL_MS,
      });
      prune(now);

      return {
        previewToken: token,
        accountId: account.id,
        format: input.format,
        fileName,
        // A tela precisa do mapeamento aplicado para oferecer o ajuste (item 3): nulo no OFX.
        mapping: read.mapping,
        rows: rows.map(toPreviewRow),
        totalRows: rows.length,
        duplicateCount: rows.filter((row) => row.duplicate !== 'none').length,
        errorCount: rows.filter((row) => row.error !== null).length,
      };
    },

    commit(ctx, input) {
      const now = ctx.now();
      const entry = entryFor(ctx, input.previewToken, now);
      if (input.rows.length > FINANCE_IMPORT_MAX_ROWS) {
        throw new ConflictError(TOO_MANY_ROWS_MESSAGE);
      }
      if (new Set(input.rows.map((row) => row.line)).size !== input.rows.length) {
        throw new ValidationError(REPEATED_LINE_MESSAGE);
      }

      const batchId = newId();
      /** Pares categoria × mês das despesas, para o gancho de orçamento (REV-5-07). */
      const expenseChanges: FinanceExpenseChange[] = [];
      const batch = core.mutate(
        ctx,
        {
          action: 'create',
          entityType: FINANCE_IMPORT_BATCH_EDIT_TYPE,
          entityId: batchId,
          summary: 'Extrato importado',
          snapshot: () => importBatchSnapshot(db, ctx.userId, batchId),
        },
        // O lote, os lançamentos e o mapeamento são uma unidade só (3.4); a atividade e o
        // retrato ficam por fora, no `mutate`.
        () =>
          core.transaction(() => {
            const account = findAccount(db, ctx.userId, entry.accountId);
            if (account.archivedAt !== null) {
              throw new ConflictError(ARCHIVED_MESSAGE);
            }

            const rowsByLine = new Map(entry.rows.map((row) => [row.line, row]));
            const categories = new Map(
              db
                .select({ id: financeCategories.id, kind: financeCategories.kind })
                .from(financeCategories)
                .where(scoped(financeCategories, ctx.userId))
                .all()
                .map((row): [string, string] => [row.id, row.kind]),
            );
            const externalIds = new Set(
              db
                .select({ externalId: financeTransactions.externalId })
                .from(financeTransactions)
                .where(
                  and(
                    scoped(financeTransactions, ctx.userId),
                    eq(financeTransactions.accountId, entry.accountId),
                    isNotNull(financeTransactions.externalId),
                  ),
                )
                .all()
                .map((row) => row.externalId)
                .filter((value): value is string => value !== null),
            );

            interface Draft {
              readonly id: string;
              readonly kind: 'income' | 'expense';
              readonly day: string;
              readonly amountCents: number;
              readonly description: string;
              readonly categoryId: string;
              readonly externalId: string | null;
              readonly statementMonth: string | null;
            }
            const drafts: Draft[] = [];
            let duplicateCount = 0;

            for (const chosen of input.rows) {
              const row = rowsByLine.get(chosen.line);
              if (row === undefined) {
                throw new ValidationError(
                  `A linha ${String(chosen.line)} não faz parte desta prévia.`,
                );
              }
              // Duplicado certo nunca entra, nem marcado; o provável só entra marcado (2.9).
              if (row.duplicate === 'certain') {
                duplicateCount += 1;
                continue;
              }
              if (row.duplicate === 'probable' && !chosen.include) {
                duplicateCount += 1;
                continue;
              }
              if (!chosen.include) {
                continue;
              }
              if (
                row.error !== null ||
                row.day === null ||
                row.amountCents === null ||
                row.description === null
              ) {
                throw new ValidationError(`A linha ${String(chosen.line)} não pode ser importada.`);
              }
              if (row.externalId !== null && externalIds.has(row.externalId)) {
                // O `FITID` já está na conta (inclusive o repetido dentro do próprio arquivo).
                duplicateCount += 1;
                continue;
              }

              const description = cleanDescription(chosen.description ?? row.description);
              if (description.length === 0) {
                throw new ValidationError(DESCRIPTION_MESSAGE);
              }
              const kind: 'income' | 'expense' = row.amountCents > 0 ? 'income' : 'expense';
              const categoryId = chosen.categoryId ?? row.suggestedCategoryId ?? null;
              if (categoryId === null) {
                throw new ValidationError(`Escolha a categoria da linha ${String(chosen.line)}.`);
              }
              const categoryKind = categories.get(categoryId);
              if (categoryKind === undefined) {
                throw new NotFoundError(CATEGORY_MESSAGE);
              }
              if (categoryKind !== kind) {
                throw new ValidationError(CATEGORY_KIND_MESSAGE);
              }

              const statementMonth =
                account.kind === 'credit_card' &&
                account.closingDay !== null &&
                account.dueDay !== null
                  ? statementFor(row.day, account.closingDay, account.dueDay)
                  : null;

              const externalId = row.externalId;
              if (externalId !== null) {
                externalIds.add(externalId);
              }
              drafts.push({
                id: newId(),
                kind,
                day: row.day,
                amountCents: Math.abs(row.amountCents),
                description,
                categoryId,
                externalId,
                statementMonth,
              });
            }

            if (drafts.length === 0) {
              throw new ValidationError(NOTHING_TO_IMPORT_MESSAGE);
            }

            // I10: um par por categoria × mês distinto, não por linha (REV-5-07). O mês é o
            // mesmo que o serviço de lançamentos usa: o da fatura quando há, senão o do dia.
            const seenExpenses = new Set<string>();
            for (const draft of drafts) {
              if (draft.kind !== 'expense') {
                continue;
              }
              const month = draft.statementMonth ?? draft.day.slice(0, 7);
              const key = `${draft.categoryId}\u0000${month}`;
              if (seenExpenses.has(key)) {
                continue;
              }
              seenExpenses.add(key);
              expenseChanges.push({ categoryId: draft.categoryId, month });
            }

            const existingCount = db
              .select({ n: sql<number>`count(*)` })
              .from(financeTransactions)
              .where(scoped(financeTransactions, ctx.userId))
              .get();
            if ((existingCount?.n ?? 0) + drafts.length > LIMITS.financeTransactions) {
              throw new ConflictError(TOO_MANY_TRANSACTIONS_MESSAGE);
            }

            db.insert(financeImportBatches)
              .values({
                id: batchId,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                accountId: entry.accountId,
                format: entry.format,
                fileName: entry.fileName,
                rowCount: entry.rows.length,
                importedCount: drafts.length,
                duplicateCount,
              })
              .run();

            for (const draft of drafts) {
              db.insert(financeTransactions)
                .values({
                  id: draft.id,
                  userId: ctx.userId,
                  createdAt: now,
                  updatedAt: now,
                  kind: draft.kind,
                  day: draft.day,
                  amountCents: draft.amountCents,
                  accountId: entry.accountId,
                  transferAccountId: null,
                  categoryId: draft.categoryId,
                  description: draft.description,
                  note: null,
                  paymentMethod: null,
                  status: 'cleared',
                  statementMonth: draft.statementMonth,
                  installmentGroupId: null,
                  installmentIndex: null,
                  installmentCount: null,
                  recurrenceId: null,
                  occurrenceDay: null,
                  importBatchId: batchId,
                  externalId: draft.externalId,
                  autoClear: false,
                  pageId: null,
                  revision: 1,
                })
                .run();
            }

            // SEG-5-09: o lote inteiro é conferido de uma vez, depois das inserções e ainda
            // dentro da transação; estourar o inteiro seguro responde 409 e desfaz o lote.
            assertAccountSumsSafe(db, ctx.userId, [account]);

            // O mapeamento escolhido fica na conta para o próximo extrato (2.9).
            if (entry.format === 'csv' && entry.mapping !== null) {
              const json = mappingJson(entry.mapping);
              if (JSON.stringify(account.csvMapping) !== JSON.stringify(json)) {
                db.update(financeAccounts)
                  .set({
                    csvMapping: json,
                    revision: account.revision + 1,
                    ...touch(now),
                  })
                  .where(
                    and(scoped(financeAccounts, ctx.userId), eq(financeAccounts.id, account.id)),
                  )
                  .run();
              }
            }

            syncBatchSearch(ctx.userId, batchId);
            const row = batchRowOf(db, ctx.userId, batchId);
            if (row === undefined) {
              throw new Error('O lote da importação não foi gravado.');
            }
            return toBatch(row);
          }),
      );

      // A prévia cumpriu o papel: some da memória depois do commit (4.5).
      previews.delete(input.previewToken);

      // REV-5-07 (2.6 e I10): os alertas de orçamento passam pelo mesmo gancho do serviço de
      // lançamentos, depois da transação, uma vez por categoria × mês gravado.
      if (onExpenseChanged !== undefined) {
        for (const change of expenseChanges) {
          onExpenseChanged(ctx, change);
        }
      }
      return batch;
    },

    undoBatch(ctx, id) {
      const row = db
        .select({ id: financeImportBatches.id })
        .from(financeImportBatches)
        .where(and(scoped(financeImportBatches, ctx.userId), eq(financeImportBatches.id, id)))
        .get();
      if (row === undefined) {
        throw new NotFoundError(BATCH_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: FINANCE_IMPORT_BATCH_EDIT_TYPE,
          entityId: id,
          summary: 'Importação desfeita',
          snapshot: () => importBatchSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          db.update(financeTransactions)
            .set(softDelete(now))
            .where(
              and(
                scoped(financeTransactions, ctx.userId),
                eq(financeTransactions.importBatchId, id),
              ),
            )
            .run();
          db.update(financeImportBatches)
            .set(softDelete(now))
            .where(and(scoped(financeImportBatches, ctx.userId), eq(financeImportBatches.id, id)))
            .run();
          syncBatchSearch(ctx.userId, id);
        },
      );
    },
  };
}
