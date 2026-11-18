import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  financeBudgetDefaultInputSchema,
  financeBudgetMonthInputSchema,
  financeBudgetMonthSchema,
  financeCashFlowQuerySchema,
  financeCashFlowReportSchema,
  financeCategoriesReportQuerySchema,
  financeCategoriesReportSchema,
  financeDeleteResultSchema,
  financeIncomeExpenseQuerySchema,
  financeIncomeExpenseReportSchema,
  financeMonthProjectionQuerySchema,
  financeMonthProjectionSchema,
  financeNetWorthQuerySchema,
  financeNetWorthReportSchema,
  financeOverviewQuerySchema,
  financeOverviewSchema,
  financeRecurrenceCreateInputSchema,
  financeRecurrenceListSchema,
  financeRecurrenceSchema,
  financeRecurrenceSkipInputSchema,
  financeRecurrenceUpdateInputSchema,
  financeSubscriptionsSchema,
  financeTopExpensesQuerySchema,
  financeTopExpensesReportSchema,
  idParamsSchema,
  idSchema,
  monthSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Rotas HTTP de recorrências, assinaturas, orçamento e painéis de Finanças (contrato da fase
 * 5, seções 2.5, 2.6, 2.8, 4.4, 4.5, 5, 6.4 e 7.1).
 *
 * Nenhuma rota fala com o banco: recorrências passam pelo `FinanceRecurrencesService`, o
 * orçamento pelo `FinanceBudgetsService` e os seis painéis mais a visão geral pelo
 * `FinanceReportsService`. Todos filtram por usuário e devolvem `404` para id de outro
 * usuário (6.2), nunca `403`; a revisão otimista da recorrência responde `409` com
 * `details.currentRevision` e o teto de recorrências também responde `409` (6.4).
 *
 * A ordem de registro é a do contrato: `PUT /finance/budgets/default/{categoryId}` vem
 * **antes** de `PUT /finance/budgets/{month}/{categoryId}`, senão `default` seria lido como
 * mês. As rotas de relatório são fixas (`/finance/reports/...`) e não colidem com nada.
 *
 * Painéis com janela têm teto no contrato (60 meses no patrimônio e 365 dias no fluxo de
 * caixa): a janela acima do teto é recusada pela validação (`400`), antes de chegar ao
 * serviço. Nenhum campo calculado — progresso, gasto, percentual, próximo vencimento — entra
 * pela porta da frente: os schemas de entrada do contrato são estritos (6.1 e 6.6).
 */

const tags = ['finance'];

/** Mês na URL: `AAAA-MM` com validação de calendário do contrato. */
const monthParamsSchema = z.strictObject({ month: monthSchema });

/** Categoria na URL das rotas de orçamento. */
const budgetDefaultParamsSchema = z.strictObject({ categoryId: idSchema });

/** Mês e categoria na URL do ajuste de orçamento. */
const budgetMonthParamsSchema = z.strictObject({ month: monthSchema, categoryId: idSchema });

/* ---------------------------------------------------------------------------------------------
 * Recorrências e assinaturas (2.5)
 * ------------------------------------------------------------------------------------------- */

const recurrenceList = createRoute({
  method: 'get',
  path: '/api/v1/finance/recurrences',
  tags,
  summary: 'Lista as recorrências vivas, com as próximas ocorrências de cada uma',
  responses: {
    200: jsonContent(financeRecurrenceListSchema, 'Recorrências.'),
    default: errorResponse,
  },
});

const recurrenceCreate = createRoute({
  method: 'post',
  path: '/api/v1/finance/recurrences',
  tags,
  summary: 'Cria uma recorrência (regra RRULE semanal, mensal ou anual)',
  request: { body: jsonBody(financeRecurrenceCreateInputSchema) },
  responses: {
    201: jsonContent(financeRecurrenceSchema, 'Recorrência criada.'),
    default: errorResponse,
  },
});

const recurrenceGet = createRoute({
  method: 'get',
  path: '/api/v1/finance/recurrences/{id}',
  tags,
  summary: 'Detalhe da recorrência, com as próximas ocorrências',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(financeRecurrenceSchema, 'Recorrência.'), default: errorResponse },
});

const recurrenceUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/finance/recurrences/{id}',
  tags,
  summary: 'Altera a recorrência com revisão otimista (409 com `details.currentRevision`)',
  request: { params: idParamsSchema, body: jsonBody(financeRecurrenceUpdateInputSchema) },
  responses: {
    200: jsonContent(financeRecurrenceSchema, 'Recorrência alterada.'),
    default: errorResponse,
  },
});

