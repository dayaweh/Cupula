import { and, asc, eq, gte, lte, max, or, sql } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import { DEFAULT_FINANCE_COLOR, LIMITS, MONEY_MAX_CENTS } from '@cupula/contracts';
import type {
  FinanceAccount,
  FinanceAccountAdjustInput,
  FinanceAccountCreateInput,
  FinanceAccountList,
  FinanceAccountListQuery,
  FinanceAccountOrderInput,
  FinanceAccountUpdateInput,
  FinanceCsvMapping,
} from '@cupula/contracts';
import {
  financeAccounts,
  financeRecurrences,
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
  JsonObject,
} from '@cupula/db';
import { formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { accountBalanceFromTotal } from '../finance/account-balance.ts';
import { cardDebtFromBalance } from '../finance/balances.ts';
import type { AccountBalanceInput } from '../finance/balances.ts';
import { addCents } from '../finance/money.ts';
import { assertBelowLimit } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { findLive } from './pages-tree.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import { userTimeZone } from './settings.ts';

/**
 * `FinanceAccountsService` (contrato da fase 5, seções 2.1, 2.2, 2.4, 4.2, 6.2 e 6.4).
 *
 * O saldo **nunca é gravado**: a leitura agrega os lançamentos efetivados **por conta** (uma
 * linha por conta, `SUM(CASE kind ...)` no índice `finance_transactions_account_idx`) e
 * entrega o total ao módulo puro `finance/account-balance.ts`, que soma o saldo inicial e
 * aplica a regra de sinais. O detalhe e a lista precisam de um número, não da série diária
 * que o patrimônio e o fluxo de caixa percorrem (5.5 das medições). O cartão tem saldo
 * negativo (dívida) e, com limite, o disponível. Lançamento previsto não entra no saldo.
 *
 * Conta arquivada sai das listas normais, mas continua viva para o histórico: o saldo
 * mostrado é o do **dia do arquivamento**, e não zero, porque a janela da leitura termina
 * nesse dia. A reordenação é um estado sem tabela própria, com desfazer
 * `finance_account_order`, no mesmo desenho das áreas da vida.
 *
 * `adjustBalance` não reimplementa a criação de lançamento: delega ao serviço de
 * lançamentos, que grava o `adjustment` com a diferença (e não grava nada quando a
 * diferença é zero). Toda escrita entra em `Core.mutate`, com atividade e desfazer (I8), e
 * nenhum nome, valor ou descrição vai para log.
 */

const MISSING_MESSAGE = 'Conta não encontrada.';
const CONFLICT_MESSAGE = 'A conta mudou em outra aba. Recarregue antes de salvar.';
const USED_MESSAGE =
  'Esta conta tem lançamentos e não pode ser excluída. Arquive a conta para tirá-la das listas.';
/** Recorrência viva (origem ou destino) também impede a exclusão (SEG-5-06). */
const USED_BY_RECURRENCE_MESSAGE =
  'Esta conta é usada por uma recorrência e não pode ser excluída. Exclua ou mude a recorrência antes, ou arquive a conta.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.financeAccounts)} contas.`;
const CARD_DAY_MESSAGE = 'Cartão de crédito exige o dia de fechamento e o de vencimento.';
const NOT_CARD_MESSAGE = 'Só cartão de crédito tem fechamento, vencimento e limite.';
const CARD_POSITIVE_OPENING_MESSAGE = 'O saldo inicial do cartão precisa ser negativo ou zero.';
const KIND_CHANGE_MESSAGE =
  'Não dá para trocar o tipo de uma conta que já tem lançamentos. Crie outra conta.';

/** Tipo da reordenação inteira, sem tabela própria (mesmo padrão de `life_area_order`). */
export const FINANCE_ACCOUNT_ORDER_TYPE = 'finance_account_order';

/**
 * Mapeamento do CSV como a coluna JSON o guarda. O contrato marca as colunas de valor como
 * opcionais (com `undefined`), e `exactOptionalPropertyTypes` não aceita `undefined` no tipo
 * da coluna: aqui a chave só existe quando há valor.
 */
function csvMappingJson(value: FinanceCsvMapping | null | undefined): FinanceCsvMappingJson | null {
  if (value === null || value === undefined) {
    return null;
  }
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

/* ------------------------------------------------------------------------------------------------
 * Leitura e saldo (2.2, 2.4 e 6.4)
 * ---------------------------------------------------------------------------------------------- */

function liveAccountsInOrder(db: CupulaDatabase, userId: string): FinanceAccountRow[] {
  return db
    .select()
    .from(financeAccounts)
    .where(scoped(financeAccounts, userId))
    .orderBy(asc(financeAccounts.position), asc(financeAccounts.createdAt), asc(financeAccounts.id))
    .limit(LIMITS.financeAccounts)
    .all();
}

function findAccount(db: CupulaDatabase, userId: string, id: string): FinanceAccountRow {
  const row = db
    .select()
    .from(financeAccounts)
    .where(and(scoped(financeAccounts, userId), eq(financeAccounts.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

function balanceInput(row: FinanceAccountRow, timeZone: string): AccountBalanceInput {
  return {
    accountId: row.id,
    kind: row.kind,
    openingBalanceCents: row.openingBalanceCents,
    openingDay: row.openingDay,
    archivedDay: row.archivedAt === null ? null : formatDay(row.archivedAt, timeZone),
    creditLimitCents: row.creditLimitCents,
  };
}

/** Janela de movimento de uma conta: do dia de abertura ao dia do saldo mostrado. */
interface BalanceWindow {
  readonly accountId: string;
  readonly fromDay: string;
  readonly toDay: string;
}

function balanceWindow(row: FinanceAccountRow, today: string, timeZone: string): BalanceWindow {
  return {
    accountId: row.id,
    fromDay: row.openingDay,
    toDay: effectiveDay(row, today, timeZone),
  };
}

/**
 * Saldo de hoje por conta em **uma linha por conta** (5.5): o detalhe e a lista precisam de
 * um número, não da série diária que o patrimônio e o fluxo de caixa percorrem. O `SUM(CASE
 * kind ...)` aplica a regra de sinais da 2.2 no próprio SQL — receita soma, despesa e
 * transferência de saída subtraem, ajuste soma o próprio sinal — e a janela de cada conta
 * (abertura até hoje, ou até o arquivamento) usa o índice `(user_id, account_id, day)`, um
 * ramo por conta. A transferência de entrada vem da segunda consulta, pelo índice do
 * `transfer_account_id`, como a origem vem da primeira.
 *
 * `status = 'cleared'` deixa o previsto de fora, e o dia posterior a hoje também: os dois
 * entram só na projeção (2.2 e 2.5). O saldo continua sem ser gravado (2.2).
 */
function signedTotalsByAccount(
  db: CupulaDatabase,
  userId: string,
  windows: readonly BalanceWindow[],
): Map<string, number> {
  const totals = new Map<string, number>();
  if (windows.length === 0) {
    return totals;
  }
  const ranges = (column: AnySQLiteColumn) =>
    windows.map((window) =>
      and(
        eq(column, window.accountId),
        gte(financeTransactions.day, window.fromDay),
        lte(financeTransactions.day, window.toDay),
      ),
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

  for (const row of outgoing) {
    totals.set(row.accountId, row.totalCents);
  }
  for (const row of incoming) {
    if (row.accountId === null) {
      continue;
    }
    const current = totals.get(row.accountId) ?? 0;
    totals.set(row.accountId, addCents(current, row.totalCents));
  }
  return totals;
}

/** Dia do saldo mostrado: hoje, ou o dia do arquivamento quando ele já passou. */
function effectiveDay(row: FinanceAccountRow, today: string, timeZone: string): string {
  const archived = row.archivedAt === null ? null : formatDay(row.archivedAt, timeZone);
  return archived !== null && archived < today ? archived : today;
}

function toAccount(
  row: FinanceAccountRow,
  totalCents: number,
  today: string,
  timeZone: string,
): FinanceAccount {
  const input = balanceInput(row, timeZone);
  const day = effectiveDay(row, today, timeZone);
  const balanceCents = accountBalanceFromTotal(input, totalCents, day);
  const card = row.kind === 'credit_card' ? cardDebtFromBalance(input, balanceCents) : null;
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    openingBalanceCents: row.openingBalanceCents,
    openingDay: row.openingDay,
    balanceCents,
    color: row.color,
    icon: row.icon,
    closingDay: row.closingDay,
    dueDay: row.dueDay,
    creditLimitCents: row.creditLimitCents,
    debtCents: card?.debtCents ?? null,
    availableCents: card?.availableCents ?? null,
    csvMapping: row.csvMapping ?? null,
    archivedAt: row.archivedAt,
    pageId: row.pageId,
    position: row.position,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Reordenação (desfazer da ordem inteira)
 * ---------------------------------------------------------------------------------------------- */

function readIds(snapshot: JsonObject): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem das contas inválido.');
  }
  return ids.filter((id) => typeof id === 'string');
}

function applyOrder(db: CupulaDatabase, userId: string, ids: readonly string[], now: number): void {
  const positions = new Map(liveAccountsInOrder(db, userId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) !== position) {
      db.update(financeAccounts)
        .set({ position, ...touch(now) })
        .where(and(scoped(financeAccounts, userId), eq(financeAccounts.id, id)))
        .run();
    }
  });
}

export const financeAccountOrderUndo: UndoHandler = {
  type: FINANCE_ACCOUNT_ORDER_TYPE,
  snapshot(db, userId) {
    return { ids: liveAccountsInOrder(db, userId).map((row) => row.id) };
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyOrder(db, userId, readIds(snapshot), now);
  },
};

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

export interface FinanceAccountsService {
  /** `GET /finance/accounts`: ordem da tela, com arquivadas quando pedidas (4.2). */
  list(ctx: Ctx, query?: FinanceAccountListQuery): FinanceAccountList;
  /** `GET /finance/accounts/:id`: a conta com saldo, dívida e disponível calculados. */
  get(ctx: Ctx, id: string): FinanceAccount;
  create(ctx: Ctx, input: FinanceAccountCreateInput): FinanceAccount;
  /** Edição com revisão otimista: `baseRevision` divergente responde 409. */
  update(ctx: Ctx, id: string, input: FinanceAccountUpdateInput): FinanceAccount;
  archive(ctx: Ctx, id: string): FinanceAccount;
  unarchive(ctx: Ctx, id: string): FinanceAccount;
  /** Exclusão lógica. Conta com lançamento é recusada; a mensagem sugere arquivar. */
  remove(ctx: Ctx, id: string): void;
  /** `PUT /finance/accounts/order`: a ordem final das contas vivas, numa transação só. */
  reorder(ctx: Ctx, input: FinanceAccountOrderInput): FinanceAccountList;
  /** `POST /finance/accounts/:id/adjust`: a diferença vira lançamento `adjustment` (2.2). */
  adjustBalance(ctx: Ctx, id: string, input: FinanceAccountAdjustInput): FinanceAccount;
}

export function createFinanceAccountsService(core: Core): FinanceAccountsService {
  const { db } = core;

  // O desfazer da ordem nasce com o serviço, como nas áreas da vida. O guarda evita o erro
  // de tipo repetido quando o mesmo serviço é montado mais de uma vez (teste e cofre).
  if (core.registry.findUndoHandler(FINANCE_ACCOUNT_ORDER_TYPE) === undefined) {
    core.registry.registerUndoHandler(financeAccountOrderUndo);
  }

  // O ajuste de saldo é um lançamento como outro qualquer: a regra de status, de sinal e de
  // atividade fica num lugar só (4.2 e 2.2).
  const transactions = createFinanceTransactionsService(core);

  function todayOf(ctx: Ctx): { today: string; timeZone: string } {
    const timeZone = userTimeZone(db, ctx.userId);
    return { today: formatDay(ctx.now(), timeZone), timeZone };
  }

  function detailOf(ctx: Ctx, row: FinanceAccountRow): FinanceAccount {
    const { today, timeZone } = todayOf(ctx);
    const totals = signedTotalsByAccount(db, ctx.userId, [balanceWindow(row, today, timeZone)]);
    return toAccount(row, totals.get(row.id) ?? 0, today, timeZone);
  }

  /** Contas com saldo numa leitura de agregados só: a lista e a reordenação inteira. */
  function accountsOf(ctx: Ctx, rows: readonly FinanceAccountRow[]): FinanceAccount[] {
    if (rows.length === 0) {
      return [];
    }
    const { today, timeZone } = todayOf(ctx);
    const totals = signedTotalsByAccount(
      db,
      ctx.userId,
      rows.map((row) => balanceWindow(row, today, timeZone)),
    );
    return rows.map((row) => toAccount(row, totals.get(row.id) ?? 0, today, timeZone));
  }

  function assertPage(ctx: Ctx, pageId: string | null): void {
    if (pageId === null) {
      return;
    }
    findLive(db, ctx.userId, pageId);
  }

  /**
   * Coerência do tipo com os campos do cartão no estado **final** da linha: o contrato só
   * confere o que veio no patch, e um `kind` que vira cartão sem fechamento deixaria a
   * fatura impossível de calcular.
   */
  function cardFields(state: {
    readonly kind: FinanceAccountCreateInput['kind'];
    readonly openingBalanceCents: number;
    readonly closingDay: number | null;
    readonly dueDay: number | null;
    readonly creditLimitCents: number | null;
  }): void {
    if (state.kind === 'credit_card') {
      if (state.closingDay === null || state.dueDay === null) {
        throw new ValidationError(CARD_DAY_MESSAGE);
      }
      if (state.openingBalanceCents > 0) {
        throw new ValidationError(CARD_POSITIVE_OPENING_MESSAGE);
      }
      return;
    }
    if (state.closingDay !== null || state.dueDay !== null || state.creditLimitCents !== null) {
      throw new ValidationError(NOT_CARD_MESSAGE);
    }
  }

  /** Lançamentos (origem **ou** destino) que impedem a exclusão da conta (4.2). */
  function countLiveTransactions(ctx: Ctx, accountId: string): number {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          or(
            eq(financeTransactions.accountId, accountId),
            eq(financeTransactions.transferAccountId, accountId),
          ),
        ),
      )
      .get();
    return row?.n ?? 0;
  }

  /**
   * Recorrências vivas que usam a conta como origem **ou** destino (SEG-5-06). A série não
   * pode ficar apontando para uma conta que sumiu: a próxima materialização falharia em
   * silêncio e o vencimento continuaria na agenda sem virar lançamento.
   */
  function countLiveRecurrences(ctx: Ctx, accountId: string): number {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(financeRecurrences)
      .where(
        and(
          scoped(financeRecurrences, ctx.userId),
          or(
            eq(financeRecurrences.accountId, accountId),
            eq(financeRecurrences.transferAccountId, accountId),
          ),
        ),
      )
      .get();
    return row?.n ?? 0;
  }

  return {
    list(ctx, query) {
      const includeArchived = query?.archived ?? false;
      const rows = liveAccountsInOrder(db, ctx.userId).filter(
        (row) => includeArchived || row.archivedAt === null,
      );
      return { items: accountsOf(ctx, rows) };
    },

    get(ctx, id) {
      return detailOf(ctx, findAccount(db, ctx.userId, id));
    },

    create(ctx, input) {
      const id = newId();
      parseDay(input.openingDay);
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'finance_account', entityId: id, summary: 'Conta criada' },
        () => {
          assertBelowLimit(
            db,
            financeAccounts,
            ctx.userId,
            LIMITS.financeAccounts,
            TOO_MANY_MESSAGE,
          );
          assertPage(ctx, input.pageId ?? null);
          const closingDay = input.closingDay ?? null;
          const dueDay = input.dueDay ?? null;
          const creditLimitCents = input.creditLimitCents ?? null;
          cardFields({
            kind: input.kind,
            openingBalanceCents: input.openingBalanceCents,
            closingDay,
            dueDay,
            creditLimitCents,
          });
          if (
            input.creditLimitCents !== null &&
            input.creditLimitCents !== undefined &&
            (input.creditLimitCents < 0 || input.creditLimitCents > MONEY_MAX_CENTS)
          ) {
            throw new ValidationError('Limite do cartão inválido.');
          }

          const last = db
            .select({ value: max(financeAccounts.position) })
            .from(financeAccounts)
            .where(scoped(financeAccounts, ctx.userId))
            .get();
          const now = ctx.now();
          db.insert(financeAccounts)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              name: input.name,
              kind: input.kind,
              openingBalanceCents: input.openingBalanceCents,
              openingDay: input.openingDay,
              color: input.color ?? DEFAULT_FINANCE_COLOR,
              icon: input.icon ?? null,
              closingDay,
              dueDay,
              creditLimitCents,
              csvMapping: csvMappingJson(input.csvMapping),
              pageId: input.pageId ?? null,
              position: input.position ?? (last?.value ?? -1) + 1,
              revision: 1,
            })
            .run();
          return detailOf(ctx, findAccount(db, ctx.userId, id));
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_account',
          entityId: id,
          summary: 'Conta alterada',
        },
        () => {
          const row = findAccount(db, ctx.userId, id);
          if (row.revision !== input.baseRevision) {
            throw new ConflictError(CONFLICT_MESSAGE, {
              currentRevision: row.revision,
              updatedAt: row.updatedAt,
            });
          }
          if (input.pageId !== undefined && input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }

          const kind = input.kind ?? row.kind;
          if (kind !== row.kind && countLiveTransactions(ctx, id) > 0) {
            throw new ConflictError(KIND_CHANGE_MESSAGE);
          }
          const openingBalanceCents = input.openingBalanceCents ?? row.openingBalanceCents;
          const openingDay = input.openingDay ?? row.openingDay;
          parseDay(openingDay);
          const closingDay = input.closingDay === undefined ? row.closingDay : input.closingDay;
          const dueDay = input.dueDay === undefined ? row.dueDay : input.dueDay;
          const creditLimitCents =
            input.creditLimitCents === undefined ? row.creditLimitCents : input.creditLimitCents;
          cardFields({ kind, openingBalanceCents, closingDay, dueDay, creditLimitCents });

          db.update(financeAccounts)
            .set({
              name: input.name ?? row.name,
              kind,
              openingBalanceCents,
              openingDay,
              color: input.color ?? row.color,
              icon: input.icon === undefined ? row.icon : input.icon,
              closingDay,
              dueDay,
              creditLimitCents,
              csvMapping:
                input.csvMapping === undefined ? row.csvMapping : csvMappingJson(input.csvMapping),
              pageId: input.pageId === undefined ? row.pageId : input.pageId,
              position: input.position ?? row.position,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(scoped(financeAccounts, ctx.userId), eq(financeAccounts.id, id)))
            .run();
          return detailOf(ctx, findAccount(db, ctx.userId, id));
        },
      );
    },

    archive(ctx, id) {
      const row = findAccount(db, ctx.userId, id);
      if (row.archivedAt !== null) {
        return detailOf(ctx, row);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_account',
          entityId: id,
          summary: 'Conta arquivada',
        },
        () => {
          const now = ctx.now();
          db.update(financeAccounts)
            .set({ archivedAt: now, revision: row.revision + 1, ...touch(now) })
            .where(and(scoped(financeAccounts, ctx.userId), eq(financeAccounts.id, id)))
            .run();
          return detailOf(ctx, findAccount(db, ctx.userId, id));
        },
      );
    },

    unarchive(ctx, id) {
      const row = findAccount(db, ctx.userId, id);
      if (row.archivedAt === null) {
        return detailOf(ctx, row);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'finance_account',
          entityId: id,
          summary: 'Conta desarquivada',
        },
        () => {
          db.update(financeAccounts)
            .set({ archivedAt: null, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(and(scoped(financeAccounts, ctx.userId), eq(financeAccounts.id, id)))
            .run();
          return detailOf(ctx, findAccount(db, ctx.userId, id));
        },
      );
    },

    remove(ctx, id) {
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'finance_account',
          entityId: id,
          summary: 'Conta excluída',
        },
        () => {
          findAccount(db, ctx.userId, id);
          if (countLiveRecurrences(ctx, id) > 0) {
            throw new ConflictError(USED_BY_RECURRENCE_MESSAGE);
          }
          if (countLiveTransactions(ctx, id) > 0) {
            throw new ConflictError(USED_MESSAGE);
          }
          db.update(financeAccounts)
            .set(softDelete(ctx.now()))
            .where(and(scoped(financeAccounts, ctx.userId), eq(financeAccounts.id, id)))
            .run();
        },
      );
    },

    reorder(ctx, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: FINANCE_ACCOUNT_ORDER_TYPE,
          entityId: ctx.userId,
          summary: 'Contas reordenadas',
          snapshot: () => financeAccountOrderUndo.snapshot(db, ctx.userId, ctx.userId),
        },
        () => {
          const live = liveAccountsInOrder(db, ctx.userId);
          const liveSet = new Set(live.map((row) => row.id));
          const given = new Set(input.ids);
          if (given.size !== input.ids.length) {
            throw new ValidationError('A lista tem contas repetidas.');
          }
          for (const id of input.ids) {
            if (!liveSet.has(id)) {
              throw new NotFoundError(MISSING_MESSAGE);
            }
          }
          const ordered = [
            ...input.ids,
            ...live.map((row) => row.id).filter((id) => !given.has(id)),
          ];
          applyOrder(db, ctx.userId, ordered, ctx.now());
          return { items: accountsOf(ctx, liveAccountsInOrder(db, ctx.userId)) };
        },
      );
    },

    adjustBalance(ctx, id, input) {
      const row = findAccount(db, ctx.userId, id);
      parseDay(input.day);
      if (row.archivedAt !== null) {
        throw new ConflictError('A conta está arquivada. Desarquive antes de ajustar o saldo.');
      }
      if (input.day < row.openingDay) {
        throw new ValidationError('O ajuste não pode ser anterior ao saldo inicial da conta.');
      }
      const { timeZone } = todayOf(ctx);
      // A diferença é calculada **no dia pedido**: o alvo vale para aquele dia, e os
      // movimentos posteriores continuam valendo (2.2).
      const totals = signedTotalsByAccount(db, ctx.userId, [
        { accountId: row.id, fromDay: row.openingDay, toDay: input.day },
      ]);
      const current = accountBalanceFromTotal(
        balanceInput(row, timeZone),
        totals.get(row.id) ?? 0,
        input.day,
      );
      const difference = input.targetBalanceCents - current;
      if (!Number.isSafeInteger(difference)) {
        throw new ValidationError('Diferença de saldo inválida.');
      }
      if (difference === 0) {
        // Nada a ajustar: não grava lançamento nem suja o histórico (2.2).
        return detailOf(ctx, row);
      }
      transactions.create(ctx, {
        kind: 'adjustment',
        day: input.day,
        amountCents: difference,
        accountId: id,
        description: 'Ajuste de saldo',
        status: 'cleared',
      });
      return detailOf(ctx, findAccount(db, ctx.userId, id));
    },
  };
}
