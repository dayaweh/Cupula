import { createRoute } from '@hono/zod-openapi';
import {
  activityEntrySchema,
  activityListQuerySchema,
  activityPageSchema,
  idParamsSchema,
  lifeAreaCreateInputSchema,
  lifeAreaListSchema,
  lifeAreaOrderInputSchema,
  lifeAreaSchema,
  lifeAreaUpdateInputSchema,
  linkCreateInputSchema,
  linkListQuerySchema,
  linkListSchema,
  linkSchema,
  notificationListQuerySchema,
  notificationPageSchema,
  notificationSchema,
  okSchema,
  reminderCreateInputSchema,
  reminderListQuerySchema,
  reminderListSchema,
  reminderSchema,
  reminderUpdateInputSchema,
  searchQuerySchema,
  searchResultSchema,
  setTaggingsInputSchema,
  settingsPatchSchema,
  settingsSchema,
  tagCreateInputSchema,
  taggingsQuerySchema,
  taggingsSchema,
  tagListSchema,
  tagSchema,
  tagUpdateInputSchema,
} from '@cupula/contracts';
import { ctxOf, sessionOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const settingsGet = createRoute({
  method: 'get',
  path: '/api/v1/settings',
  tags: ['settings'],
  summary: 'Preferências',
  description:
    'Inclui o bloco `calendar` (fase 2, 3.6); o `timeZone` dele reflete `users.timezone`.',
  responses: { 200: jsonContent(settingsSchema, 'Preferências.'), default: errorResponse },
});

const settingsPatch = createRoute({
  method: 'patch',
  path: '/api/v1/settings',
  tags: ['settings'],
  summary: 'Altera preferências',
  description:
    'Aceita o bloco `calendar`; `calendar.timeZone` grava em `users.timezone` (3.6) e fuso fora da lista IANA é recusado (6.2).',
  request: { body: jsonBody(settingsPatchSchema) },
  responses: { 200: jsonContent(settingsSchema, 'Preferências.'), default: errorResponse },
});

const activityList = createRoute({
  method: 'get',
  path: '/api/v1/activity',
  tags: ['activity'],
  summary: 'Log de atividades, paginado por cursor',
  request: { query: activityListQuerySchema },
  responses: { 200: jsonContent(activityPageSchema, 'Página do log.'), default: errorResponse },
});

const activityUndo = createRoute({
  method: 'post',
  path: '/api/v1/activity/{id}/undo',
  tags: ['activity'],
  summary: 'Desfaz uma atividade',
  request: { params: idParamsSchema },
  responses: {
    200: jsonContent(activityEntrySchema, 'Entrada criada pelo desfazer.'),
    default: errorResponse,
  },
});

const tagList = createRoute({
  method: 'get',
  path: '/api/v1/tags',
  tags: ['tags'],
  summary: 'Lista as tags',
  responses: { 200: jsonContent(tagListSchema, 'Tags.'), default: errorResponse },
});

const tagCreate = createRoute({
  method: 'post',
  path: '/api/v1/tags',
  tags: ['tags'],
  summary: 'Cria uma tag',
  request: { body: jsonBody(tagCreateInputSchema) },
  responses: { 201: jsonContent(tagSchema, 'Tag criada.'), default: errorResponse },
});

const tagUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/tags/{id}',
  tags: ['tags'],
  summary: 'Altera uma tag',
  request: { params: idParamsSchema, body: jsonBody(tagUpdateInputSchema) },
  responses: { 200: jsonContent(tagSchema, 'Tag alterada.'), default: errorResponse },
});

const tagDelete = createRoute({
  method: 'delete',
  path: '/api/v1/tags/{id}',
  tags: ['tags'],
  summary: 'Exclui uma tag',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Tag excluída.'), default: errorResponse },
});

const taggingsGet = createRoute({
  method: 'get',
  path: '/api/v1/taggings',
  tags: ['tags'],
  summary: 'Tags de uma entidade',
  request: { query: taggingsQuerySchema },
  responses: { 200: jsonContent(taggingsSchema, 'Tags da entidade.'), default: errorResponse },
});

const taggingsPut = createRoute({
  method: 'put',
  path: '/api/v1/taggings',
  tags: ['tags'],
  summary: 'Substitui o conjunto de tags de uma entidade',
  request: { body: jsonBody(setTaggingsInputSchema) },
  responses: { 200: jsonContent(taggingsSchema, 'Tags da entidade.'), default: errorResponse },
});

