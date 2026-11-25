import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  dreamKeys,
  useCreateDream,
  useDeleteDream,
  useDream,
  useDreamAppPhotos,
  useDreamImageSearch,
  useDreamImpact,
  useDreamLinks,
  useDreams,
  useDreamToday,
  useRealizedDreams,
  useRealizeDream,
  useTransformDream,
  useUpdateDream,
} from './dream-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';
import { projectsKeys } from './projects-hooks.ts';
import { travelKeys } from './travel-hooks.ts';
import { createDream as createDreamRequest } from './dreams.ts';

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

describe('chaves de cache de Sonhos (5.7)', () => {
  it('usa as chaves do contrato', () => {
    expect(dreamKeys.all).toEqual(['dreams']);
    expect(dreamKeys.list({})).toEqual([
      'dreams',
      'list',
      {
        status: null,
        areaId: null,
        tagId: null,
        horizon: null,
        boardId: null,
        cupolaId: null,
        q: null,
        sort: 'position',
      },
    ]);
    expect(dreamKeys.list({ status: 'dreaming', areaId: 'a1' })).toEqual([
      'dreams',
      'list',
      {
        status: 'dreaming',
        areaId: 'a1',
        tagId: null,
        horizon: null,
        boardId: null,
        cupolaId: null,
        q: null,
        sort: 'position',
      },
    ]);
    expect(dreamKeys.detail('d1')).toEqual(['dreams', 'd1']);
    expect(dreamKeys.today).toEqual(['dreams', 'today']);
    expect(dreamKeys.realized({})).toEqual([
      'dreams',
      'realized',
      { cupolaId: null, areaId: null },
    ]);
    expect(dreamKeys.boards).toEqual(['dreams', 'boards']);
    expect(dreamKeys.board('b1')).toEqual(['dreams', 'boards', 'b1']);
    expect(dreamKeys.openverse('farol', 2)).toEqual(['dreams', 'openverse', 'farol', 2]);
    expect(dreamKeys.appPhotos).toEqual(['dreams', 'app-photos']);
  });
});

describe('hooks de Sonhos: consultas', () => {
  it('lê biblioteca, detalhe, sonho do dia, realizados, ligações e impacto', async () => {
    const { api, wrapper } = setup();
    const board = api.ensureMainDreamBoard();
    const dream = await createDreamRequest({ title: 'Casa de pedra', phrase: 'Acordar com o mar' });
    api.addDreamBoardItem(board.id, { kind: 'dream', dreamId: dream.id });
    const goal = api.addGoal('Juntar a entrada');
    api.dreamLinks.push({
      id: api.id(),
      dreamId: dream.id,
      targetType: 'goal',
      targetId: goal.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });
    api.addDream('Já realizei', {
      status: 'realized',
      realized: { day: '2026-11-01', note: null },
    });

    const list = renderHook(() => useDreams(), { wrapper });
    await waitFor(() => {
      expect(list.result.current.isSuccess).toBe(true);
    });
    expect(list.result.current.data?.pages[0]?.items.map((item) => item.id)).toContain(dream.id);

    const detail = renderHook(() => useDream(dream.id), { wrapper });
    await waitFor(() => {
      expect(detail.result.current.isSuccess).toBe(true);
    });
    expect(detail.result.current.data?.title).toBe('Casa de pedra');

    const today = renderHook(() => useDreamToday(), { wrapper });
    await waitFor(() => {
      expect(today.result.current.isSuccess).toBe(true);
    });
    expect(today.result.current.data?.dream.id).toBe(dream.id);

    const realized = renderHook(() => useRealizedDreams(), { wrapper });
    await waitFor(() => {
      expect(realized.result.current.isSuccess).toBe(true);
    });
    expect(realized.result.current.data?.total).toBe(1);

    const links = renderHook(() => useDreamLinks(dream.id), { wrapper });
    await waitFor(() => {
      expect(links.result.current.isSuccess).toBe(true);
    });
    expect(links.result.current.data?.items).toHaveLength(1);

    const impact = renderHook(() => useDreamImpact(dream.id), { wrapper });
    await waitFor(() => {
      expect(impact.result.current.isSuccess).toBe(true);
    });
    expect(impact.result.current.data).toEqual({ boards: 1, links: 1, mentions: 0 });
  });

  it('lê fotos do app e busca do Openverse', async () => {
    const { api, wrapper } = setup();
    const trip = api.addTravelTrip('Lisboa');
    api.addTravelPhoto(trip.id, { fileName: 'praca.jpg' });

    const photos = renderHook(() => useDreamAppPhotos(), { wrapper });
    await waitFor(() => {
      expect(photos.result.current.isSuccess).toBe(true);
    });
    expect(photos.result.current.data?.pages[0]?.items).toHaveLength(1);

    const search = renderHook(() => useDreamImageSearch('farol'), { wrapper });
    await waitFor(() => {
      expect(search.result.current.isSuccess).toBe(true);
    });
    expect(search.result.current.data?.items).toHaveLength(3);
    expect(api.dreamOpenverseSearches).toBe(1);
  });
});

