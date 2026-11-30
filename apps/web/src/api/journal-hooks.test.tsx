import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { getJournalSummary } from './journal.ts';
import {
  journalKeys,
  useJournalDay,
  useJournalMonth,
  useJournalSummary,
  useOpenJournalDay,
  useUpdateJournalDay,
} from './journal-hooks.ts';
import { homeKeys } from './home-hooks.ts';
import { queryKeys } from './hooks.ts';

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

describe('chaves de cache do Diário', () => {
  it('usa as chaves por dia e por mês', () => {
    expect(journalKeys.all).toEqual(['journal']);
    expect(journalKeys.month('2026-11')).toEqual(['journal', 'month', '2026-11']);
    expect(journalKeys.day('2026-11-10')).toEqual(['journal', 'day', '2026-11-10']);
    expect(journalKeys.summary('2026-11-10')).toEqual(['journal', 'day', '2026-11-10', 'summary']);
  });
});

describe('hooks do Diário: consultas', () => {
  it('lê o mês, o dia e o painel "O dia"', async () => {
    const { api, wrapper } = setup();
    api.addTask('Terminar o relatório', { dueDate: '2026-11-10' });
    const task = api.tasks[0];
    if (task !== undefined) {
      task.status = 'done';
      task.completedAt = Date.UTC(2026, 10, 10, 12, 0);
    }

    const month = renderHook(() => useJournalMonth('2026-11'), { wrapper });
    await waitFor(() => {
      expect(month.result.current.isSuccess).toBe(true);
    });
    expect(month.result.current.data?.items).toEqual([]);

    const day = renderHook(() => useJournalDay('2026-11-10'), { wrapper });
    await waitFor(() => {
      expect(day.result.current.isSuccess).toBe(true);
    });
    expect(day.result.current.data?.day).toBe('2026-11-10');

    const summary = renderHook(() => useJournalSummary('2026-11-10'), { wrapper });
    await waitFor(() => {
      expect(summary.result.current.isSuccess).toBe(true);
    });
    expect(summary.result.current.data?.tasksDone.map((item) => item.title)).toEqual([
      'Terminar o relatório',
    ]);

    const hidden = renderHook(() => useJournalMonth('2026-11', false), { wrapper });
    expect(hidden.result.current.fetchStatus).toBe('idle');
  });
});

describe('hooks do Diário: invalidação', () => {
  it('abrir diário invalida o dia, o mês, a Início, o sino e as páginas', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(journalKeys.day('2026-11-10'), null);
    client.setQueryData(journalKeys.month('2026-11'), { items: [] });
    client.setQueryData(homeKeys.all, {});
    client.setQueryData(queryKeys.notifications, { items: [] });
    client.setQueryData(queryKeys.unreadNotifications, { items: [] });
    client.setQueryData(['pages'], { items: [] });

    const open = renderHook(() => useOpenJournalDay(), { wrapper });
    await act(async () => {
      await open.result.current.mutateAsync('2026-11-10');
    });

    expect(invalidated(client, journalKeys.day('2026-11-10'))).toBe(true);
    expect(invalidated(client, journalKeys.month('2026-11'))).toBe(true);
    expect(invalidated(client, homeKeys.all)).toBe(true);
    expect(invalidated(client, queryKeys.notifications)).toBe(true);
    expect(invalidated(client, queryKeys.unreadNotifications)).toBe(true);
    expect(invalidated(client, ['pages'])).toBe(true);
  });

  it('humor, estrela e destaque invalidam o dia, o mês, a Início e o sino', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(journalKeys.day('2026-11-10'), null);
    client.setQueryData(journalKeys.month('2026-11'), { items: [] });
    client.setQueryData(journalKeys.summary('2026-11-10'), null);
    client.setQueryData(homeKeys.all, {});
    client.setQueryData(queryKeys.notifications, { items: [] });
    client.setQueryData(queryKeys.recentNotifications, { items: [] });

    const update = renderHook(() => useUpdateJournalDay(), { wrapper });
    await act(async () => {
      await update.result.current.mutateAsync({
        day: '2026-11-10',
        input: { mood: 4, starred: true },
      });
    });

    expect(invalidated(client, journalKeys.day('2026-11-10'))).toBe(true);
    expect(invalidated(client, journalKeys.month('2026-11'))).toBe(true);
    expect(invalidated(client, homeKeys.all)).toBe(true);
    expect(invalidated(client, queryKeys.notifications)).toBe(true);
    expect(invalidated(client, queryKeys.recentNotifications)).toBe(true);
    expect(invalidated(client, journalKeys.summary('2026-11-10'))).toBe(true);
  });
});

describe('cliente do Diário: painel "O dia"', () => {
  it('monta o resumo com agenda, tarefas, hábitos, gastos, viagens e sonhos do fake', async () => {
    const { api } = setup();
    api.addCalendar('Pessoal', { isDefault: true });
    api.addEvent({
      title: 'Consulta',
      allDay: true,
      startAt: Date.UTC(2026, 10, 10),
      endAt: Date.UTC(2026, 10, 11),
      startDate: '2026-11-10',
      endDate: '2026-11-11',
    });
    const task = api.addTask('Enviar proposta');
    const done = api.tasks.find((item) => item.id === task.id);
    if (done !== undefined) {
      done.status = 'done';
      done.completedAt = Date.UTC(2026, 10, 10, 9, 0);
    }
    const habit = api.addHabit('Alongar', { startDay: '2026-11-01' });
    api.addHabitLog(habit.id, '2026-11-10', 1);
    const account = api.addFinanceAccount('Conta', 'checking');
    const category = api.addFinanceCategory('Mercado', 'expense');
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: category.id,
      amountCents: 3_200,
      day: '2026-11-10',
    });
    api.addFinanceTransaction('Padaria', {
      accountId: account.id,
      categoryId: category.id,
      amountCents: 1_200,
      day: '2026-11-10',
    });
    api.addTravelTrip('Lisboa', { startDay: '2026-11-10', endDay: '2026-11-20' });
    const trip = api.travelTrips[0];
    api.addDream('Ver o mar', {
      status: 'realized',
      realized: { day: '2026-11-10', note: null },
    });

    const summary = await getJournalSummary('2026-11-10');

    expect(summary.events.map((item) => item.title)).toContain('Consulta');
    expect(summary.tasksDone.map((item) => item.title)).toEqual(['Enviar proposta']);
    expect(summary.habitsDone.map((item) => item.title)).toEqual(['Alongar']);
    expect(summary.finance.totalCents).toBe(4_400);
    expect(summary.finance.topExpenses.map((item) => item.description)).toEqual([
      'Feira',
      'Padaria',
    ]);
    expect(summary.trips).toEqual([{ id: trip?.id, name: 'Lisboa', kind: 'start' }]);
    expect(summary.dreams.map((item) => item.title)).toEqual(['Ver o mar']);
  });
});
