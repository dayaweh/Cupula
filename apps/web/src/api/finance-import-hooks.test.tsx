import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { financeKeys } from './finance-hooks.ts';
import {
  useCommitFinanceImport,
  usePreviewFinanceImport,
  useUndoFinanceImport,
} from './finance-import-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';

/*
 * Hooks da importação (contrato da fase 5, seções 2.9 e I8).
 *
 * A prévia é leitura: não invalida cache. A confirmação e o desfazer são escritas de
 * lançamento em lote e refazem `['finance']`, `['agenda']` e `['goals']`, como o contrato pede.
 */

const CSV_TEXT = ['Data;Descrição;Valor', '05/11/2026;Mercado;-45,90'].join('\n');
const MAPPING = {
  separator: ';',
  decimal: 'comma',
  dateFormat: 'DD/MM/AAAA',
  headerRows: 1,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
} as const;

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

function seedCache(client: QueryClient): void {
  client.setQueryData(financeKeys.overview('2026-11'), {});
  client.setQueryData(agendaKeys.feed({ from: 1, to: 2 }), { pages: [], pageParams: [] });
  client.setQueryData(goalsKeys.list({}), { items: [] });
  client.setQueryData(['tasks', 'today', null, null, null, null], {
    pages: [],
    pageParams: [],
  });
}

describe('hooks da importação', () => {
  it('a prévia não invalida nada, e o commit refaz finanças, agenda e metas', async () => {
    const { api, client, wrapper } = setup();
    const account = api.addFinanceAccount('Nubank', 'checking');
    seedCache(client);

    const previewHook = renderHook(() => usePreviewFinanceImport(), { wrapper });
    const preview = await previewHook.result.current.mutateAsync({
      accountId: account.id,
      format: 'csv',
      file: new File([CSV_TEXT], 'extrato.csv', { type: 'text/csv' }),
      mapping: MAPPING,
    });
    expect(preview.totalRows).toBe(1);
    expect(invalidated(client, financeKeys.overview('2026-11'))).toBe(false);

    const commitHook = renderHook(() => useCommitFinanceImport(), { wrapper });
    await act(async () => {
      await commitHook.result.current.mutateAsync({
        previewToken: preview.previewToken,
        rows: [{ line: 2, include: true }],
      });
    });

    expect(invalidated(client, financeKeys.overview('2026-11'))).toBe(true);
    expect(invalidated(client, agendaKeys.feed({ from: 1, to: 2 }))).toBe(true);
    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
    expect(invalidated(client, ['tasks', 'today', null, null, null, null])).toBe(false);
  });

  it('desfazer o lote invalida as mesmas famílias', async () => {
    const { api, client, wrapper } = setup();
    const account = api.addFinanceAccount('Nubank', 'checking');
    seedCache(client);

    const previewHook = renderHook(() => usePreviewFinanceImport(), { wrapper });
    const preview = await previewHook.result.current.mutateAsync({
      accountId: account.id,
      format: 'csv',
      file: new File([CSV_TEXT], 'extrato.csv', { type: 'text/csv' }),
      mapping: MAPPING,
    });
    const commitHook = renderHook(() => useCommitFinanceImport(), { wrapper });
    const batch = await commitHook.result.current.mutateAsync({
      previewToken: preview.previewToken,
      rows: [{ line: 2, include: true }],
    });

    const undoHook = renderHook(() => useUndoFinanceImport(), { wrapper });
    await act(async () => {
      await undoHook.result.current.mutateAsync(batch.id);
    });

    expect(invalidated(client, financeKeys.overview('2026-11'))).toBe(true);
    expect(invalidated(client, agendaKeys.feed({ from: 1, to: 2 }))).toBe(true);
    expect(invalidated(client, goalsKeys.list({}))).toBe(true);
    await waitFor(() => {
      expect(api.financeTransactions.filter((item) => item.deletedAt === null)).toHaveLength(0);
    });
  });
});