const lifeAreaList = createRoute({
  method: 'get',
  path: '/api/v1/life-areas',
  tags: ['life-areas'],
  summary: 'Lista as áreas da vida',
  responses: { 200: jsonContent(lifeAreaListSchema, 'Áreas.'), default: errorResponse },
});

const lifeAreaCreate = createRoute({
  method: 'post',
  path: '/api/v1/life-areas',
  tags: ['life-areas'],
  summary: 'Cria uma área',
  request: { body: jsonBody(lifeAreaCreateInputSchema) },
  responses: { 201: jsonContent(lifeAreaSchema, 'Área criada.'), default: errorResponse },
});

const lifeAreaOrder = createRoute({
  method: 'put',
  path: '/api/v1/life-areas/order',
  tags: ['life-areas'],
  summary: 'Reordena as áreas (lista completa de ids, em uma transação)',
  request: { body: jsonBody(lifeAreaOrderInputSchema) },
  responses: {
    200: jsonContent(lifeAreaListSchema, 'Áreas na nova ordem.'),
    default: errorResponse,
  },
});

const lifeAreaUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/life-areas/{id}',
  tags: ['life-areas'],
  summary: 'Altera uma área',
  request: { params: idParamsSchema, body: jsonBody(lifeAreaUpdateInputSchema) },
  responses: { 200: jsonContent(lifeAreaSchema, 'Área alterada.'), default: errorResponse },
});

const lifeAreaDelete = createRoute({
  method: 'delete',
  path: '/api/v1/life-areas/{id}',
  tags: ['life-areas'],
  summary: 'Exclui uma área',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Área excluída.'), default: errorResponse },
});

const linkList = createRoute({
  method: 'get',
  path: '/api/v1/links',
  tags: ['links'],
  summary: 'Vínculos de uma entidade',
  request: { query: linkListQuerySchema },
  responses: { 200: jsonContent(linkListSchema, 'Vínculos.'), default: errorResponse },
});

const linkCreateBodySchema = linkCreateInputSchema.superRefine((value, ctx) => {
  if (
    value.relation === 'mentions' &&
    (value.sourceType === 'person' || value.targetType === 'person')
  ) {
    ctx.addIssue({
      code: 'custom',
      path: ['relation'],
      message: 'A menção de pessoa nasce só no conteúdo da nota.',
    });
  }
  if (value.relation === 'mentions' && value.targetType === 'dream') {
    ctx.addIssue({
      code: 'custom',
      path: ['relation'],
      message: 'A menção de sonho nasce só no conteúdo da nota.',
    });
  }
});

const linkCreate = createRoute({
  method: 'post',
  path: '/api/v1/links',
  tags: ['links'],
  summary: 'Cria um vínculo',
  request: { body: jsonBody(linkCreateBodySchema) },
  responses: { 201: jsonContent(linkSchema, 'Vínculo criado.'), default: errorResponse },
});

const linkDelete = createRoute({
  method: 'delete',
  path: '/api/v1/links/{id}',
  tags: ['links'],
  summary: 'Exclui um vínculo',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Vínculo excluído.'), default: errorResponse },
});

const reminderList = createRoute({
  method: 'get',
  path: '/api/v1/reminders',
  tags: ['reminders'],
  summary: 'Lista os lembretes',
  description:
    '`source` (`standalone`, `page`, `event`, `task`, `routine`) filtra pela origem, derivada de `entity_type` (fase 2, 5.5); `occurrenceAt` acompanha cada linha.',
  request: { query: reminderListQuerySchema },
  responses: { 200: jsonContent(reminderListSchema, 'Lembretes.'), default: errorResponse },
});

const reminderCreate = createRoute({
  method: 'post',
  path: '/api/v1/reminders',
  tags: ['reminders'],
  summary: 'Cria um lembrete',
  request: { body: jsonBody(reminderCreateInputSchema) },
  responses: { 201: jsonContent(reminderSchema, 'Lembrete criado.'), default: errorResponse },
});

const reminderUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/reminders/{id}',
  tags: ['reminders'],
  summary: 'Altera um lembrete',
  request: { params: idParamsSchema, body: jsonBody(reminderUpdateInputSchema) },
  responses: { 200: jsonContent(reminderSchema, 'Lembrete alterado.'), default: errorResponse },
});

