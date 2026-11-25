import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  lifeWheelMonthSchema,
  lifeWheelRangeQuerySchema,
  lifeWheelSaveInputSchema,
  lifeWheelWithDreamsSchema,
  monthSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['life-wheel'];

const lifeWheelMonthParamsSchema = z.strictObject({ month: monthSchema });

const lifeWheelRange = createRoute({
  method: 'get',
  path: '/api/v1/life-wheel',
  tags,
  summary: 'Avaliações da Roda da Vida no intervalo, na ordem das áreas (até 24 meses)',
  request: { query: lifeWheelRangeQuerySchema },
  responses: {
    200: jsonContent(lifeWheelWithDreamsSchema, 'Meses da Roda.'),
    default: errorResponse,
  },
});

const lifeWheelSave = createRoute({
  method: 'put',
  path: '/api/v1/life-wheel/{month}',
  tags,
  summary: 'Substitui a avaliação do mês (nota 0–10 por área e nota de texto opcional)',
  request: { params: lifeWheelMonthParamsSchema, body: jsonBody(lifeWheelSaveInputSchema) },
  responses: {
    200: jsonContent(lifeWheelMonthSchema, 'Avaliação do mês.'),
    default: errorResponse,
  },
});

export function registerLifeWheelRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(lifeWheelRange, (c) => {
    const { from, to } = c.req.valid('query');
    const ctx = ctxOf(c, vault);
    return c.json(
      {
        ...vault.services.lifeWheel.range(ctx, from, to),
        dreamCounts: vault.services.lifeAreas.dreamCounts(ctx),
      },
      200,
    );
  });
  app.openapi(lifeWheelSave, (c) =>
    c.json(
      vault.services.lifeWheel.save(
        ctxOf(c, vault),
        c.req.valid('param').month,
        c.req.valid('json'),
      ),
      200,
    ),
  );
}
