import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FAKE_PASSWORD, FakeApi } from '../test/fake-api.ts';
import {
  aiKeys,
  useAiActivity,
  useAiApprovals,
  useAiClients,
  useApproveAiApproval,
  useCreateAiClient,
  usePatchAiClient,
  useRejectAiApproval,
  useRevokeAiClient,
} from './ai-hooks.ts';
import { queryKeys } from './hooks.ts';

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

function seed(client: QueryClient, key: Parameters<QueryClient['setQueryData']>[0]): void {
  client.setQueryData(key, { pages: [], pageParams: [] });
}

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

describe('chaves de cache da IA', () => {
  it('usa `ai` com clientes, pedidos e atividade', () => {
    expect(aiKeys.all).toEqual(['ai']);
    expect(aiKeys.clients).toEqual(['ai', 'clients']);
    expect(aiKeys.approvals()).toEqual(['ai', 'approvals', 'all']);
    expect(aiKeys.approvals('pending')).toEqual(['ai', 'approvals', 'pending']);
    expect(aiKeys.activity({})).toEqual(['ai', 'activity', {}]);
  });
});

describe('hooks da IA: leitura', () => {
  it('lê clientes, pedidos por estado e a atividade paginada', async () => {
    const { api, wrapper } = setup();
    const writer = api.addAiClient('Claude Code', 'write');
    api.addAiApproval({ clientId: writer.id, tool: 'apagar_nota', summary: 'Apagar a nota' });
    api.addAiApproval({
      clientId: writer.id,
      tool: 'apagar_nota',
      summary: 'Apagar outra',
      status: 'rejected',
    });
    api.addAiRead({ clientId: writer.id, tool: 'listar_notas', entityType: 'page' });
    api.addAiRead({ clientId: writer.id, tool: 'listar_tarefas', entityType: 'task' });
    api.aiActivityPageSize = 2;

    const clients = renderHook(() => useAiClients(), { wrapper });
    const pending = renderHook(() => useAiApprovals('pending'), { wrapper });
    const activity = renderHook(() => useAiActivity({ kind: 'read' }), { wrapper });

    await waitFor(() => {
      expect(clients.result.current.data?.items).toHaveLength(1);
    });
    await waitFor(() => {
      expect(pending.result.current.data?.items).toHaveLength(1);
    });
    await waitFor(() => {
      expect(activity.result.current.data?.pages[0]?.items).toHaveLength(2);
    });
    expect(activity.result.current.hasNextPage).toBe(false);
    expect(api.callsTo('GET', '/ai/activity')[0]?.query.get('kind')).toBe('read');
  });

  it('o cursor da atividade avança para a próxima página', async () => {
    const { api, wrapper } = setup();
    const writer = api.addAiClient('Claude Code');
    for (let index = 0; index < 3; index += 1) {
      api.addAiRead({ clientId: writer.id, tool: 'listar_notas', entityType: 'page' });
    }
    api.aiActivityPageSize = 2;

    const activity = renderHook(() => useAiActivity({}), { wrapper });
    await waitFor(() => {
      expect(activity.result.current.hasNextPage).toBe(true);
    });
    await act(async () => {
      await activity.result.current.fetchNextPage();
    });

    await waitFor(() => {
      expect(activity.result.current.data?.pages).toHaveLength(2);
    });
    expect(activity.result.current.hasNextPage).toBe(false);
    expect(api.callsTo('GET', '/ai/activity')[1]?.query.get('cursor')).toBe('2');
  });
});

