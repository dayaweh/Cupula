import type { SearchRecentCreateInput } from '@cupula/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as searchApi from './search.ts';
import type { SearchRequest } from './search.ts';

export const searchKeys = {
  all: ['search'] as const,
  results: (request: SearchRequest) =>
    [
      'search',
      'results',
      request.q.trim(),
      request.entityTypes?.join(',') ?? null,
      request.lifeAreaId ?? null,
      request.from ?? null,
      request.to ?? null,
      request.scope ?? 'all',
    ] as const,
  recents: ['search', 'recents'] as const,
} as const;

export function useSearchAll(request: SearchRequest, enabled = true) {
  const q = request.q.trim();
  return useQuery({
    queryKey: searchKeys.results({ ...request, q }),
    queryFn: ({ signal }) => searchApi.searchAll({ ...request, q }, signal),
    enabled: enabled && q.length > 0,
  });
}

export function useSearchRecents(enabled = true) {
  return useQuery({
    queryKey: searchKeys.recents,
    queryFn: ({ signal }) => searchApi.listSearchRecents(signal),
    enabled,
  });
}

export function useSaveSearchRecent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: SearchRecentCreateInput) => searchApi.saveSearchRecent(input),
    onSuccess: () => client.invalidateQueries({ queryKey: searchKeys.recents }),
  });
}

export function useClearSearchRecents() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => searchApi.clearSearchRecents(),
    onSuccess: () => client.invalidateQueries({ queryKey: searchKeys.recents }),
  });
}

export function useDeleteSearchRecent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => searchApi.deleteSearchRecent(id),
    onSuccess: () => client.invalidateQueries({ queryKey: searchKeys.recents }),
  });
}
