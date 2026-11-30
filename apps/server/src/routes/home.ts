import { createRoute } from '@hono/zod-openapi';
import { homeFinanceSchema, homeGoalsSchema } from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonContent } from '../http.ts';

const tags = ['home'];

const homeFinance = createRoute({
  method: 'get',
  path: '/api/v1/home/finance',
  tags,
  summary: 'Cartão "Finanças do mês", ou 204 sem conta',
  responses: {
    200: jsonContent(homeFinanceSchema, 'Finanças do mês.'),
    204: { description: 'Sem conta financeira.' },
    default: errorResponse,
  },
});

const homeGoals = createRoute({
  method: 'get',
  path: '/api/v1/home/goals',
  tags,
  summary: 'Cartão "Metas em andamento": até três metas ativas',
  responses: { 200: jsonContent(homeGoalsSchema, 'Metas em andamento.'), default: errorResponse },
});

export function registerHomeRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(homeFinance, (c) => {
    const finance = vault.services.home.finance(ctxOf(c, vault));
    return finance === null ? c.body(null, 204) : c.json(finance, 200);
  });
  app.openapi(homeGoals, (c) => c.json(vault.services.home.goals(ctxOf(c, vault)), 200));
}
