import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import { addDays, formatDay, weekdayOfDay, DEFAULT_TIME_ZONE } from '@cupula/domain';
import type { Ctx } from '@cupula/domain';
import {
  daySchema,
  focusListSchema,
  focusMarkInputSchema,
  idParamsSchema,
  okSchema,
  weekStartSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['tasks'];

const focusListQuerySchema = z.strictObject({
  weekStart: daySchema.optional(),
});
const focusDeleteQuerySchema = z.strictObject({ weekStart: weekStartSchema });

const focusList = createRoute({
  method: 'get',
  path: '/api/v1/tasks/focus',
  tags,
  summary: 'Tarefas em foco na semana, com a contagem para o aviso acima de cinco',
  request: { query: focusListQuerySchema },
  responses: { 200: jsonContent(focusListSchema, 'Foco da semana.'), default: errorResponse },
});

const focusMark = createRoute({
  method: 'put',
  path: '/api/v1/tasks/{id}/focus',
  tags,
  summary: 'Marca a tarefa aberta no foco da semana',
  request: { params: idParamsSchema, body: jsonBody(focusMarkInputSchema) },
  responses: { 200: jsonContent(okSchema, 'Foco marcado.'), default: errorResponse },
});

const focusUnmark = createRoute({
  method: 'delete',
  path: '/api/v1/tasks/{id}/focus',
  tags,
  summary: 'Solta a tarefa do foco da semana',
  request: { params: idParamsSchema, query: focusDeleteQuerySchema },
  responses: { 200: jsonContent(okSchema, 'Foco solto.'), default: errorResponse },
});

function currentWeek(ctx: Ctx, vaultRoute: RouteDeps['vault']): string {
  const zone = vaultRoute.services.settings.get(ctx).calendar.timeZone ?? DEFAULT_TIME_ZONE;
  const day = formatDay(ctx.now(), zone);
  return addDays(day, -((weekdayOfDay(day) + 6) % 7));
}

export function registerFocusRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(focusList, (c) => {
    const ctx = ctxOf(c, vault);
    const { weekStart } = c.req.valid('query');
    return c.json(vault.services.taskFocus.list(ctx, weekStart ?? currentWeek(ctx, vault)), 200);
  });
  app.openapi(focusMark, (c) => {
    vault.services.taskFocus.mark(
      ctxOf(c, vault),
      c.req.valid('param').id,
      c.req.valid('json').weekStart,
    );
    return c.json(OK, 200);
  });
  app.openapi(focusUnmark, (c) => {
    vault.services.taskFocus.unmark(
      ctxOf(c, vault),
      c.req.valid('param').id,
      c.req.valid('query').weekStart,
    );
    return c.json(OK, 200);
  });
}
