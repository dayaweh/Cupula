import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { FINANCE_OVERVIEW_BILLS, LIMITS } from '@cupula/contracts';
import type {
  FinanceAccount,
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
  FinanceStatus,
  FinanceTopExpensesQuery,
  FinanceTopExpensesReport,
  FinanceTransactionKind,
} from '@cupula/contracts';
import {
  financeAccounts,
  financeBudgets,
  financeRecurrences,
  financeTransactions,
  scoped,
} from '@cupula/db';
import type {
  CupulaDatabase,
  FinanceAccount as FinanceAccountRow,
  FinanceRecurrence as FinanceRecurrenceRow,
} from '@cupula/db';
import { addDays, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import {
  accountBalancesFromTotals,
  cardDebtFromBalance,
  netWorthFromTotals,
} from '../finance/balances.ts';
import type {
  AccountBalanceInput,
  AccountMovementTotal,
  MovementSide,
  MovementTotal,
} from '../finance/balances.ts';
import { budgetMonth, effectiveBudget } from '../finance/budgets.ts';
import type { BudgetRule } from '../finance/budgets.ts';
import { statementDates, statementFor, statementState } from '../finance/card.ts';
import type { CategoryNode, CategoryTotal } from '../finance/categories.ts';
import { addCents } from '../finance/money.ts';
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
import { financeExpenseCategories } from './finance-budgets.ts';
import { userTimeZone } from './settings.ts';

const DEFAULT_CASH_FLOW_DAYS = 90;
const OVERVIEW_BILL_HORIZON_DAYS = 30;
const OVERVIEW_CARD_MONTHS = 2;
const PROJECTION_HISTORY_MONTHS = 3;
const OCCURRENCE_MONTH_LOOKBACK = 2;

export interface FinanceReportsService {
  categories(ctx: Ctx, month: string): FinanceCategoriesReport;
  incomeExpense(ctx: Ctx, query: FinanceIncomeExpenseQuery): FinanceIncomeExpenseReport;
  netWorth(ctx: Ctx, query: FinanceNetWorthQuery): FinanceNetWorthReport;
  monthProjection(ctx: Ctx, query: FinanceMonthProjectionQuery): FinanceMonthProjection;
  topExpenses(ctx: Ctx, query: FinanceTopExpensesQuery): FinanceTopExpensesReport;
  cashFlow(ctx: Ctx, query: FinanceCashFlowQuery): FinanceCashFlowReport;
  overview(ctx: Ctx, query: FinanceOverviewQuery): FinanceOverview;
}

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

export function liveAccountIds(db: CupulaDatabase, userId: string): string[] {
  return db
    .select({ id: financeAccounts.id })
    .from(financeAccounts)
    .where(scoped(financeAccounts, userId))
    .limit(LIMITS.financeAccounts)
    .all()
    .map((row) => row.id);
}

function accountOf(
  row: FinanceAccountRow,
  input: AccountBalanceInput,
  balanceCents: number,
): FinanceAccount {
  const debt = row.kind === 'credit_card' ? cardDebtFromBalance(input, balanceCents) : null;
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
    debtCents: debt?.debtCents ?? null,
    availableCents: debt?.availableCents ?? null,
    csvMapping: row.csvMapping ?? null,
    archivedAt: row.archivedAt,
    pageId: row.pageId,
    position: row.position,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function openingDayOf() {
  return gte(financeTransactions.day, financeAccounts.openingDay);
}

type SignedKind = 'income' | 'expense' | 'adjustment' | 'transfer';

interface KindSums {
  readonly accountId: string;
  readonly incomeCents: number;
  readonly expenseCents: number;
  readonly adjustmentCents: number;
  readonly transferCents: number;
}

function accountMovementTotalsOf(sums: KindSums): AccountMovementTotal[] {
  const totals: AccountMovementTotal[] = [];
  const add = (kind: SignedKind, side: MovementSide, totalCents: number): void => {
    if (totalCents !== 0) {
      totals.push({ accountId: sums.accountId, kind, side, totalCents });
    }
  };
  add('income', 'single', sums.incomeCents);
  add('expense', 'single', sums.expenseCents);
  add('adjustment', 'single', sums.adjustmentCents);
  add('transfer', 'origin', sums.transferCents);
  return totals;
}

function scanMovementGroups(
  db: CupulaDatabase,
  userId: string,
  accounts: readonly AccountBalanceInput[],
  toDay: string,
  byMonth: boolean,
): (KindSums & { readonly month: string | null })[] {
  const openings = sql.join(
    accounts.map((account) => sql`when ${account.accountId} then ${account.openingDay}`),
    sql` `,
  );
  const ids = sql.join(
    accounts.map((account) => sql`${account.accountId}`),
    sql`, `,
  );
  const month = byMonth ? sql`substr(day, 1, 7)` : sql`null`;
  return db.all<KindSums & { month: string | null }>(sql`
    select account_id as "accountId",
      ${month} as month,
      coalesce(sum(case when kind = 'income' then amount_cents else 0 end), 0) as "incomeCents",
      coalesce(sum(case when kind = 'expense' then amount_cents else 0 end), 0) as "expenseCents",
      coalesce(sum(case when kind = 'adjustment' then amount_cents else 0 end), 0) as "adjustmentCents",
      coalesce(sum(case when kind = 'transfer' then amount_cents else 0 end), 0) as "transferCents"
    from finance_transactions not indexed
    where user_id = ${userId}
      and deleted_at is null
      and status = 'cleared'
      and day <= ${toDay}
      and account_id in (${ids})
      and day >= (case account_id ${openings} else '9999-12-31' end)
    group by account_id${byMonth ? sql`, substr(day, 1, 7)` : sql``}
  `);
}

function movementTotalsByAccount(
  db: CupulaDatabase,
  userId: string,
  accounts: readonly AccountBalanceInput[],
  toDay: string,
): AccountMovementTotal[] {
  if (accounts.length === 0) {
    return [];
  }
  const ids = accounts.map((account) => account.accountId);

  const incoming = db
    .select({
      accountId: financeTransactions.transferAccountId,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.transferAccountId))
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        eq(financeTransactions.kind, 'transfer'),
        lte(financeTransactions.day, toDay),
        inArray(financeTransactions.transferAccountId, ids),
        openingDayOf(),
      ),
    )
    .groupBy(financeTransactions.transferAccountId)
    .all();

  const totals: AccountMovementTotal[] = [];
  for (const group of scanMovementGroups(db, userId, accounts, toDay, false)) {
    totals.push(...accountMovementTotalsOf(group));
  }
  for (const row of incoming) {
    if (row.accountId === null || row.totalCents === 0) {
      continue;
    }
    totals.push({
      accountId: row.accountId,
      kind: 'transfer',
      side: 'destination',
      totalCents: row.totalCents,
    });
  }
  return totals;
}

