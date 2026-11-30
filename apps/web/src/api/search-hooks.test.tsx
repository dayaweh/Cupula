import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { searchKeys, useSaveSearchRecent, useSearchAll, useSearchRecents } from './search-hooks.ts';

function setup() {
  const api = new FakeApi().install();
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { api, client, wrapper };
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

describe('chaves e leituras da Busca', () => {
  it('usa as chaves de resultados e recentes sob "search"', () => {
    expect(searchKeys.all).toEqual(['search']);
    expect(searchKeys.results({ q: 'casa' })).toEqual([
      'search',
      'results',
      'casa',
      null,
      null,
      null,
      null,
      'all',
    ]);
    expect(searchKeys.recents).toEqual(['search', 'recents']);
  });

  it('busca com filtros e lê as recentes', async () => {
    const { api, wrapper } = setup();
    api.searchHits.push({
      entityType: 'task',
      entityId: api.id(),
      title: 'Casa nova',
      snippet: 'Comprar a casa nova',
      day: null,
      lifeAreaId: null,
      cupolaId: null,
      updatedAt: api.now,
    });

    const results = renderHook(() => useSearchAll({ q: 'casa' }), { wrapper });
    await waitFor(() => {
      expect(results.result.current.isSuccess).toBe(true);
    });
    expect(results.result.current.data?.items.map((item) => item.title)).toEqual(['Casa nova']);

    const hidden = renderHook(() => useSearchAll({ q: '   ' }), { wrapper });
    expect(hidden.result.current.fetchStatus).toBe('idle');

    const recents = renderHook(() => useSearchRecents(), { wrapper });
    await waitFor(() => {
      expect(recents.result.current.isSuccess).toBe(true);
    });
    expect(recents.result.current.data?.items).toEqual([]);
  });

  it('gravar uma recente invalida a lista de recentes', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(searchKeys.recents, { items: [] });

    const save = renderHook(() => useSaveSearchRecent(), { wrapper });
    await act(async () => {
      await save.result.current.mutateAsync({ query: 'casa' });
    });

    expect(invalidated(client, searchKeys.recents)).toBe(true);
  });
});
