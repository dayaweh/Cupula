import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  daySchema,
  idParamsSchema,
  routineCheckInputSchema,
  routineCreateInputSchema,
  routineDayListSchema,
  routineDayStatusSchema,
  routineDeleteResultSchema,
  routineDetailSchema,
  routineListSchema,
  routineStepsInputSchema,
  routineUpdateInputSchema,
} from '@cupula/contracts';
import type { CalendarSettings } from '@cupula/contracts';
import { DEFAULT_TIME_ZONE, formatDay } from '@cupula/domain';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

/**
 * Rotas HTTP de rotinas (contrato da fase 2, seções 4.5, 5.4, 6.4 e 9.3 C2).
 *
 * A ordem de registro é a do contrato: `/routines/today` vem antes de `/routines/{id}`, senão
 * `today` seria lida como identificador de rotina.
 *
 * Nenhuma rota fala com o banco: leitura e escrita passam pelo `RoutinesService`, que filtra
 * por usuário, confere `baseRevision` (409 com `details.currentRevision`) e aceita só dias de
 * marcação a até um ano de hoje (400). `GET /routines` é lista curta (teto de 50, 5.4), por
 * isso não pagina; o estado de um dia vem por `GET /routines/today`.
 */

const tags = ['routines'];

/** `GET /routines/today` aceita o dia; ausente, vale hoje no fuso do usuário. */
const routineTodayQuerySchema = z.strictObject({ date: daySchema.optional() });

/**
 * Dia de hoje quando a rota não recebe `date`. O fuso vem do bloco `calendar` das
 * preferências (3.6) — que é a forma de editar `users.timezone` — e, enquanto a pessoa não
 * trocar o padrão do produto, é o fuso padrão da casa. A rota não lê o banco: quem responde é
 * o `SettingsService`, e `formatDay` é puro.
 */
function dayOrDefault(
  now: number,
  calendar: CalendarSettings,
  requested: string | undefined,
): string {
  if (requested !== undefined) {
    return requested;
  }
  const timeZone = calendar.timeZone ?? DEFAULT_TIME_ZONE;
  return formatDay(now, timeZone);
}

const routineList = createRoute({
  method: 'get',
  path: '/api/v1/routines',
  tags,
  summary: 'Lista as rotinas com os passos (lista curta, até 50)',
  responses: { 200: jsonContent(routineListSchema, 'Rotinas.'), default: errorResponse },
});

const routineCreate = createRoute({
  method: 'post',
  path: '/api/v1/routines',
  tags,
  summary: 'Cria uma rotina (horário, dias da semana, lembrete e nota)',
  request: { body: jsonBody(routineCreateInputSchema) },
  responses: { 201: jsonContent(routineDetailSchema, 'Rotina criada.'), default: errorResponse },
});

const routineToday = createRoute({
  method: 'get',
  path: '/api/v1/routines/today',
  tags,
  summary: 'Rotinas ativas no dia, com o estado dos passos',
  request: { query: routineTodayQuerySchema },
  responses: {
    200: jsonContent(routineDayListSchema, 'Rotinas do dia.'),
    default: errorResponse,
  },
});

const routineGet = createRoute({
  method: 'get',
  path: '/api/v1/routines/{id}',
  tags,
  summary: 'Detalhe da rotina, com os passos',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(routineDetailSchema, 'Rotina.'), default: errorResponse },
});

const routineUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/routines/{id}',
  tags,
  summary: 'Altera a rotina com revisão otimista (409 com `details.currentRevision`)',
  request: { params: idParamsSchema, body: jsonBody(routineUpdateInputSchema) },
  responses: { 200: jsonContent(routineDetailSchema, 'Rotina alterada.'), default: errorResponse },
});

const routineSteps = createRoute({
  method: 'put',
  path: '/api/v1/routines/{id}/steps',
  tags,
  summary: 'Substitui a lista de passos da rotina, na ordem final',
  request: { params: idParamsSchema, body: jsonBody(routineStepsInputSchema) },
  responses: {
    200: jsonContent(routineDetailSchema, 'Rotina com os passos novos.'),
    default: errorResponse,
  },
});

const routineCheck = createRoute({
  method: 'post',
  path: '/api/v1/routines/{id}/check',
  tags,
  summary: 'Marca ou desmarca um passo no dia (idempotente por passo e dia)',
  request: { params: idParamsSchema, body: jsonBody(routineCheckInputSchema) },
  responses: {
    200: jsonContent(routineDayStatusSchema, 'Estado da rotina no dia.'),
    default: errorResponse,
  },
});

const routineDelete = createRoute({
  method: 'delete',
  path: '/api/v1/routines/{id}',
  tags,
  summary: 'Exclui a rotina',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(routineDeleteResultSchema, 'Rotina excluída.'),
    default: errorResponse,
  },
});

/** Registro das rotas de rotinas, na ordem do contrato (`/today` antes de `{id}`). */
export function registerRoutineRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(routineList, (c) => c.json(vault.services.routines.list(ctxOf(c, vault)), 200));
  app.openapi(routineCreate, (c) =>
    c.json(vault.services.routines.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  // `/routines/today` antes de `/routines/{id}`.
  app.openapi(routineToday, (c) => {
    const ctx = ctxOf(c, vault);
    const day = dayOrDefault(
      ctx.now(),
      vault.services.settings.get(ctx).calendar,
      c.req.valid('query').date,
    );
    return c.json(vault.services.routines.day(ctx, day), 200);
  });

  app.openapi(routineGet, (c) =>
    c.json(vault.services.routines.get(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
  app.openapi(routineUpdate, (c) =>
    c.json(
      vault.services.routines.update(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(routineSteps, (c) =>
    c.json(
      vault.services.routines.replaceSteps(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(routineCheck, (c) =>
    c.json(
      vault.services.routines.check(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(routineDelete, (c) => {
    vault.services.routines.delete(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