function monthlyMovementTotals(
  db: CupulaDatabase,
  userId: string,
  accounts: readonly AccountBalanceInput[],
  toDay: string,
): MovementTotal[] {
  if (accounts.length === 0) {
    return [];
  }
  const ids = accounts.map((account) => account.accountId);
  const monthOfTransactionDay = sql<string>`substr(${financeTransactions.day}, 1, 7)`;

  const incoming = db
    .select({
      accountId: financeTransactions.transferAccountId,
      month: monthOfTransactionDay,
      totalCents: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
    })
    .from(financeTransactions)
    .innerJoin(financeAccounts, eq(financeAccounts.id, financeTransactions.transferAccountId))
    .where(
      and(
        scoped(financeTransactions, userId),
        eq(financeTransactions.status, 'cleared'),
        eq(financeTransactions.kind, 'transfer'),
        lte(financeTransactions.day, toDay),
        inArray(financeTransactions.transferAccountId, ids),
        openingDayOf(),
      ),
    )
    .groupBy(financeTransactions.transferAccountId, monthOfTransactionDay)
    .all();

  const movements: MovementTotal[] = [];
  for (const group of scanMovementGroups(db, userId, accounts, toDay, true)) {
    if (group.month === null) {
      continue;
    }
    const day = endOfMonth(group.month);
    for (const total of accountMovementTotalsOf(group)) {
      movements.push({ ...total, day });
    }
  }
  for (const row of incoming) {
    if (row.accountId === null || row.totalCents === 0) {
      continue;
    }
    movements.push({
      accountId: row.accountId,
      day: endOfMonth(row.month),
      kind: 'transfer',
      side: 'destination',
      totalCents: row.totalCents,
    });
  }
  return movements;
}

