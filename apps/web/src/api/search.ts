import {
  okSchema,
  searchQuerySchema,
  searchRecentCreateInputSchema,
  searchRecentListSchema,
  searchRecentSchema,
  searchResultSchema,
  type SearchRecent,
  type SearchRecentCreateInput,
  type SearchRecentList,
  type SearchResult,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export interface SearchRequest {
  readonly q: string;
  readonly limit?: number;
  readonly entityTypes?: readonly string[];
  readonly lifeAreaId?: string;
  readonly from?: string;
  readonly to?: string;
  readonly scope?: string;
}

export const searchAll = (request: SearchRequest, signal?: AbortSignal): Promise<SearchResult> => {
  const parsed = searchQuerySchema.parse({
    q: request.q,
    ...(request.limit === undefined ? {} : { limit: request.limit }),
    ...(request.entityTypes === undefined ? {} : { entityTypes: [...request.entityTypes] }),
    ...(request.lifeAreaId === undefined ? {} : { lifeAreaId: request.lifeAreaId }),
    ...(request.from === undefined ? {} : { from: request.from }),
    ...(request.to === undefined ? {} : { to: request.to }),
    ...(request.scope === undefined ? {} : { scope: request.scope }),
  });
  return apiRequest({
    path: '/search',
    query: {
      q: parsed.q,
      limit: parsed.limit,
      entityTypes: parsed.entityTypes?.join(','),
      lifeAreaId: parsed.lifeAreaId,
      from: parsed.from,
      to: parsed.to,
      scope: parsed.scope,
    },
    schema: searchResultSchema,
    ...(signal ? { signal } : {}),
  });
};

export const listSearchRecents = (signal?: AbortSignal): Promise<SearchRecentList> =>
  apiRequest({
    path: '/search/recents',
    schema: searchRecentListSchema,
    ...(signal ? { signal } : {}),
  });

export const saveSearchRecent = (input: SearchRecentCreateInput): Promise<SearchRecent> =>
  apiRequest({
    method: 'POST',
    path: '/search/recents',
    body: searchRecentCreateInputSchema.parse(input),
    schema: searchRecentSchema,
  });

export const clearSearchRecents = (): Promise<{ ok: true }> =>
  apiRequest({ method: 'DELETE', path: '/search/recents', schema: okSchema });

export const deleteSearchRecent = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/search/recents/${encode(id)}`,
    schema: okSchema,
  });

export type { SearchRecent, SearchRecentCreateInput, SearchRecentList, SearchResult };
