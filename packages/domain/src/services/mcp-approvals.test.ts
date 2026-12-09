import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, MCP_LIMITS } from '@cupula/contracts';
import { newId, notifications, users } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { openMcpFixture } from '../test-support/mcp-fixture.ts';
import type { McpFixture } from '../test-support/mcp-fixture.ts';
import { createMcpApprovalsService } from './mcp-approvals.ts';
import type { McpApprovalOrder, McpApprovalsService } from './mcp-approvals.ts';
import { createMcpClientsService } from './mcp-clients.ts';

let fixture: McpFixture;
let service: McpApprovalsService;
let clientId: string;

beforeEach(async () => {
  fixture = await openMcpFixture();
  service = createMcpApprovalsService(fixture.core);
  clientId = createMcpClientsService(fixture.core).create(fixture.ctx, {
    name: 'Claude Code',
    scope: 'write',
  }).client.id;
});

afterEach(() => {
  fixture.close();
});

function createApproval(summary = 'Apagar a tarefa "Pagar IPTU" e 2 subtarefas'): string {
  return service.create(fixture.ctx, {
    clientId,
    tool: 'apagar_tarefa',
    args: { id: 'tarefa-1' },
    summary,
    itemUpdatedAt: fixture.env.clock.now(),
    subtaskCount: 2,
  }).id;
}

function otherUserCtx(): Ctx {
  const now = fixture.env.clock.now();
  const id = newId();
  fixture.handle.db
    .insert(users)
    .values({ id, createdAt: now, updatedAt: now, displayName: 'Outra pessoa' })
    .run();
  return { ...fixture.ctx, userId: id };
}

