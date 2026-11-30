import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  daySchema,
  MIN_YEAR,
  reviewCompleteInputSchema,
  reviewSummarySchema,
  weeklyReviewSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['reviews'];

const reviewParamsSchema = z.strictObject({ weekStart: daySchema });
const reviewYearQuerySchema = z.strictObject({
  year: z.coerce.number().int().min(MIN_YEAR),
});
const reviewListSchema = z.object({ items: z.array(weeklyReviewSchema) });
const reviewPendingSchema = z.object({ weekStart: z.string() });

const reviewPending = createRoute({
  method: 'get',
  path: '/api/v1/reviews/pending',
  tags,
  summary: 'Semana pendente de revisão, ou 204 quando não há',
  responses: {
    200: jsonContent(reviewPendingSchema, 'Semana pendente.'),
    204: { description: 'Sem revisão pendente.' },
    default: errorResponse,
  },
});

const reviewList = createRoute({
  method: 'get',
  path: '/api/v1/reviews',
  tags,
  summary: 'Revisões do ano',
  request: { query: reviewYearQuerySchema },
  responses: { 200: jsonContent(reviewListSchema, 'Revisões.'), default: errorResponse },
});

const reviewGet = createRoute({
  method: 'get',
  path: '/api/v1/reviews/{weekStart}',
  tags,
  summary: 'Uma revisão da semana',
  request: { params: reviewParamsSchema },
  responses: { 200: jsonContent(weeklyReviewSchema, 'Revisão.'), default: errorResponse },
});

const reviewSummary = createRoute({
  method: 'get',
  path: '/api/v1/reviews/{weekStart}/summary',
  tags,
  summary: 'Números dos passos 1 a 3 e o foco que sobrou',
  request: { params: reviewParamsSchema },
  responses: { 200: jsonContent(reviewSummarySchema, 'Resumo da semana.'), default: errorResponse },
});

const reviewComplete = createRoute({
  method: 'post',
  path: '/api/v1/reviews/{weekStart}/complete',
  tags,
  summary: 'Conclui a revisão, grava a nota e aplica o foco da semana seguinte',
  request: { params: reviewParamsSchema, body: jsonBody(reviewCompleteInputSchema) },
  responses: { 200: jsonContent(weeklyReviewSchema, 'Revisão concluída.'), default: errorResponse },
});

const reviewSkip = createRoute({
  method: 'post',
  path: '/api/v1/reviews/{weekStart}/skip',
  tags,
  summary: 'Pula a semana sem criar nota',
  request: { params: reviewParamsSchema },
  responses: { 200: jsonContent(weeklyReviewSchema, 'Revisão pulada.'), default: errorResponse },
});

export function registerReviewRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(reviewPending, (c) => {
    const pending = vault.services.weeklyReviews.pending(ctxOf(c, vault));
    return pending === null ? c.body(null, 204) : c.json(pending, 200);
  });
  app.openapi(reviewList, (c) =>
    c.json(vault.services.weeklyReviews.list(ctxOf(c, vault), c.req.valid('query').year), 200),
  );
  app.openapi(reviewGet, (c) =>
    c.json(vault.services.weeklyReviews.get(ctxOf(c, vault), c.req.valid('param').weekStart), 200),
  );
  app.openapi(reviewSummary, (c) =>
    c.json(
      vault.services.weeklyReviews.summary(ctxOf(c, vault), c.req.valid('param').weekStart),
      200,
    ),
  );
  app.openapi(reviewComplete, (c) =>
    c.json(
      vault.services.weeklyReviews.complete(
        ctxOf(c, vault),
        c.req.valid('param').weekStart,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(reviewSkip, (c) =>
    c.json(vault.services.weeklyReviews.skip(ctxOf(c, vault), c.req.valid('param').weekStart), 200),
  );
}
