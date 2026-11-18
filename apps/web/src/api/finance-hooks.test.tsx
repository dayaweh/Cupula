import type { FinanceStatement } from '@cupula/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { updateFinanceAccount } from './finance.ts';
import {
  financeKeys,
  useCreateFinanceTransaction,
  useFinanceOverview,
  useFinanceTransactions,
  usePayFinanceStatement,
  useUpdateFinanceAccount,
} from './finance-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';

/*
 * Hooks de Finanças (contrato da fase 5, seções 5, 2.10 e I1/I3).
 *
 * O que está em teste: as chaves de cache, a paginação por cursor da lista, as invalidações
 * mínimas de toda escrita (`['finance']`, `['agenda']`, `['goals']`) e o `409` que sobe como
 * conflito sem tocar no cache.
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

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('chaves de cache de finanças', () => {
  it('usa o prefixo `finance` com a fatura, o orçamento, o painel e a visão geral', () => {
    expect(financeKeys.all).toEqual(['finance']);
    expect(financeKeys.accounts(false)).toEqual(['finance', 'accounts', false]);
    expect(financeKeys.statement('card', '2026-11')).toEqual([
      'finance',
      'statement',
      'card',
      '2026-11',
    ]);
    expect(financeKeys.budget('2026-11')).toEqual(['finance', 'budgets', '2026-11']);
    expect(financeKeys.report('categories', '2026-11')).toEqual([
      'finance',
      'reports',
      'categories',
      '2026-11',
    ]);
    expect(financeKeys.overview()).toEqual(['finance', 'overview', null]);
    expect(financeKeys.transactions({ from: '2026-11-01', to: DAY, accountId: 'a1' })).toEqual([
      'finance',
      'transactions',
      '2026-11-01',
      DAY,
      'a1',
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});

describe('hooks de finanças: consultas', () => {
  it('carrega a visão geral do mês', async () => {
    const { api, wrapper } = setup();
    api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 100_000 });

    const overview = renderHook(() => useFinanceOverview('2026-11'), { wrapper });
    await waitFor(() => {
      expect(overview.result.current.isSuccess).toBe(true);
    });
    expect(overview.result.current.data?.accounts[0]?.name).toBe('Nubank');
    expect(overview.result.current.data?.netWorthCents).toBe(100_000);
  });

  it('a lista de lançamentos pagina por cursor com a mesma chave de filtro', async () => {
    const { api, wrapper } = setup();
    const account = api.addFinanceAccount('Nubank', 'checking');
    for (let index = 0; index < 55; index += 1) {
      api.addFinanceTransaction(`Compra ${String(index)}`, {
        accountId: account.id,
        day: index < 30 ? '2026-11-01' : '2026-11-02',
        amountCents: 100 + index,
      });
    }
    const filters = { from: '2026-11-01', to: DAY } as const;

    const list = renderHook(() => useFinanceTransactions(filters), { wrapper });
    await waitFor(() => {
      expect(list.result.current.isSuccess).toBe(true);
    });
    expect(list.result.current.data?.pages).toHaveLength(1);
    expect(list.result.current.data?.pages[0]?.items).toHaveLength(50);
    expect(list.result.current.hasNextPage).toBe(true);

    await act(async () => {
      await list.result.current.fetchNextPage();
    });
    await waitFor(() => {
      expect(list.result.current.data?.pages).toHaveLength(2);
    });
    const all = list.result.current.data?.pages.flatMap((page) => page.items) ?? [];
    expect(all).toHaveLength(55);
    expect(list.result.current.hasNextPage).toBe(false);

    const call = api.callsTo('GET', '/finance/transactions')[1];
    expect(call?.query.get('cursor')).toBe('50');
  });
});

describe('hooks de finanças: invalidação de escrita (2.10)', () => {
  it('criar lançamento refaz finanças, agenda e metas, sem tocar em tarefas', async () => {
    const { api, client, wrapper } = setup();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const category = api.addFinanceCategory('Alimentação', 'expense');
    const filters = { from: '2026-11-01', to: DAY } as const;

    client.setQueryData(financeKeys.transactions(filters), { pages: [], pageParams: [] });
    client.setQueryData(financeKeys.overview('2026-11'), {});
    client.setQueryData(agendaKeys.feed({ from: FROM, to: TO }), {
      pages: [],
      pageParams: [],
    });
    client.setQueryData(goalsKeys.list({}), { items: [] });
    client.setQueryData(['tasks', 'today', null, null, null, null], {
      pages: [],
      pageParams: [],
    });

    const create = renderHook(() => useCreateFinanceTransaction(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({
        kind: 'expense',
        day: DAY,
        amountCents: 4_590,
        accountId: account.id,
        categoryId: category.id,
        description: 'Mercado',
      });
    });

    expect(invalidated(client, financeKeys.transactions(filters))).toBe(true);
    expect(invalidated(client, financeKeys.overview('2026-11'))).toBe(true);
    expect(invalidated(client, agendaKeys.feed({ from: FROM, to: TO }))).toBe(true);
    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
    expect(invalidated(client, ['tasks', 'today', null, null, null, null])).toBe(false);
  });

  it('editar conta com baseRevision vencida sobe o conflito e não invalida o cache', async () => {
    const { api, client, wrapper } = setup();
    const account = api.addFinanceAccount('Nubank', 'checking');
    client.setQueryData(financeKeys.account(account.id), account);
    await updateFinanceAccount(account.id, { baseRevision: 1, name: 'Nubank PJ' });

    const update = renderHook(() => useUpdateFinanceAccount(), { wrapper });
    const error = await failureOf(
      update.result.current.mutateAsync({
        id: account.id,
        input: { baseRevision: 1, name: 'Outra aba' },
      }),
    );

    expect(error).not.toBeNull();
    expect(invalidated(client, financeKeys.account(account.id))).toBe(false);
  });
});

describe('hooks de finanças: fatura', () => {
  it('pagar a fatura semeia a fatura no cache e invalida as contas', async () => {
    const { api, client, wrapper } = setup();
    const checking = api.addFinanceAccount('Nubank', 'checking', {
      openingBalanceCents: 200_000,
    });
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      day: '2026-11-01',
      amountCents: 10_000,
    });
    const before = api.callsTo('GET', '/finance/accounts');
    expect(before).toHaveLength(0);
    client.setQueryData(financeKeys.accounts(false), { items: [] });

    const pay = renderHook(() => usePayFinanceStatement(), { wrapper });
    await act(async () => {
      await pay.result.current.mutateAsync({
        cardId: card.id,
        month: '2026-11',
        input: { fromAccountId: checking.id, amountCents: 10_000, day: DAY },
      });
    });

    const cached = client.getQueryData<FinanceStatement>(financeKeys.statement(card.id, '2026-11'));
    expect(cached?.state).toBe('paid');
    expect(cached?.paidCents).toBe(10_000);
    expect(invalidated(client, financeKeys.accounts(false))).toBe(true);
  });
});
