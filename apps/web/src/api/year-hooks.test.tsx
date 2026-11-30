import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { useYearSummary, yearKeys } from './year-hooks.ts';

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

describe('chaves e leituras do Meu ano', () => {
  it('usa a chave por ano', () => {
    expect(yearKeys.all).toEqual(['year']);
    expect(yearKeys.summary(2026)).toEqual(['year', 2026]);
  });

  it('lê o resumo do ano e respeita o cartão desligado', async () => {
    const { wrapper } = setup();

    const year = renderHook(() => useYearSummary(2026), { wrapper });
    await waitFor(() => {
      expect(year.result.current.isSuccess).toBe(true);
    });
    expect(year.result.current.data?.year).toBe(2026);

    const hidden = renderHook(() => useYearSummary(2026, false), { wrapper });
    expect(hidden.result.current.fetchStatus).toBe('idle');
  });
});
