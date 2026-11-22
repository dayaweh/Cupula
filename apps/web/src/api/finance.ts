import {
  financeAccountListSchema,
  financeAccountSchema,
  financeBudgetMonthSchema,
  financeCardStatementsSchema,
  financeCashFlowReportSchema,
  financeCategoriesReportSchema,
  financeCategoryListSchema,
  financeCategorySchema,
  financeDeleteResultSchema,
  financeIncomeExpenseReportSchema,
  financeMonthProjectionSchema,
  financeNetWorthReportSchema,
  financeOverviewSchema,
  financeRecurrenceListSchema,
  financeRecurrenceSchema,
  financeStatementPaymentResultSchema,
  financeStatementSchema,
  financeSubscriptionsSchema,
  financeTopExpensesReportSchema,
  financeTransactionListSchema,
  financeTransactionSchema,
  pageContentConflictDetailsSchema,
  type FinanceAccount,
  type FinanceAccountAdjustInput,
  type FinanceAccountCreateInput,
  type FinanceAccountList,
  type FinanceAccountUpdateInput,
  type FinanceBudgetDefaultInput,
  type FinanceBudgetMonth,
  type FinanceBudgetMonthInput,
  type FinanceCardStatements,
  type FinanceCashFlowReport,
  type FinanceCategoriesReport,
  type FinanceCategory,
  type FinanceCategoryCreateInput,
  type FinanceCategoryList,
  type FinanceCategoryUpdateInput,
  type FinanceEditScope,
  type FinanceIncomeExpenseReport,
  type FinanceMonthProjection,
  type FinanceNetWorthReport,
  type FinanceOverview,
  type FinanceRecurrence,
  type FinanceRecurrenceCreateInput,
  type FinanceRecurrenceList,
  type FinanceRecurrenceSkipInput,
  type FinanceRecurrenceUpdateInput,
  type FinanceStatement,
  type FinanceStatementPayInput,
  type FinanceStatementPaymentResult,
  type FinanceSubscriptions,
  type FinanceTopExpensesReport,
  type FinanceTransaction,
  type FinanceTransactionClearInput,
  type FinanceTransactionCreateInput,
  type FinanceTransactionKind,
  type FinanceTransactionList,
  type FinanceTransactionUpdateInput,
  type FinanceStatus,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { API_PREFIX, apiRequest, isApiError, type ApiError } from './client.ts';

const encode = encodeURIComponent;

export const FINANCE_TRANSACTION_PAGE_SIZE = 50;

export type FinanceConflictEntity =
  'finance_account' | 'finance_transaction' | 'finance_recurrence';

export interface FinanceConflictOptions {
  readonly entity: FinanceConflictEntity;
  readonly entityId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class FinanceConflictError extends Error {
  readonly entity: FinanceConflictEntity;
  readonly entityId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: FinanceConflictOptions) {
    super(t('errors.saveFailed'), { cause: options.cause });
    this.name = 'FinanceConflictError';
    this.entity = options.entity;
    this.entityId = options.entityId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export function isFinanceConflict(error: unknown): error is FinanceConflictError {
  return error instanceof FinanceConflictError;
}

function financeConflict(
  entity: FinanceConflictEntity,
  id: string,
  error: unknown,
): FinanceConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = pageContentConflictDetailsSchema.safeParse(error.details);
  if (!details.success) return null;
  return new FinanceConflictError({
    entity,
    entityId: id,
    currentRevision: details.data.currentRevision,
    updatedAt: details.data.updatedAt,
    cause: error,
  });
}

async function writeFinance<T>(
  entity: FinanceConflictEntity,
  id: string,
  request: () => Promise<T>,
): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = financeConflict(entity, id, error);
    throw conflict ?? error;
  }
}

export const listFinanceAccounts = (
  includeArchived = false,
  signal?: AbortSignal,
): Promise<FinanceAccountList> =>
  apiRequest({
    path: '/finance/accounts',
    query: includeArchived ? { archived: true } : {},
    schema: financeAccountListSchema,
    ...(signal ? { signal } : {}),
  });

export const getFinanceAccount = (id: string, signal?: AbortSignal): Promise<FinanceAccount> =>
  apiRequest({
    path: `/finance/accounts/${encode(id)}`,
    schema: financeAccountSchema,
    ...(signal ? { signal } : {}),
  });

