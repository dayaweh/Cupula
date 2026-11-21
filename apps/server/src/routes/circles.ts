import { createRoute } from '@hono/zod-openapi';
import {
  circleCreateInputSchema,
  circleDeleteResultSchema,
  circleListSchema,
  circleOrderInputSchema,
  circleSchema,
  circleUpdateInputSchema,
  idParamsSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['circles'];

const circleList = createRoute({
  method: 'get',
  path: '/api/v1/circles',
  tags,
  summary: 'Lista os círculos na ordem, com quantas pessoas em cada um',
  responses: { 200: jsonContent(circleListSchema, 'Círculos.'), default: errorResponse },
});

const circleCreate = createRoute({
  method: 'post',
  path: '/api/v1/circles',
  tags,
  summary: 'Cria um círculo (nome único por dono e uma das oito paletas)',
  request: { body: jsonBody(circleCreateInputSchema) },
  responses: { 201: jsonContent(circleSchema, 'Círculo criado.'), default: errorResponse },
});

const circleOrder = createRoute({
  method: 'put',
  path: '/api/v1/circles/order',
  tags,
  summary: 'Reordena os círculos numa escrita só (lista completa de ids)',
  request: { body: jsonBody(circleOrderInputSchema) },
  responses: {
    200: jsonContent(circleListSchema, 'Círculos na nova ordem.'),
    default: errorResponse,
  },
});

const circleUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/circles/{id}',
  tags,
  summary: 'Renomeia ou recolore o círculo com revisão otimista',
  request: { params: idParamsSchema, body: jsonBody(circleUpdateInputSchema) },
  responses: { 200: jsonContent(circleSchema, 'Círculo alterado.'), default: errorResponse },
});

const circleDelete = createRoute({
  method: 'delete',
  path: '/api/v1/circles/{id}',
  tags,
  summary: 'Apaga o círculo e os vínculos; as pessoas ficam (com desfazer)',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(circleDeleteResultSchema, 'Círculo excluído.'),
    default: errorResponse,
  },
});

export function registerCircleRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(circleList, (c) => c.json(vault.services.circles.list(ctxOf(c, vault)), 200));
  app.openapi(circleCreate, (c) =>
    c.json(vault.services.circles.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(circleOrder, (c) =>
    c.json(vault.services.circles.reorder(ctxOf(c, vault), c.req.valid('json').ids), 200),
  );
  app.openapi(circleUpdate, (c) => {
    const { baseRevision, name, palette } = c.req.valid('json');
    return c.json(
      vault.services.circles.update(ctxOf(c, vault), c.req.valid('param').id, baseRevision, {
        ...(name === undefined ? {} : { name }),
        ...(palette === undefined ? {} : { palette }),
      }),
      200,
    );
  });
  app.openapi(circleDelete, (c) =>
    c.json(vault.services.circles.remove(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
}
