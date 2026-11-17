import type { HabitToday, HabitTodayItem } from '@cupula/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { updateHabit } from './habits.ts';
import {
  applyHabitIncrement,
  applyHabitValue,
  habitsKeys,
  isHabitDone,
  useHabitToday,
  useIncrementHabitLog,
  useSetHabitLog,
  useUpdateHabit,
} from './habits-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';

/*
 * Hooks de Hábitos (contrato da fase 4, seções 5.5, 7.3 e I2/I4).
 *
 * O que está em teste: as chaves de cache, o registro **otimista** com reversão no erro e as
 * invalidações mínimas — o dia, as estatísticas do hábito, a agenda (I1/I2) e as metas (I4).
 */

const DAY = '2026-11-13';
const FROM = Date.UTC(2026, 10, 13);
const TO = Date.UTC(2026, 10, 14);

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

function itemOf(habitId: string, value = 0, done = false): HabitTodayItem {
  return {
    habitId,
    title: 'Água',
    icon: null,
    lifeAreaId: null,
    kind: 'quantity',
    unit: 'ml',
    step: 250,
    frequency: 'daily',
    day: DAY,
    value,
    target: 1_000,
    done,
    week: { done: done ? 1 : 0, target: 7 },
    position: 0,
    revision: 1,
  };
}

function todayOf(habitId: string, value = 0, done = false): HabitToday {
  return { day: DAY, items: [itemOf(habitId, value, done)] };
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

/** Segura as respostas de rede até o teste liberar, para observar o retrato otimista. */
function holdFetch(): () => void {
  const inner = globalThis.fetch;
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    await gate;
    return inner(input, init);
  });
  return release;
}

describe('chaves de cache de hábitos (5.5)', () => {
  it('usa o prefixo `habits`, o dia e a estatística por janela e balde', () => {
    expect(habitsKeys.all).toEqual(['habits']);
    expect(habitsKeys.today(DAY)).toEqual(['habits', 'today', DAY]);
    expect(habitsKeys.stats('h1', { from: '2026-11-01', to: DAY, bucket: 'week' })).toEqual([
      'habits',
      'h1',
      'stats',
      '2026-11-01',
      DAY,
      'week',
    ]);
    expect(habitsKeys.stats('h1', { from: '2026-11-01', to: DAY })).toEqual([
      'habits',
      'h1',
      'stats',
      '2026-11-01',
      DAY,
      'day',
    ]);
  });
});

describe('hooks de hábitos: consultas', () => {
  it('carrega os hábitos do dia', async () => {
    const { api, wrapper } = setup();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml' });
    api.addHabitLog(agua.id, DAY, 250);

    const today = renderHook(() => useHabitToday(DAY), { wrapper });
    await waitFor(() => {
      expect(today.result.current.isSuccess).toBe(true);
    });
    expect(today.result.current.data?.items[0]?.value).toBe(250);
  });
});

