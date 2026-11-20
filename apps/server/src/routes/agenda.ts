import { createRoute } from '@hono/zod-openapi';
import {
  agendaFeedQueryInputSchema,
  agendaFeedSchema,
  agendaSourceListSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonContent } from '../http.ts';

const tags = ['agenda'];

const agendaFeed = createRoute({
  method: 'get',
  path: '/api/v1/agenda/feed',
  tags,
  summary: 'Itens da agenda no intervalo (evento, tarefa, rotina e lembrete), com cursor',
  description:
    'Janela máxima de 62 dias; `truncated` avisa que o orçamento de itens cortou a página.',
  request: { query: agendaFeedQueryInputSchema },
  responses: { 200: jsonContent(agendaFeedSchema, 'Itens da agenda.'), default: errorResponse },
});

const agendaSources = createRoute({
  method: 'get',
  path: '/api/v1/agenda/sources',
  tags,
  summary: 'Fontes registradas no feed, com rótulo, ícone e paletas',
  responses: {
    200: jsonContent(agendaSourceListSchema, 'Fontes da agenda.'),
    default: errorResponse,
  },
});

export function registerAgendaRoutes(app: App, { vault }: RouteDeps): void {
  app.openapi(agendaFeed, (c) => {
    const { from, to, sources, cursor, limit } = c.req.valid('query');
    return c.json(
      vault.services.agenda.feed(ctxOf(c, vault), {
        from,
        to,
        ...(sources === undefined ? {} : { sources }),
        ...(cursor === undefined ? {} : { cursor }),
        limit,
      }),
      200,
    );
  });
  app.openapi(agendaSources, (c) => c.json(vault.services.agenda.sources(ctxOf(c, vault)), 200));
}
