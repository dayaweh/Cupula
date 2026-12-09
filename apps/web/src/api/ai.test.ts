import { MCP_LIMITS } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { FAKE_PASSWORD, FakeApi } from '../test/fake-api.ts';
import { undoActivity } from './resources.ts';
import {
  approveAiApproval,
  createAiClient,
  listAiActivity,
  listAiApprovals,
  listAiClients,
  patchAiClient,
  rejectAiApproval,
  revokeAiClient,
} from './ai.ts';
import { isApiError } from './client.ts';
import { patchSettings } from './resources.ts';

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente da IA: clientes (5.2)', () => {
  it('lista vazia no cofre novo', async () => {
    new FakeApi().install();
    expect(await listAiClients()).toEqual({ items: [] });
  });

  it('cria com a senha, devolve o token uma vez e a lista nunca o traz', async () => {
    const api = new FakeApi().install();

    const created = await createAiClient({
      name: ' Claude Code ',
      scope: 'read',
      password: FAKE_PASSWORD,
    });

    expect(created.name).toBe('Claude Code');
    expect(created.scope).toBe('read');
    expect(created.token).toMatch(/^cmcp_[A-Za-z0-9_-]{43}$/);
    expect(created.lastUsedAt).toBeNull();
    expect(created.revokedAt).toBeNull();

    const list = await listAiClients();
    expect(list.items).toHaveLength(1);
    expect(list.items[0]).not.toHaveProperty('token');
    expect(JSON.stringify(list)).not.toContain(created.token);
    expect(api.callsTo('POST', '/ai/clients')[0]?.rawBody).toContain('"password"');
  });

  it('senha errada recusa com 401 e não cria cliente', async () => {
    const api = new FakeApi().install();

    const error = await failureOf(
      createAiClient({ name: 'Claude Code', scope: 'read', password: 'errada' }),
    );

    expect(isApiError(error) && error.status).toBe(401);
    expect(api.aiClients).toHaveLength(0);
  });

  it('recusa o 11º cliente ativo, como o servidor', async () => {
    const api = new FakeApi().install();
    for (let index = 0; index < MCP_LIMITS.maxClients; index += 1) {
      api.addAiClient(`Cliente ${String(index)}`);
    }

    const error = await failureOf(
      createAiClient({ name: 'Mais um', scope: 'read', password: FAKE_PASSWORD }),
    );

    expect(isApiError(error) && error.status).toBe(400);
  });

  it('cliente revogado não conta no teto', async () => {
    const api = new FakeApi().install();
    for (let index = 0; index < MCP_LIMITS.maxClients; index += 1) {
      api.addAiClient(`Cliente ${String(index)}`);
    }
    const revoked = api.aiClients[0];
    if (revoked) await revokeAiClient(revoked.id);

    const created = await createAiClient({
      name: 'Mais um',
      scope: 'read',
      password: FAKE_PASSWORD,
    });
    expect(created.name).toBe('Mais um');
  });

  it('renomear não pede senha; mudar para escrita pede', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code');

    const renamed = await patchAiClient(client.id, { name: 'Claude Code do notebook' });
    expect(renamed.name).toBe('Claude Code do notebook');
    expect(renamed.scope).toBe('read');

    const denied = await failureOf(patchAiClient(client.id, { scope: 'write' }));
    expect(isApiError(denied) && denied.status).toBe(400);

    const wrong = await failureOf(patchAiClient(client.id, { scope: 'write', password: 'errada' }));
    expect(isApiError(wrong) && wrong.status).toBe(401);
    expect(api.aiClients[0]?.scope).toBe('read');

    const written = await patchAiClient(client.id, { scope: 'write', password: FAKE_PASSWORD });
    expect(written.scope).toBe('write');
  });

  it('voltar para leitura não pede senha', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');

    const back = await patchAiClient(client.id, { scope: 'read' });

    expect(back.scope).toBe('read');
  });

  it('revoga na hora, sem senha, e mantém o registro com revokedAt', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code');

    const revoked = await revokeAiClient(client.id);

    expect(revoked.revokedAt).toBe(api.now);
    const list = await listAiClients();
    expect(list.items[0]?.revokedAt).toBe(api.now);
  });

  it('cliente inexistente responde 404', async () => {
    new FakeApi().install();
    const error = await failureOf(revokeAiClient('00000000-0000-7000-8000-00000000ffff'));
    expect(isApiError(error) && error.status).toBe(404);
  });
});

