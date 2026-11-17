import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { addGoalMilestone, getGoal, updateGoal } from './goals.ts';
import {
  goalsKeys,
  useAddGoalCheckin,
  useAddGoalMilestone,
  useCreateGoal,
  useGoalProgress,
  useGoals,
  useUpdateGoal,
  useUpdateGoalMilestone,
} from './goals-hooks.ts';
import { habitsKeys } from './habits-hooks.ts';

/*
 * Hooks de Metas (contrato da fase 4, seções 5.5 e I4).
 *
 * O que está em teste: as chaves de cache, a lista com progresso resumido, as invalidações
 * de lista/detalhe/progresso em toda escrita e o `409` de revisão como nas rotinas. A leitura
 * do hábito registrado invalidando `['goals']` está em `habits-hooks.test.tsx` (I4).
 *
 * QA-4-01: marco e check-in devolvem a **meta inteira**, e o detalhe do cache recebe a
 * resposta — antes o parse falhava depois do `200` e a tela ficava com o estado antigo.
 */

const DAY = '2026-11-13';

/*
 * O `fake-api` (arquivo da FIX-W2) ainda responde o marco/check-in nas escritas de progresso,
 * e as rotas reais respondem a meta inteira. Este adaptador relê a meta depois da escrita,
 * como o servidor responde de fato; quando o duplo for alinhado, ele continua inofensivo.
 */
function respondGoalWritesWithDetail(): void {
  const base = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await base(input, init);
    const method = (init?.method ?? 'GET').toUpperCase();
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    const match = /^\/api\/v1\/goals\/([^/]+)\/(?:checkins|milestones)(?:\/[^/]+)?$/.exec(
      url.pathname,
    );
    if (match === null || method === 'GET' || !response.ok) return response;
    const detail = await base(`/api/v1/goals/${match[1] ?? ''}`, {
      credentials: 'same-origin',
      ...(init?.headers === undefined ? {} : { headers: init.headers }),
    });
    return new Response(await detail.text(), {
      status: response.status,
      headers: { 'Content-Type': 'application/json' },
    });
  });
}

function setup() {
  const api = new FakeApi().install();
  respondGoalWritesWithDetail();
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

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('chaves de cache de metas (5.5)', () => {
  it('usa o prefixo `goals`, a lista por filtro e o progresso por id', () => {
    expect(goalsKeys.all).toEqual(['goals']);
    expect(goalsKeys.list({})).toEqual(['goals', 'list', null, false]);
    expect(goalsKeys.list({ status: 'behind', includeArchived: true })).toEqual([
      'goals',
      'list',
      'behind',
      true,
    ]);
    expect(goalsKeys.progress('g1')).toEqual(['goals', 'g1', 'progress']);
  });
});

describe('hooks de metas: consultas', () => {
  it('carrega a lista com o progresso resumido', async () => {
    const { api, wrapper } = setup();
    api.addGoal('Ler', { startValue: 0, targetValue: 100 });
    api.addGoalCheckin(api.goals[0]?.id ?? '', DAY, 40);

    const goals = renderHook(() => useGoals(), { wrapper });
    await waitFor(() => {
      expect(goals.result.current.isSuccess).toBe(true);
    });
    expect(goals.result.current.data?.items[0]?.title).toBe('Ler');
    expect(goals.result.current.data?.items[0]?.progress.percent).toBe(40);
  });

  it('carrega a série real e a ideal do progresso', async () => {
    const { api, wrapper } = setup();
    const goal = api.addGoal('Peso', {
      startDay: '2026-11-01',
      dueDay: '2026-12-01',
      startValue: 100,
      targetValue: 90,
    });
    api.addGoalCheckin(goal.id, '2026-11-10', 96);

    const progress = renderHook(() => useGoalProgress(goal.id), { wrapper });
    await waitFor(() => {
      expect(progress.result.current.isSuccess).toBe(true);
    });
    expect(progress.result.current.data?.currentValue).toBe(96);
    expect(progress.result.current.data?.real).toHaveLength(1);
  });
});

describe('hooks de metas: invalidação', () => {
  it('registrar progresso refaz lista, detalhe, série e atividade, sem tocar em hábitos', async () => {
    const { api, client, wrapper } = setup();
    const goal = api.addGoal('Ler', { startValue: 0, targetValue: 100 });
    client.setQueryData(goalsKeys.list({}), { items: [] });
    client.setQueryData(goalsKeys.detail(goal.id), {});
    client.setQueryData(goalsKeys.progress(goal.id), {});
    client.setQueryData(habitsKeys.list(false), { items: [] });
    client.setQueryData(agendaKeys.activity, { pages: [], pageParams: [] });

    const add = renderHook(() => useAddGoalCheckin(), { wrapper });
    await act(async () => {
      await add.result.current.mutateAsync({ id: goal.id, input: { day: DAY, value: 40 } });
    });

    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
    expect(invalidated(client, goalsKeys.detail(goal.id))).toBe(true);
    expect(invalidated(client, goalsKeys.progress(goal.id))).toBe(true);
    expect(invalidated(client, agendaKeys.activity)).toBe(true);
    expect(invalidated(client, habitsKeys.list(false))).toBe(false);
  });

  it('marco novo refaz a lista e a série da meta', async () => {
    const { api, client, wrapper } = setup();
    const goal = api.addGoal('Reforma', { kind: 'milestones' });
    client.setQueryData(goalsKeys.list({}), { items: [] });
    client.setQueryData(goalsKeys.progress(goal.id), {});

    const add = renderHook(() => useAddGoalMilestone(), { wrapper });
    await act(async () => {
      await add.result.current.mutateAsync({ id: goal.id, input: { title: 'Cozinha' } });
    });

    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
    expect(invalidated(client, goalsKeys.progress(goal.id))).toBe(true);
  });

  it('criar semeia o detalhe no cache', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(goalsKeys.list({}), { items: [] });
    const create = renderHook(() => useCreateGoal(), { wrapper });

    let createdId = '';
    await act(async () => {
      const created = await create.result.current.mutateAsync({
        title: 'Ler',
        kind: 'numeric',
        startValue: 0,
        targetValue: 100,
      });
      createdId = created.id;
    });

    expect(client.getQueryData(goalsKeys.detail(createdId))).toBeDefined();
    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
  });

  it('editar com baseRevision vencida sobe o conflito e não invalida a lista', async () => {
    const { api, client, wrapper } = setup();
    const goal = api.addGoal('Ler', { startValue: 0, targetValue: 100 });
    client.setQueryData(goalsKeys.list({}), { items: [] });
    await updateGoal(goal.id, { baseRevision: 1, title: 'Ler mais' });

    const update = renderHook(() => useUpdateGoal(), { wrapper });
    const error = await failureOf(
      update.result.current.mutateAsync({
        id: goal.id,
        input: { baseRevision: 1, title: 'Outra aba' },
      }),
    );

    expect(error).not.toBeNull();
    expect(invalidated(client, goalsKeys.list({}))).toBe(false);
  });
});

