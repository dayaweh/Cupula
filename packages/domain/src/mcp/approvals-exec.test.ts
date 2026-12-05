import { afterEach, describe, expect, it } from 'vitest';
import { activityLog, users } from '@cupula/db';
import type { McpApproval } from '@cupula/contracts';
import { userCtx } from '../ctx.ts';
import { MCP_RPC_ERRORS } from '../services/mcp-gate.ts';
import { assertNoForbiddenFields, openToolsHarness } from '../test-support/mcp-tools-harness.ts';
import type { ToolsHarness } from '../test-support/mcp-tools-harness.ts';
import { executeMcpApproval } from './approvals-exec.ts';

const TIME_ZONE = 'America/Sao_Paulo';

let harness: ToolsHarness | undefined;

afterEach(() => {
  harness?.fixture.close();
  harness = undefined;
});

async function open(): Promise<ToolsHarness> {
  harness?.fixture.close();
  harness = await openToolsHarness({ scope: 'write' });
  return harness;
}

function expectRpc(action: () => unknown, code: number): void {
  try {
    action();
  } catch (error) {
    expect((error as { rpcCode?: number }).rpcCode).toBe(code);
    return;
  }
  throw new Error('Esperava um erro JSON-RPC.');
}

function approve(h: ToolsHarness, id: string): McpApproval {
  return h.deps.approvals.approve(h.ctx, id, (order) => executeMcpApproval(h.deps, h.ctx, order));
}

function pedidoOf(resposta: Record<string, unknown>): { id: string; resumo: string } {
  return resposta['pedido'] as { id: string; resumo: string };
}

function reasonOf(approval: McpApproval): string {
  const result = approval.result as { reason?: unknown } | null;
  return typeof result?.reason === 'string' ? result.reason : '';
}

describe('pedidos de aprovação: apagar (2.5 e 2.6)', () => {
  it('apagar_nota vira pedido e a aprovação manda para a lixeira', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Rascunho velho' });
    const resposta = h.call('apagar_nota', { id: page.id });
    assertNoForbiddenFields(resposta);
    const pedido = pedidoOf(resposta);
    expect(pedido.resumo).toBe('Apagar a nota "Rascunho velho"');
    expect(h.services.pages.get(h.fixture.ctx, page.id).id).toBe(page.id);

    const approved = approve(h, pedido.id);
    expect(approved.status).toBe('executed');
    expect(() => h.services.pages.get(h.fixture.ctx, page.id)).toThrow();
    const trash = h.services.pages.listTrash(h.fixture.ctx, { limit: 100 }).items;
    expect(trash.some((item) => item.id === page.id)).toBe(true);

    const row = h.fixture.handle.db
      .select()
      .from(activityLog)
      .all()
      .find((entry) => entry.entityId === page.id && entry.action === 'delete');
    expect(row?.actorType).toBe('mcp');
    expect(row?.actorId).toBe(h.client.id);
  });

  it('apagar_tarefa diz quantas subtarefas e apaga a tarefa com elas', async () => {
    const h = await open();
    const task = h.services.tasks.create(h.fixture.ctx, { title: 'Pagar IPTU' });
    h.services.tasks.create(h.fixture.ctx, { title: 'Separar boleto', parentId: task.id });
    h.services.tasks.create(h.fixture.ctx, { title: 'Pagar no app', parentId: task.id });

    const resposta = h.call('apagar_tarefa', { id: task.id });
    assertNoForbiddenFields(resposta);
    const pedido = pedidoOf(resposta);
    expect(pedido.resumo).toBe('Apagar a tarefa "Pagar IPTU" e 2 subtarefas');

    expect(approve(h, pedido.id).status).toBe('executed');
    expect(() => h.services.tasks.get(h.fixture.ctx, task.id)).toThrow();
    expect(h.services.tasks.today(h.fixture.ctx).today).toHaveLength(0);
  });

  it('apagar_evento vira pedido e a aprovação apaga o evento', async () => {
    const h = await open();
    const calendar = h.services.calendars.ensureDefault(h.fixture.ctx);
    const now = h.fixture.env.clock.now();
    const event = h.services.events.create(h.fixture.ctx, {
      calendarId: calendar.id,
      title: 'Dentista',
      allDay: false,
      startAt: now + 3_600_000,
      endAt: now + 7_200_000,
      timeZone: TIME_ZONE,
    });
    const resposta = h.call('apagar_evento', { id: event.id });
    assertNoForbiddenFields(resposta);
    const pedido = pedidoOf(resposta);
    expect(pedido.resumo).toBe('Apagar o evento "Dentista"');
    expect(h.services.events.get(h.fixture.ctx, event.id).id).toBe(event.id);

    expect(approve(h, pedido.id).status).toBe('executed');
    expect(() => h.services.events.get(h.fixture.ctx, event.id)).toThrow();
  });
});

