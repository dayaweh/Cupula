import { createRoute } from '@hono/zod-openapi';
import {
  eventCreateInputSchema,
  eventDetailSchema,
  eventDuplicateInputSchema,
  eventGetQueryInputSchema,
  eventLinkPageInputSchema,
  eventListQueryInputSchema,
  eventListSchema,
  eventMoveInputSchema,
  eventRemindersInputSchema,
  eventScopeQueryInputSchema,
  eventUpdateInputSchema,
  eventWriteResultSchema,
  idParamsSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent } from '../http.ts';

/**
 * Rotas HTTP de eventos (contrato da fase 2, seções 2.1, 2.2, 2.8, 2.10, 5.2 e 9.3 C1).
 *
 * A ordem de registro é a do contrato (`/events`, `/events/{id}`, `/move`, `/duplicate`,
 * `/reminders`, `/page`); os subcaminhos de `{id}` não colidem com o detalhe, e a rota de
 * duplicação é `POST` com `:id` justamente para não precisar de rota estática antes dele.
 *
 * Nenhuma rota fala com o banco: leitura e escrita passam pelo `EventsService`, que filtra
 * por usuário, confere `baseRevision` (`409` com `details.currentRevision`), valida a
 * ocorrência contra a regra (`400`, nunca exceção órfã — S9) e devolve `404` para evento,
 * calendário ou nota de outra conta (6.6). Toda escrita em série aceita `scope`
 * (`this`/`following`/`all`) mais `occurrence`; `following` devolve `split` com as duas
 * séries para o front recarregar as duas.
 *
 * As queries vêm do contrato, nas variantes de entrada (`...QueryInputSchema`) que aceitam
 * instante como texto da query string. A rota não redefine a query: uma mudança no contrato
 * chega ao servidor (REV-2-13).
 */

const tags = ['events'];

const eventList = createRoute({
  method: 'get',
  path: '/api/v1/events',
  tags,
  summary: 'Lista as séries que passam por uma faixa, por calendário e com cursor',
  request: { query: eventListQueryInputSchema },
  responses: { 200: jsonContent(eventListSchema, 'Eventos.'), default: errorResponse },
});

const eventCreate = createRoute({
  method: 'post',
  path: '/api/v1/events',
  tags,
  summary: 'Cria um evento ou uma série (regra de repetição, fuso, dia inteiro e lembretes)',
  request: { body: jsonBody(eventCreateInputSchema) },
  responses: { 201: jsonContent(eventDetailSchema, 'Evento criado.'), default: errorResponse },
});

const eventGet = createRoute({
  method: 'get',
  path: '/api/v1/events/{id}',
  tags,
  summary: 'Detalhe da série, com as exceções da janela pedida',
  request: { params: idParamsSchema, query: eventGetQueryInputSchema },
  responses: { 200: jsonContent(eventDetailSchema, 'Evento.'), default: errorResponse },
});

const eventUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/events/{id}',
  tags,
  summary: 'Altera o evento com revisão otimista e escopo this, following ou all',
  request: { params: idParamsSchema, body: jsonBody(eventUpdateInputSchema) },
  responses: {
    200: jsonContent(eventWriteResultSchema, 'Evento alterado.'),
    default: errorResponse,
  },
});

const eventMove = createRoute({
  method: 'post',
  path: '/api/v1/events/{id}/move',
  tags,
  summary: 'Arrasta ou redimensiona o evento (início/fim ou datas, com o mesmo escopo)',
  request: { params: idParamsSchema, body: jsonBody(eventMoveInputSchema) },
  responses: {
    200: jsonContent(eventWriteResultSchema, 'Evento movido.'),
    default: errorResponse,
  },
});

const eventDuplicate = createRoute({
  method: 'post',
  path: '/api/v1/events/{id}/duplicate',
  tags,
  summary: 'Duplica a ocorrência como evento único, sem regra e sem exceções',
  request: { params: idParamsSchema, body: jsonBody(eventDuplicateInputSchema) },
  responses: {
    201: jsonContent(eventDetailSchema, 'Evento duplicado.'),
    default: errorResponse,
  },
});

const eventDelete = createRoute({
  method: 'delete',
  path: '/api/v1/events/{id}',
  tags,
  summary: 'Apaga a ocorrência (this), as seguintes (following) ou a série toda (all)',
  request: { params: idParamsSchema, query: eventScopeQueryInputSchema },
  responses: {
    200: jsonContent(eventWriteResultSchema, 'Evento apagado.'),
    default: errorResponse,
  },
});

const eventReminders = createRoute({
  method: 'put',
  path: '/api/v1/events/{id}/reminders',
  tags,
  summary: 'Substitui os lembretes do evento (até três offsets; lista vazia remove)',
  request: { params: idParamsSchema, body: jsonBody(eventRemindersInputSchema) },
  responses: {
    200: jsonContent(eventDetailSchema, 'Evento com os lembretes novos.'),
    default: errorResponse,
  },
});

const eventLinkPage = createRoute({
  method: 'put',
  path: '/api/v1/events/{id}/page',
  tags,
  summary: 'Liga ou desliga a nota do evento',
  request: { params: idParamsSchema, body: jsonBody(eventLinkPageInputSchema) },
  responses: {
    200: jsonContent(eventDetailSchema, 'Evento com a nota atualizada.'),
    default: errorResponse,
  },
});

/** Registro das rotas de eventos, na ordem do contrato (5.2). */
export function registerEventRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(eventList, (c) =>
    c.json(vault.services.events.list(ctxOf(c, vault), c.req.valid('query')), 200),
  );
  app.openapi(eventCreate, (c) =>
    c.json(vault.services.events.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );

  app.openapi(eventGet, (c) => {
    const { occurrence, from, to } = c.req.valid('query');
    // `exactOptionalPropertyTypes`: campo ausente é "sem chave", não chave indefinida.
    return c.json(
      vault.services.events.get(ctxOf(c, vault), c.req.valid('param').id, {
        ...(occurrence === undefined ? {} : { occurrence }),
        ...(from === undefined ? {} : { from }),
        ...(to === undefined ? {} : { to }),
      }),
      200,
    );
  });
  app.openapi(eventUpdate, (c) =>
    c.json(
      vault.services.events.update(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(eventMove, (c) =>
    c.json(
      vault.services.events.move(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(eventDuplicate, (c) =>
    c.json(
      vault.services.events.duplicate(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      201,
    ),
  );
  app.openapi(eventDelete, (c) =>
    c.json(
      vault.services.events.delete(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('query')),
      200,
    ),
  );
  app.openapi(eventReminders, (c) =>
    c.json(
      vault.services.events.setReminders(
        ctxOf(c, vault),
        c.req.valid('param').id,
        c.req.valid('json'),
      ),
      200,
    ),
  );
  app.openapi(eventLinkPage, (c) =>
    c.json(
      vault.services.events.linkPage(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
}