export const listFinanceCategories = (signal?: AbortSignal): Promise<FinanceCategoryList> =>
  apiRequest({
    path: '/finance/categories',
    schema: financeCategoryListSchema,
    ...(signal ? { signal } : {}),
  });

export interface FinanceTransactionFilters {
  readonly from: string;
  readonly to: string;
  readonly accountId?: string;
  readonly categoryId?: string;
  readonly tagId?: string;
  readonly status?: FinanceStatus;
  readonly kind?: FinanceTransactionKind;
  readonly q?: string;
  readonly travel?: boolean;
  readonly travelTripId?: string;
}

export interface FinanceTransactionListRequest extends FinanceTransactionFilters {
  readonly cursor?: string;
  readonly limit?: number;
}

function transactionQuery(filters: FinanceTransactionFilters): Record<string, string | undefined> {
  return {
    from: filters.from,
    to: filters.to,
    accountId: filters.accountId,
    categoryId: filters.categoryId,
    tagId: filters.tagId,
    status: filters.status,
    kind: filters.kind,
    q: filters.q,
    travel: filters.travel === true ? '1' : undefined,
    travelTripId: filters.travelTripId,
  };
}

export const listFinanceTransactions = (
  query: FinanceTransactionListRequest,
  signal?: AbortSignal,
): Promise<FinanceTransactionList> =>
  apiRequest({
    path: '/finance/transactions',
    query: {
      ...transactionQuery(query),
      cursor: query.cursor,
      limit: query.limit ?? FINANCE_TRANSACTION_PAGE_SIZE,
    },
    schema: financeTransactionListSchema,
    ...(signal ? { signal } : {}),
  });

export const getFinanceTransaction = (
  id: string,
  signal?: AbortSignal,
): Promise<FinanceTransaction> =>
  apiRequest({
    path: `/finance/transactions/${encode(id)}`,
    schema: financeTransactionSchema,
    ...(signal ? { signal } : {}),
  });

export function financeTransactionsExportUrl(filters: FinanceTransactionFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(transactionQuery(filters))) {
    if (value !== undefined) params.set(key, value);
  }
  const search = params.toString();
  return `${API_PREFIX}/finance/transactions/export.csv${search ? `?${search}` : ''}`;
}

