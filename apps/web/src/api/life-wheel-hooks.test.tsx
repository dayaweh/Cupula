import type { LifeArea } from '@cupula/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import {
  lifeWheelKeys,
  useLifeWheel,
  useLifeWheelMonth,
  useSaveLifeWheel,
} from './life-wheel-hooks.ts';

/*
 * Hooks da Roda da Vida (contrato da fase 4, seções 5.5 e 4.4).
 *
 * A leitura é por intervalo; a escrita substitui o mês inteiro e invalida o prefixo
 * `['life-wheel']`, mais a atividade. A chave do mês só é semeada pela resposta do `PUT`.
 */

const MONTH = '2026-11';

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

function area(api: FakeApi, name: string, position: number): LifeArea {
  const created: LifeArea = {
    id: api.id(),
    name,
    color: null,
    icon: null,
    position,
    createdAt: api.now,
    updatedAt: api.now,
  };
  api.lifeAreas.push(created);
  return created;
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

describe('chaves de cache da Roda (5.5)', () => {
  it('usa o prefixo `life-wheel`, o intervalo e o mês', () => {
    expect(lifeWheelKeys.all).toEqual(['life-wheel']);
    expect(lifeWheelKeys.range('2026-01', MONTH)).toEqual([
      'life-wheel',
      'range',
      '2026-01',
      MONTH,
    ]);
    expect(lifeWheelKeys.month(MONTH)).toEqual(['life-wheel', 'month', MONTH]);
  });
});

describe('hooks da Roda: consultas', () => {
  it('carrega os meses avaliados do intervalo', async () => {
    const { api, wrapper } = setup();
    const saude = area(api, 'Saúde', 0);
    api.addLifeWheelScore(MONTH, saude.id, 8, 'Semana boa');

    const wheel = renderHook(() => useLifeWheel('2026-01', MONTH), { wrapper });
    await waitFor(() => {
      expect(wheel.result.current.isSuccess).toBe(true);
    });
    // O serviço devolve todos os meses do intervalo; só novembro tem nota (REV-4-13).
    const items = wheel.result.current.data?.items ?? [];
    expect(items).toHaveLength(11);
    expect(items.find((item) => item.month === MONTH)?.scores[0]?.score).toBe(8);
    expect(items.filter((item) => item.scores.length > 0)).toHaveLength(1);
  });

  it('carrega um mês só com a chave própria', async () => {
    const { api, wrapper } = setup();
    const saude = area(api, 'Saúde', 0);
    api.addLifeWheelScore(MONTH, saude.id, 7);

    const wheel = renderHook(() => useLifeWheelMonth(MONTH), { wrapper });
    await waitFor(() => {
      expect(wheel.result.current.isSuccess).toBe(true);
    });
    expect(wheel.result.current.data?.items[0]?.month).toBe(MONTH);
  });
});

describe('hooks da Roda: gravação', () => {
  it('substitui o mês, semeia a chave do mês e invalida o prefixo', async () => {
    const { api, client, wrapper } = setup();
    const saude = area(api, 'Saúde', 0);
    const carreira = area(api, 'Carreira', 1);
    client.setQueryData(lifeWheelKeys.range('2026-01', MONTH), { items: [] });
    client.setQueryData(agendaKeys.activity, { pages: [], pageParams: [] });

    const save = renderHook(() => useSaveLifeWheel(), { wrapper });
    await act(async () => {
      await save.result.current.mutateAsync({
        month: MONTH,
        input: {
          scores: [
            { lifeAreaId: saude.id, score: 9 },
            { lifeAreaId: carreira.id, score: 5, note: 'Semana cheia' },
          ],
        },
      });
    });

    expect(invalidated(client, lifeWheelKeys.range('2026-01', MONTH))).toBe(true);
    expect(invalidated(client, agendaKeys.activity)).toBe(true);

    const month = client.getQueryData<{ items: { month: string }[] }>(lifeWheelKeys.month(MONTH));
    expect(month?.items[0]?.month).toBe(MONTH);
    expect(api.lifeWheelScores).toHaveLength(2);
  });
});