describe('cliente da IA: interruptores em settings.ai (5.2)', () => {
  it('abre desligada, com os seis módulos do dia a dia ligados e os três sensíveis desligados', () => {
    const api = new FakeApi().install();
    expect(api.settings.ai.enabled).toBe(false);
    expect(api.settings.ai.modules).toEqual({
      notes: true,
      projects: true,
      agenda: true,
      goals: true,
      finance: false,
      people: false,
      travel: true,
      dreams: true,
      journal: false,
    });
  });

  it('ligar o geral pede a senha mestra; desligar não', async () => {
    const api = new FakeApi().install();

    const denied = await failureOf(patchSettings({ ai: { enabled: true } }));
    expect(isApiError(denied) && denied.status).toBe(403);
    expect(isApiError(denied) && denied.message).toBe('Confirme a senha mestra para esta mudança.');
    expect(api.settings.ai.enabled).toBe(false);

    const wrong = await failureOf(patchSettings({ ai: { enabled: true }, password: 'errada' }));
    expect(isApiError(wrong) && wrong.status).toBe(401);

    const on = await patchSettings({ ai: { enabled: true }, password: FAKE_PASSWORD });
    expect(on.ai.enabled).toBe(true);
    expect(on.ai.modules.notes).toBe(true);

    const off = await patchSettings({ ai: { enabled: false } });
    expect(off.ai.enabled).toBe(false);
  });

  it('ligar Finanças, Pessoas ou Diário pede a senha; os outros módulos não', async () => {
    const api = new FakeApi().install();

    for (const module of ['finance', 'people', 'journal'] as const) {
      const denied = await failureOf(patchSettings({ ai: { modules: { [module]: true } } }));
      expect(isApiError(denied) && denied.status).toBe(403);
      expect(api.settings.ai.modules[module]).toBe(false);
    }

    const plain = await patchSettings({ ai: { modules: { notes: false } } });
    expect(plain.ai.modules.notes).toBe(false);
    expect(plain.ai.enabled).toBe(false);

    const sensitive = await patchSettings({
      ai: { modules: { finance: true } },
      password: FAKE_PASSWORD,
    });
    expect(sensitive.ai.modules.finance).toBe(true);
    expect(sensitive.ai.modules.notes).toBe(false);

    const off = await patchSettings({ ai: { modules: { finance: false } } });
    expect(off.ai.modules.finance).toBe(false);
  });
});