interface MonthKindStatusTotal {
  readonly month: string;
  readonly kind: FinanceTransactionKind;
  readonly status: FinanceStatus;
  readonly totalCents: number;
}

function monthKindTotals(
  db: CupulaDatabase,
  userId: string,
  accountIds: readonly string[],
  fromMonth: string,
  toMonth: string,
): MonthKindStatusTotal[] {
  const total = sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`;
  const monthOfTransactionDay = sql<string>`substr(${financeTransactions.day}, 1, 7)`;

  const cardRows = db
    .select({
      month: financeTransactions.statementMonth,
      kind: financeTransactions.kind,
      status: financeTransactions.status,
      totalCents: total,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        inArray(financeTransactions.kind, ['income', 'expense']),
        inArray(financeTransactions.accountId, [...accountIds]),
        gte(financeTransactions.statementMonth, fromMonth),
        lte(financeTransactions.statementMonth, toMonth),
      ),
    )
    .groupBy(
      financeTransactions.statementMonth,
      financeTransactions.kind,
      financeTransactions.status,
    )
    .all();

  const dayRows = db
    .select({
      month: monthOfTransactionDay,
      kind: financeTransactions.kind,
      status: financeTransactions.status,
      totalCents: total,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        inArray(financeTransactions.kind, ['income', 'expense']),
        isNull(financeTransactions.statementMonth),
        gte(financeTransactions.day, `${fromMonth}-01`),
        lte(financeTransactions.day, endOfMonth(toMonth)),
      ),
    )
    .groupBy(monthOfTransactionDay, financeTransactions.kind, financeTransactions.status)
    .all();

  const totals: MonthKindStatusTotal[] = [];
  for (const row of [...cardRows, ...dayRows]) {
    if (row.month === null) {
      continue;
    }
    totals.push({
      month: row.month,
      kind: row.kind,
      status: row.status,
      totalCents: row.totalCents,
    });
  }
  return totals;
}

function monthKindTotal(
  totals: readonly MonthKindStatusTotal[],
  month: string,
  kind: 'income' | 'expense',
  status?: FinanceStatus,
): number {
  let total = 0;
  for (const entry of totals) {
    if (entry.month !== month || entry.kind !== kind) {
      continue;
    }
    if (status !== undefined && entry.status !== status) {
      continue;
    }
    total = addCents(total, entry.totalCents);
  }
  return total;
}

interface MonthCategoryTotal {
  readonly kind: FinanceTransactionKind;
  readonly status: FinanceStatus;
  readonly categoryId: string | null;
  readonly totalCents: number;
}

function monthCategoryTotals(
  db: CupulaDatabase,
  userId: string,
  accountIds: readonly string[],
  month: string,
  toDay?: string,
): MonthCategoryTotal[] {
  const total = sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`;
  const monthOfTransactionDay = sql<string>`substr(${financeTransactions.day}, 1, 7)`;

  const cardRows = db
    .select({
      kind: financeTransactions.kind,
      status: financeTransactions.status,
      categoryId: financeTransactions.categoryId,
      totalCents: total,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        inArray(financeTransactions.kind, ['income', 'expense']),
        inArray(financeTransactions.accountId, [...accountIds]),
        eq(financeTransactions.statementMonth, month),
        toDay === undefined ? undefined : lte(financeTransactions.day, toDay),
      ),
    )
    .groupBy(financeTransactions.kind, financeTransactions.status, financeTransactions.categoryId)
    .all();

  const dayRows = db
    .select({
      kind: financeTransactions.kind,
      status: financeTransactions.status,
      categoryId: financeTransactions.categoryId,
      totalCents: total,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        inArray(financeTransactions.kind, ['income', 'expense']),
        isNull(financeTransactions.statementMonth),
        gte(financeTransactions.day, `${month}-01`),
        lte(financeTransactions.day, endOfMonth(month)),
        toDay === undefined ? undefined : lte(financeTransactions.day, toDay),
      ),
    )
    .groupBy(
      monthOfTransactionDay,
      financeTransactions.kind,
      financeTransactions.status,
      financeTransactions.categoryId,
    )
    .all();

  return [...cardRows, ...dayRows].map((row) => ({
    kind: row.kind,
    status: row.status,
    categoryId: row.categoryId,
    totalCents: row.totalCents,
  }));
}

