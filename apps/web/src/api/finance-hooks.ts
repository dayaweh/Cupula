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

/**
 * Hooks de Finanças (contrato da fase 5, seções 2.2 a 2.9, 5 e I1–I3).
 *
 * Regra de cache: nada de invalidação global, mas toda escrita de **lançamento, conta,
 * recorrência ou importação** mexe em três famílias de uma vez (2.10 e 5):
 * - `['finance']` — saldos, lista, fatura, orçamento, painéis e visão geral;
 * - `['agenda']` — o vencimento entra no feed (I1);
 * - `['goals']` — a meta financeira lê o saldo das contas (I3).
 * A atividade e a busca também entram, porque a escrita fica registrada e é achável (I5 e I8).
 *
 * A edição com `baseRevision` deixa o `FinanceConflictError` subir, como nos hábitos: o cache
 * só é tocado no sucesso, e a tela recarrega do servidor para oferecer "manter a minha" ou
 * "usar a do servidor".
 *
 * Este arquivo é o único lugar de finanças com React: `finance.ts` e `finance-import.ts` são
 * clientes puros.
 */

export const financeKeys = {
  /** Prefixo de tudo que é finanças. */
  all: ['finance'] as const,
  accountsAll: ['finance', 'accounts'] as const,
  accounts: (includeArchived: boolean) => ['finance', 'accounts', includeArchived] as const,
  account: (id: string) => ['finance', 'accounts', 'item', id] as const,
  categories: ['finance', 'categories'] as const,
  transactionsAll: ['finance', 'transactions'] as const,
  /** Uma chave por filtro: virar página não muda a chave (cursor fica de fora). */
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

/**
 * Escritas de lançamento, conta, recorrência ou importação: as três famílias do contrato mais
 * a atividade e a busca (I5 e I8). Categoria e orçamento usam a mesma lista: também aparecem
 * na atividade e mudam o painel.
 */
function financeWriteKeys(): QueryKey[] {
  return [financeKeys.all, agendaKeys.feeds, goalsKeys.all, agendaKeys.activity, agendaKeys.search];
}

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /finance/accounts`: saldos calculados; arquivadas só quando pedidas (2.2). */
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

/** `GET /finance/categories`: a árvore de um nível (2.3). */
export function useFinanceCategories() {
  return useQuery({
    queryKey: financeKeys.categories,
    queryFn: ({ signal }) => financeApi.listFinanceCategories(signal),
  });
}

/** `GET /finance/transactions`: paginado por cursor, como a lista de tarefas (5). */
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

/** `GET /finance/cards/:id/statements?from=&to=`: as faturas do intervalo (2.4). */
export function useCardStatements(cardId: string, from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: [...financeKeys.statements(cardId), 'range', from, to] as const,
    queryFn: ({ signal }) => financeApi.listCardStatements(cardId, from, to, signal),
    enabled: enabled && cardId.length > 0,
  });
}

/** `GET /finance/cards/:id/statements/:month`: a fatura aberta (2.4). */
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

/** `GET /finance/subscriptions`: próxima cobrança e custo anual (2.5). */
export function useFinanceSubscriptions() {
  return useQuery({
    queryKey: financeKeys.subscriptions,
    queryFn: ({ signal }) => financeApi.listFinanceSubscriptions(signal),
  });
}

/** `GET /finance/budgets/:month`: orçado, gasto e progresso (2.6). */
export function useFinanceBudget(month: string, enabled = true) {
  return useQuery({
    queryKey: financeKeys.budget(month),
    queryFn: ({ signal }) => financeApi.getFinanceBudget(month, signal),
    enabled: enabled && month.length === 7,
  });
}

/* ------------------------------------------------------------------------------------------------
 * Painéis (seção 2.8)
 * ---------------------------------------------------------------------------------------------- */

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

/** `GET /finance/overview`: a visão geral em uma chamada (7.1). */
export function useFinanceOverview(month?: string) {
  return useQuery({
    queryKey: financeKeys.overview(month),
    queryFn: ({ signal }) => financeApi.getFinanceOverview(month, signal),
  });
}

/* ------------------------------------------------------------------------------------------------
 * Contas e categorias (2.2 e 2.3)
 * ---------------------------------------------------------------------------------------------- */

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

/** Conflito de revisão sobe como `FinanceConflictError`; o cache só muda no sucesso. */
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
  /** Categoria que recebe os lançamentos, obrigatória quando há lançamentos (2.3). */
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

/* ------------------------------------------------------------------------------------------------
 * Lançamentos, cartão e recorrências (2.3 a 2.5)
 * ---------------------------------------------------------------------------------------------- */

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
  /** `one` ou `following`, só para parcela (2.4). */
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

/** Efetivar tira o previsto do fluxo e o põe no saldo (2.3). */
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

/** Pagar a fatura é a transferência da conta pagadora para o cartão (2.4). */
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

/** Conflito de revisão sobe como `FinanceConflictError`, como nos hábitos. */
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

/* ------------------------------------------------------------------------------------------------
 * Orçamento (2.6)
 * ---------------------------------------------------------------------------------------------- */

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