describe('mcp-approvals (2.6)', () => {
  it('cria pendente com prazo de 24 h e nome do cliente', () => {
    const now = fixture.env.clock.now();
    const approval = service.create(fixture.ctx, {
      clientId,
      tool: 'apagar_nota',
      args: { id: 'nota-1' },
      summary: 'Apagar a nota "Lista"',
      itemUpdatedAt: now,
    });
    expect(approval).toMatchObject({
      clientId,
      clientName: 'Claude Code',
      tool: 'apagar_nota',
      summary: 'Apagar a nota "Lista"',
      status: 'pending',
      createdAt: now,
      expiresAt: now + MCP_LIMITS.approvalTtlMs,
      decidedAt: null,
    });
    expect(service.get(fixture.ctx, approval.id)).toEqual(approval);
    expect(service.list(fixture.ctx, {}).items).toEqual([approval]);
  });

  it('criar um pedido grava uma notificação para o dono, com o link da tela de pedidos (2.10)', () => {
    const id = createApproval();
    const rows = fixture.handle.db.select().from(notifications).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      userId: fixture.ctx.userId,
      title: 'A IA pediu: Apagar a tarefa "Pagar IPTU" e 2 subtarefas',
      body: 'Claude Code',
      link: `/ia/pedidos?pedido=${id}`,
      readAt: null,
      createdAt: fixture.env.clock.now(),
    });
    expect(service.get(fixture.ctx, id).status).toBe('pending');
  });

  it('corta o título da notificação no limite do campo', () => {
    createApproval(`Apagar ${'x'.repeat(500)}`);
    const [row] = fixture.handle.db.select().from(notifications).all();
    expect(row?.title.length).toBe(LIMITS.title);
    expect(row?.title.startsWith('A IA pediu: Apagar ')).toBe(true);
  });

  it('corta o título por caractere, sem partir um emoji ao meio', () => {
    createApproval(`Apagar ${'x'.repeat(279)}${'📌'.repeat(20)}`);
    const [row] = fixture.handle.db.select().from(notifications).all();
    const title = row?.title ?? '';
    expect(Array.from(title)).toHaveLength(LIMITS.title);
    expect(title.endsWith('📌')).toBe(true);
    expect(() => encodeURIComponent(title)).not.toThrow();
  });

  it('pedido recusado por limite não deixa notificação', () => {
    for (let i = 0; i < MCP_LIMITS.maxPendingApprovalsPerClient; i += 1) createApproval();
    expect(() => createApproval()).toThrow(ValidationError);
    expect(fixture.handle.db.select().from(notifications).all()).toHaveLength(
      MCP_LIMITS.maxPendingApprovalsPerClient,
    );
  });

  it('clique duplo executa uma vez só', () => {
    const id = createApproval();
    const orders: McpApprovalOrder[] = [];
    const execute = (order: McpApprovalOrder) => {
      orders.push(order);
      return { ok: true as const, result: { apagadas: 1 } };
    };
    const first = service.approve(fixture.ctx, id, execute);
    const second = service.approve(fixture.ctx, id, execute);
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      id,
      clientId,
      userId: fixture.ctx.userId,
      tool: 'apagar_tarefa',
      args: { id: 'tarefa-1' },
      itemUpdatedAt: fixture.env.clock.now(),
      subtaskCount: 2,
    });
    expect(first.status).toBe('executed');
    expect(second.status).toBe('executed');
    expect(first.result).toEqual({ apagadas: 1 });
    expect(first.decidedAt).toBe(fixture.env.clock.now());
  });

  it('pedido vencido não executa mesmo antes do expire', () => {
    const id = createApproval();
    fixture.env.clock.advance(MCP_LIMITS.approvalTtlMs + 1);
    let calls = 0;
    const result = service.approve(fixture.ctx, id, () => {
      calls += 1;
      return { ok: true as const, result: { feito: true } };
    });
    expect(calls).toBe(0);
    expect(result.status).toBe('expired');
    expect(service.get(fixture.ctx, id).status).toBe('expired');
  });

  it('recusar um pedido vencido marca expired, não rejected', () => {
    const id = createApproval();
    fixture.env.clock.advance(MCP_LIMITS.approvalTtlMs + 1);
    expect(service.reject(fixture.ctx, id).status).toBe('expired');
  });

  it('execute com ok: false grava failed e o motivo', () => {
    const id = createApproval();
    const approval = service.approve(fixture.ctx, id, () => ({
      ok: false as const,
      reason: 'O item mudou depois do pedido',
    }));
    expect(approval.status).toBe('failed');
    expect(approval.result).toEqual({ reason: 'O item mudou depois do pedido' });
  });

  it('execute que lança erro de domínio grava failed e a mensagem', () => {
    const id = createApproval();
    const approval = service.approve(fixture.ctx, id, () => {
      throw new ValidationError('O item desapareceu');
    });
    expect(approval.status).toBe('failed');
    expect(approval.result).toEqual({ reason: 'O item desapareceu' });
  });

  it('erro interno não vaza a mensagem para o pedido', () => {
    const id = createApproval();
    const approval = service.approve(fixture.ctx, id, () => {
      throw new Error('SQLITE_ERROR em C:/disco/cofre.db');
    });
    expect(approval.status).toBe('failed');
    expect(approval.result).toEqual({ reason: 'Falha ao executar o pedido.' });
  });

  function insertMarker(): string {
    const now = fixture.env.clock.now();
    const markerId = newId();
    fixture.handle.db
      .insert(users)
      .values({ id: markerId, createdAt: now, updatedAt: now, displayName: 'Marca' })
      .run();
    return markerId;
  }

  function markerExists(markerId: string): boolean {
    return fixture.handle.db
      .select({ id: users.id })
      .from(users)
      .all()
      .some((row) => row.id === markerId);
  }

  it('execute que grava e depois lança não deixa a escrita pela metade', () => {
    const id = createApproval();
    let markerId = '';
    const approval = service.approve(fixture.ctx, id, () => {
      markerId = insertMarker();
      throw new ValidationError('O item mudou depois do pedido');
    });
    expect(approval.status).toBe('failed');
    expect(markerExists(markerId)).toBe(false);
  });

  it('execute que grava e devolve ok: false também desfaz a escrita', () => {
    const id = createApproval();
    let markerId = '';
    const approval = service.approve(fixture.ctx, id, () => {
      markerId = insertMarker();
      return { ok: false as const, reason: 'O item mudou depois do pedido' };
    });
    expect(approval.status).toBe('failed');
    expect(approval.result).toEqual({ reason: 'O item mudou depois do pedido' });
    expect(markerExists(markerId)).toBe(false);
  });

  it('execute que grava e devolve ok: true mantém a escrita', () => {
    const id = createApproval();
    let markerId = '';
    const approval = service.approve(fixture.ctx, id, () => {
      markerId = insertMarker();
      return { ok: true as const, result: { feito: true } };
    });
    expect(approval.status).toBe('executed');
    expect(markerExists(markerId)).toBe(true);
  });

  it('a prévia só sai enquanto o pedido está pendente', () => {
    const id = service.create(fixture.ctx, {
      clientId,
      tool: 'criar_evento',
      args: {
        titulo: 'Almoço',
        inicio: Date.UTC(2031, 2, 10, 13, 30),
        fim: Date.UTC(2031, 2, 10, 14, 30),
        calendarioId: 'calendario-1',
      },
      summary: 'Criar o evento "Almoço"',
      itemUpdatedAt: 0,
    }).id;
    expect(service.get(fixture.ctx, id).preview).toBeDefined();
    service.reject(fixture.ctx, id);
    expect(service.get(fixture.ctx, id).preview).toBeUndefined();
    expect(
      service.list(fixture.ctx, {}).items.find((item) => item.id === id)?.preview,
    ).toBeUndefined();
  });

  it('recusar e expirar saem só de pending', () => {
    const rejected = createApproval('Recusar');
    const expired = createApproval('Expirar');
    const done = createApproval('Concluir');
    service.reject(fixture.ctx, rejected);
    expect(service.get(fixture.ctx, rejected).status).toBe('rejected');
    expect(service.reject(fixture.ctx, rejected).status).toBe('rejected');
    service.approve(fixture.ctx, done, () => ({ ok: true as const, result: { ok: true } }));
    expect(service.reject(fixture.ctx, done).status).toBe('executed');

    fixture.env.clock.advance(MCP_LIMITS.approvalTtlMs + 1);
    expect(service.expire(fixture.env.clock.now())).toBe(1);
    expect(service.get(fixture.ctx, expired).status).toBe('expired');
    expect(service.get(fixture.ctx, rejected).status).toBe('rejected');
    expect(service.get(fixture.ctx, done).status).toBe('executed');
    expect(service.expire(fixture.env.clock.now())).toBe(0);
  });

  it('limita a 20 pendentes por cliente', () => {
    for (let index = 0; index < MCP_LIMITS.maxPendingApprovalsPerClient; index += 1) {
      createApproval(`Pedido ${String(index)}`);
    }
    expect(() => createApproval('Pedido 21')).toThrow(
      new ValidationError('Há pedidos demais esperando aprovação'),
    );
    const first = service.list(fixture.ctx, {}).items[0];
    if (first === undefined) {
      throw new Error('Nenhum pedido pendente.');
    }
    service.reject(fixture.ctx, first.id);
    expect(() => createApproval('Depois da recusa')).not.toThrow();
  });

  it('pedido de outro usuário dá NotFoundError', () => {
    const id = createApproval();
    const other = otherUserCtx();
    expect(() => service.get(other, id)).toThrow(NotFoundError);
    expect(() => service.reject(other, id)).toThrow(NotFoundError);
    expect(() => service.approve(other, id, () => ({ ok: true as const, result: {} }))).toThrow(
      NotFoundError,
    );
  });
});