function monthExpenseTotals(
  rows: readonly MonthCategoryTotal[],
  status?: FinanceStatus,
): CategoryTotal[] {
  const byCategory = new Map<string, number>();
  for (const row of rows) {
    if (row.kind !== 'expense' || row.categoryId === null) {
      continue;
    }
    if (status !== undefined && row.status !== status) {
      continue;
    }
    byCategory.set(row.categoryId, addCents(byCategory.get(row.categoryId) ?? 0, row.totalCents));
  }
  return [...byCategory].map(([categoryId, totalCents]) => ({ categoryId, totalCents }));
}

export interface MonthTotals {
  readonly incomeCents: number;
  readonly expenseCents: number;
}

function clearedMonthTotals(rows: readonly MonthCategoryTotal[]): MonthTotals {
  let incomeCents = 0;
  let expenseCents = 0;
  for (const row of rows) {
    if (row.status !== 'cleared') {
      continue;
    }
    if (row.kind === 'income') {
      incomeCents = addCents(incomeCents, row.totalCents);
    } else {
      expenseCents = addCents(expenseCents, row.totalCents);
    }
  }
  return { incomeCents, expenseCents };
}

export function monthTotalsOf(
  db: CupulaDatabase,
  userId: string,
  accountIds: readonly string[],
  month: string,
  toDay?: string,
): MonthTotals {
  return clearedMonthTotals(monthCategoryTotals(db, userId, accountIds, month, toDay));
}

function liveBudgetRules(db: CupulaDatabase, userId: string): BudgetRule[] {
  return db
    .select()
    .from(financeBudgets)
    .where(scoped(financeBudgets, userId))
    .all()
    .map((row) => ({
      categoryId: row.categoryId,
      month: row.month,
      startMonth: row.startMonth,
      amountCents: row.amountCents,
    }));
}

function budgetItemsOf(
  month: string,
  categories: readonly CategoryNode[],
  rules: readonly BudgetRule[],
  totals: readonly CategoryTotal[],
): FinanceOverview['budgets'] {
  const view = budgetMonth({ month, categories, rules, totals });
  const defaults = rules.filter((rule) => rule.month === null);
  const adjustments = rules.filter((rule) => rule.month === month);
  return view.items.map((item) => ({
    ...item,
    defaultCents: effectiveBudget(defaults, item.categoryId, month),
    monthCents: effectiveBudget(adjustments, item.categoryId, month),
  }));
}

interface PendingOccurrence {
  readonly day: string;
  readonly recurrence: FinanceRecurrenceRow;
}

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

  const materializedRows = db.all<{
    recurrenceId: string | null;
    occurrenceDay: string | null;
  }>(sql`
    select recurrence_id as "recurrenceId", occurrence_day as "occurrenceDay"
    from finance_transactions indexed by finance_transactions_recurrence_uq
    where user_id = ${ctx.userId}
      and deleted_at is null
      and recurrence_id in (${sql.join(
        rows.map((row) => sql`${row.id}`),
        sql`, `,
      )})
      and occurrence_day >= ${from}
      and occurrence_day <= ${to}
  `);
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

export interface ScheduledBillsQuery {
  readonly from: string;
  readonly to: string;
  readonly limit: number;
  readonly kind?: 'income' | 'expense';
}

