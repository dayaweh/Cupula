import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  daySchema,
  journalDaySchema,
  journalDaySummarySchema,
  journalDayUpdateInputSchema,
  monthSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['journal'];

const journalMonthQuerySchema = z.strictObject({ month: monthSchema });
const journalDayParamsSchema = z.strictObject({ day: daySchema });

const journalMonth = createRoute({
  method: 'get',
  path: '/api/v1/journal',
  tags,
  summary: 'Calendário do diário no mês',
  request: { query: journalMonthQuerySchema },
  responses: {
    200: jsonContent(z.object({ items: z.array(journalDaySchema) }), 'Dias do mês.'),
    default: errorResponse,
  },
});

const journalDay = createRoute({
  method: 'get',
  path: '/api/v1/journal/{day}',
  tags,
  summary: 'O dia do diário, vazio se ainda não existe',
  request: { params: journalDayParamsSchema },
  responses: { 200: jsonContent(journalDaySchema, 'Dia do diário.'), default: errorResponse },
});

const journalOpen = createRoute({
  method: 'post',
  path: '/api/v1/journal/{day}/open',
  tags,
  summary: 'Abre o dia: cria a nota na coleção "Diário" e liga em `journal_days`',
  request: { params: journalDayParamsSchema },
  responses: {
    200: jsonContent(
      z.object({ pageId: z.uuid(), day: daySchema }),
      'Nota do dia criada ou religada.',
    ),
    default: errorResponse,
  },
});

const journalUpdate = createRoute({
  method: 'put',
  path: '/api/v1/journal/{day}',
  tags,
  summary: 'Grava humor, estrela e destaque do dia',
  request: { params: journalDayParamsSchema, body: jsonBody(journalDayUpdateInputSchema) },
  responses: { 200: jsonContent(journalDaySchema, 'Dia alterado.'), default: errorResponse },
});

const journalSummary = createRoute({
  method: 'get',
  path: '/api/v1/journal/{day}/summary',
  tags,
  summary: 'Painel "O dia": agenda, tarefas feitas, hábitos, gastos, viagens e sonhos',
  request: { params: journalDayParamsSchema },
  responses: {
    200: jsonContent(journalDaySummarySchema, 'Resumo do dia.'),
    default: errorResponse,
  },
});

export function registerJournalRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(journalMonth, (c) =>
    c.json(vault.services.journal.month(ctxOf(c, vault), c.req.valid('query').month), 200),
  );
  app.openapi(journalDay, (c) =>
    c.json(vault.services.journal.get(ctxOf(c, vault), c.req.valid('param').day), 200),
  );
  app.openapi(journalOpen, (c) =>
    c.json(vault.services.journal.open(ctxOf(c, vault), c.req.valid('param').day), 200),
  );
  app.openapi(journalUpdate, (c) =>
    c.json(
      vault.services.journal.update(ctxOf(c, vault), c.req.valid('param').day, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(journalSummary, (c) =>
    c.json(vault.services.journal.summary(ctxOf(c, vault), c.req.valid('param').day), 200),
  );
}