export const listCardStatements = (
  cardId: string,
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<FinanceCardStatements> =>
  apiRequest({
    path: `/finance/cards/${encode(cardId)}/statements`,
    query: { from, to },
    schema: financeCardStatementsSchema,
    ...(signal ? { signal } : {}),
  });

export const getCardStatement = (
  cardId: string,
  month: string,
  signal?: AbortSignal,
): Promise<FinanceStatement> =>
  apiRequest({
    path: `/finance/cards/${encode(cardId)}/statements/${encode(month)}`,
    schema: financeStatementSchema,
    ...(signal ? { signal } : {}),
  });

export const listFinanceRecurrences = (signal?: AbortSignal): Promise<FinanceRecurrenceList> =>
  apiRequest({
    path: '/finance/recurrences',
    schema: financeRecurrenceListSchema,
    ...(signal ? { signal } : {}),
  });

export const getFinanceRecurrence = (
  id: string,
  signal?: AbortSignal,
): Promise<FinanceRecurrence> =>
  apiRequest({
    path: `/finance/recurrences/${encode(id)}`,
    schema: financeRecurrenceSchema,
    ...(signal ? { signal } : {}),
  });

export const listFinanceSubscriptions = (signal?: AbortSignal): Promise<FinanceSubscriptions> =>
  apiRequest({
    path: '/finance/subscriptions',
    schema: financeSubscriptionsSchema,
    ...(signal ? { signal } : {}),
  });

export const getFinanceBudget = (
  month: string,
  signal?: AbortSignal,
): Promise<FinanceBudgetMonth> =>
  apiRequest({
    path: `/finance/budgets/${encode(month)}`,
    schema: financeBudgetMonthSchema,
    ...(signal ? { signal } : {}),
  });

export const getCategoriesReport = (
  month: string,
  signal?: AbortSignal,
): Promise<FinanceCategoriesReport> =>
  apiRequest({
    path: '/finance/reports/categories',
    query: { month },
    schema: financeCategoriesReportSchema,
    ...(signal ? { signal } : {}),
  });

export const getIncomeExpenseReport = (
  months = 12,
  signal?: AbortSignal,
): Promise<FinanceIncomeExpenseReport> =>
  apiRequest({
    path: '/finance/reports/income-expense',
    query: { months },
    schema: financeIncomeExpenseReportSchema,
    ...(signal ? { signal } : {}),
  });

export const getNetWorthReport = (
  from: string,
  to: string,
  signal?: AbortSignal,
): Promise<FinanceNetWorthReport> =>
  apiRequest({
    path: '/finance/reports/net-worth',
    query: { from, to },
    schema: financeNetWorthReportSchema,
    ...(signal ? { signal } : {}),
  });

export const getMonthProjection = (
  month?: string,
  signal?: AbortSignal,
): Promise<FinanceMonthProjection> =>
  apiRequest({
    path: '/finance/reports/month-projection',
    query: { month },
    schema: financeMonthProjectionSchema,
    ...(signal ? { signal } : {}),
  });

export const getTopExpensesReport = (
  from: string,
  to: string,
  limit = 10,
  signal?: AbortSignal,
): Promise<FinanceTopExpensesReport> =>
  apiRequest({
    path: '/finance/reports/top-expenses',
    query: { from, to, limit },
    schema: financeTopExpensesReportSchema,
    ...(signal ? { signal } : {}),
  });

export const getCashFlowReport = (
  from?: string,
  to?: string,
  signal?: AbortSignal,
): Promise<FinanceCashFlowReport> =>
  apiRequest({
    path: '/finance/reports/cash-flow',
    query: { from, to },
    schema: financeCashFlowReportSchema,
    ...(signal ? { signal } : {}),
  });

export const getFinanceOverview = (
  month?: string,
  signal?: AbortSignal,
): Promise<FinanceOverview> =>
  apiRequest({
    path: '/finance/overview',
    query: { month },
    schema: financeOverviewSchema,
    ...(signal ? { signal } : {}),
  });

export const createFinanceAccount = (input: FinanceAccountCreateInput): Promise<FinanceAccount> =>
  apiRequest({
    method: 'POST',
    path: '/finance/accounts',
    body: input,
    schema: financeAccountSchema,
  });

export const updateFinanceAccount = (
  id: string,
  input: FinanceAccountUpdateInput,
): Promise<FinanceAccount> =>
  writeFinance('finance_account', id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/finance/accounts/${encode(id)}`,
      body: input,
      schema: financeAccountSchema,
    }),
  );

export const archiveFinanceAccount = (id: string): Promise<FinanceAccount> =>
  apiRequest({
    method: 'POST',
    path: `/finance/accounts/${encode(id)}/archive`,
    schema: financeAccountSchema,
  });

export const unarchiveFinanceAccount = (id: string): Promise<FinanceAccount> =>
  apiRequest({
    method: 'POST',
    path: `/finance/accounts/${encode(id)}/unarchive`,
    schema: financeAccountSchema,
  });

export const adjustFinanceAccount = (
  id: string,
  input: FinanceAccountAdjustInput,
): Promise<FinanceAccount> =>
  apiRequest({
    method: 'POST',
    path: `/finance/accounts/${encode(id)}/adjust`,
    body: input,
    schema: financeAccountSchema,
  });

export const reorderFinanceAccounts = (
  orderedIds: readonly string[],
): Promise<FinanceAccountList> =>
  apiRequest({
    method: 'PUT',
    path: '/finance/accounts/order',
    body: { ids: [...orderedIds] },
    schema: financeAccountListSchema,
  });

export const deleteFinanceAccount = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/finance/accounts/${encode(id)}`,
    schema: financeDeleteResultSchema,
  });

export const createFinanceCategory = (
  input: FinanceCategoryCreateInput,
): Promise<FinanceCategory> =>
  apiRequest({
    method: 'POST',
    path: '/finance/categories',
    body: input,
    schema: financeCategorySchema,
  });

export const updateFinanceCategory = (
  id: string,
  input: FinanceCategoryUpdateInput,
): Promise<FinanceCategory> =>
  apiRequest({
    method: 'PATCH',
    path: `/finance/categories/${encode(id)}`,
    body: input,
    schema: financeCategorySchema,
  });