describe('cliente da IA: pedidos (2.6)', () => {
  it('lista do mais novo para o mais antigo e filtra por estado', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');
    const old = api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_nota',
      summary: 'Apagar a nota “Antiga”',
      createdAt: api.now - 5_000,
    });
    const fresh = api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_tarefa',
      summary: 'Apagar a tarefa “Nova”',
    });
    api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_evento',
      summary: 'Apagar o evento “Feito”',
      status: 'executed',
    });

    const all = await listAiApprovals();
    expect(all.items).toHaveLength(3);
    expect(all.items.at(-1)?.id).toBe(old.id);

    const pending = await listAiApprovals('pending');
    expect(pending.items.map((item) => item.id)).toEqual([fresh.id, old.id]);
    expect(pending.items[0]?.clientName).toBe('Claude Code');
    expect(pending.items[0]?.expiresAt).toBe(fresh.createdAt + MCP_LIMITS.approvalTtlMs);
  });

  it('cada criação de pedido gera uma notificação com o link do pedido', () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');

    api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_tarefa',
      summary: 'Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
    });

    expect(api.notifications).toHaveLength(1);
    expect(api.notifications[0]).toMatchObject({
      title: 'A IA pediu: Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
      body: 'Claude Code',
      link: `/ia/pedidos?pedido=${api.aiApprovals[0]?.id ?? ''}`,
      readAt: null,
    });
  });

  it('o título da notificação é cortado no limite do campo', () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');
    api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_nota',
      summary: `Apagar ${'x'.repeat(500)}`,
    });
    expect(api.notifications[0]?.title).toHaveLength(300);
  });

  it('aprovar executa uma vez só, mesmo com clique duplo', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');
    const approval = api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_tarefa',
      summary: 'Apagar a tarefa “Pagar IPTU”',
    });
    let runs = 0;
    api.aiApprovalEffects.set(approval.id, () => {
      runs += 1;
      return { ok: true };
    });

    const [first, second] = await Promise.all([
      approveAiApproval(approval.id),
      approveAiApproval(approval.id),
    ]);

    expect(runs).toBe(1);
    expect(first.status).toBe('executed');
    expect(second.status).toBe('executed');
    expect(first.decidedAt).toBe(api.now);
  });

  it('aprovar pedido cujo item mudou grava failed com o motivo', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');
    const approval = api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_tarefa',
      summary: 'Apagar a tarefa “Ligar para o banco”',
    });
    api.aiApprovalEffects.set(approval.id, () => ({
      ok: false,
      reason: 'O item mudou depois do pedido',
    }));

    const result = await approveAiApproval(approval.id);

    expect(result.status).toBe('failed');
    expect(result.result).toEqual({ reason: 'O item mudou depois do pedido' });
  });

  it('pedido vencido não executa: vira expired', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');
    const approval = api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_tarefa',
      summary: 'Apagar a tarefa “Velha”',
      createdAt: api.now - MCP_LIMITS.approvalTtlMs - 1,
    });
    let runs = 0;
    api.aiApprovalEffects.set(approval.id, () => {
      runs += 1;
      return { ok: true };
    });

    const result = await approveAiApproval(approval.id);

    expect(runs).toBe(0);
    expect(result.status).toBe('expired');
  });

  it('recusar marca rejected e não executa', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');
    const approval = api.addAiApproval({
      clientId: client.id,
      tool: 'criar_evento',
      summary: 'Criar evento no calendário Trabalho (Google)',
    });

    const result = await rejectAiApproval(approval.id);

    expect(result.status).toBe('rejected');
    expect(result.decidedAt).toBe(api.now);
  });

  it('pedido inexistente responde 404', async () => {
    new FakeApi().install();
    const error = await failureOf(approveAiApproval('00000000-0000-7000-8000-00000000ffff'));
    expect(isApiError(error) && error.status).toBe(404);
  });
});

describe('cliente da IA: atividade (2.10)', () => {
  it('filtra por cliente e por tipo e pagina por cursor', async () => {
    const api = new FakeApi().install();
    const code = api.addAiClient('Claude Code', 'write');
    const desktop = api.addAiClient('Claude Desktop');
    api.addAiWrite({ clientId: code.id, summary: 'Criou a tarefa “A”', entityType: 'task' });
    api.addAiRead({ clientId: desktop.id, tool: 'listar_notas', entityType: 'page' });
    api.addAiRead({ clientId: code.id, tool: 'listar_tarefas', entityType: 'task' });

    const everything = await listAiActivity({});
    expect(everything.items).toHaveLength(3);
    expect(everything.nextCursor).toBeNull();

    const byClient = await listAiActivity({ clientId: desktop.id });
    expect(byClient.items.map((item) => item.clientName)).toEqual(['Claude Desktop']);

    const reads = await listAiActivity({ kind: 'read' });
    expect(reads.items.every((item) => item.kind === 'read')).toBe(true);
    expect(reads.items).toHaveLength(2);

    api.aiActivityPageSize = 2;
    const first = await listAiActivity({});
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const second = await listAiActivity({ cursor: first.nextCursor ?? '' });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it('a escrita traz id do registro de atividades, o item e se dá para desfazer', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');
    const write = api.addAiWrite({
      clientId: client.id,
      summary: 'Criou a tarefa “Revisar o contrato”',
      entityType: 'task',
    });

    const page = await listAiActivity({ kind: 'write' });

    expect(page.items[0]).toMatchObject({
      id: write.id,
      kind: 'write',
      entityType: 'task',
      entityId: write.entityId,
      undoable: true,
      outcome: null,
    });
    expect(api.activity.find((entry) => entry.id === write.id)?.actorType).toBe('mcp');
  });

  it('desfazer uma escrita tira o link do item, como o domínio', async () => {
    const api = new FakeApi().install();
    const client = api.addAiClient('Claude Code', 'write');
    const write = api.addAiWrite({
      clientId: client.id,
      summary: 'Página criada',
      entityType: 'page',
    });

    await undoActivity(write.id);
    const page = await listAiActivity({ kind: 'write' });

    expect(page.items[0]).toMatchObject({ id: write.id, undoable: false, linkable: false });
  });
});
