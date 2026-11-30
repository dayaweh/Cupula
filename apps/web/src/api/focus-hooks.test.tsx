import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { focusKeys, useFocus, useMarkFocus, useUnmarkFocus } from './focus-hooks.ts';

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

describe('chaves de cache do Foco', () => {
  it('usa as chaves por semana', () => {
    expect(focusKeys.all).toEqual(['focus']);
    expect(focusKeys.list('2026-11-09')).toEqual(['focus', 'list', '2026-11-09']);
    expect(focusKeys.list()).toEqual(['focus', 'list', null]);
  });
});

describe('hooks do Foco: consultas', () => {
  it('lê a semana corrente do fake', async () => {
    const { api, wrapper } = setup();
    const task = api.addTask('Foco');
    api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: '2026-11-09' });

    const focus = renderHook(() => useFocus(), { wrapper });
    await waitFor(() => {
      expect(focus.result.current.isSuccess).toBe(true);
    });
    expect(focus.result.current.data?.items.map((item) => item.id)).toEqual([task.id]);
  });
});

describe('hooks do Foco: invalidação', () => {
  it('marcar invalida o foco e as tarefas', async () => {
    const { api, client, wrapper } = setup();
    const task = api.addTask('Foco');
    client.setQueryData(focusKeys.list('2026-11-09'), { items: [], count: 0 });
    client.setQueryData(agendaKeys.tasksAll, { items: [] });

    const mark = renderHook(() => useMarkFocus(), { wrapper });
    await act(async () => {
      await mark.result.current.mutateAsync({ taskId: task.id, weekStart: '2026-11-09' });
    });

    expect(invalidated(client, focusKeys.list('2026-11-09'))).toBe(true);
    expect(invalidated(client, agendaKeys.tasksAll)).toBe(true);
  });

  it('desmarcar invalida o foco e as tarefas', async () => {
    const { api, client, wrapper } = setup();
    const task = api.addTask('Foco');
    api.taskFocus.push({ id: api.id(), taskId: task.id, weekStart: '2026-11-09' });
    client.setQueryData(focusKeys.list('2026-11-09'), { items: [], count: 0 });
    client.setQueryData(agendaKeys.tasksAll, { items: [] });

    const unmark = renderHook(() => useUnmarkFocus(), { wrapper });
    await act(async () => {
      await unmark.result.current.mutateAsync({
        taskId: task.id,
        weekStart: '2026-11-09',
      });
    });

    expect(invalidated(client, focusKeys.list('2026-11-09'))).toBe(true);
    expect(invalidated(client, agendaKeys.tasksAll)).toBe(true);
  });
});
