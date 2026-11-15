import { createRoute } from '@hono/zod-openapi';
import { z } from 'zod';
import {
  AGENDA_LIMITS,
  agendaFeedSchema,
  agendaRangeBounds,
  agendaSourceIdSchema,
  agendaSourceListSchema,
  cursorSchema,
  LIMITS,
  pageLimitSchema,
} from '@cupula/contracts';
import { ctxOf } from '../env.ts';
import type { App, RouteDeps } from '../env.ts';
import { errorResponse, jsonContent } from '../http.ts';

/**
 * Rotas HTTP do feed da agenda (contrato da fase 2, seções 2.6, 2.7, 4.6, 5.1 e 9.3 C1).
 *
 * `GET /agenda/feed` é o **único** caminho para "o que tem neste intervalo". A rota confere
 * a forma da query (instantes, fontes, cursor e limite) e entrega tudo ao `AgendaService`,
 * que repete a conferência da janela, resolve as fontes no registro (`400` para fonte
 * desconhecida), distribui o orçamento (400 por fonte e 1 000 no total), ordena por
 * `(start, id)`, pagina por cursor e marca `truncated` quando o orçamento cortou (S3).
 *
 * `GET /agenda/feed` e `GET /agenda/sources` são registradas antes de qualquer
 * `/agenda/:id` — hoje não existe nenhuma, e a ordem fica fixada para quando existir.
 *
 * `from` e `to` chegam na query string como texto (`URLSearchParams` no cliente) e o
 * contrato fala em instantes inteiros em milissegundos UTC; por isso o schema da rota usa
 * `z.coerce.number()` e repete a regra da janela de 62 dias de `agendaFeedQuerySchema`. A
 * lista de fontes continua sendo validada contra `AGENDA_SOURCE_IDS`, como no contrato: id
 * desconhecido é `400` aqui, sem chegar ao serviço.
 */

const tags = ['agenda'];

/** Instante em milissegundos UTC; aceita texto da query string ou número. */
const queryTimestampSchema = z.coerce.number().int().min(0).max(8_640_000_000_000_000);

/** Fontes como `a,b` na query string, validadas contra a lista fechada (5.1). */
const querySourcesSchema = z
  .string()
  .max(LIMITS.entityType * LIMITS.agendaSources)
  .transform((value) => value.split(','))
  .pipe(z.array(agendaSourceIdSchema).min(1).max(LIMITS.agendaSources));

const agendaFeedQueryInputSchema = z
  .strictObject({
    from: queryTimestampSchema,
    to: queryTimestampSchema,
    sources: querySourcesSchema.optional(),
    cursor: cursorSchema.optional(),
    limit: pageLimitSchema,
  })
  .superRefine((value, ctx) => {
    const bounds = agendaRangeBounds(value.from, value.to);
    if (!bounds.ok) {
      ctx.addIssue({
        code: 'custom',
        path: ['to'],
        message:
          bounds.reason === 'window'
            ? `A janela do feed passa de ${AGENDA_LIMITS.windowDays} dias.`
            : 'Intervalo do feed inválido.',
      });
    }
  });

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

/** Registro das rotas da agenda, `/feed` e `/sources` antes de `/agenda/:id`. */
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
