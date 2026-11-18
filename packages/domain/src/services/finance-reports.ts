import { and, asc, desc, eq, gte, inArray, isNotNull, lte, sql } from 'drizzle-orm';
import { FINANCE_OVERVIEW_BILLS, LIMITS } from '@cupula/contracts';
import type {
  FinanceCashFlowQuery,
  FinanceCashFlowReport,
  FinanceCategoriesReport,
  FinanceIncomeExpenseQuery,
  FinanceIncomeExpenseReport,
  FinanceMonthProjection,
  FinanceMonthProjectionQuery,
  FinanceNetWorthQuery,
  FinanceNetWorthReport,
  FinanceOverview,
  FinanceOverviewBill,
  FinanceOverviewQuery,
  FinanceOverviewStatement,
  FinanceTopExpensesQuery,
  FinanceTopExpensesReport,
} from '@cupula/contracts';
import { financeAccounts, financeRecurrences, financeTransactions, scoped } from '@cupula/db';
import type {
  CupulaDatabase,
  FinanceAccount as FinanceAccountRow,
  FinanceRecurrence as FinanceRecurrenceRow,
} from '@cupula/db';
import { addDays, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { netWorth as netWorthAt } from '../finance/balances.ts';
import type { AccountBalanceInput, MovementSide, MovementTotal } from '../finance/balances.ts';
import { statementDates, statementState } from '../finance/card.ts';
import { addCents, sumCents } from '../finance/money.ts';
import { endOfMonth, monthFromIndex, monthIndex, monthOfDay } from '../finance/months.ts';
import { occurrences } from '../finance/recurrences.ts';
import type { FinanceRecurrenceSeries } from '../finance/recurrences.ts';
import {
  cashFlow as buildCashFlow,
  incomeExpenseByMonth,
  monthProjection as buildMonthProjection,
  netWorthReport,
  spendingByCategory,
  topExpenses as buildTopExpenses,
} from '../finance/reports.ts';
import type { CashFlowItem, ExpenseEntry, MonthKindTotal } from '../finance/reports.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import {
  createFinanceBudgetsService,
  financeExpenseCategories,
  financeExpenseTotals,
} from './finance-budgets.ts';
import { userTimeZone } from './settings.ts';

/**
 * `FinanceReportsService` (contrato da fase 5, seções 2.8, 4.5, 6.4 e 7.1).
 *
 * Um método por painel e `overview()` para a visão geral numa chamada. **Toda** a agregação
 * acontece no SQL (`SUM ... GROUP BY` nos índices da 3.1): o serviço nunca carrega os
 * lançamentos em memória para somar, e a regra de cada painel fica no módulo puro
 * `finance/reports.ts` — servidor e telas recebem o resultado pronto (2.8).
 *
 * Regras que valem para o arquivo inteiro:
 *
 * - o mês de um gasto é o da **fatura** quando houver (`statement_month`, 2.4) e o do `day`
 *   nas demais contas; é a mesma régua do orçamento (2.6), para a barra de orçamento e o
 *   painel de gastos não discordarem;
 * - receita, despesa e projeção usam só lançamentos **efetivados** (2.8); previsão entra
 *   como previsão, nunca somada ao efetivado;
 * - transferência e ajuste não são receita nem despesa: o módulo puro os descarta;
 * - janelas: patrimônio até 60 meses (`LIMITS.financeReportMonths`), fluxo de caixa até 365
 *   dias (`LIMITS.financeCashFlowDays`), maiores gastos até 10, faturas até 24;
 * - as ocorrências de recorrência são expandidas pelo módulo puro `finance/recurrences.ts`
 *   lendo `finance_recurrences` direto — o serviço de recorrências é da B3 e pode chegar
 *   depois; a ocorrência que já virou lançamento (materializada) não é contada duas vezes;
 * - nenhum valor, descrição, nome de conta ou categoria vai para log (6.3).
 */

/** Janela padrão do fluxo de caixa futuro (2.8). */
const DEFAULT_CASH_FLOW_DAYS = 90;
/** Horizonte dos "próximos vencimentos" da visão geral (7.1). */
const OVERVIEW_BILL_HORIZON_DAYS = 30;
/** Faturas mostradas por cartão na visão geral: a atual e a seguinte. */
const OVERVIEW_CARD_MONTHS = 2;

