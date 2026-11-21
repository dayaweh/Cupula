import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  circlesKeys,
  useCircles,
  useCreateCircle,
  useDeleteCircle,
  useReorderCircles,
  useUpdateCircle,
} from './circles-hooks.ts';

function setup() {
  const api = new FakeApi().install();
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { api, client, wrapper };
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

describe('chaves e hooks de Círculos', () => {
  it('usa o prefixo `circles` e carrega a semente', async () => {
    const { wrapper } = setup();
    expect(circlesKeys.all).toEqual(['circles']);

    const circles = renderHook(() => useCircles(), { wrapper });
    await waitFor(() => {
      expect(circles.result.current.isSuccess).toBe(true);
    });
    expect(circles.result.current.data?.items.map((circle) => circle.name)).toEqual([
      'Família',
      'Amigos',
      'Trabalho',
      'Conhecidos',
    ]);
  });

  it('criar, renomear, reordenar e apagar refazem círculos e pessoas', async () => {
    const { api, client, wrapper } = setup();
    api.addPerson('Helena Prado');
    client.setQueryData(circlesKeys.all, { items: [] });
    client.setQueryData(['people', 'list', null, null, null, null, null, null], { items: [] });

    const create = renderHook(() => useCreateCircle(), { wrapper });
    let createdId = '';
    await act(async () => {
      const circle = await create.result.current.mutateAsync({
        name: 'Vizinhança',
        palette: 'violet',
      });
      createdId = circle.id;
    });
    expect(invalidated(client, circlesKeys.all)).toBe(true);
    expect(invalidated(client, ['people', 'list', null, null, null, null, null, null])).toBe(true);

    const update = renderHook(() => useUpdateCircle(), { wrapper });
    await act(async () => {
      await update.result.current.mutateAsync({
        id: createdId,
        input: { baseRevision: 1, name: 'Vizinhos' },
      });
    });
    expect(invalidated(client, circlesKeys.all)).toBe(true);

    const reorder = renderHook(() => useReorderCircles(), { wrapper });
    await act(async () => {
      await reorder.result.current.mutateAsync(
        api.circles.filter((circle) => circle.deletedAt === null).map((circle) => circle.id),
      );
    });
    expect(invalidated(client, circlesKeys.all)).toBe(true);

    const remove = renderHook(() => useDeleteCircle(), { wrapper });
    await act(async () => {
      await remove.result.current.mutateAsync(createdId);
    });
    expect(invalidated(client, circlesKeys.all)).toBe(true);
  });
});
