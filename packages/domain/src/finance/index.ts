/**
 * Módulos puros de Finanças (contrato da fase 5, seção 4.1).
 *
 * Tudo aqui calcula centavos inteiros, dias e meses a partir de dados já agregados: sem
 * banco, sem relógio e sem ambiente. `today`, fuso e `weekStartsOn` entram por parâmetro nos
 * serviços (B2–B4); a importação (B5) fica em `finance/import/` e a exportação CSV em
 * `finance/export-csv.ts`, ambos puros e reexportados por esta porta. O saldo de hoje a partir
 * do agregado por conta (`finance/account-balance.ts`) e as variantes `*FromTotals` de
 * `finance/balances.ts` também saem daqui, no padrão do arquivo.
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
  accountBalancesFromTotals,
  cardDebt,
  cardDebtFromBalance,
  netWorth,
  netWorthFromTotals,
  netWorthSeries,
  nonCardBalance,
  nonCardBalanceFromTotals,
  signedMovementCents,
} from './balances.ts';
export type {
  AccountBalance,
  AccountBalanceInput,
  AccountMovementTotal,
  CardDebt,
  MovementSide,
  MovementTotal,
  NetWorthPoint,
  NetWorthSeriesInput,
} from './balances.ts';

export { accountActiveAt, accountBalanceFromTotal } from './account-balance.ts';
export type { AccountSignedTotal } from './account-balance.ts';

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

export { decodeImportText, ImportFileError } from './import/decode.ts';
export type { ImportFileErrorReason } from './import/decode.ts';

export {
  applyMapping,
  CSV_MAX_DATA_ROWS,
  CSV_MAX_HEADER_ROWS,
  CSV_MAX_RECORDS,
  detectDecimal,
  detectMapping,
  detectSeparator,
  parseCsv,
} from './import/csv.ts';
export type { CsvRecord, MappedCsvRow, ParsedCsv, ParseCsvOptions } from './import/csv.ts';

export { parseOfx } from './import/ofx.ts';
export type { OfxRow } from './import/ofx.ts';

export {
  duplicateKind,
  markDuplicates,
  normalizeDescription,
  probableKey,
} from './import/dedupe.ts';
export type { DedupeCandidate } from './import/dedupe.ts';

export { exportTransactionsCsv, formatExportCents } from './export-csv.ts';
export type { CsvExportRow } from './export-csv.ts';
