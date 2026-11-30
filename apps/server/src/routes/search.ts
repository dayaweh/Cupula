import { createRoute } from '@hono/zod-openapi';
import {
  idParamsSchema,
  okSchema,
  searchRecentCreateInputSchema,
  searchRecentListSchema,
  searchRecentSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['search'];

const recentList = createRoute({
  method: 'get',
  path: '/api/v1/search/recents',
  tags,
  summary: 'As dez buscas recentes',
  responses: {
    200: jsonContent(searchRecentListSchema, 'Buscas recentes.'),
    default: errorResponse,
  },
});

const recentCreate = createRoute({
  method: 'post',
  path: '/api/v1/search/recents',
  tags,
  summary: 'Grava a busca recente, normalizada por `query_key`',
  request: { body: jsonBody(searchRecentCreateInputSchema) },
  responses: { 201: jsonContent(searchRecentSchema, 'Busca gravada.'), default: errorResponse },
});

const recentClear = createRoute({
  method: 'delete',
  path: '/api/v1/search/recents',
  tags,
  summary: 'Limpa todas as buscas recentes de verdade',
  responses: { 200: jsonContent(okSchema, 'Buscas limpas.'), default: errorResponse },
});

const recentDelete = createRoute({
  method: 'delete',
  path: '/api/v1/search/recents/{id}',
  tags,
  summary: 'Apaga uma busca recente',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Busca apagada.'), default: errorResponse },
});

export function registerSearchRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(recentList, (c) => c.json(vault.services.search.recents.list(ctxOf(c, vault)), 200));
  app.openapi(recentCreate, (c) =>
    c.json(vault.services.search.recents.add(ctxOf(c, vault), c.req.valid('json').query), 201),
  );
  app.openapi(recentClear, (c) => {
    vault.services.search.recents.clear(ctxOf(c, vault));
    return c.json(OK, 200);
  });
  app.openapi(recentDelete, (c) => {
    vault.services.search.recents.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