describe('hooks de hábitos: registro otimista', () => {
  it('aplica o valor absoluto e a semana antes da resposta, sem perder o item', () => {
    const today = todayOf('h1');
    const applied = applyHabitValue(today, 'h1', 1_000);
    expect(applied.items[0]?.value).toBe(1_000);
    expect(applied.items[0]?.done).toBe(true);
    expect(applied.items[0]?.week).toEqual({ done: 1, target: 7 });

    const back = applyHabitValue(applied, 'h1', 0);
    expect(back.items[0]?.done).toBe(false);
    expect(back.items[0]?.week).toEqual({ done: 0, target: 7 });
  });

  it('incrementa com piso em zero e não toca em hábito fora do dia', () => {
    const today = todayOf('h1', 100);
    expect(applyHabitIncrement(today, 'h1', 250).items[0]?.value).toBe(350);
    expect(applyHabitIncrement(today, 'h1', -500).items[0]?.value).toBe(0);
    expect(applyHabitIncrement(today, 'h2', 250)).toBe(today);
  });

  it('cumprido usa a meta atual (2.3)', () => {
    expect(isHabitDone('check', null, 1)).toBe(true);
    expect(isHabitDone('check', null, 0)).toBe(false);
    expect(isHabitDone('quantity', 1_000, 999)).toBe(false);
    expect(isHabitDone('quantity', 1_000, 1_000)).toBe(true);
  });

  it('soma os toques no fake e deixa o cache com o valor otimista', async () => {
    const { api, client, wrapper } = setup();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml', step: 250 });
    client.setQueryData(habitsKeys.today(DAY), todayOf(agua.id));

    const increment = renderHook(() => useIncrementHabitLog(), { wrapper });
    await act(async () => {
      await increment.result.current.mutateAsync({ habitId: agua.id, day: DAY, delta: 250 });
    });
    await act(async () => {
      await increment.result.current.mutateAsync({ habitId: agua.id, day: DAY, delta: 750 });
    });

    const cached = client.getQueryData<HabitToday>(habitsKeys.today(DAY));
    expect(cached?.items[0]?.value).toBe(1_000);
    expect(cached?.items[0]?.done).toBe(true);
    expect(api.habitLogs[0]?.value).toBe(1_000);
  });

  it('reverte o retrato quando a API falha', async () => {
    const { api, client, wrapper } = setup();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml' });
    client.setQueryData(habitsKeys.today(DAY), todayOf(agua.id));

    const release = holdFetch();
    api.force(
      `POST /habits/${agua.id}/logs/${DAY}/increment`,
      500,
      'internal_error',
      'Erro simulado.',
    );

    const increment = renderHook(() => useIncrementHabitLog(), { wrapper });
    const outcome = failureOf(
      increment.result.current.mutateAsync({ habitId: agua.id, day: DAY, delta: 250 }),
    );

    // Antes da resposta, o dia já mostra o toque (resposta otimista, 7.3).
    await waitFor(() => {
      expect(client.getQueryData<HabitToday>(habitsKeys.today(DAY))?.items[0]?.value).toBe(250);
    });

    release();
    expect(await outcome).not.toBeNull();
    await waitFor(() => {
      expect(client.getQueryData<HabitToday>(habitsKeys.today(DAY))?.items[0]?.value).toBe(0);
    });
  });

  it('definir e zerar também são otimistas', async () => {
    const { api, client, wrapper } = setup();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml' });
    client.setQueryData(habitsKeys.today(DAY), todayOf(agua.id));

    const set = renderHook(() => useSetHabitLog(), { wrapper });
    await act(async () => {
      await set.result.current.mutateAsync({ habitId: agua.id, day: DAY, value: 400 });
    });
    expect(client.getQueryData<HabitToday>(habitsKeys.today(DAY))?.items[0]?.value).toBe(400);
  });
});

describe('hooks de hábitos: invalidação mínima (I2 e I4)', () => {
  it('registrar refaz o dia, as estatísticas, a agenda e as metas, sem tocar em tarefas', async () => {
    const { api, client, wrapper } = setup();
    const agua = api.addHabit('Água', { kind: 'quantity', target: 1_000, unit: 'ml' });
    const statsQuery = { from: '2026-11-01', to: DAY, bucket: 'day' as const };

    client.setQueryData(habitsKeys.today(DAY), todayOf(agua.id));
    client.setQueryData(habitsKeys.stats(agua.id, statsQuery), {});
    client.setQueryData(agendaKeys.feed({ from: FROM, to: TO }), {
      pages: [],
      pageParams: [],
    });
    client.setQueryData(goalsKeys.list({}), { items: [] });
    client.setQueryData(['tasks', 'today', null, null, null, null], {
      pages: [],
      pageParams: [],
    });

    const set = renderHook(() => useSetHabitLog(), { wrapper });
    await act(async () => {
      await set.result.current.mutateAsync({ habitId: agua.id, day: DAY, value: 250 });
    });

    expect(invalidated(client, habitsKeys.today(DAY))).toBe(true);
    expect(invalidated(client, habitsKeys.stats(agua.id, statsQuery))).toBe(true);
    expect(invalidated(client, agendaKeys.feed({ from: FROM, to: TO }))).toBe(true);
    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
    expect(invalidated(client, ['tasks', 'today', null, null, null, null])).toBe(false);
  });

  it('editar com baseRevision vencida sobe o conflito e não invalida a lista', async () => {
    const { api, client, wrapper } = setup();
    const habit = api.addHabit('Ler');
    client.setQueryData(habitsKeys.list(false), { items: [] });
    await updateHabit(habit.id, { baseRevision: 1, title: 'Ler mais' });

    const update = renderHook(() => useUpdateHabit(), { wrapper });
    const error = await failureOf(
      update.result.current.mutateAsync({
        id: habit.id,
        input: { baseRevision: 1, title: 'Outra aba' },
      }),
    );

    expect(error).not.toBeNull();
    expect(invalidated(client, habitsKeys.list(false))).toBe(false);
  });
});