describe('notificação do pedido ao decidir (QA-11-03)', () => {
  function notificationOf(id: string) {
    return fixture.handle.db
      .select()
      .from(notifications)
      .all()
      .find((row) => row.link === `/ia/pedidos?pedido=${id}`);
  }

  it('aprovar marca como lida a notificação do pedido e deixa a de outro pedido não lida', () => {
    const id = createApproval('Aprovar');
    const other = createApproval('Outro');
    service.approve(fixture.ctx, id, () => ({ ok: true as const, result: {} }));
    expect(notificationOf(id)?.readAt).toBe(fixture.env.clock.now());
    expect(notificationOf(other)?.readAt).toBeNull();
  });

  it('recusar marca como lida a notificação do pedido', () => {
    const id = createApproval('Recusar');
    const other = createApproval('Outro');
    service.reject(fixture.ctx, id);
    expect(notificationOf(id)?.readAt).toBe(fixture.env.clock.now());
    expect(notificationOf(other)?.readAt).toBeNull();
  });

  it('decidir um pedido já vencido marca a notificação como lida', () => {
    const id = createApproval('Vencido');
    fixture.env.clock.advance(MCP_LIMITS.approvalTtlMs + 1);
    service.approve(fixture.ctx, id, () => ({ ok: true as const, result: {} }));
    expect(notificationOf(id)?.readAt).toBe(fixture.env.clock.now());
  });

  it('a varredura de expiração marca como lida a notificação dos pedidos vencidos', () => {
    const expired = createApproval('Expirar');
    const alsoExpired = createApproval('Também vencido');
    fixture.env.clock.advance(MCP_LIMITS.approvalTtlMs + 1);
    service.expire(fixture.env.clock.now());
    expect(notificationOf(expired)?.readAt).toBe(fixture.env.clock.now());
    expect(notificationOf(alsoExpired)?.readAt).toBe(fixture.env.clock.now());
  });

  it('a varredura não mexe na notificação de pedido que ainda vale', () => {
    const pending = createApproval('Ainda vale');
    service.expire(fixture.env.clock.now());
    expect(notificationOf(pending)?.readAt).toBeNull();
  });
});