const recurrenceDelete = createRoute({
  method: 'delete',
  path: '/api/v1/finance/recurrences/{id}',
  tags,
  summary: 'Exclui a recorrência (com desfazer); o histórico de lançamentos fica',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(financeDeleteResultSchema, 'Recorrência excluída.'),
    default: errorResponse,
  },
});

const recurrencePause = createRoute({
  method: 'post',
  path: '/api/v1/finance/recurrences/{id}/pause',
  tags,
  summary: 'Pausa a recorrência sem apagar: some da agenda e do job até retomar',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(financeRecurrenceSchema, 'Recorrência pausada.'),
    default: errorResponse,
  },
});

const recurrenceResume = createRoute({
  method: 'post',
  path: '/api/v1/finance/recurrences/{id}/resume',
  tags,
  summary: 'Retoma a recorrência; o período pausado vira exceção, sem materializar atraso',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(financeRecurrenceSchema, 'Recorrência retomada.'),
    default: errorResponse,
  },
});

const recurrenceSkip = createRoute({
  method: 'post',
  path: '/api/v1/finance/recurrences/{id}/skip',
  tags,
  summary: 'Pula uma ocorrência: grava a exceção e apaga o previsto daquele dia',
  request: { params: idParamsSchema, body: jsonBody(financeRecurrenceSkipInputSchema) },
  responses: {
    200: jsonContent(financeRecurrenceSchema, 'Ocorrência pulada.'),
    default: errorResponse,
  },
});

const subscriptionList = createRoute({
  method: 'get',
  path: '/api/v1/finance/subscriptions',
  tags,
  summary: 'Painel de Assinaturas: próxima cobrança, custo mensal e custo anual',
  responses: {
    200: jsonContent(financeSubscriptionsSchema, 'Assinaturas ativas e total anual.'),
    default: errorResponse,
  },
});

/* ---------------------------------------------------------------------------------------------
 * Orçamento mensal (2.6)
 * ------------------------------------------------------------------------------------------- */

const budgetMonth = createRoute({
  method: 'get',
  path: '/api/v1/finance/budgets/{month}',
  tags,
  summary: 'Orçado, gasto e progresso por categoria de despesa no mês',
  request: { params: monthParamsSchema },
  responses: {
    200: jsonContent(financeBudgetMonthSchema, 'Orçamento do mês.'),
    default: errorResponse,
  },
});

const budgetSetDefault = createRoute({
  method: 'put',
  path: '/api/v1/finance/budgets/default/{categoryId}',
  tags,
  summary: 'Define o orçamento padrão da categoria a partir do mês inicial',
  request: {
    params: budgetDefaultParamsSchema,
    body: jsonBody(financeBudgetDefaultInputSchema),
  },
  responses: {
    200: jsonContent(financeBudgetMonthSchema, 'Orçamento do mês inicial.'),
    default: errorResponse,
  },
});

const budgetSetMonth = createRoute({
  method: 'put',
  path: '/api/v1/finance/budgets/{month}/{categoryId}',
  tags,
  summary: 'Define (ou remove, com nulo) o ajuste de orçamento de um mês',
  request: { params: budgetMonthParamsSchema, body: jsonBody(financeBudgetMonthInputSchema) },
  responses: {
    200: jsonContent(financeBudgetMonthSchema, 'Orçamento do mês ajustado.'),
    default: errorResponse,
  },
});

/* ---------------------------------------------------------------------------------------------
 * Painéis e visão geral (2.8 e 7.1)
 * ------------------------------------------------------------------------------------------- */

const categoriesReport = createRoute({
  method: 'get',
  path: '/api/v1/finance/reports/categories',
  tags,
  summary: 'Gastos por categoria no mês, maior primeiro, com o detalhe das subcategorias',
  request: { query: financeCategoriesReportQuerySchema },
  responses: {
    200: jsonContent(financeCategoriesReportSchema, 'Gastos por categoria.'),
    default: errorResponse,
  },
});

const incomeExpenseReport = createRoute({
  method: 'get',
  path: '/api/v1/finance/reports/income-expense',
  tags,
  summary: 'Receita × despesa por mês (até 12 meses), sem transferência nem ajuste',
  request: { query: financeIncomeExpenseQuerySchema },
  responses: {
    200: jsonContent(financeIncomeExpenseReportSchema, 'Receita × despesa.'),
    default: errorResponse,
  },
});

const netWorthReport = createRoute({
  method: 'get',
  path: '/api/v1/finance/reports/net-worth',
  tags,
  summary: 'Patrimônio líquido no fim de cada mês (janela de até 60 meses)',
  request: { query: financeNetWorthQuerySchema },
  responses: {
    200: jsonContent(financeNetWorthReportSchema, 'Patrimônio líquido.'),
    default: errorResponse,
  },
});

