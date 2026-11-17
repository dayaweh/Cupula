import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { LifeArea } from '@cupula/contracts';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { habitsKeys } from './habits-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';
import { queryKeys, useDeleteLifeArea } from './hooks.ts';
import { lifeWheelKeys } from './life-wheel-hooks.ts';

/*
 * Invalidação do front ao apagar uma área da vida (REV-4-10).
 *
 * Apagar área não apaga hábito nem meta (I7): eles ficam "sem área". O cache de hábitos, de
 * metas e da Roda precisa acompanhar na hora; sem isso o formulário reenvia o `lifeAreaId`
 * antigo e recebe 404 (REV-4-10).
 */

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

function area(api: FakeApi, name: string, position: number): LifeArea {
  const created: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(created);
  return created;
}

describe('apagar área da vida (I7)', () => {
  it('refaz hábitos, metas e Roda junto com as áreas (REV-4-10)', async () => {
    const { api, client, wrapper } = setup();
    const saude = area(api, 'Saúde', 0);
    client.setQueryData(habitsKeys.list(false), { items: [] });
    client.setQueryData(goalsKeys.list({}), { items: [] });
    client.setQueryData(lifeWheelKeys.range('2026-11', '2026-11'), { items: [] });
    client.setQueryData(queryKeys.lifeAreas, { items: [saude] });

    const remove = renderHook(() => useDeleteLifeArea(), { wrapper });
    await act(async () => {
      await remove.result.current.mutateAsync(saude.id);
    });

    expect(invalidated(client, habitsKeys.list(false))).toBe(true);
    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
    expect(invalidated(client, lifeWheelKeys.range('2026-11', '2026-11'))).toBe(true);
    expect(invalidated(client, queryKeys.lifeAreas)).toBe(true);
  });
});
