import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  okSchema,
  travelBudgetInputSchema,
  travelBudgetSummarySchema,
  travelExpenseCreateInputSchema,
  travelExpenseListQuerySchema,
  travelExpenseListSchema,
  travelExpenseParamsSchema,
  travelExpenseRateInputSchema,
  travelExpenseSchema,
  travelExpenseUpdateInputSchema,
  travelRateQuerySchema,
  travelRateRefreshInputSchema,
  travelRateSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['travel'];
const travelTripParams = z.strictObject({ id: z.uuid() });

const rateGet = createRoute({
  method: 'get',
  path: '/api/v1/travel/rates',
  tags,
  summary: 'Cotação do dia pelo cache, com a última guardada quando a fonte falha',
  request: { query: travelRateQuerySchema },
  responses: { 200: jsonContent(travelRateSchema, 'Cotação.'), default: errorResponse },
});

const rateRefresh = createRoute({
  method: 'post',
  path: '/api/v1/travel/rates/refresh',
  tags,
  summary: 'Força a coleta do par e do dia',
  request: { body: jsonBody(travelRateRefreshInputSchema) },
  responses: { 200: jsonContent(travelRateSchema, 'Cotação.'), default: errorResponse },
});

const budgetGet = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/budget',
  tags,
  summary: 'Planejado, previsto e realizado por categoria, total e quem pagou',
  request: { params: travelTripParams },
  responses: {
    200: jsonContent(travelBudgetSummarySchema, 'Orçamento.'),
    default: errorResponse,
  },
});

const budgetPut = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/{id}/budget',
  tags,
  summary: 'Grava o total e as seis categorias do orçamento',
  request: { params: travelTripParams, body: jsonBody(travelBudgetInputSchema) },
  responses: {
    200: jsonContent(travelBudgetSummarySchema, 'Orçamento gravado.'),
    default: errorResponse,
  },
});

const expenseList = createRoute({
  method: 'get',
  path: '/api/v1/travel/trips/{id}/expenses',
  tags,
  summary: 'Lista os gastos da viagem por cursor',
  request: { params: travelTripParams, query: travelExpenseListQuerySchema },
  responses: { 200: jsonContent(travelExpenseListSchema, 'Gastos.'), default: errorResponse },
});

const expenseCreate = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/expenses',
  tags,
  summary: 'Cria o gasto e o lançamento no Finanças na mesma transação',
  request: { params: travelTripParams, body: jsonBody(travelExpenseCreateInputSchema) },
  responses: { 201: jsonContent(travelExpenseSchema, 'Gasto criado.'), default: errorResponse },
});

const expenseUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/travel/trips/{id}/expenses/{expenseId}',
  tags,
  summary: 'Edita o gasto e atualiza o lançamento',
  request: {
    params: travelExpenseParamsSchema,
    body: jsonBody(travelExpenseUpdateInputSchema),
  },
  responses: { 200: jsonContent(travelExpenseSchema, 'Gasto alterado.'), default: errorResponse },
});

const expenseDelete = createRoute({
  method: 'delete',
  path: '/api/v1/travel/trips/{id}/expenses/{expenseId}',
  tags,
  summary: 'Apaga o gasto e o lançamento com desfazer',
  request: { params: travelExpenseParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Gasto apagado.'), default: errorResponse },
});

const expenseRate = createRoute({
  method: 'put',
  path: '/api/v1/travel/trips/{id}/expenses/{expenseId}/rate',
  tags,
  summary: 'Corrige a taxa do gasto à mão',
  request: {
    params: travelExpenseParamsSchema,
    body: jsonBody(travelExpenseRateInputSchema),
  },
  responses: { 200: jsonContent(travelExpenseSchema, 'Taxa corrigida.'), default: errorResponse },
});

const expenseTransaction = createRoute({
  method: 'post',
  path: '/api/v1/travel/trips/{id}/expenses/{expenseId}/transaction',
  tags,
  summary: 'Recria o lançamento que sumiu por fora',
  request: { params: travelExpenseParamsSchema },
  responses: {
    200: jsonContent(travelExpenseSchema, 'Lançamento recriado.'),
    default: errorResponse,
  },
});

export function registerTravelMoneyRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(rateGet, async (c) => {
    const { currency, day } = c.req.valid('query');
    return c.json(
      await vault.services.travelMoney.rates(ctxOf(c, vault), {
        currency,
        ...(day === undefined ? {} : { day }),
      }),
      200,
    );
  });
  app.openapi(rateRefresh, async (c) => {
    const { currency, day } = c.req.valid('json');
    return c.json(
      await vault.services.travelMoney.refreshRate(ctxOf(c, vault), {
        currency,
        ...(day === undefined ? {} : { day }),
      }),
      200,
    );
  });

  app.openapi(budgetGet, (c) =>
    c.json(vault.services.travelMoney.budget(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(budgetPut, (c) => {
    const ctx = ctxOf(c, vault);
    const { id } = c.req.valid('param');
    const { totalCents, categories } = c.req.valid('json');
    let summary = vault.services.travelMoney.setTotal(ctx, id, totalCents);
    for (const category of categories) {
      summary = vault.services.travelMoney.setBudget(
        ctx,
        id,
        category.category,
        category.plannedCents,
      );
    }
    return c.json(summary, 200);
  });

  app.openapi(expenseList, (c) =>
    c.json(
      vault.services.travelMoney.listExpenses(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('query'),
      ),
      200,
    ),
  );
  app.openapi(expenseCreate, async (c) =>
    c.json(
      await vault.services.travelMoney.createExpense(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );
  app.openapi(expenseUpdate, async (c) => {
    const { baseRevision, ...patch } = c.req.valid('json');
    const { id, expenseId } = c.req.valid('param');
    return c.json(
      await vault.services.travelMoney.updateExpense(
        ctxOf(c, vault),
        id,
        expenseId,
        baseRevision,
        patch,
      ),
      200,
    );
  });
  app.openapi(expenseDelete, (c) => {
    const { id, expenseId } = c.req.valid('param');
    vault.services.travelMoney.removeExpense(ctxOf(c, vault), id, expenseId);
    return c.json(OK, 200);
  });
  app.openapi(expenseRate, (c) => {
    const { rateScaled, baseRevision } = c.req.valid('json');
    const { id, expenseId } = c.req.valid('param');
    return c.json(
      vault.services.travelMoney.manualRate(
        ctxOf(c, vault),
        id,
        expenseId,
        rateScaled,
        baseRevision,
      ),
      200,
    );
  });
  app.openapi(expenseTransaction, (c) => {
    const { id, expenseId } = c.req.valid('param');
    return c.json(
      vault.services.travelMoney.recreateTransaction(ctxOf(c, vault), id, expenseId),
      200,
    );
  });
}