function compareBills(left: FinanceOverviewBill, right: FinanceOverviewBill): number {
  if (left.day !== right.day) {
    return left.day < right.day ? -1 : 1;
  }
  const byDescription = left.description.localeCompare(right.description, 'pt-BR');
  return byDescription !== 0 ? byDescription : left.accountId < right.accountId ? -1 : 1;
}

export function scheduledBills(
  db: CupulaDatabase,
  ctx: Ctx,
  timeZone: string,
  query: ScheduledBillsQuery,
): FinanceOverviewBill[] {
  const kindCondition =
    query.kind === undefined
      ? inArray(financeTransactions.kind, ['income', 'expense'])
      : eq(financeTransactions.kind, query.kind);
  const rowsQuery = db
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
        kindCondition,
        gte(financeTransactions.day, query.from),
        lte(financeTransactions.day, query.to),
      ),
    )
    .orderBy(
      asc(financeTransactions.day),
      asc(financeTransactions.createdAt),
      asc(financeTransactions.id),
    );
  const rows = query.kind === undefined ? rowsQuery.limit(query.limit).all() : rowsQuery.all();
  const bills: FinanceOverviewBill[] = rows.map((row) => ({
    day: row.day,
    description: row.description,
    amountCents: row.amountCents,
    accountId: row.accountId,
    kind: row.kind === 'income' ? 'income' : 'expense',
  }));
  for (const entry of pendingOccurrences(db, ctx, timeZone, query.from, query.to)) {
    const kind = entry.recurrence.kind;
    if (kind !== 'income' && kind !== 'expense') {
      continue;
    }
    if (query.kind !== undefined && kind !== query.kind) {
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
  bills.sort(compareBills);
  return bills.slice(0, query.limit);
}

function occurrenceMonth(
  entry: PendingOccurrence,
  cardsById: ReadonlyMap<string, FinanceAccountRow>,
): string {
  const card = cardsById.get(entry.recurrence.accountId);
  if (card === undefined || card.closingDay === null || card.dueDay === null) {
    return monthOfDay(entry.day);
  }
  return statementFor(entry.day, card.closingDay, card.dueDay);
}

interface StatementTotals {
  readonly totalByMonth: Map<string, number>;
  readonly paidByMonth: Map<string, number>;
}

function statementTotals(
  db: CupulaDatabase,
  userId: string,
  cardIds: readonly string[],
  fromMonth: string,
  toMonth: string,
): Map<string, StatementTotals> {
  const byCard = new Map<string, { total: Map<string, number>; paid: Map<string, number> }>();
  if (cardIds.length === 0) {
    return new Map();
  }
  const ids = [...cardIds];
  for (const id of ids) {
    byCard.set(id, { total: new Map(), paid: new Map() });
  }
  const total = sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`;

  const purchases = db
    .select({
      accountId: financeTransactions.accountId,
      month: financeTransactions.statementMonth,
      totalCents: total,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        inArray(financeTransactions.accountId, ids),
        eq(financeTransactions.kind, 'expense'),
        gte(financeTransactions.statementMonth, fromMonth),
        lte(financeTransactions.statementMonth, toMonth),
      ),
    )
    .groupBy(financeTransactions.accountId, financeTransactions.statementMonth)
    .all();

  const payments = db
    .select({
      accountId: financeTransactions.transferAccountId,
      month: financeTransactions.statementMonth,
      totalCents: total,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        inArray(financeTransactions.transferAccountId, ids),
        eq(financeTransactions.kind, 'transfer'),
        eq(financeTransactions.status, 'cleared'),
        gte(financeTransactions.statementMonth, fromMonth),
        lte(financeTransactions.statementMonth, toMonth),
      ),
    )
    .groupBy(financeTransactions.transferAccountId, financeTransactions.statementMonth)
    .all();

  for (const row of purchases) {
    if (row.month === null) {
      continue;
    }
    byCard.get(row.accountId)?.total.set(row.month, row.totalCents);
  }
  for (const row of payments) {
    if (row.accountId === null || row.month === null) {
      continue;
    }
    byCard.get(row.accountId)?.paid.set(row.month, row.totalCents);
  }

  const totals = new Map<string, StatementTotals>();
  for (const [id, entry] of byCard) {
    totals.set(id, { totalByMonth: entry.total, paidByMonth: entry.paid });
  }
  return totals;
}

function statementCardsOf(cards: readonly FinanceAccountRow[]): FinanceAccountRow[] {
  return cards.filter(
    (card) => card.kind === 'credit_card' && card.closingDay !== null && card.dueDay !== null,
  );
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
  const statementCards = statementCardsOf(cards);
  if (statementCards.length === 0) {
    return dues;
  }
  const totals = statementTotals(
    db,
    userId,
    statementCards.map((card) => card.id),
    firstMonth,
    lastMonth,
  );
  for (const card of statementCards) {
    if (card.closingDay === null || card.dueDay === null) {
      continue;
    }
    const cardTotals = totals.get(card.id);
    if (cardTotals === undefined) {
      continue;
    }
    for (let index = monthIndex(firstMonth); index <= monthIndex(lastMonth); index += 1) {
      const month = monthFromIndex(index);
      const dates = statementDates(month, card.closingDay, card.dueDay);
      if (dates.dueDate < from || dates.dueDate > to) {
        continue;
      }
      const totalCents = cardTotals.totalByMonth.get(month) ?? 0;
      const paidCents = cardTotals.paidByMonth.get(month) ?? 0;
      const outstandingCents = totalCents - paidCents;
      if (outstandingCents > 0) {
        dues.push({ day: dates.dueDate, amountCents: outstandingCents });
      }
    }
  }
  return dues;
}

export function createFinanceReportsService(core: Core): FinanceReportsService {
  const { db } = core;

  function clockOf(ctx: Ctx): { today: string; timeZone: string } {
    const timeZone = userTimeZone(db, ctx.userId);
    return { today: formatDay(ctx.now(), timeZone), timeZone };
  }

  function accountsOf(
    ctx: Ctx,
    timeZone: string,
  ): { rows: FinanceAccountRow[]; inputs: AccountBalanceInput[] } {
    const rows = liveAccountRows(db, ctx.userId);
    return { rows, inputs: rows.map((row) => accountInputOf(row, timeZone)) };
  }

  return {
    categories(ctx, month) {
      monthIndex(month);
      const categories = financeExpenseCategories(db, ctx.userId);
      const known = new Set(categories.map((category) => category.categoryId));
      const totals = monthExpenseTotals(
        monthCategoryTotals(db, ctx.userId, liveAccountIds(db, ctx.userId), month),
        'cleared',
      ).filter((total) => known.has(total.categoryId));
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
      const totals: MonthKindTotal[] = monthKindTotals(
        db,
        ctx.userId,
        liveAccountIds(db, ctx.userId),
        first,
        last,
      )
        .filter((total) => total.status === 'cleared')
        .map((total) => ({
          month: total.month,
          kind: total.kind,
          totalCents: total.totalCents,
        }));
      const report = incomeExpenseByMonth({ months, totals });
      return { items: report.items.map((item) => ({ ...item })) };
    },

    netWorth(ctx, query) {
      const { timeZone } = clockOf(ctx);
      const { inputs } = accountsOf(ctx, timeZone);
      const movements = monthlyMovementTotals(db, ctx.userId, inputs, endOfMonth(query.to));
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
      const current = monthIndex(month);
      const { rows } = accountsOf(ctx, timeZone);
      const cardsById = new Map(rows.map((row) => [row.id, row]));

      const firstHistory = Math.max(current - PROJECTION_HISTORY_MONTHS, monthIndex('1000-01'));
      const totals = monthKindTotals(
        db,
        ctx.userId,
        rows.map((row) => row.id),
        monthFromIndex(firstHistory),
        month,
      );

      const occurrenceStart = monthFromIndex(Math.max(current - OCCURRENCE_MONTH_LOOKBACK, 0));
      let occurrenceIncome = 0;
      let occurrenceExpense = 0;
      for (const entry of pendingOccurrences(
        db,
        ctx,
        timeZone,
        `${occurrenceStart}-01`,
        endOfMonth(month),
      )) {
        if (occurrenceMonth(entry, cardsById) !== month) {
          continue;
        }
        if (entry.recurrence.kind === 'income') {
          occurrenceIncome = addCents(occurrenceIncome, entry.recurrence.amountCents);
        } else if (entry.recurrence.kind === 'expense') {
          occurrenceExpense = addCents(occurrenceExpense, entry.recurrence.amountCents);
        }
      }

      const history: { month: string; totalCents: number }[] = [];
      for (let index = firstHistory; index < current; index += 1) {
        const historyMonth = monthFromIndex(index);
        history.push({
          month: historyMonth,
          totalCents: monthKindTotal(totals, historyMonth, 'expense', 'cleared'),
        });
      }

      return buildMonthProjection({
        month,
        today,
        incomeCents: monthKindTotal(totals, month, 'income', 'cleared'),
        expenseCents: monthKindTotal(totals, month, 'expense', 'cleared'),
        plannedIncomeCents: addCents(
          monthKindTotal(totals, month, 'income', 'planned'),
          occurrenceIncome,
        ),
        plannedExpenseCents: addCents(
          monthKindTotal(totals, month, 'expense', 'planned'),
          occurrenceExpense,
        ),
        variableExpenseByMonth: history,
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
      const { rows, inputs } = accountsOf(ctx, timeZone);
      const accountTotals = movementTotalsByAccount(db, ctx.userId, inputs, addDays(from, -1));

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
        accountTotals,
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
      const { rows, inputs } = accountsOf(ctx, timeZone);

      const accountTotals = movementTotalsByAccount(db, ctx.userId, inputs, today);
      const netWorthCents = netWorthFromTotals(inputs, accountTotals, today);
      const balances = accountBalancesFromTotals(inputs, accountTotals, today);
      const accounts: FinanceAccount[] = [];
      for (const [index, row] of rows.entries()) {
        if (row.archivedAt !== null) {
          continue;
        }
        const input = inputs[index];
        const balance = balances[index];
        if (input === undefined || balance === undefined) {
          continue;
        }
        accounts.push(accountOf(row, input, balance.balanceCents));
      }

      const monthRows = monthCategoryTotals(
        db,
        ctx.userId,
        rows.map((row) => row.id),
        month,
      );
      const categories = financeExpenseCategories(db, ctx.userId);
      const known = new Set(categories.map((category) => category.categoryId));
      const rules = liveBudgetRules(db, ctx.userId).filter((rule) => known.has(rule.categoryId));
      const spentTotals = monthExpenseTotals(monthRows).filter((total) =>
        known.has(total.categoryId),
      );
      const { incomeCents, expenseCents } = clearedMonthTotals(monthRows);

      const plannedBills = scheduledBills(db, ctx, timeZone, {
        from: today,
        to: addDays(today, OVERVIEW_BILL_HORIZON_DAYS),
        limit: FINANCE_OVERVIEW_BILLS,
      });

      const currentMonth = monthOfDay(today);
      const lastMonth = monthFromIndex(monthIndex(currentMonth) + OVERVIEW_CARD_MONTHS - 1);
      const statementCards = statementCardsOf(rows).filter((card) => card.archivedAt === null);
      const statementTotalsByCard = statementTotals(
        db,
        ctx.userId,
        statementCards.map((card) => card.id),
        currentMonth,
        lastMonth,
      );
      const statements: FinanceOverviewStatement[] = [];
      for (const card of statementCards) {
        const totals = statementTotalsByCard.get(card.id);
        if (totals === undefined) {
          continue;
        }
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
        accounts,
        incomeCents,
        expenseCents,
        budgets: budgetItemsOf(month, categories, rules, spentTotals),
        upcomingBills: plannedBills,
        statements: statements.slice(0, LIMITS.financeStatements),
      };
    },
  };
}
