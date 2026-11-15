import {
  agendaFeedSchema,
  agendaSourceListSchema,
  type AgendaFeed,
  type AgendaFeedQuery,
  type AgendaSourceList,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

/**
 * Cliente do feed da agenda (contrato da fase 2, seções 5.1 e 5.7).
 *
 * `GET /agenda/feed` é o **único** caminho para "o que tem neste intervalo": evento, tarefa,
 * rotina e lembrete chegam no mesmo `AgendaOccurrence`, então toda visão do calendário e a
 * Início leem daqui (2.7). O servidor limita a janela a 62 dias e devolve `truncated` quando
 * corta itens por orçamento.
 */

/**
 * `GET /agenda/feed` com `limit` opcional: o padrão de 50 é do servidor e o teto é 100. A
 * janela (`from`, `to`) é obrigatória e em milissegundos UTC.
 */
export type AgendaFeedRequest = Omit<AgendaFeedQuery, 'limit'> & { readonly limit?: number };

/**
 * Feed de um intervalo. `sources` vazio significa "todas as fontes", não "nenhuma": a query
 * string com lista vazia faria o servidor recusar a consulta.
 */
export const getAgendaFeed = (
  query: AgendaFeedRequest,
  signal?: AbortSignal,
): Promise<AgendaFeed> =>
  apiRequest({
    path: '/agenda/feed',
    query: {
      from: query.from,
      to: query.to,
      sources:
        query.sources === undefined || query.sources.length === 0
          ? undefined
          : query.sources.join(','),
      cursor: query.cursor,
      limit: query.limit,
    },
    schema: agendaFeedSchema,
    ...(signal ? { signal } : {}),
  });

/** `GET /agenda/sources`: identidade visual de cada fonte (paleta e ícone, 7.4). */
export const getAgendaSources = (signal?: AbortSignal): Promise<AgendaSourceList> =>
  apiRequest({
    path: '/agenda/sources',
    schema: agendaSourceListSchema,
    ...(signal ? { signal } : {}),
  });