export const deleteFinanceCategory = (id: string, moveTo?: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/finance/categories/${encode(id)}`,
    query: { moveTo },
    schema: financeDeleteResultSchema,
  });

export const reorderFinanceCategories = (
  orderedIds: readonly string[],
): Promise<FinanceCategoryList> =>
  apiRequest({
    method: 'PUT',
    path: '/finance/categories/order',
    body: { ids: [...orderedIds] },
    schema: financeCategoryListSchema,
  });

export const createFinanceTransaction = (
  input: FinanceTransactionCreateInput,
): Promise<FinanceTransaction> =>
  apiRequest({
    method: 'POST',
    path: '/finance/transactions',
    body: input,
    schema: financeTransactionSchema,
  });

export const updateFinanceTransaction = (
  id: string,
  input: FinanceTransactionUpdateInput,
  scope: FinanceEditScope = 'one',
): Promise<FinanceTransaction> =>
  writeFinance('finance_transaction', id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/finance/transactions/${encode(id)}`,
      query: { scope },
      body: input,
      schema: financeTransactionSchema,
    }),
  );

export const deleteFinanceTransaction = (
  id: string,
  scope: FinanceEditScope = 'one',
): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/finance/transactions/${encode(id)}`,
    query: { scope },
    schema: financeDeleteResultSchema,
  });

export const clearFinanceTransaction = (
  id: string,
  input: FinanceTransactionClearInput = {},
): Promise<FinanceTransaction> =>
  apiRequest({
    method: 'POST',
    path: `/finance/transactions/${encode(id)}/clear`,
    body: input,
    schema: financeTransactionSchema,
  });

export const payFinanceStatement = (
  cardId: string,
  month: string,
  input: FinanceStatementPayInput,
): Promise<FinanceStatementPaymentResult> =>
  apiRequest({
    method: 'POST',
    path: `/finance/cards/${encode(cardId)}/statements/${encode(month)}/pay`,
    body: input,
    schema: financeStatementPaymentResultSchema,
  });

export const createFinanceRecurrence = (
  input: FinanceRecurrenceCreateInput,
): Promise<FinanceRecurrence> =>
  apiRequest({
    method: 'POST',
    path: '/finance/recurrences',
    body: input,
    schema: financeRecurrenceSchema,
  });

export const updateFinanceRecurrence = (
  id: string,
  input: FinanceRecurrenceUpdateInput,
): Promise<FinanceRecurrence> =>
  writeFinance('finance_recurrence', id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/finance/recurrences/${encode(id)}`,
      body: input,
      schema: financeRecurrenceSchema,
    }),
  );

export const pauseFinanceRecurrence = (id: string): Promise<FinanceRecurrence> =>
  apiRequest({
    method: 'POST',
    path: `/finance/recurrences/${encode(id)}/pause`,
    schema: financeRecurrenceSchema,
  });

export const resumeFinanceRecurrence = (id: string): Promise<FinanceRecurrence> =>
  apiRequest({
    method: 'POST',
    path: `/finance/recurrences/${encode(id)}/resume`,
    schema: financeRecurrenceSchema,
  });

export const skipFinanceRecurrence = (
  id: string,
  input: FinanceRecurrenceSkipInput,
): Promise<FinanceRecurrence> =>
  apiRequest({
    method: 'POST',
    path: `/finance/recurrences/${encode(id)}/skip`,
    body: input,
    schema: financeRecurrenceSchema,
  });

export const deleteFinanceRecurrence = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/finance/recurrences/${encode(id)}`,
    schema: financeDeleteResultSchema,
  });

export const setFinanceBudgetDefault = (
  categoryId: string,
  input: FinanceBudgetDefaultInput,
): Promise<FinanceBudgetMonth> =>
  apiRequest({
    method: 'PUT',
    path: `/finance/budgets/default/${encode(categoryId)}`,
    body: input,
    schema: financeBudgetMonthSchema,
  });

export const setFinanceBudgetMonth = (
  month: string,
  categoryId: string,
  input: FinanceBudgetMonthInput,
): Promise<FinanceBudgetMonth> =>
  apiRequest({
    method: 'PUT',
    path: `/finance/budgets/${encode(month)}/${encode(categoryId)}`,
    body: input,
    schema: financeBudgetMonthSchema,
  });