const reminderDelete = createRoute({
  method: 'delete',
  path: '/api/v1/reminders/{id}',
  tags: ['reminders'],
  summary: 'Exclui um lembrete',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Lembrete excluído.'), default: errorResponse },
});

const notificationList = createRoute({
  method: 'get',
  path: '/api/v1/notifications',
  tags: ['notifications'],
  summary: 'Lista as notificações',
  description:
    '`link` vem montado pelo servidor a partir de ids e datas (fase 2, 2.14 e S13): evento, tarefa, rotina e bloco de nota abrem o item certo; nunca leva texto do usuário no caminho.',
  request: { query: notificationListQuerySchema },
  responses: {
    200: jsonContent(notificationPageSchema, 'Página de notificações.'),
    default: errorResponse,
  },
});

const notificationRead = createRoute({
  method: 'post',
  path: '/api/v1/notifications/{id}/read',
  tags: ['notifications'],
  summary: 'Marca uma notificação como lida',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(notificationSchema, 'Notificação.'), default: errorResponse },
});

const searchRoute = createRoute({
  method: 'get',
  path: '/api/v1/search',
  tags: ['search'],
  summary: 'Busca global',
  description:
    '`entityTypes` filtra por tipo; desde a fase 2, `event`, `task` e `routine` entram no índice (3.5) e a paleta abre o item pelo tipo.',
  request: { query: searchQuerySchema },
  responses: { 200: jsonContent(searchResultSchema, 'Resultados.'), default: errorResponse },
});

export function registerCoreRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(settingsGet, (c) => c.json(vault.services.settings.get(ctxOf(c, vault)), 200));
  app.openapi(settingsPatch, async (c) =>
    c.json(
      await vault.updateSettings(ctxOf(c, vault), sessionOf(c).sessionId, c.req.valid('json')),
      200,
    ),
  );

  app.openapi(activityList, (c) =>
    c.json(vault.services.activity.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(activityUndo, (c) =>
    c.json(vault.services.activity.undo(ctxOf(c, vault), c.req.valid('param').id), 200),
  );

  app.openapi(tagList, (c) => c.json(vault.services.tags.list(ctxOf(c, vault)), 200));
  app.openapi(tagCreate, (c) =>
    c.json(vault.services.tags.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(tagUpdate, (c) =>
    c.json(
      vault.services.tags.update(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(tagDelete, (c) => {
    vault.services.tags.delete(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
  app.openapi(taggingsGet, (c) =>
    c.json(vault.services.tags.listTaggings(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(taggingsPut, (c) =>
    c.json(vault.services.tags.setTaggings(ctxOf(c, vault), c.req.valid('json')), 200),
  );

  app.openapi(lifeAreaList, (c) => c.json(vault.services.lifeAreas.list(ctxOf(c, vault)), 200));
  app.openapi(lifeAreaCreate, (c) =>
    c.json(vault.services.lifeAreas.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(lifeAreaOrder, (c) =>
    c.json(vault.services.lifeAreas.reorder(ctxOf(c, vault), c.req.valid('json')), 200),
  );
  app.openapi(lifeAreaUpdate, (c) =>
    c.json(
      vault.services.lifeAreas.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(lifeAreaDelete, (c) => {
    vault.services.lifeAreas.delete(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });

  app.openapi(linkList, (c) =>
    c.json(vault.services.links.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(linkCreate, (c) =>
    c.json(vault.services.links.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(linkDelete, (c) => {
    vault.services.links.delete(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });

  app.openapi(reminderList, (c) =>
    c.json(vault.services.reminders.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(reminderCreate, (c) =>
    c.json(vault.services.reminders.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(reminderUpdate, (c) =>
    c.json(
      vault.services.reminders.update(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(reminderDelete, (c) => {
    vault.services.reminders.delete(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });

  app.openapi(notificationList, (c) =>
    c.json(vault.services.notifications.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(notificationRead, (c) =>
    c.json(vault.services.notifications.markRead(ctxOf(c, vault), c.req.valid('param').id), 200),
  );

  app.openapi(searchRoute, (c) =>
    c.json(vault.services.search.query(ctxOf(c, vault), c.req.valid('query')), 200),
  );
}
