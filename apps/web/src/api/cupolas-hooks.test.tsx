import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { agendaKeys } from './agenda-hooks.ts';
import { createCupola as createCupolaRequest } from './cupolas.ts';
import {
  cupolasKeys,
  useCreateCupola,
  useCupolas,
  useCupolaMembers,
  useDeleteCupola,
  useRenameCupola,
} from './cupolas-hooks.ts';
import { projectsKeys } from './projects-hooks.ts';

/*
 * Hooks de Cúpulas (contrato da fase 6, seções 5.1 e 5.8).
 *
 * O que está em teste: as chaves, a cúpula pessoal na lista, os membros em leitura e a
 * invalidação. Criar/apagar cúpula mexe em `['projects']` e `['project-statuses']`; renomear
 * não mexe nos status.
 */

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

describe('chaves de cache de cúpulas (5.8)', () => {
  it('usa `cupolas`, o detalhe e os membros por id', () => {
    expect(cupolasKeys.all).toEqual(['cupolas']);
    expect(cupolasKeys.detail('c1')).toEqual(['cupolas', 'c1']);
    expect(cupolasKeys.members('c1')).toEqual(['cupolas', 'c1', 'members']);
  });
});

describe('hooks de cúpulas: consultas', () => {
  it('lista a pessoal e os membros em leitura', async () => {
    const { wrapper } = setup();

    const list = renderHook(() => useCupolas(), { wrapper });
    await waitFor(() => {
      expect(list.result.current.isSuccess).toBe(true);
    });
    const personal = list.result.current.data?.items[0];
    expect(personal?.name).toBe('Pessoal');
    expect(personal?.isPersonal).toBe(true);

    const members = renderHook(() => useCupolaMembers(personal?.id ?? ''), { wrapper });
    await waitFor(() => {
      expect(members.result.current.isSuccess).toBe(true);
    });
    expect(members.result.current.data?.items[0]?.role).toBe('owner');
  });
});

describe('hooks de cúpulas: invalidação', () => {
  it('criar cúpula semeia o detalhe e refaz cúpulas, projetos e status', async () => {
    const { client, wrapper } = setup();
    client.setQueryData(cupolasKeys.all, { items: [] });
    client.setQueryData(projectsKeys.board({}), { statuses: [] });
    client.setQueryData(projectsKeys.statuses(), { items: [] });
    client.setQueryData(agendaKeys.search, { items: [] });

    const create = renderHook(() => useCreateCupola(), { wrapper });
    let createdId = '';
    await act(async () => {
      const created = await create.result.current.mutateAsync({ name: 'Casa' });
      createdId = created.id;
    });

    expect(client.getQueryData(cupolasKeys.detail(createdId))).toBeDefined();
    expect(invalidated(client, cupolasKeys.all)).toBe(true);
    expect(invalidated(client, projectsKeys.board({}))).toBe(true);
    expect(invalidated(client, projectsKeys.statuses())).toBe(true);
    expect(invalidated(client, agendaKeys.search)).toBe(true);
  });

  it('renomear refaz a cúpula sem mexer nos status', async () => {
    const { client, wrapper } = setup();
    const cupola = await createCupolaRequest({ name: 'Casa' });
    client.setQueryData(cupolasKeys.all, { items: [] });
    client.setQueryData(cupolasKeys.detail(cupola.id), cupola);
    client.setQueryData(projectsKeys.statuses(cupola.id), { items: [] });

    const rename = renderHook(() => useRenameCupola(), { wrapper });
    await act(async () => {
      await rename.result.current.mutateAsync({
        id: cupola.id,
        input: { baseRevision: cupola.revision, name: 'Família' },
      });
    });

    expect(invalidated(client, cupolasKeys.all)).toBe(true);
    expect(invalidated(client, projectsKeys.statuses(cupola.id))).toBe(false);
  });

  it('apagar cúpula limpa detalhe e membros e refaz projetos', async () => {
    const { client, wrapper } = setup();
    const cupola = await createCupolaRequest({ name: 'Trabalho' });
    client.setQueryData(cupolasKeys.detail(cupola.id), cupola);
    client.setQueryData(cupolasKeys.members(cupola.id), { items: [] });
    client.setQueryData(projectsKeys.board({}), { statuses: [] });

    const remove = renderHook(() => useDeleteCupola(), { wrapper });
    await act(async () => {
      await remove.result.current.mutateAsync(cupola.id);
    });

    expect(client.getQueryData(cupolasKeys.detail(cupola.id))).toBeUndefined();
    expect(client.getQueryData(cupolasKeys.members(cupola.id))).toBeUndefined();
    expect(invalidated(client, projectsKeys.board({}))).toBe(true);
  });
});
