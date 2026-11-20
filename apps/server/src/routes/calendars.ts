import { createRoute } from '@hono/zod-openapi';
import {
  calendarCreateInputSchema,
  calendarDeleteResultSchema,
  calendarListSchema,
  calendarOrderInputSchema,
  calendarSchema,
  calendarUpdateInputSchema,
  idParamsSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

const tags = ['calendars'];

const calendarList = createRoute({
  method: 'get',
  path: '/api/v1/calendars',
  tags,
  summary: 'Lista os calendários do usuário (lista curta, até 20)',
  responses: { 200: jsonContent(calendarListSchema, 'Calendários.'), default: errorResponse },
});

const calendarCreate = createRoute({
  method: 'post',
  path: '/api/v1/calendars',
  tags,
  summary: 'Cria um calendário (nome, paleta e padrão)',
  request: { body: jsonBody(calendarCreateInputSchema) },
  responses: {
    201: jsonContent(calendarSchema, 'Calendário criado.'),
    default: errorResponse,
  },
});

const calendarOrder = createRoute({
  method: 'put',
  path: '/api/v1/calendars/order',
  tags,
  summary: 'Reordena os calendários (lista completa de ids, na ordem final)',
  request: { body: jsonBody(calendarOrderInputSchema) },
  responses: {
    200: jsonContent(calendarListSchema, 'Calendários na nova ordem.'),
    default: errorResponse,
  },
});

const calendarUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/calendars/{id}',
  tags,
  summary: 'Altera nome, paleta, visibilidade ou padrão do calendário',
  request: { params: idParamsSchema, body: jsonBody(calendarUpdateInputSchema) },
  responses: {
    200: jsonContent(calendarSchema, 'Calendário alterado.'),
    default: errorResponse,
  },
});

const calendarDelete = createRoute({
  method: 'delete',
  path: '/api/v1/calendars/{id}',
  tags,
  summary: 'Exclui o calendário vazio (409 com a contagem quando ainda tem evento)',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(calendarDeleteResultSchema, 'Calendário excluído.'),
    default: errorResponse,
  },
});

export function registerCalendarRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(calendarList, (c) => c.json(vault.services.calendars.list(ctxOf(c, vault)), 200));
  app.openapi(calendarCreate, (c) =>
    c.json(vault.services.calendars.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(calendarOrder, (c) =>
    c.json(vault.services.calendars.reorder(ctxOf(c, vault), c.req.valid('json')), 200),
  );

  app.openapi(calendarUpdate, (c) =>
    c.json(
      vault.services.calendars.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(calendarDelete, (c) =>
    c.json(vault.services.calendars.delete(ctxOf(c, vault), c.req.valid('param').id), 200),
  );
}
