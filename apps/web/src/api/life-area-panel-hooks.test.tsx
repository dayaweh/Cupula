import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { lifeAreaPanelKeys, useLifeAreaPanel } from './life-area-panel-hooks.ts';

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

describe('chaves e leituras do painel por área', () => {
  it('usa a chave por área', () => {
    expect(lifeAreaPanelKeys.all).toEqual(['life-area-panel']);
    expect(lifeAreaPanelKeys.panel('a1')).toEqual(['life-area-panel', 'a1']);
  });

  it('lê o painel e não busca sem área', async () => {
    const { api, wrapper } = setup();
    const area = api.addLifeArea('Trabalho');

    const panel = renderHook(() => useLifeAreaPanel(area.id), { wrapper });
    await waitFor(() => {
      expect(panel.result.current.isSuccess).toBe(true);
    });
    expect(panel.result.current.data?.area.name).toBe('Trabalho');

    const hidden = renderHook(() => useLifeAreaPanel('', false), { wrapper });
    expect(hidden.result.current.fetchStatus).toBe('idle');
  });
});