describe('hooks de Sonhos: invalidação', () => {
  it('criar sonho refaz dreams, busca e sonho do dia', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(dreamKeys.all, {});
    client.setQueryData(dreamKeys.list({}), { pages: [], pageParams: [] });
    client.setQueryData(['search'], { items: [] });
    client.setQueryData(dreamKeys.today, null);

    const create = renderHook(() => useCreateDream(), { wrapper });
    let id = '';
    await act(async () => {
      const dream = await create.result.current.mutateAsync({ title: 'Casa de pedra' });
      id = dream.id;
    });

    expect(client.getQueryData(dreamKeys.detail(id))).toBeDefined();
    expect(invalidated(client, dreamKeys.all)).toBe(true);
    expect(invalidated(client, dreamKeys.list({}))).toBe(true);
    expect(invalidated(client, ['search'])).toBe(true);
    expect(invalidated(client, dreamKeys.today)).toBe(true);
  });

  it('editar e apagar refaz dreams, busca e sonho do dia', async () => {
    const { api, client, wrapper } = setup();
    const dream = api.addDream('Casa de pedra');
    client.setQueryData(dreamKeys.all, {});
    client.setQueryData(['search'], { items: [] });
    client.setQueryData(dreamKeys.today, null);

    const update = renderHook(() => useUpdateDream(), { wrapper });
    await act(async () => {
      await update.result.current.mutateAsync({
        id: dream.id,
        input: { baseRevision: dream.revision, title: 'Casa de pedra com vista' },
      });
    });

    expect(invalidated(client, dreamKeys.all)).toBe(true);
    expect(invalidated(client, ['search'])).toBe(true);
    expect(invalidated(client, dreamKeys.today)).toBe(true);

    client.setQueryData(dreamKeys.all, {});
    const remove = renderHook(() => useDeleteDream(), { wrapper });
    await act(async () => {
      await remove.result.current.mutateAsync(dream.id);
    });
    expect(invalidated(client, dreamKeys.all)).toBe(true);
  });

  it('realizar refaz também a linha do tempo de realizados', async () => {
    const { api, client, wrapper } = setup();
    const dream = api.addDream('Casa de pedra');
    client.setQueryData(dreamKeys.all, {});
    client.setQueryData(dreamKeys.realized(), { total: 0, years: [] });

    const realize = renderHook(() => useRealizeDream(), { wrapper });
    await act(async () => {
      await realize.result.current.mutateAsync({
        id: dream.id,
        input: { day: '2026-11-10' },
      });
    });

    expect(invalidated(client, dreamKeys.realized())).toBe(true);
    expect(invalidated(client, dreamKeys.all)).toBe(true);
  });

  it('transformar em meta refaz metas, não projetos nem viagens', async () => {
    const { api, client, wrapper } = setup();
    const dream = api.addDream('Casa de pedra');
    client.setQueryData(goalsKeys.all, { items: [] });
    client.setQueryData(projectsKeys.all, { items: [] });
    client.setQueryData(travelKeys.all, { pages: [], pageParams: [] });

    const transform = renderHook(() => useTransformDream(), { wrapper });
    await act(async () => {
      await transform.result.current.mutateAsync({
        id: dream.id,
        input: { target: 'goal', fields: { kind: 'boolean' } },
      });
    });

    expect(invalidated(client, goalsKeys.all)).toBe(true);
    expect(invalidated(client, projectsKeys.all)).toBe(false);
    expect(invalidated(client, travelKeys.all)).toBe(false);
  });

  it('transformar em projeto e em viagem refaz o alvo certo', async () => {
    const { api, client, wrapper } = setup();
    const cupola = api.addCupola('Casa');
    const projetoDream = api.addDream('Projeto', { cupolaId: cupola.id });
    const viagemDream = api.addDream('Viagem', { cupolaId: cupola.id });

    client.setQueryData(goalsKeys.all, { items: [] });
    client.setQueryData(projectsKeys.all, { items: [] });
    client.setQueryData(travelKeys.all, { pages: [], pageParams: [] });
    const transform = renderHook(() => useTransformDream(), { wrapper });
    await act(async () => {
      await transform.result.current.mutateAsync({
        id: projetoDream.id,
        input: { target: 'project', fields: {} },
      });
    });
    expect(invalidated(client, projectsKeys.all)).toBe(true);
    expect(invalidated(client, goalsKeys.all)).toBe(false);

    client.setQueryData(travelKeys.all, { pages: [], pageParams: [] });
    await act(async () => {
      await transform.result.current.mutateAsync({
        id: viagemDream.id,
        input: { target: 'travel_trip', fields: {} },
      });
    });
    expect(invalidated(client, travelKeys.all)).toBe(true);
  });
});