describe('hooks de metas: escritas de progresso devolvem a meta inteira (QA-4-01)', () => {
  it('registrar check-in não dá erro, semeia o detalhe e refaz lista e série', async () => {
    const { api, client, wrapper } = setup();
    const goal = api.addGoal('Ler', { startValue: 0, targetValue: 100 });
    client.setQueryData(goalsKeys.list({}), { items: [] });
    client.setQueryData(goalsKeys.progress(goal.id), {});
    client.setQueryData(goalsKeys.detail(goal.id), {});

    const add = renderHook(() => useAddGoalCheckin(), { wrapper });
    const returned = await act(async () =>
      add.result.current.mutateAsync({
        id: goal.id,
        input: { day: DAY, value: 40 },
      }),
    );

    expect(add.result.current.isError).toBe(false);
    expect(returned.progress.percent).toBe(40);
    const cached = client.getQueryData<{ progress: { percent: number } }>(
      goalsKeys.detail(goal.id),
    );
    expect(cached?.progress.percent).toBe(40);
    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
    expect(invalidated(client, goalsKeys.progress(goal.id))).toBe(true);
  });

  it('criar marco pela tela devolve a meta com o marco novo no cache', async () => {
    const { api, client, wrapper } = setup();
    const goal = api.addGoal('Reforma', { kind: 'milestones' });
    client.setQueryData(goalsKeys.list({}), { items: [] });
    client.setQueryData(goalsKeys.detail(goal.id), {});

    const add = renderHook(() => useAddGoalMilestone(), { wrapper });
    await act(async () => {
      await add.result.current.mutateAsync({ id: goal.id, input: { title: 'Cozinha' } });
    });

    expect(add.result.current.isError).toBe(false);
    const cached = client.getQueryData<{ milestones: { title: string }[] }>(
      goalsKeys.detail(goal.id),
    );
    expect(cached?.milestones.map((item) => item.title)).toEqual(['Cozinha']);
    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
  });

  it('concluir marco devolve a meta com o percentual novo e refaz a série', async () => {
    const { api, client, wrapper } = setup();
    const goal = api.addGoal('Reforma', { kind: 'milestones' });
    expect((await getGoal(goal.id)).milestones).toHaveLength(0);
    const created = await addGoalMilestone(goal.id, { title: 'Obra' });
    const milestone = created.milestones[0];
    if (milestone === undefined) throw new Error('O marco não voltou na meta.');
    client.setQueryData(goalsKeys.progress(goal.id), {});

    const update = renderHook(() => useUpdateGoalMilestone(), { wrapper });
    const marked = await act(async () =>
      update.result.current.mutateAsync({
        id: goal.id,
        milestoneId: milestone.id,
        input: { done: true },
      }),
    );

    expect(update.result.current.isError).toBe(false);
    expect(marked.progress.percent).toBe(100);
    expect(marked.milestones[0]?.doneAt).not.toBeNull();
    expect(invalidated(client, goalsKeys.progress(goal.id))).toBe(true);
  });
});