export interface FinanceReportsService {
  /** `GET /finance/reports/categories?month=`: gastos por categoria no mês (2.8). */
  categories(ctx: Ctx, month: string): FinanceCategoriesReport;
  /** `GET /finance/reports/income-expense?months=`: receita × despesa dos últimos meses. */
  incomeExpense(ctx: Ctx, query: FinanceIncomeExpenseQuery): FinanceIncomeExpenseReport;
  /** `GET /finance/reports/net-worth?from=&to=`: patrimônio no fim de cada mês (2.8). */
  netWorth(ctx: Ctx, query: FinanceNetWorthQuery): FinanceNetWorthReport;
  /** `GET /finance/reports/month-projection?month=`: projeção do mês (2.8, pergunta 8). */
  monthProjection(ctx: Ctx, query: FinanceMonthProjectionQuery): FinanceMonthProjection;
  /** `GET /finance/reports/top-expenses?from=&to=&limit=`: as maiores despesas (2.8). */
  topExpenses(ctx: Ctx, query: FinanceTopExpensesQuery): FinanceTopExpensesReport;
  /** `GET /finance/reports/cash-flow?from=&to=`: saldo dia a dia dos próximos dias (2.8). */
  cashFlow(ctx: Ctx, query: FinanceCashFlowQuery): FinanceCashFlowReport;
  /** `GET /finance/overview?month=`: a visão geral da tela em uma chamada (7.1). */
  overview(ctx: Ctx, query: FinanceOverviewQuery): FinanceOverview;
}

/* ------------------------------------------------------------------------------------------------
 * Leitura de contas e agregados (2.2, 2.4, 2.8 e 6.4)
 * ---------------------------------------------------------------------------------------------- */

function liveAccountRows(db: CupulaDatabase, userId: string): FinanceAccountRow[] {
  return db
    .select()
    .from(financeAccounts)
    .where(scoped(financeAccounts, userId))
    .orderBy(asc(financeAccounts.position), asc(financeAccounts.createdAt), asc(financeAccounts.id))
    .limit(LIMITS.financeAccounts)
    .all();
}

function accountInputOf(row: FinanceAccountRow, timeZone: string): AccountBalanceInput {
  return {
    accountId: row.id,
    kind: row.kind,
    openingBalanceCents: row.openingBalanceCents,
    openingDay: row.openingDay,
    archivedDay: row.archivedAt === null ? null : formatDay(row.archivedAt, timeZone),
    creditLimitCents: row.creditLimitCents,
  };
}

/**
 * Totais de lançamentos **efetivados** até um dia, agrupados no índice
 * `(user_id, account_id, day)`: uma linha por conta, dia e tipo, nunca uma linha por
 * lançamento (6.4). A transferência aparece dos dois lados — origem e destino —, como o
 * módulo de saldo espera (`finance/balances.ts`).
 */
