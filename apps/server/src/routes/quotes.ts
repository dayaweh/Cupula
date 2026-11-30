import { createRoute } from '@hono/zod-openapi';
import {
  idParamsSchema,
  okSchema,
  quoteCreateInputSchema,
  quoteListSchema,
  quoteOrderInputSchema,
  quoteSchema,
  quoteUpdateInputSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonBody, jsonContent, OK } from '../http.ts';

const tags = ['quotes'];

const quoteList = createRoute({
  method: 'get',
  path: '/api/v1/quotes',
  tags,
  summary: 'Frases próprias, na ordem',
  responses: { 200: jsonContent(quoteListSchema, 'Frases.'), default: errorResponse },
});

const quoteCreate = createRoute({
  method: 'post',
  path: '/api/v1/quotes',
  tags,
  summary: 'Cria uma frase própria',
  request: { body: jsonBody(quoteCreateInputSchema) },
  responses: { 201: jsonContent(quoteSchema, 'Frase criada.'), default: errorResponse },
});

const quoteOrder = createRoute({
  method: 'put',
  path: '/api/v1/quotes/order',
  tags,
  summary: 'Grava a ordem das frases',
  request: { body: jsonBody(quoteOrderInputSchema) },
  responses: { 200: jsonContent(quoteListSchema, 'Ordem gravada.'), default: errorResponse },
});

const quoteToday = createRoute({
  method: 'get',
  path: '/api/v1/quotes/today',
  tags,
  summary: 'Frase do dia, ou 204 quando não há nenhuma',
  responses: {
    200: jsonContent(quoteSchema, 'Frase do dia.'),
    204: { description: 'Sem frase.' },
    default: errorResponse,
  },
});

const quoteUpdate = createRoute({
  method: 'patch',
  path: '/api/v1/quotes/{id}',
  tags,
  summary: 'Edita uma frase própria',
  request: { params: idParamsSchema, body: jsonBody(quoteUpdateInputSchema) },
  responses: { 200: jsonContent(quoteSchema, 'Frase alterada.'), default: errorResponse },
});

const quoteDelete = createRoute({
  method: 'delete',
  path: '/api/v1/quotes/{id}',
  tags,
  summary: 'Exclui uma frase própria',
  request: { params: idParamsSchema },
  responses: { 200: jsonContent(okSchema, 'Frase excluída.'), default: errorResponse },
});

export function registerQuoteRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(quoteList, (c) => c.json(vault.services.quotes.list(ctxOf(c, vault)), 200));
  app.openapi(quoteCreate, (c) =>
    c.json(vault.services.quotes.create(ctxOf(c, vault), c.req.valid('json')), 201),
  );
  app.openapi(quoteOrder, (c) =>
    c.json(vault.services.quotes.reorder(ctxOf(c, vault), c.req.valid('json')), 200),
  );
  app.openapi(quoteToday, (c) => {
    const quote = vault.services.quotes.today(ctxOf(c, vault));
    return quote === null ? c.body(null, 204) : c.json(quote, 200);
  });
  app.openapi(quoteUpdate, (c) =>
    c.json(
      vault.services.quotes.update(ctxOf(c, vault), c.req.valid('param').id, c.req.valid('json')),
      200,
    ),
  );
  app.openapi(quoteDelete, (c) => {
    vault.services.quotes.remove(ctxOf(c, vault), c.req.valid('param').id);
    return c.json(OK, 200);
  });
}