const monthProjectionReport = createRoute({
  method: 'get',
  path: '/api/v1/finance/reports/month-projection',
  tags,
  summary: 'Projeção do mês: efetivado, previstos, recorrências e média dos últimos 3 meses',
  request: { query: financeMonthProjectionQuerySchema },
  responses: {
    200: jsonContent(financeMonthProjectionSchema, 'Projeção do mês.'),
    default: errorResponse,
  },
});

const topExpensesReport = createRoute({
  method: 'get',
  path: '/api/v1/finance/reports/top-expenses',
  tags,
  summary: 'As maiores despesas do período (até 10)',
  request: { query: financeTopExpensesQuerySchema },
  responses: {
    200: jsonContent(financeTopExpensesReportSchema, 'Maiores gastos.'),
    default: errorResponse,
  },
});

const cashFlowReport = createRoute({
  method: 'get',
  path: '/api/v1/finance/reports/cash-flow',
  tags,
  summary: 'Saldo dia a dia dos próximos dias (padrão 90, janela de até 365 dias)',
  request: { query: financeCashFlowQuerySchema },
  responses: {
    200: jsonContent(financeCashFlowReportSchema, 'Fluxo de caixa futuro.'),
    default: errorResponse,
  },
});

const overview = createRoute({
  method: 'get',
  path: '/api/v1/finance/overview',
  tags,
  summary: 'Visão geral da tela em uma chamada: saldos, mês, orçamento, vencimentos e faturas',
  request: { query: financeOverviewQuerySchema },
  responses: {
    200: jsonContent(financeOverviewSchema, 'Visão geral de Finanças.'),
    default: errorResponse,
  },
});

/** Registro das rotas de recorrências, orçamento e painéis. */
export function registerFinancePlanningRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(recurrenceList, (c) =>
    c.json(vault.services.financeRecurrences.list(ctxOf(c, vault)), 200),
  );
  app.openapi(recurrenceCreate, (c) =>
    c.json(vault.services.financeRecurrences.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(recurrenceGet, (c) =>
    c.json(vault.services.financeRecurrences.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(recurrenceUpdate, (c) =>
    c.json(
      vault.services.financeRecurrences.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(recurrencePause, (c) =>
    c.json(vault.services.financeRecurrences.pause(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(recurrenceResume, (c) =>
    c.json(vault.services.financeRecurrences.resume(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(recurrenceSkip, (c) =>
    c.json(
      vault.services.financeRecurrences.skip(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json').day,
      ),
      200,
    ),
  );
  app.openapi(recurrenceDelete, (c) => {
    vault.services.financeRecurrences.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
  app.openapi(subscriptionList, (c) =>
    c.json(vault.services.financeRecurrences.subscriptions(ctxOf(c, vault)), 200),
  );

  app.openapi(budgetMonth, (c) =>
    c.json(vault.services.financeBudgets.month(ctxOf(c, vault), c.req.valid('param').month), 200),
  );
  // `/finance/budgets/default/{categoryId}` antes de `/finance/budgets/{month}/{categoryId}`:
  // `default` não é um mês.
  app.openapi(budgetSetDefault, (c) =>
    c.json(
      vault.services.financeBudgets.setDefault(
        ctxOf(c, vault),
        c.req.valid('param').categoryId,
        c.req.valid('json').amountCents,
        c.req.valid('json').startMonth,
      ),
      200,
    ),
  );
  app.openapi(budgetSetMonth, (c) =>
    c.json(
      vault.services.financeBudgets.setMonth(
        ctxOf(c, vault),
        c.req.valid('param').categoryId,
        c.req.valid('param').month,
        c.req.valid('json').amountCents,
      ),
      200,
    ),
  );

  app.openapi(categoriesReport, (c) =>
    c.json(
      vault.services.financeReports.categories(ctxOf(c, vault), c.req.valid('query').month),
      200,
    ),
  );
  app.openapi(incomeExpenseReport, (c) =>
    c.json(vault.services.financeReports.incomeExpense(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(netWorthReport, (c) =>
    c.json(vault.services.financeReports.netWorth(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(monthProjectionReport, (c) =>
    c.json(
      vault.services.financeReports.monthProjection(ctxOf(c, vault), c.req.valid('query')),
      200,
    ),
  );
  app.openapi(topExpensesReport, (c) =>
    c.json(vault.services.financeReports.topExpenses(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(cashFlowReport, (c) =>
    c.json(vault.services.financeReports.cashFlow(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(overview, (c) =>
    c.json(vault.services.financeReports.overview(ctxOf(c, vault), c.req.valid('query')), 200),
  );
}
