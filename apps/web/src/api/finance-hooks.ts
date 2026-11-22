import type {
  FinanceAccountAdjustInput,
  FinanceAccountCreateInput,
  FinanceAccountUpdateInput,
  FinanceBudgetDefaultInput,
  FinanceBudgetMonthInput,
  FinanceCategoryCreateInput,
  FinanceCategoryUpdateInput,
  FinanceEditScope,
  FinanceRecurrenceCreateInput,
  FinanceRecurrenceSkipInput,
  FinanceRecurrenceUpdateInput,
  FinanceStatementPayInput,
  FinanceTransactionClearInput,
  FinanceTransactionCreateInput,
  FinanceTransactionUpdateInput,
} from '@cupula/contracts';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as financeApi from './finance.ts';
import type { FinanceTransactionFilters } from './finance.ts';
import { goalsKeys } from './goals-hooks.ts';

export const financeKeys = {
  all: ['finance'] as const,
  accountsAll: ['finance', 'accounts'] as const,
  accounts: (includeArchived: boolean) => ['finance', 'accounts', includeArchived] as const,
  account: (id: string) => ['finance', 'accounts', 'item', id] as const,
  categories: ['finance', 'categories'] as const,
  transactionsAll: ['finance', 'transactions'] as const,
  transactions: (filters: FinanceTransactionFilters) =>
    [
      'finance',
      'transactions',
      filters.from,
      filters.to,
      filters.accountId ?? null,
      filters.categoryId ?? null,
      filters.tagId ?? null,
      filters.status ?? null,
      filters.kind ?? null,
      filters.q ?? null,
      filters.travel ?? null,
      filters.travelTripId ?? null,
    ] as const,
  transaction: (id: string) => ['finance', 'transactions', 'item', id] as const,
  statementsAll: ['finance', 'statement'] as const,
  statements: (cardId: string) => ['finance', 'statement', cardId] as const,
  statement: (cardId: string, month: string) => ['finance', 'statement', cardId, month] as const,
  recurrencesAll: ['finance', 'recurrences'] as const,
  recurrences: ['finance', 'recurrences', 'list'] as const,
  recurrence: (id: string) => ['finance', 'recurrences', 'item', id] as const,
  subscriptions: ['finance', 'subscriptions'] as const,
  budgetsAll: ['finance', 'budgets'] as const,
  budget: (month: string) => ['finance', 'budgets', month] as const,
  reportsAll: ['finance', 'reports'] as const,
  report: (name: string, ...params: readonly (string | number | null)[]) =>
    ['finance', 'reports', name, ...params] as const,
  overviewAll: ['finance', 'overview'] as const,
  overview: (month?: string) => ['finance', 'overview', month ?? null] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function financeWriteKeys(): QueryKey[] {
  return [financeKeys.all, agendaKeys.feeds, goalsKeys.all, agendaKeys.activity, agendaKeys.search];
}

export function useFinanceAccounts(includeArchived = false) {
  return useQuery({
    queryKey: financeKeys.accounts(includeArchived),
    queryFn: ({ signal }) => financeApi.listFinanceAccounts(includeArchived, signal),
  });
}

export function useFinanceAccount(id: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.account(id),
    queryFn: ({ signal }) => financeApi.getFinanceAccount(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useFinanceCategories() {
  return useQuery({
    queryKey: financeKeys.categories,
    queryFn: ({ signal }) => financeApi.listFinanceCategories(signal),
  });
}

export function useFinanceTransactions(filters: FinanceTransactionFilters, enabled = true) {
  return useInfiniteQuery({
    queryKey: financeKeys.transactions(filters),
    queryFn: ({ pageParam, signal }) =>
      financeApi.listFinanceTransactions(
        pageParam === undefined ? filters : { ...filters, cursor: pageParam },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useFinanceTransaction(id: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.transaction(id),
    queryFn: ({ signal }) => financeApi.getFinanceTransaction(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useCardStatements(cardId: string, from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: [...financeKeys.statements(cardId), 'range', from, to] as const,
    queryFn: ({ signal }) => financeApi.listCardStatements(cardId, from, to, signal),
    enabled: enabled && cardId.length > 0,
  });
}

export function useCardStatement(cardId: string, month: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.statement(cardId, month),
    queryFn: ({ signal }) => financeApi.getCardStatement(cardId, month, signal),
    enabled: enabled && cardId.length > 0 && month.length === 7,
  });
}

export function useFinanceRecurrences() {
  return useQuery({
    queryKey: financeKeys.recurrences,
    queryFn: ({ signal }) => financeApi.listFinanceRecurrences(signal),
  });
}

export function useFinanceRecurrence(id: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.recurrence(id),
    queryFn: ({ signal }) => financeApi.getFinanceRecurrence(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useFinanceSubscriptions() {
  return useQuery({
    queryKey: financeKeys.subscriptions,
    queryFn: ({ signal }) => financeApi.listFinanceSubscriptions(signal),
  });
}

export function useFinanceBudget(month: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.budget(month),
    queryFn: ({ signal }) => financeApi.getFinanceBudget(month, signal),
    enabled: enabled && month.length === 7,
  });
}

export function useCategoriesReport(month: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.report('categories', month),
    queryFn: ({ signal }) => financeApi.getCategoriesReport(month, signal),
    enabled: enabled && month.length === 7,
  });
}

export function useIncomeExpenseReport(months = 12) {
  return useQuery({
    queryKey: financeKeys.report('income-expense', months),
    queryFn: ({ signal }) => financeApi.getIncomeExpenseReport(months, signal),
  });
}

export function useNetWorthReport(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.report('net-worth', from, to),
    queryFn: ({ signal }) => financeApi.getNetWorthReport(from, to, signal),
    enabled: enabled && from.length === 7 && to.length === 7,
  });
}

export function useMonthProjection(month?: string) {
  return useQuery({
    queryKey: financeKeys.report('month-projection', month ?? null),
    queryFn: ({ signal }) => financeApi.getMonthProjection(month, signal),
  });
}

export function useTopExpensesReport(from: string, to: string, limit = 10, enabled = true) {
  return useQuery({
    queryKey: financeKeys.report('top-expenses', from, to, limit),
    queryFn: ({ signal }) => financeApi.getTopExpensesReport(from, to, limit, signal),
    enabled: enabled && from.length === 10 && to.length === 10,
  });
}

export function useCashFlowReport(from?: string, to?: string) {
  return useQuery({
    queryKey: financeKeys.report('cash-flow', from ?? null, to ?? null),
    queryFn: ({ signal }) => financeApi.getCashFlowReport(from, to, signal),
  });
}

export function useFinanceOverview(month?: string) {
  return useQuery({
    queryKey: financeKeys.overview(month),
    queryFn: ({ signal }) => financeApi.getFinanceOverview(month, signal),
  });
}

export function useCreateFinanceAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: FinanceAccountCreateInput) => financeApi.createFinanceAccount(input),
    onSuccess: (account) => {
      client.setQueryData(financeKeys.account(account.id), account);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface UpdateFinanceAccountVariables {
  readonly id: string;
  readonly input: FinanceAccountUpdateInput;
}

export function useUpdateFinanceAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateFinanceAccountVariables) =>
      financeApi.updateFinanceAccount(id, input),
    onSuccess: (account) => {
      client.setQueryData(financeKeys.account(account.id), account);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export function useArchiveFinanceAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => financeApi.archiveFinanceAccount(id),
    onSuccess: (account) => {
      client.setQueryData(financeKeys.account(account.id), account);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export function useUnarchiveFinanceAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => financeApi.unarchiveFinanceAccount(id),
    onSuccess: (account) => {
      client.setQueryData(financeKeys.account(account.id), account);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface AdjustFinanceAccountVariables {
  readonly id: string;
  readonly input: FinanceAccountAdjustInput;
}

export function useAdjustFinanceAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AdjustFinanceAccountVariables) =>
      financeApi.adjustFinanceAccount(id, input),
    onSuccess: (account) => {
      client.setQueryData(financeKeys.account(account.id), account);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export function useReorderFinanceAccounts() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => financeApi.reorderFinanceAccounts(orderedIds),
    onSuccess: () => invalidate(client, [financeKeys.accountsAll, agendaKeys.activity]),
  });
}

