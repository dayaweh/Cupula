import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  agendaKeys,
  selectAgendaItems,
  useAgendaFeed,
  useAgendaSources,
  useCompleteTask,
  useMoveEvent,
  useTasks,
} from './agenda-hooks.ts';

const HOUR = 60 * 60 * 1_000;
const DAY = 24 * HOUR;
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

function seed(client: QueryClient, key: Parameters<QueryClient['setQueryData']>[0]): void {
  client.setQueryData(key, { pages: [], pageParams: [] });
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

describe('chaves de cache da agenda (5.7)', () => {
  it('usa uma chave por janela e por fonte, o detalhe em `events` e as views em `tasks`', () => {
    expect(agendaKeys.feed({ from: 1, to: 2 })).toEqual(['agenda', 1, 2, null]);
    expect(agendaKeys.feed({ from: 1, to: 2 }, ['tasks', 'events'])).toEqual([
      'agenda',
      1,
      2,
      'events,tasks',
    ]);
    expect(agendaKeys.event('evento')).toEqual(['events', 'evento']);
    expect(agendaKeys.tasks({ view: 'today' })).toEqual([
      'tasks',
      'today',
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(agendaKeys.tasks({ view: 'all', q: 'pão', focusWeek: '2026-11-09' })).toEqual([
      'tasks',
      'all',
      null,
      null,
      null,
      null,
      '2026-11-09',
      'pão',
    ]);
    expect(agendaKeys.tasksToday('2026-11-13')).toEqual(['tasks', 'today-block', '2026-11-13']);
    expect(agendaKeys.routines).toEqual(['routines']);
    expect(agendaKeys.routineDay('2026-11-13')).toEqual(['routines', 'day', '2026-11-13']);
  });
});

describe('hooks de tarefas: chave com busca e foco', () => {
  function titles(data: ReturnType<typeof useTasks>['data']): string[] {
    return (data?.pages.flatMap((page) => page.items) ?? []).map((item) => item.title);
  }

  it('trocar o texto da busca refaz a lista de tarefas', async () => {
    const { api, wrapper } = setup();
    api.addTask('Reunião com a equipe');
    api.addTask('Comprar pão');

    const view = renderHook(
      ({ q }: { q?: string }) => useTasks({ view: 'all', ...(q === undefined ? {} : { q }) }),
      { wrapper, initialProps: {} },
    );
    await waitFor(() => {
      expect(view.result.current.isSuccess).toBe(true);
    });
    expect(titles(view.result.current.data)).toEqual(['Reunião com a equipe', 'Comprar pão']);

    view.rerender({ q: 'reuniao' });

    await waitFor(() => {
      expect(titles(view.result.current.data)).toEqual(['Reunião com a equipe']);
    });
  });

  it('trocar o foco da semana refaz a lista de tarefas', async () => {
    const { api, wrapper } = setup();
    const focused = api.addTask('Reunião com a equipe');
    api.addTask('Comprar pão');
    api.taskFocus.push({ id: api.id(), taskId: focused.id, weekStart: '2026-11-09' });

    const view = renderHook(
      ({ focusWeek }: { focusWeek?: string }) =>
        useTasks({ view: 'all', ...(focusWeek === undefined ? {} : { focusWeek }) }),
      { wrapper, initialProps: {} },
    );
    await waitFor(() => {
      expect(view.result.current.isSuccess).toBe(true);
    });
    expect(titles(view.result.current.data)).toHaveLength(2);

    view.rerender({ focusWeek: '2026-11-09' });

    await waitFor(() => {
      expect(titles(view.result.current.data)).toEqual(['Reunião com a equipe']);
    });
  });
});

describe('hooks da agenda: feed', () => {
  it('carrega o feed da janela e junta as páginas', async () => {
    const { api, wrapper } = setup();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 13, 10, 0);
    api.addEvent({
      calendarId: calendar.id,
      title: 'Dentista',
      startAt: start,
      endAt: start + HOUR,
    });
    api.addTask('Pagar contas', { dueDate: '2026-11-13' });

    const feed = renderHook(() => useAgendaFeed({ from: FROM, to: TO }), { wrapper });
    await waitFor(() => {
      expect(feed.result.current.isSuccess).toBe(true);
    });

    const items = selectAgendaItems(feed.result.current.data);
    expect(items.map((item) => item.title)).toEqual(['Pagar contas', 'Dentista']);
  });

  it('lista as fontes do feed', async () => {
    const { wrapper } = setup();
    const sources = renderHook(() => useAgendaSources(), { wrapper });
    await waitFor(() => {
      expect(sources.result.current.isSuccess).toBe(true);
    });
    expect(sources.result.current.data?.items.map((item) => item.id)).toEqual([
      'events',
      'tasks',
      'routines',
      'reminders',
      'habits',
    ]);
  });
});

describe('hooks da agenda: invalidação', () => {
  it('mover um evento refaz só a janela visível e o detalhe do evento', async () => {
    const { api, client, wrapper } = setup();
    const calendar = api.addCalendar('Pessoal');
    const start = Date.UTC(2026, 10, 13, 10, 0);
    const event = api.addEvent({
      calendarId: calendar.id,
      title: 'Dentista',
      startAt: start,
      endAt: start + HOUR,
    });

    const visible = { from: FROM, to: TO };
    const other = { from: FROM + DAY, to: TO + DAY };
    seed(client, agendaKeys.feed(visible));
    seed(client, agendaKeys.feed(other));
    seed(client, agendaKeys.event(event.id));
    seed(client, agendaKeys.tasks({ view: 'today' }));

    const move = renderHook(() => useMoveEvent(), { wrapper });
    await act(async () => {
      await move.result.current.mutateAsync({
        id: event.id,
        input: {
          baseRevision: 1,
          scope: 'this',
          occurrence: start,
          start: start + HOUR,
          end: start + 2 * HOUR,
        },
        window: visible,
      });
    });

    expect(invalidated(client, agendaKeys.feed(visible))).toBe(true);
    expect(invalidated(client, agendaKeys.event(event.id))).toBe(true);
    expect(invalidated(client, agendaKeys.feed(other))).toBe(false);
    expect(invalidated(client, agendaKeys.tasks({ view: 'today' }))).toBe(false);
  });

  it('concluir tarefa refaz as views de tarefa e a agenda do dia, sem tocar em rotinas', async () => {
    const { api, client, wrapper } = setup();
    const task = api.addTask('Lavar louça', { dueDate: '2026-11-13' });
    const window = { from: FROM, to: TO };

    seed(client, agendaKeys.feed(window));
    seed(client, agendaKeys.tasks({ view: 'today' }));
    seed(client, agendaKeys.tasks({ view: 'overdue' }));
    seed(client, agendaKeys.tasksToday('2026-11-13'));
    seed(client, agendaKeys.routines);
    seed(client, agendaKeys.routineDay('2026-11-13'));

    const complete = renderHook(() => useCompleteTask(), { wrapper });
    await act(async () => {
      await complete.result.current.mutateAsync({
        id: task.id,
        input: { baseRevision: 1 },
        window,
      });
    });

    expect(invalidated(client, agendaKeys.feed(window))).toBe(true);
    expect(invalidated(client, agendaKeys.tasks({ view: 'today' }))).toBe(true);
    expect(invalidated(client, agendaKeys.tasks({ view: 'overdue' }))).toBe(true);
    expect(invalidated(client, agendaKeys.tasksToday('2026-11-13'))).toBe(true);
    expect(invalidated(client, agendaKeys.routines)).toBe(false);
    expect(invalidated(client, agendaKeys.routineDay('2026-11-13'))).toBe(false);
  });

  it('escrita de tarefa invalida o progresso de Projetos (5.8)', async () => {
    const { api, client, wrapper } = setup();
    const task = api.addTask('Lavar louça', { dueDate: '2026-11-13' });

    seed(client, ['projects']);
    seed(client, agendaKeys.tasks({ view: 'today' }));

    const complete = renderHook(() => useCompleteTask(), { wrapper });
    await act(async () => {
      await complete.result.current.mutateAsync({ id: task.id, input: { baseRevision: 1 } });
    });

    expect(invalidated(client, ['projects'])).toBe(true);
  });

  it('concluir invalida a lista: a tarefa sai de Hoje, como no servidor (2.4)', async () => {
    const { api, wrapper } = setup();
    const task = api.addTask('Lavar louça', { dueDate: '2026-11-13' });

    const today = renderHook(() => useTasks({ view: 'today' }), { wrapper });
    await waitFor(() => {
      expect(today.result.current.isSuccess).toBe(true);
    });
    expect(today.result.current.data?.pages[0]?.items[0]?.status).toBe('open');

    const complete = renderHook(() => useCompleteTask(), { wrapper });
    await act(async () => {
      await complete.result.current.mutateAsync({ id: task.id, input: { baseRevision: 1 } });
    });

    await waitFor(() => {
      expect(today.result.current.data?.pages[0]?.items).toHaveLength(0);
    });
  });
});
