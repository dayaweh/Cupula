import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import { yearSummarySchema } from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonContent } from '../http.ts';

const tags = ['year'];

const yearParamsSchema = z.strictObject({ year: z.coerce.number().int() });

const yearRead = createRoute({
  method: 'get',
  path: '/api/v1/year/{year}',
  tags,
  summary: '"Meu ano": números, listas, humor, notas e destaques do ano',
  request: { params: yearParamsSchema },
  responses: { 200: jsonContent(yearSummarySchema, 'Resumo do ano.'), default: errorResponse },
});

export function registerYearRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(yearRead, (c) =>
    c.json(vault.services.yearSummary.read(ctxOf(c, vault), c.req.valid('param').year), 200),
  );
}