export function useDeleteFinanceAccount() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => financeApi.deleteFinanceAccount(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: financeKeys.account(id), exact: true });
      return invalidate(client, financeWriteKeys());
    },
  });
}

export function useCreateFinanceCategory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: FinanceCategoryCreateInput) => financeApi.createFinanceCategory(input),
    onSuccess: () => invalidate(client, financeWriteKeys()),
  });
}

export interface UpdateFinanceCategoryVariables {
  readonly id: string;
  readonly input: FinanceCategoryUpdateInput;
}

export function useUpdateFinanceCategory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateFinanceCategoryVariables) =>
      financeApi.updateFinanceCategory(id, input),
    onSuccess: () => invalidate(client, financeWriteKeys()),
  });
}

export interface DeleteFinanceCategoryVariables {
  readonly id: string;
  readonly moveTo?: string;
}

export function useDeleteFinanceCategory() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, moveTo }: DeleteFinanceCategoryVariables) =>
      financeApi.deleteFinanceCategory(id, moveTo),
    onSuccess: () => invalidate(client, financeWriteKeys()),
  });
}

export function useReorderFinanceCategories() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => financeApi.reorderFinanceCategories(orderedIds),
    onSuccess: () => invalidate(client, [financeKeys.categories, agendaKeys.activity]),
  });
}