function movementTotals(
  db: CupulaDatabase,
  userId: string,
  accountIds: readonly string[],
  toDay: string,
): MovementTotal[] {
  if (accountIds.length === 0) {
    return [];
  }
  const ids = [...accountIds];
  const total = sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`;

  const single = db
    .select({
      accountId: financeTransactions.accountId,
      day: financeTransactions.day,
      kind: financeTransactions.kind,
      totalCents: total,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        lte(financeTransactions.day, toDay),
        inArray(financeTransactions.accountId, ids),
      ),
    )
    .groupBy(financeTransactions.accountId, financeTransactions.day, financeTransactions.kind)
    .all();

  const incoming = db
    .select({
      accountId: financeTransactions.transferAccountId,
      day: financeTransactions.day,
      totalCents: total,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        eq(financeTransactions.kind, 'transfer'),
        lte(financeTransactions.day, toDay),
        inArray(financeTransactions.transferAccountId, ids),
      ),
    )
    .groupBy(financeTransactions.transferAccountId, financeTransactions.day)
    .all();

  const movements: MovementTotal[] = [];
  for (const row of single) {
    const side: MovementSide = row.kind === 'transfer' ? 'origin' : 'single';
    movements.push({
      accountId: row.accountId,
      day: row.day,
      kind: row.kind,
      side,
      totalCents: row.totalCents,
    });
  }
  for (const row of incoming) {
    if (row.accountId === null) {
      continue;
    }
    movements.push({
      accountId: row.accountId,
      day: row.day,
      kind: 'transfer',
      side: 'destination',
      totalCents: row.totalCents,
    });
  }
  return movements;
}

/**
 * Mês efetivo de um lançamento no painel: o da fatura quando a coluna existe (`AAAA-MM`) e o
 * do dia nas demais contas (2.4 e 2.6).
 */
function effectiveMonthExpression() {
  return sql<string>`coalesce(${financeTransactions.statementMonth}, substr(${financeTransactions.day}, 1, 7))`;
}

/** Receita e despesa **efetivadas** por mês, já com o mês da fatura (2.8). */
function monthKindTotals(
  db: CupulaDatabase,
  userId: string,
  fromMonth: string,
  toMonth: string,
): MonthKindTotal[] {
  const expression = effectiveMonthExpression();
  return db
    .select({
      month: expression,
      kind: financeTransactions.kind,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        inArray(financeTransactions.kind, ['income', 'expense']),
        sql`${expression} >= ${fromMonth} and ${expression} <= ${toMonth}`,
      ),
    )
    .groupBy(expression, financeTransactions.kind)
    .all()
    .map((row) => ({ month: row.month, kind: row.kind, totalCents: row.totalCents }));
}

/** Receita e despesa **previstas** do mês, pela mesma régua de mês (2.8). */
function plannedKindTotals(
  db: CupulaDatabase,
  userId: string,
  month: string,
): { readonly incomeCents: number; readonly expenseCents: number } {
  const expression = effectiveMonthExpression();
  const rows = db
    .select({
      kind: financeTransactions.kind,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'planned'),
        inArray(financeTransactions.kind, ['income', 'expense']),
        sql`${expression} = ${month}`,
      ),
    )
    .groupBy(financeTransactions.kind)
    .all();
  let incomeCents = 0;
  let expenseCents = 0;
  for (const row of rows) {
    if (row.kind === 'income') {
      incomeCents = addCents(incomeCents, row.totalCents);
    } else {
      expenseCents = addCents(expenseCents, row.totalCents);
    }
  }
  return { incomeCents, expenseCents };
}

function kindTotal(totals: readonly MonthKindTotal[], kind: 'income' | 'expense'): number {
  return sumCents(totals.filter((total) => total.kind === kind).map((total) => total.totalCents));
}

/* ------------------------------------------------------------------------------------------------
 * Recorrências (2.5 e 2.8) — leitura direta, sem depender do serviço da B3
 * ---------------------------------------------------------------------------------------------- */

interface PendingOccurrence {
  readonly day: string;
  readonly recurrence: FinanceRecurrenceRow;
}

/**
 * Ocorrências **virtuais** no intervalo, ou seja, as que ainda não viraram lançamento (2.5).
 * A expansão é do módulo puro `finance/recurrences.ts`; a materializada (mesmo
 * `recurrence_id` e `occurrence_day`) sai da lista, porque já está nos agregados do banco —
 * contá-la de novo inflaria a projeção e o fluxo de caixa.
 */
function pendingOccurrences(
  db: CupulaDatabase,
  ctx: Ctx,
  timeZone: string,
  from: string,
  to: string,
): PendingOccurrence[] {
  parseDay(from);
  parseDay(to);
  if (to < from) {
    throw new ValidationError('O fim da janela precisa ser o mesmo dia do início ou depois.');
  }
  const rows = db
    .select()
    .from(financeRecurrences)
    .where(scoped(financeRecurrences, ctx.userId))
    .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
    .limit(LIMITS.financeRecurrences)
    .all();
  if (rows.length === 0) {
    return [];
  }

  const materializedRows = db
    .select({
      recurrenceId: financeTransactions.recurrenceId,
      occurrenceDay: financeTransactions.occurrenceDay,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, ctx.userId),
        isNotNull(financeTransactions.recurrenceId),
        gte(financeTransactions.occurrenceDay, from),
        lte(financeTransactions.occurrenceDay, to),
      ),
    )
    .all();
  const materialized = new Set<string>();
  for (const row of materializedRows) {
    if (row.recurrenceId !== null && row.occurrenceDay !== null) {
      materialized.add(`${row.recurrenceId}|${row.occurrenceDay}`);
    }
  }

  const pending: PendingOccurrence[] = [];
  for (const row of rows) {
    const series: FinanceRecurrenceSeries = {
      rrule: row.rrule,
      startDay: row.startDay,
      endDay: row.endDay,
      exceptions: row.exceptions ?? [],
      pausedFrom: row.pausedAt === null ? null : formatDay(row.pausedAt, timeZone),
      timeZone,
    };
    for (const day of occurrences(series, from, to)) {
      if (!materialized.has(`${row.id}|${day}`)) {
        pending.push({ day, recurrence: row });
      }
    }
  }
  pending.sort((left, right) => (left.day < right.day ? -1 : left.day > right.day ? 1 : 0));
  return pending;
}

/* ------------------------------------------------------------------------------------------------
 * Faturas (2.4) — totais por mês para o fluxo de caixa e a visão geral
 * ---------------------------------------------------------------------------------------------- */

interface StatementTotals {
  readonly totalByMonth: Map<string, number>;
  readonly paidByMonth: Map<string, number>;
}

function statementTotals(
  db: CupulaDatabase,
  userId: string,
  cardId: string,
  fromMonth: string,
  toMonth: string,
): StatementTotals {
  const purchases = db
    .select({
      month: financeTransactions.statementMonth,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.accountId, cardId),
        eq(financeTransactions.kind, 'expense'),
        gte(financeTransactions.statementMonth, fromMonth),
        lte(financeTransactions.statementMonth, toMonth),
      ),
    )
    .groupBy(financeTransactions.statementMonth)
    .all();

  const payments = db
    .select({
      month: financeTransactions.statementMonth,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.transferAccountId, cardId),
        eq(financeTransactions.kind, 'transfer'),
        eq(financeTransactions.status, 'cleared'),
        gte(financeTransactions.statementMonth, fromMonth),
        lte(financeTransactions.statementMonth, toMonth),
      ),
    )
    .groupBy(financeTransactions.statementMonth)
    .all();

  const totalByMonth = new Map<string, number>();
  for (const row of purchases) {
    if (row.month !== null) {
      totalByMonth.set(row.month, row.totalCents);
    }
  }
  const paidByMonth = new Map<string, number>();
  for (const row of payments) {
    if (row.month !== null) {
      paidByMonth.set(row.month, row.totalCents);
    }
  }
  return { totalByMonth, paidByMonth };
}

function statementSummaryOf(
  card: FinanceAccountRow,
  month: string,
  today: string,
  totals: StatementTotals,
): FinanceOverviewStatement {
  if (card.closingDay === null || card.dueDay === null) {
    throw new ValidationError('O cartão está sem dia de fechamento ou de vencimento.');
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
    state: statementState({ totalCents, paidCents, ...dates, today }),
    accountId: card.id,
    accountName: card.name,
  };
}

/** Vencimentos de fatura ainda em aberto dentro da janela do fluxo de caixa (2.8). */
function cardStatementDues(
  db: CupulaDatabase,
  userId: string,
  cards: readonly FinanceAccountRow[],
  from: string,
  to: string,
): { readonly day: string; readonly amountCents: number }[] {
  const dues: { day: string; amountCents: number }[] = [];
  const firstMonth = monthOfDay(from);
  const lastMonth = monthOfDay(to);
  for (const card of cards) {
    if (card.kind !== 'credit_card' || card.closingDay === null || card.dueDay === null) {
      continue;
    }
    const totals = statementTotals(db, userId, card.id, firstMonth, lastMonth);
    for (let index = monthIndex(firstMonth); index <= monthIndex(lastMonth); index += 1) {
      const month = monthFromIndex(index);
      const dates = statementDates(month, card.closingDay, card.dueDay);
      if (dates.dueDate < from || dates.dueDate > to) {
        continue;
      }
      const totalCents = totals.totalByMonth.get(month) ?? 0;
      const paidCents = totals.paidByMonth.get(month) ?? 0;
      const outstandingCents = totalCents - paidCents;
      if (outstandingCents > 0) {
        dues.push({ day: dates.dueDate, amountCents: outstandingCents });
      }
    }
  }
  return dues;
}

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

export function createFinanceReportsService(core: Core): FinanceReportsService {
  const { db } = core;
  // `overview()` compõe os painéis com os mesmos serviços que as rotas usam: saldo das
  // contas e orçamento do mês. As fábricas são idempotentes quanto ao registro do desfazer.
  const accountsService = createFinanceAccountsService(core);
  const budgetsService = createFinanceBudgetsService(core);

  function clockOf(ctx: Ctx): { today: string; timeZone: string } {
    const timeZone = userTimeZone(db, ctx.userId);
    return { today: formatDay(ctx.now(), timeZone), timeZone };
  }

  function accountsOf(ctx: Ctx): {
    rows: FinanceAccountRow[];
    inputs: AccountBalanceInput[];
    timeZone: string;
  } {
    const { timeZone } = clockOf(ctx);
    const rows = liveAccountRows(db, ctx.userId);
    return { rows, inputs: rows.map((row) => accountInputOf(row, timeZone)), timeZone };
  }

  /** Histórico completo de despesa **efetivada** dos meses anteriores completos (2.8). */
  function variableHistory(
    ctx: Ctx,
    month: string,
  ): { readonly month: string; readonly totalCents: number }[] {
    const current = monthIndex(month);
    const firstIndex = Math.max(current - 3, monthIndex('1000-01'));
    if (firstIndex >= current) {
      return [];
    }
    const months: string[] = [];
    for (let index = firstIndex; index < current; index += 1) {
      months.push(monthFromIndex(index));
    }
    const first = months[0];
    const last = months[months.length - 1];
    if (first === undefined || last === undefined) {
      return [];
    }
    const totals = monthKindTotals(db, ctx.userId, first, last);
    const byMonth = new Map<string, number>();
    for (const total of totals) {
      if (total.kind !== 'expense') {
        continue;
      }
      byMonth.set(total.month, addCents(byMonth.get(total.month) ?? 0, total.totalCents));
    }
    return months.map((entry) => ({ month: entry, totalCents: byMonth.get(entry) ?? 0 }));
  }

  return {
    categories(ctx, month) {
      monthIndex(month);
      const categories = financeExpenseCategories(db, ctx.userId);
      const known = new Set(categories.map((category) => category.categoryId));
      // Painel de gastos mostra só o que foi **efetivado** (2.8); previsão é a projeção.
      const totals = financeExpenseTotals(db, ctx.userId, month, 'cleared').filter((total) =>
        known.has(total.categoryId),
      );
      const report = spendingByCategory({ month, categories, totals });
      return {
        month: report.month,
        totalCents: report.totalCents,
        items: report.items.map((item) => ({
          categoryId: item.categoryId,
          categoryName: item.categoryName,
          totalCents: item.totalCents,
          percent: item.percent,
          children: item.children.map((child) => ({
            categoryId: child.categoryId,
            categoryName: child.categoryName,
            totalCents: child.totalCents,
          })),
        })),
      };
    },

    incomeExpense(ctx, query) {
      const { today } = clockOf(ctx);
      const current = monthIndex(monthOfDay(today));
      const firstIndex = Math.max(current - (query.months - 1), monthIndex('1000-01'));
      const months: string[] = [];
      for (let index = firstIndex; index <= current; index += 1) {
        months.push(monthFromIndex(index));
      }
      const first = months[0];
      const last = months[months.length - 1];
      if (first === undefined || last === undefined) {
        throw new ValidationError('O painel de receita e despesa precisa de ao menos um mês.');
      }
      const report = incomeExpenseByMonth({
        months,
        totals: monthKindTotals(db, ctx.userId, first, last),
      });
      return { items: report.items.map((item) => ({ ...item })) };
    },

    netWorth(ctx, query) {
      const { rows, inputs } = accountsOf(ctx);
      const movements = movementTotals(
        db,
        ctx.userId,
        rows.map((row) => row.id),
        endOfMonth(query.to),
      );
      const report = netWorthReport({
        accounts: inputs,
        movements,
        fromMonth: query.from,
        toMonth: query.to,
      });
      return { items: report.items.map((item) => ({ ...item })) };
    },

    monthProjection(ctx, query) {
      const { today, timeZone } = clockOf(ctx);
      const month = query.month ?? monthOfDay(today);
      monthIndex(month);
      const cleared = monthKindTotals(db, ctx.userId, month, month);
      const planned = plannedKindTotals(db, ctx.userId, month);
      let occurrenceIncome = 0;
      let occurrenceExpense = 0;
      for (const entry of pendingOccurrences(db, ctx, timeZone, `${month}-01`, endOfMonth(month))) {
        if (entry.recurrence.kind === 'income') {
          occurrenceIncome = addCents(occurrenceIncome, entry.recurrence.amountCents);
        } else if (entry.recurrence.kind === 'expense') {
          occurrenceExpense = addCents(occurrenceExpense, entry.recurrence.amountCents);
        }
      }
      return buildMonthProjection({
        month,
        today,
        incomeCents: kindTotal(cleared, 'income'),
        expenseCents: kindTotal(cleared, 'expense'),
        plannedIncomeCents: addCents(planned.incomeCents, occurrenceIncome),
        plannedExpenseCents: addCents(planned.expenseCents, occurrenceExpense),
        variableExpenseByMonth: variableHistory(ctx, month),
      });
    },

    topExpenses(ctx, query) {
      const rows = db
        .select({
          transactionId: financeTransactions.id,
          day: financeTransactions.day,
          description: financeTransactions.description,
          amountCents: financeTransactions.amountCents,
          categoryId: financeTransactions.categoryId,
          accountId: financeTransactions.accountId,
        })
        .from(financeTransactions)
        .where(
          and(
            scoped(financeTransactions, ctx.userId),
            eq(financeTransactions.kind, 'expense'),
            eq(financeTransactions.status, 'cleared'),
            gte(financeTransactions.day, query.from),
            lte(financeTransactions.day, query.to),
          ),
        )
        .orderBy(
          desc(financeTransactions.amountCents),
          desc(financeTransactions.day),
          asc(financeTransactions.id),
        )
        .limit(query.limit)
        .all();
      const expenses: ExpenseEntry[] = rows.map((row) => ({
        transactionId: row.transactionId,
        day: row.day,
        description: row.description,
        amountCents: row.amountCents,
        categoryId: row.categoryId,
        accountId: row.accountId,
      }));
      const report = buildTopExpenses({
        from: query.from,
        to: query.to,
        expenses,
        limit: query.limit,
      });
      return {
        from: report.from,
        to: report.to,
        items: report.items.map((item) => ({ ...item })),
      };
    },

    cashFlow(ctx, query) {
      const { today, timeZone } = clockOf(ctx);
      const from = query.from ?? today;
      const to = query.to ?? addDays(today, DEFAULT_CASH_FLOW_DAYS - 1);
      const { rows, inputs } = accountsOf(ctx);
      const movements = movementTotals(
        db,
        ctx.userId,
        rows.map((row) => row.id),
        to,
      );

      const plannedRows = db
        .select({
          day: financeTransactions.day,
          kind: financeTransactions.kind,
          amountCents: financeTransactions.amountCents,
          accountId: financeTransactions.accountId,
          transferAccountId: financeTransactions.transferAccountId,
        })
        .from(financeTransactions)
        .where(
          and(
            scoped(financeTransactions, ctx.userId),
            eq(financeTransactions.status, 'planned'),
            gte(financeTransactions.day, from),
            lte(financeTransactions.day, to),
          ),
        )
        .orderBy(asc(financeTransactions.day), asc(financeTransactions.id))
        .all();
      const items: CashFlowItem[] = plannedRows.map((row) => ({
        day: row.day,
        kind: row.kind,
        amountCents: row.amountCents,
        accountId: row.accountId,
        transferAccountId: row.transferAccountId,
      }));
      for (const entry of pendingOccurrences(db, ctx, timeZone, from, to)) {
        const recurrence = entry.recurrence;
        items.push({
          day: entry.day,
          kind: recurrence.kind,
          amountCents: recurrence.amountCents,
          accountId: recurrence.accountId,
          transferAccountId: recurrence.transferAccountId,
        });
      }

      const report = buildCashFlow({
        accounts: inputs,
        movements,
        from,
        to,
        items,
        statementDues: cardStatementDues(db, ctx.userId, rows, from, to),
      });
      return {
        from: report.from,
        to: report.to,
        initialBalanceCents: report.initialBalanceCents,
        items: report.items.map((item) => ({ ...item })),
      };
    },

    overview(ctx, query) {
      const { today, timeZone } = clockOf(ctx);
      const month = query.month ?? monthOfDay(today);
      monthIndex(month);
      const { rows, inputs } = accountsOf(ctx);
      const movements = movementTotals(
        db,
        ctx.userId,
        rows.map((row) => row.id),
        today,
      );
      const netWorthCents = netWorthAt(inputs, movements, today);
      const cleared = monthKindTotals(db, ctx.userId, month, month);

      // Próximos vencimentos: previstos do horizonte curto e ocorrências ainda virtuais (2.5).
      const until = addDays(today, OVERVIEW_BILL_HORIZON_DAYS);
      const plannedRows = db
        .select({
          day: financeTransactions.day,
          description: financeTransactions.description,
          amountCents: financeTransactions.amountCents,
          accountId: financeTransactions.accountId,
          kind: financeTransactions.kind,
        })
        .from(financeTransactions)
        .where(
          and(
            scoped(financeTransactions, ctx.userId),
            eq(financeTransactions.status, 'planned'),
            inArray(financeTransactions.kind, ['income', 'expense']),
            gte(financeTransactions.day, today),
            lte(financeTransactions.day, until),
          ),
        )
        .orderBy(
          asc(financeTransactions.day),
          asc(financeTransactions.createdAt),
          asc(financeTransactions.id),
        )
        .limit(FINANCE_OVERVIEW_BILLS)
        .all();
      const bills: FinanceOverviewBill[] = plannedRows.map((row) => ({
        day: row.day,
        description: row.description,
        amountCents: row.amountCents,
        accountId: row.accountId,
        kind: row.kind === 'income' ? 'income' : 'expense',
      }));
      for (const entry of pendingOccurrences(db, ctx, timeZone, today, until)) {
        const kind = entry.recurrence.kind;
        if (kind !== 'income' && kind !== 'expense') {
          continue;
        }
        bills.push({
          day: entry.day,
          description: entry.recurrence.description,
          amountCents: entry.recurrence.amountCents,
          accountId: entry.recurrence.accountId,
          kind,
        });
      }
      bills.sort((left, right) => {
        if (left.day !== right.day) {
          return left.day < right.day ? -1 : 1;
        }
        const byDescription = left.description.localeCompare(right.description, 'pt-BR');
        return byDescription !== 0 ? byDescription : left.accountId < right.accountId ? -1 : 1;
      });

      // Faturas: a atual de cada cartão ativo (mesmo zerada) e a seguinte quando tem compra.
      const currentMonth = monthOfDay(today);
      const statements: FinanceOverviewStatement[] = [];
      for (const card of rows) {
        if (card.kind !== 'credit_card' || card.archivedAt !== null) {
          continue;
        }
        if (card.closingDay === null || card.dueDay === null) {
          continue;
        }
        const lastMonth = monthFromIndex(monthIndex(currentMonth) + OVERVIEW_CARD_MONTHS - 1);
        const totals = statementTotals(db, ctx.userId, card.id, currentMonth, lastMonth);
        for (let index = 0; index < OVERVIEW_CARD_MONTHS; index += 1) {
          const cardMonth = monthFromIndex(monthIndex(currentMonth) + index);
          const totalCents = totals.totalByMonth.get(cardMonth) ?? 0;
          const paidCents = totals.paidByMonth.get(cardMonth) ?? 0;
          if (index > 0 && totalCents === 0 && paidCents === 0) {
            continue;
          }
          statements.push(statementSummaryOf(card, cardMonth, today, totals));
        }
      }

      return {
        today,
        month,
        netWorthCents,
        accounts: accountsService.list(ctx).items,
        incomeCents: kindTotal(cleared, 'income'),
        expenseCents: kindTotal(cleared, 'expense'),
        budgets: budgetsService.month(ctx, month).items,
        upcomingBills: bills.slice(0, FINANCE_OVERVIEW_BILLS),
        statements: statements.slice(0, LIMITS.financeStatements),
      };
    },
  };
}