describe('hooks da IA: clientes e o token', () => {
  it('criar um cliente atualiza a lista de clientes e entrega o token só a quem chamou', async () => {
    const { wrapper } = setup();
    const clients = renderHook(() => useAiClients(), { wrapper });
    await waitFor(() => {
      expect(clients.result.current.data?.items).toEqual([]);
    });
    const create = renderHook(() => useCreateAiClient(), { wrapper });

    let token = '';
    await act(async () => {
      const created = await create.result.current.mutateAsync({
        name: 'Claude Code',
        scope: 'read',
        password: FAKE_PASSWORD,
      });
      token = created.token;
    });

    expect(token).toMatch(/^cmcp_/);
    await waitFor(() => {
      expect(clients.result.current.data?.items).toHaveLength(1);
    });
    expect(JSON.stringify(clients.result.current.data)).not.toContain(token);
  });

  it('o token não fica no cache de consultas nem no de mutações depois de limpar o resultado', async () => {
    const { client, wrapper } = setup();
    const create = renderHook(() => useCreateAiClient(), { wrapper });

    let token = '';
    await act(async () => {
      const created = await create.result.current.mutateAsync({
        name: 'Claude Code',
        scope: 'write',
        password: FAKE_PASSWORD,
      });
      token = created.token;
    });
    expect(token).not.toBe('');

    const queries = JSON.stringify(
      client
        .getQueryCache()
        .getAll()
        .map((query) => query.state.data),
    );
    expect(queries).not.toContain(token);

    act(() => {
      create.result.current.reset();
    });

    await waitFor(() => {
      expect(client.getMutationCache().getAll()).toHaveLength(0);
    });
    expect(JSON.stringify(client.getMutationCache().getAll())).not.toContain(token);
  });

  it('mudar o escopo e revogar atualizam a lista de clientes', async () => {
    const { api, client, wrapper } = setup();
    const item = api.addAiClient('Claude Code');
    seed(client, aiKeys.clients);
    seed(client, queryKeys.activity);
    seed(client, aiKeys.approvals());
    seed(client, queryKeys.notifications);

    const patch = renderHook(() => usePatchAiClient(), { wrapper });
    await act(async () => {
      await patch.result.current.mutateAsync({
        id: item.id,
        input: { scope: 'write', password: FAKE_PASSWORD },
      });
    });
    expect(api.aiClients[0]?.scope).toBe('write');
    expect(invalidated(client, aiKeys.clients)).toBe(true);

    const revoke = renderHook(() => useRevokeAiClient(), { wrapper });
    await act(async () => {
      await revoke.result.current.mutateAsync(item.id);
    });
    expect(api.aiClients[0]?.revokedAt).toBe(api.now);
    expect(invalidated(client, queryKeys.activity)).toBe(true);
    expect(invalidated(client, aiKeys.approvals())).toBe(true);
    expect(invalidated(client, queryKeys.notifications)).toBe(true);
  });
});

describe('hooks da IA: invalidação entre pedidos, atividade e sino', () => {
  it('aprovar atualiza pedidos, atividade e o sino', async () => {
    const { api, client, wrapper } = setup();
    const writer = api.addAiClient('Claude Code', 'write');
    const approval = api.addAiApproval({
      clientId: writer.id,
      tool: 'apagar_nota',
      summary: 'Apagar a nota',
    });
    seed(client, aiKeys.approvals('pending'));
    seed(client, aiKeys.activity({}));
    seed(client, queryKeys.unreadNotifications);
    seed(client, queryKeys.recentNotifications);
    seed(client, queryKeys.activity);

    const approve = renderHook(() => useApproveAiApproval(), { wrapper });
    await act(async () => {
      const result = await approve.result.current.mutateAsync(approval.id);
      expect(result.status).toBe('executed');
    });

    expect(invalidated(client, aiKeys.approvals('pending'))).toBe(true);
    expect(invalidated(client, aiKeys.activity({}))).toBe(true);
    expect(invalidated(client, queryKeys.unreadNotifications)).toBe(true);
    expect(invalidated(client, queryKeys.recentNotifications)).toBe(true);
    expect(invalidated(client, queryKeys.activity)).toBe(true);
  });

  it('recusar atualiza pedidos, atividade e o sino', async () => {
    const { api, client, wrapper } = setup();
    const writer = api.addAiClient('Claude Code', 'write');
    const approval = api.addAiApproval({
      clientId: writer.id,
      tool: 'criar_evento',
      summary: 'Criar evento',
    });
    seed(client, aiKeys.approvals('executed'));
    seed(client, aiKeys.activity({ kind: 'approval' }));
    seed(client, queryKeys.unreadNotifications);

    const reject = renderHook(() => useRejectAiApproval(), { wrapper });
    await act(async () => {
      const result = await reject.result.current.mutateAsync(approval.id);
      expect(result.status).toBe('rejected');
    });

    expect(invalidated(client, aiKeys.approvals('executed'))).toBe(true);
    expect(invalidated(client, aiKeys.activity({ kind: 'approval' }))).toBe(true);
    expect(invalidated(client, queryKeys.unreadNotifications)).toBe(true);
  });
});