export function useCreateFinanceTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: FinanceTransactionCreateInput) =>
      financeApi.createFinanceTransaction(input),
    onSuccess: () => invalidate(client, financeWriteKeys()),
  });
}

export interface UpdateFinanceTransactionVariables {
  readonly id: string;
  readonly input: FinanceTransactionUpdateInput;
  readonly scope?: FinanceEditScope | undefined;
}

export function useUpdateFinanceTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input, scope }: UpdateFinanceTransactionVariables) =>
      financeApi.updateFinanceTransaction(id, input, scope ?? 'one'),
    onSuccess: (transaction) => {
      client.setQueryData(financeKeys.transaction(transaction.id), transaction);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface DeleteFinanceTransactionVariables {
  readonly id: string;
  readonly scope?: FinanceEditScope | undefined;
}

export function useDeleteFinanceTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, scope }: DeleteFinanceTransactionVariables) =>
      financeApi.deleteFinanceTransaction(id, scope ?? 'one'),
    onSuccess: (_result, variables) => {
      client.removeQueries({ queryKey: financeKeys.transaction(variables.id), exact: true });
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface ClearFinanceTransactionVariables {
  readonly id: string;
  readonly input?: FinanceTransactionClearInput | undefined;
}

export function useClearFinanceTransaction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: ClearFinanceTransactionVariables) =>
      financeApi.clearFinanceTransaction(id, input ?? {}),
    onSuccess: (transaction) => {
      client.setQueryData(financeKeys.transaction(transaction.id), transaction);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface PayFinanceStatementVariables {
  readonly cardId: string;
  readonly month: string;
  readonly input: FinanceStatementPayInput;
}

export function usePayFinanceStatement() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ cardId, month, input }: PayFinanceStatementVariables) =>
      financeApi.payFinanceStatement(cardId, month, input),
    onSuccess: (result, variables) => {
      client.setQueryData(financeKeys.transaction(result.transaction.id), result.transaction);
      client.setQueryData(
        financeKeys.statement(variables.cardId, variables.month),
        result.statement,
      );
      return invalidate(client, financeWriteKeys());
    },
  });
}

export function useCreateFinanceRecurrence() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: FinanceRecurrenceCreateInput) => financeApi.createFinanceRecurrence(input),
    onSuccess: (recurrence) => {
      client.setQueryData(financeKeys.recurrence(recurrence.id), recurrence);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface UpdateFinanceRecurrenceVariables {
  readonly id: string;
  readonly input: FinanceRecurrenceUpdateInput;
}

export function useUpdateFinanceRecurrence() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateFinanceRecurrenceVariables) =>
      financeApi.updateFinanceRecurrence(id, input),
    onSuccess: (recurrence) => {
      client.setQueryData(financeKeys.recurrence(recurrence.id), recurrence);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export function usePauseFinanceRecurrence() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => financeApi.pauseFinanceRecurrence(id),
    onSuccess: (recurrence) => {
      client.setQueryData(financeKeys.recurrence(recurrence.id), recurrence);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export function useResumeFinanceRecurrence() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => financeApi.resumeFinanceRecurrence(id),
    onSuccess: (recurrence) => {
      client.setQueryData(financeKeys.recurrence(recurrence.id), recurrence);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface SkipFinanceRecurrenceVariables {
  readonly id: string;
  readonly input: FinanceRecurrenceSkipInput;
}

export function useSkipFinanceRecurrence() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SkipFinanceRecurrenceVariables) =>
      financeApi.skipFinanceRecurrence(id, input),
    onSuccess: (recurrence) => {
      client.setQueryData(financeKeys.recurrence(recurrence.id), recurrence);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export function useDeleteFinanceRecurrence() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => financeApi.deleteFinanceRecurrence(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: financeKeys.recurrence(id), exact: true });
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface SetBudgetDefaultVariables {
  readonly categoryId: string;
  readonly input: FinanceBudgetDefaultInput;
}

export function useSetFinanceBudgetDefault() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ categoryId, input }: SetBudgetDefaultVariables) =>
      financeApi.setFinanceBudgetDefault(categoryId, input),
    onSuccess: (budget) => {
      client.setQueryData(financeKeys.budget(budget.month), budget);
      return invalidate(client, financeWriteKeys());
    },
  });
}

export interface SetBudgetMonthVariables {
  readonly month: string;
  readonly categoryId: string;
  readonly input: FinanceBudgetMonthInput;
}

export function useSetFinanceBudgetMonth() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ month, categoryId, input }: SetBudgetMonthVariables) =>
      financeApi.setFinanceBudgetMonth(month, categoryId, input),
    onSuccess: (budget) => {
      client.setQueryData(financeKeys.budget(budget.month), budget);
      return invalidate(client, financeWriteKeys());
    },
  });
}
