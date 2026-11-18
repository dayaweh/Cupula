/**
 * Módulos puros de Finanças (contrato da fase 5, seção 4.1).
 *
 * Tudo aqui calcula centavos inteiros, dias e meses a partir de dados já agregados: sem
 * banco, sem relógio e sem ambiente. `today`, fuso e `weekStartsOn` entram por parâmetro nos
 * serviços (B2–B4); a importação e a exportação CSV (B5) ficam em `finance/import/` e
 * `finance/export-csv.ts`, fora desta porta.
 */

export {
  addMonths,
  dayOfMonth,
  daysInMonth,
  endOfMonth,
  monthFromIndex,
  monthIndex,
  monthOfDay,
  monthsBetween,
} from './months.ts';

export {
  addCents,
  averageCents,
  divideCents,
  parseBrl,
  percentOf,
  splitInstallments,
  sumCents,
} from './money.ts';

export { installmentMonths, statementDates, statementFor, statementState } from './card.ts';
export type { StatementStateInput } from './card.ts';

export {
  accountBalance,
  accountBalances,
  cardDebt,
  netWorth,
  netWorthSeries,
  nonCardBalance,
  signedMovementCents,
} from './balances.ts';
export type {
  AccountBalance,
  AccountBalanceInput,
  CardDebt,
  MovementSide,
  MovementTotal,
  NetWorthPoint,
  NetWorthSeriesInput,
} from './balances.ts';

export { occurrences, nextOccurrence, recurrenceCost, reminderDays } from './recurrences.ts';
export type { FinanceRecurrenceSeries, RecurrenceCost, ReminderDay } from './recurrences.ts';

export { parentTotals, rollUpCategories } from './categories.ts';
export type { CategoryNode, CategoryTotal, RolledCategoryTotal } from './categories.ts';

export {
  budgetMonth,
  budgetProgress,
  crossedThreshold,
  effectiveBudget,
  thresholdReached,
} from './budgets.ts';
export type {
  BudgetMonth,
  BudgetMonthItem,
  BudgetProgress,
  BudgetRule,
  BudgetThreshold,
} from './budgets.ts';

export {
  cashFlow,
  incomeExpenseByMonth,
  monthProjection,
  netWorthReport,
  spendingByCategory,
  topExpenses,
} from './reports.ts';
export type {
  CashFlowItem,
  CashFlowPoint,
  CashFlowRecurrence,
  CashFlowReport,
  CategorySpending,
  CategorySpendingChild,
  CategorySpendingReport,
  ExpenseEntry,
  IncomeExpensePoint,
  IncomeExpenseReport,
  MonthKindTotal,
  MonthProjection,
  MonthProjectionInput,
  NetWorthReport,
  TopExpensesReport,
} from './reports.ts';
