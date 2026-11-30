import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { homeKeys, useHomeFinance, useHomeGoals } from './home-hooks.ts';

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

describe('chaves de cache e leituras da Início', () => {
  it('usa as chaves por cartão', () => {
    expect(homeKeys.all).toEqual(['home']);
    expect(homeKeys.finance).toEqual(['home', 'finance']);
    expect(homeKeys.goals).toEqual(['home', 'goals']);
  });

  it('finanças devolve null quando o fake responde 204 e não busca com o cartão desligado', async () => {
    const { wrapper } = setup();

    const finance = renderHook(() => useHomeFinance(), { wrapper });
    await waitFor(() => {
      expect(finance.result.current.isSuccess).toBe(true);
    });
    expect(finance.result.current.data).toBeNull();

    const hidden = renderHook(() => useHomeFinance(false), { wrapper });
    expect(hidden.result.current.fetchStatus).toBe('idle');
  });

  it('metas em andamento lêem o cartão', async () => {
    const { api, wrapper } = setup();
    api.addGoal('Prazo perto', { dueDay: '2026-12-01' });

    const goals = renderHook(() => useHomeGoals(), { wrapper });
    await waitFor(() => {
      expect(goals.result.current.isSuccess).toBe(true);
    });
    expect(goals.result.current.data?.items.map((item) => item.title)).toEqual(['Prazo perto']);
  });
});
