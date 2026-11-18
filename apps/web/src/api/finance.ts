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

/**
 * Cliente de Finanças (contrato da fase 5, seções 2.1 a 2.9, 5 e 6).
 *
 * Dinheiro é inteiro em centavos (2.1): o cliente não converte nem arredonda nada — texto vira
 * centavos no domínio (`parseBrl`), e o que chega aqui é sempre `integer`. Nenhum campo
 * calculado (saldo, dívida, estado de fatura, progresso de orçamento) é enviado: a escrita é a
 * do contrato e o cálculo volta pronto na resposta.
 *
 * Conta, lançamento e recorrência têm `baseRevision`; o `409` vira `FinanceConflictError`, no
 * mesmo formato do conflito de hábito (`HabitConflictError`), para a tela oferecer "manter a
 * minha" ou "usar a do servidor". A importação é multipart e vive em `finance-import.ts`.
 */

const encode = encodeURIComponent;

/** Tamanho de página da lista de lançamentos; o teto do servidor é 100. */
export const FINANCE_TRANSACTION_PAGE_SIZE = 50;

/** Recurso que sobe `revision` a cada alteração efetiva (2.2, 2.3 e 2.5). */
export type FinanceConflictEntity =
  'finance_account' | 'finance_transaction' | 'finance_recurrence';

export interface FinanceConflictOptions {
  readonly entity: FinanceConflictEntity;
  readonly entityId: string;
  /** Revisão atual no servidor; é a `baseRevision` de um novo envio "manter a minha". */
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

/** `409` de revisão otimista de conta, lançamento ou recorrência (mesmo formato dos hábitos). */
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

/** Traduz o `409` de revisão; qualquer outro erro volta como veio. */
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

/** Toda escrita com `baseRevision` mapeia o `409`, como as de hábito e de rotina. */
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

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /finance/accounts`: lista curta, com as arquivadas quando pedidas (2.2). */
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

/** `GET /finance/categories`: a árvore de um nível, na ordem manual (2.3). */
export const listFinanceCategories = (signal?: AbortSignal): Promise<FinanceCategoryList> =>
  apiRequest({
    path: '/finance/categories',
    schema: financeCategoryListSchema,
    ...(signal ? { signal } : {}),
  });

/** Filtros da lista e da exportação CSV (5 e 2.9). */
export interface FinanceTransactionFilters {
  readonly from: string;
  readonly to: string;
  readonly accountId?: string;
  readonly categoryId?: string;
  readonly tagId?: string;
  readonly status?: FinanceStatus;
  readonly kind?: FinanceTransactionKind;
  readonly q?: string;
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
  };
}

/** `GET /finance/transactions`: página por cursor, com os filtros do contrato (5). */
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

/**
 * `GET /finance/transactions/export.csv`: o mesmo filtro da lista, no endereço que o
 * navegador baixa com `Content-Disposition: attachment` (6.5). O servidor gera o arquivo;
 * o cliente só monta a URL.
 */
export function financeTransactionsExportUrl(filters: FinanceTransactionFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(transactionQuery(filters))) {
    if (value !== undefined) params.set(key, value);
  }
  const search = params.toString();
  return `${API_PREFIX}/finance/transactions/export.csv${search ? `?${search}` : ''}`;
}

/** `GET /finance/cards/:id/statements?from=&to=`: até 24 faturas (2.4). */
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

/** `GET /finance/cards/:id/statements/:month`: a fatura com os itens (2.4). */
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

/** `GET /finance/subscriptions`: próxima cobrança, custo mensal e anual (2.5). */
export const listFinanceSubscriptions = (signal?: AbortSignal): Promise<FinanceSubscriptions> =>
  apiRequest({
    path: '/finance/subscriptions',
    schema: financeSubscriptionsSchema,
    ...(signal ? { signal } : {}),
  });

/** `GET /finance/budgets/:month`: orçado, gasto e progresso por categoria (2.6). */
export const getFinanceBudget = (
  month: string,
  signal?: AbortSignal,
): Promise<FinanceBudgetMonth> =>
  apiRequest({
    path: `/finance/budgets/${encode(month)}`,
    schema: financeBudgetMonthSchema,
    ...(signal ? { signal } : {}),
  });

/* ------------------------------------------------------------------------------------------------
 * Painéis (seção 2.8)
 * ---------------------------------------------------------------------------------------------- */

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

/** Receita × despesa dos últimos `months` meses (1 a 12). */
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

/** Patrimônio líquido no fim de cada mês, até 60 meses (6.4). */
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

/** Projeção do mês; sem `month`, o servidor usa o mês corrente (2.8). */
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

/** Maiores despesas do período, até 10 (2.8). */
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

/** Fluxo de caixa futuro; sem os dias, o servidor usa a janela de 90 (2.8). */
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

/** `GET /finance/overview?month=`: a visão geral da tela em uma chamada (7.1). */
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

/* ------------------------------------------------------------------------------------------------
 * Contas e categorias (2.2 e 2.3)
 * ---------------------------------------------------------------------------------------------- */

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

/** "Atualizar saldo" do investimento: a diferença vira ajuste (2.2). */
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

/** Apagar categoria com lançamentos exige a categoria que os recebe (2.3). */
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

/* ------------------------------------------------------------------------------------------------
 * Lançamentos (2.3 e 2.4)
 * ---------------------------------------------------------------------------------------------- */

export const createFinanceTransaction = (
  input: FinanceTransactionCreateInput,
): Promise<FinanceTransaction> =>
  apiRequest({
    method: 'POST',
    path: '/finance/transactions',
    body: input,
    schema: financeTransactionSchema,
  });

/** `scope` só vale para parcela; o servidor responde o lançamento atualizado. */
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

/** `POST …/clear`: previsto vira efetivado, com valor corrigido se a conta variou (4.3). */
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

/** `POST …/statements/:month/pay`: transferência da conta pagadora para o cartão (2.4). */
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

/* ------------------------------------------------------------------------------------------------
 * Recorrências e assinaturas (2.5)
 * ---------------------------------------------------------------------------------------------- */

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

/** Pular uma ocorrência grava a exceção e não materializa o dia (2.5). */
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

/* ------------------------------------------------------------------------------------------------
 * Orçamento (2.6)
 * ---------------------------------------------------------------------------------------------- */

/** `PUT /finance/budgets/default/:categoryId`: valor que vale de `startMonth` em diante. */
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

/** `PUT /finance/budgets/:month/:categoryId`: ajuste do mês; `null` remove o ajuste (2.6). */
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
