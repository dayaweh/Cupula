import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { quotesKeys, useCreateQuote, useQuotes, useTodayQuote } from './quotes-hooks.ts';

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

describe('chaves e leituras das Frases', () => {
  it('usa as chaves da lista e do dia', () => {
    expect(quotesKeys.all).toEqual(['quotes']);
    expect(quotesKeys.list).toEqual(['quotes', 'list']);
    expect(quotesKeys.today).toEqual(['quotes', 'today']);
  });

  it('lê a frase do dia como null quando não há nenhuma', async () => {
    const { api, wrapper } = setup();
    api.settings = { ...api.settings, quotes: { builtIn: false } };

    const today = renderHook(() => useTodayQuote(), { wrapper });
    await waitFor(() => {
      expect(today.result.current.isSuccess).toBe(true);
    });
    expect(today.result.current.data).toBeNull();

    const list = renderHook(() => useQuotes(), { wrapper });
    await waitFor(() => {
      expect(list.result.current.isSuccess).toBe(true);
    });
    expect(list.result.current.data?.items).toEqual([]);
  });

  it('criar frase invalida a lista e a frase do dia', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(quotesKeys.list, { items: [] });
    client.setQueryData(quotesKeys.today, null);

    const create = renderHook(() => useCreateQuote(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({ text: 'Nova frase', author: 'Eu' });
    });

    expect(invalidated(client, quotesKeys.list)).toBe(true);
    expect(invalidated(client, quotesKeys.today)).toBe(true);
  });
});
