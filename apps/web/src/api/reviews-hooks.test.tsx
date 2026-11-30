import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { focusKeys } from './focus-hooks.ts';
import { homeKeys } from './home-hooks.ts';
import { queryKeys } from './hooks.ts';
import {
  reviewKeys,
  useCompleteReview,
  usePendingReview,
  useReview,
  useReviewSummary,
  useReviews,
  useSkipReview,
} from './reviews-hooks.ts';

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

describe('chaves de cache da Revisão', () => {
  it('usa as chaves da pendência, da lista e da semana', () => {
    expect(reviewKeys.all).toEqual(['reviews']);
    expect(reviewKeys.pending).toEqual(['reviews', 'pending']);
    expect(reviewKeys.list('2026')).toEqual(['reviews', 'list', '2026']);
    expect(reviewKeys.detail('2026-11-02')).toEqual(['reviews', '2026-11-02']);
    expect(reviewKeys.summary('2026-11-02')).toEqual(['reviews', '2026-11-02', 'summary']);
  });
});

describe('hooks da Revisão: consultas', () => {
  it('lê a pendência, a lista, o detalhe e o resumo', async () => {
    const { api, wrapper } = setup();
    api.weeklyReviews.push({
      id: api.id(),
      weekStart: '2026-11-02',
      status: 'done',
      pageId: null,
      answers: { highlight: 'A entrega saiu.' },
      highlight: 'A entrega saiu.',
      completedAt: api.now,
      revision: 1,
    });

    const pending = renderHook(() => usePendingReview(), { wrapper });
    await waitFor(() => {
      expect(pending.result.current.isSuccess).toBe(true);
    });
    expect(pending.result.current.data).toBeNull();

    const list = renderHook(() => useReviews('2026'), { wrapper });
    await waitFor(() => {
      expect(list.result.current.isSuccess).toBe(true);
    });
    expect(list.result.current.data?.items).toHaveLength(1);

    const detail = renderHook(() => useReview('2026-11-02'), { wrapper });
    await waitFor(() => {
      expect(detail.result.current.isSuccess).toBe(true);
    });
    expect(detail.result.current.data?.highlight).toBe('A entrega saiu.');

    const summary = renderHook(() => useReviewSummary('2026-11-02'), { wrapper });
    await waitFor(() => {
      expect(summary.result.current.isSuccess).toBe(true);
    });
    expect(summary.result.current.data?.weekEnd).toBe('2026-11-08');
  });
});

describe('hooks da Revisão: invalidação', () => {
  it('concluir invalida revisões, foco, pendência, Início, tarefas, sino e páginas', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(reviewKeys.pending, { weekStart: '2026-11-02' });
    client.setQueryData(reviewKeys.list('2026'), { items: [] });
    client.setQueryData(focusKeys.list('2026-11-09'), { items: [], count: 0 });
    client.setQueryData(homeKeys.all, {});
    client.setQueryData(agendaKeys.tasksAll, { items: [] });
    client.setQueryData(queryKeys.notifications, { items: [] });
    client.setQueryData(['pages'], { items: [] });

    const complete = renderHook(() => useCompleteReview(), { wrapper });
    await act(async () => {
      await complete.result.current.mutateAsync({
        weekStart: '2026-11-02',
        input: { answers: { good: 'Semana calma.' } },
      });
    });

    expect(invalidated(client, reviewKeys.list('2026'))).toBe(true);
    expect(invalidated(client, reviewKeys.pending)).toBe(true);
    expect(invalidated(client, focusKeys.list('2026-11-09'))).toBe(true);
    expect(invalidated(client, homeKeys.all)).toBe(true);
    expect(invalidated(client, agendaKeys.tasksAll)).toBe(true);
    expect(invalidated(client, queryKeys.notifications)).toBe(true);
    expect(invalidated(client, ['pages'])).toBe(true);
    expect(client.getQueryData(reviewKeys.detail('2026-11-02'))).toBeDefined();
  });

  it('pular invalida a pendência e a Início', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(reviewKeys.pending, { weekStart: '2026-11-02' });
    client.setQueryData(homeKeys.all, {});
    client.setQueryData(focusKeys.list('2026-11-09'), { items: [], count: 0 });

    const skip = renderHook(() => useSkipReview(), { wrapper });
    await act(async () => {
      await skip.result.current.mutateAsync('2026-11-02');
    });

    expect(invalidated(client, reviewKeys.pending)).toBe(true);
    expect(invalidated(client, homeKeys.all)).toBe(true);
    expect(invalidated(client, focusKeys.list('2026-11-09'))).toBe(true);
  });
});
