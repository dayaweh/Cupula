import {
  agendaFeedSchema,
  agendaSourceListSchema,
  type AgendaFeed,
  type AgendaFeedQuery,
  type AgendaSourceList,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

export type AgendaFeedRequest = Omit<AgendaFeedQuery, 'limit'> & { readonly limit?: number };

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

export const getAgendaSources = (signal?: AbortSignal): Promise<AgendaSourceList> =>
  apiRequest({
    path: '/agenda/sources',
    schema: agendaSourceListSchema,
    ...(signal ? { signal } : {}),
  });