describe('pedidos de aprovação: revalidação (2.6)', () => {
  it('item editado entre o pedido e a aprovação falha sem apagar', async () => {
    const h = await open();
    const task = h.services.tasks.create(h.fixture.ctx, { title: 'Pagar IPTU' });
    const pedido = pedidoOf(h.call('apagar_tarefa', { id: task.id }));

    h.fixture.env.clock.advance(1_000);
    const current = h.services.tasks.get(h.fixture.ctx, task.id);
    h.services.tasks.update(h.fixture.ctx, task.id, {
      baseRevision: current.revision,
      title: 'Pagar IPTU de novo',
    });

    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).toBe('O item mudou depois do pedido');
    expect(h.services.tasks.get(h.fixture.ctx, task.id).title).toBe('Pagar IPTU de novo');
  });

  it('subtarefa acrescentada depois do pedido falha', async () => {
    const h = await open();
    const task = h.services.tasks.create(h.fixture.ctx, { title: 'Pagar IPTU' });
    h.services.tasks.create(h.fixture.ctx, { title: 'Separar boleto', parentId: task.id });
    const pedido = pedidoOf(h.call('apagar_tarefa', { id: task.id }));
    h.services.tasks.create(h.fixture.ctx, { title: 'Pagar no app', parentId: task.id });

    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).toBe('O número de subtarefas mudou depois do pedido');
    expect(h.services.tasks.get(h.fixture.ctx, task.id).id).toBe(task.id);
  });

  it('aprovar depois do papel cair para leitor falha', async () => {
    const h = await open();
    const now = h.fixture.env.clock.now();
    const otherUser = `outro-${String(now)}`;
    h.fixture.handle.db
      .insert(users)
      .values({ id: otherUser, createdAt: now, updatedAt: now, displayName: 'Outra pessoa' })
      .run();
    const otherCtx = userCtx(otherUser, 'req-outro', h.fixture.env.clock.now);
    const cupola = h.services.cupolas.create(otherCtx, { name: 'Cúpula da casa' });
    h.services.cupolas.addMember(otherCtx, cupola.id, h.ctx.userId, 'editor');
    const project = h.services.projects.create(otherCtx, {
      name: 'Reforma',
      cupolaId: cupola.id,
    });
    const task = h.services.tasks.create(otherCtx, {
      title: 'Comprar tinta',
      projectId: project.id,
    });

    const pedido = pedidoOf(h.call('apagar_tarefa', { id: task.id }));
    const membership = h.services.cupolas
      .members(otherCtx, cupola.id)
      .items.find((member) => member.userId === h.ctx.userId);
    if (membership === undefined) {
      throw new Error('O membro de teste não entrou na cúpula.');
    }
    h.services.cupolas.setRole(otherCtx, cupola.id, h.ctx.userId, 'viewer', membership.revision);

    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed).length).toBeGreaterThan(0);
    expect(h.services.tasks.get(otherCtx, task.id).id).toBe(task.id);
  });

  it('não-membro responde -32007 ao pedir a exclusão', async () => {
    const h = await open();
    const now = h.fixture.env.clock.now();
    const otherUser = `estranho-${String(now)}`;
    h.fixture.handle.db
      .insert(users)
      .values({ id: otherUser, createdAt: now, updatedAt: now, displayName: 'Estranho' })
      .run();
    const otherCtx = userCtx(otherUser, 'req-estranho', h.fixture.env.clock.now);
    const cupola = h.services.cupolas.create(otherCtx, { name: 'Cúpula fechada' });
    const project = h.services.projects.create(otherCtx, {
      name: 'Projeto fechado',
      cupolaId: cupola.id,
    });
    const task = h.services.tasks.create(otherCtx, {
      title: 'Tarefa fechada',
      projectId: project.id,
    });
    expectRpc(() => h.call('apagar_tarefa', { id: task.id }), MCP_RPC_ERRORS.NOT_FOUND);
  });

  it('pedido e resultado não vazam campos proibidos', async () => {
    const h = await open();
    const note = h.services.pages.create(h.fixture.ctx, { title: 'Diário de bordo' });
    const resposta = h.call('apagar_nota', { id: note.id });
    assertNoForbiddenFields(resposta);
    const approved = approve(h, pedidoOf(resposta).id);
    assertNoForbiddenFields(approved);
    expect(approved.status).toBe('executed');
  });
});
