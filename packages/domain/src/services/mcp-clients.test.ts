import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mcpApprovals, newId, notifications, users } from '@cupula/db';
import { eq } from 'drizzle-orm';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { openMcpFixture } from '../test-support/mcp-fixture.ts';
import type { McpFixture } from '../test-support/mcp-fixture.ts';
import { createMcpApprovalsService } from './mcp-approvals.ts';
import { createMcpClientsService } from './mcp-clients.ts';
import type { McpClientsService } from './mcp-clients.ts';

let fixture: McpFixture;
let service: McpClientsService;

beforeEach(async () => {
  fixture = await openMcpFixture();
  service = createMcpClientsService(fixture.core);
});

afterEach(() => {
  fixture.close();
});

function otherUserCtx(): Ctx {
  const now = fixture.env.clock.now();
  const id = newId();
  fixture.handle.db
    .insert(users)
    .values({ id, createdAt: now, updatedAt: now, displayName: 'Outra pessoa' })
    .run();
  return { ...fixture.ctx, userId: id };
}

describe('mcp-clients (2.2)', () => {
  it('cria com token cmcp_ e 32 bytes em base64url, sem repetir', () => {
    const first = service.create(fixture.ctx, { name: 'Claude Code', scope: 'read' });
    const second = service.create(fixture.ctx, { name: 'Claude Desktop', scope: 'write' });
    expect(first.token).toMatch(/^cmcp_[A-Za-z0-9_-]{43}$/);
    expect(second.token).toMatch(/^cmcp_[A-Za-z0-9_-]{43}$/);
    expect(first.token).not.toBe(second.token);
    expect(first.client).toEqual({
      id: first.client.id,
      name: 'Claude Code',
      scope: 'read',
      createdAt: fixture.env.clock.now(),
      lastUsedAt: null,
      revokedAt: null,
    });
    expect(first.client).not.toHaveProperty('token');
    expect(first.client).not.toHaveProperty('tokenHash');
  });

  it('o banco guarda só o hash e o token não aparece em coluna nenhuma', () => {
    const { token, client } = service.create(fixture.ctx, { name: 'Claude Code', scope: 'read' });
    const rows = fixture.handle.sqlite.prepare('SELECT * FROM mcp_clients').all();
    const stored = JSON.stringify(rows);
    expect(stored).not.toContain(token);
    expect(stored).toContain(client.id);
    const row = rows[0] as Record<string, unknown>;
    expect(row['token_hash']).toMatch(/^[0-9a-f]{64}$/);
  });

  it('lista, renomeia e troca o escopo', () => {
    const created = service.create(fixture.ctx, { name: 'Claude Code', scope: 'read' });
    expect(service.list(fixture.ctx).items).toEqual([created.client]);
    const renamed = service.rename(fixture.ctx, created.client.id, 'Claude no desktop');
    expect(renamed.name).toBe('Claude no desktop');
    expect(service.setScope(fixture.ctx, created.client.id, 'write').scope).toBe('write');
  });

  it('token revogado e token com formato errado não autenticam', () => {
    const { token, client } = service.create(fixture.ctx, { name: 'Claude Code', scope: 'read' });
    expect(service.authenticate(token, fixture.env.clock.now())).toMatchObject({
      userId: fixture.ctx.userId,
      client: { id: client.id },
    });
    service.revoke(fixture.ctx, client.id);
    expect(service.authenticate(token, fixture.env.clock.now())).toBeNull();
    expect(service.authenticate('cmcp_curto', fixture.env.clock.now())).toBeNull();
    expect(service.authenticate('outra-coisa', fixture.env.clock.now())).toBeNull();
  });

  it('limita a 10 clientes ativos e libera vaga ao revogar', () => {
    const created = Array.from({ length: 10 }, (_, index) =>
      service.create(fixture.ctx, { name: `Cliente ${String(index)}`, scope: 'read' }),
    );
    expect(() => service.create(fixture.ctx, { name: 'Demais', scope: 'read' })).toThrow(
      ValidationError,
    );
    const first = created[0];
    if (first === undefined) {
      throw new Error('O primeiro cliente não foi criado.');
    }
    service.revoke(fixture.ctx, first.client.id);
    const next = service.create(fixture.ctx, { name: 'Depois da revogação', scope: 'read' });
    expect(next.client.revokedAt).toBeNull();
  });

  it('revogar rejeita os pedidos pendentes do cliente e marca as notificações deles como lidas (2.9)', () => {
    const approvals = createMcpApprovalsService(fixture.core);
    const quem = service.create(fixture.ctx, { name: 'Claude Code', scope: 'write' });
    const outro = service.create(fixture.ctx, { name: 'Outro cliente', scope: 'write' });
    const agora = fixture.env.clock.now();
    const pedidoDoCliente = approvals.create(fixture.ctx, {
      clientId: quem.client.id,
      tool: 'apagar_nota',
      args: { id: 'nota-1' },
      summary: 'Apagar a nota "Lista"',
      itemUpdatedAt: agora,
    });
    const pedidoDoOutro = approvals.create(fixture.ctx, {
      clientId: outro.client.id,
      tool: 'apagar_nota',
      args: { id: 'nota-2' },
      summary: 'Apagar a nota "Outra"',
      itemUpdatedAt: agora,
    });
    service.revoke(fixture.ctx, quem.client.id);

    const pedidos = new Map(
      fixture.handle.db
        .select({ id: mcpApprovals.id, status: mcpApprovals.status })
        .from(mcpApprovals)
        .all()
        .map((row) => [row.id, row.status]),
    );
    expect(pedidos.get(pedidoDoCliente.id)).toBe('rejected');
    expect(pedidos.get(pedidoDoOutro.id)).toBe('pending');

    const notificacoes = fixture.handle.db
      .select({
        title: notifications.title,
        readAt: notifications.readAt,
        body: notifications.body,
      })
      .from(notifications)
      .where(eq(notifications.userId, fixture.ctx.userId))
      .all();
    const deQuem = notificacoes.find((item) => item.body === 'Claude Code');
    const deOutro = notificacoes.find((item) => item.body === 'Outro cliente');
    expect(deQuem?.readAt).toBe(agora);
    expect(deOutro?.readAt).toBeNull();
  });

  it('autenticar grava last_used_at no máximo uma vez por minuto', () => {
    const { token, client } = service.create(fixture.ctx, { name: 'Claude Code', scope: 'read' });
    const now = fixture.env.clock.now();
    service.authenticate(token, now);
    expect(service.list(fixture.ctx).items[0]?.lastUsedAt).toBe(now);
    service.authenticate(token, now + 30_000);
    expect(service.list(fixture.ctx).items[0]?.lastUsedAt).toBe(now);
    service.authenticate(token, now + 60_000);
    expect(service.list(fixture.ctx).items[0]?.lastUsedAt).toBe(now + 60_000);
    expect(service.list(fixture.ctx).items[0]?.id).toBe(client.id);
  });

  it('cliente de outro usuário dá NotFoundError', () => {
    const { client } = service.create(fixture.ctx, { name: 'Claude Code', scope: 'read' });
    const other = otherUserCtx();
    expect(() => service.rename(other, client.id, 'Outro')).toThrow();
    expect(() => service.setScope(other, client.id, 'write')).toThrow();
    expect(() => service.revoke(other, client.id)).toThrow();
  });
});

describe('revogar casa a notificação pelo pedido, não pelo nome (PR #41, R3)', () => {
  it('cliente renomeado depois do pedido: revogar marca a notificação como lida', () => {
    const approvals = createMcpApprovalsService(fixture.core);
    const cliente = service.create(fixture.ctx, { name: 'Claude Code', scope: 'write' });
    const agora = fixture.env.clock.now();
    const pedido = approvals.create(fixture.ctx, {
      clientId: cliente.client.id,
      tool: 'apagar_nota',
      args: { id: 'nota-1' },
      summary: 'Apagar a nota "Lista"',
      itemUpdatedAt: agora,
    });
    service.rename(fixture.ctx, cliente.client.id, 'Claude Desktop');
    service.revoke(fixture.ctx, cliente.client.id);
    const notificacao = fixture.handle.db
      .select({ readAt: notifications.readAt })
      .from(notifications)
      .where(eq(notifications.link, `/ia/pedidos?pedido=${pedido.id}`))
      .get();
    expect(notificacao?.readAt).toBe(agora);
  });

  it('dois clientes com o mesmo nome: revogar um não mexe na notificação do outro', () => {
    const approvals = createMcpApprovalsService(fixture.core);
    const primeiro = service.create(fixture.ctx, { name: 'Claude Code', scope: 'write' });
    const segundo = service.create(fixture.ctx, { name: 'Claude Code', scope: 'write' });
    const agora = fixture.env.clock.now();
    const pedidoDoPrimeiro = approvals.create(fixture.ctx, {
      clientId: primeiro.client.id,
      tool: 'apagar_nota',
      args: { id: 'nota-1' },
      summary: 'Apagar a nota "Lista"',
      itemUpdatedAt: agora,
    });
    const pedidoDoSegundo = approvals.create(fixture.ctx, {
      clientId: segundo.client.id,
      tool: 'apagar_nota',
      args: { id: 'nota-1' },
      summary: 'Apagar a nota "Lista"',
      itemUpdatedAt: agora,
    });
    service.revoke(fixture.ctx, primeiro.client.id);
    const lidaDoPrimeiro = fixture.handle.db
      .select({ readAt: notifications.readAt })
      .from(notifications)
      .where(eq(notifications.link, `/ia/pedidos?pedido=${pedidoDoPrimeiro.id}`))
      .get();
    const naoLidaDoSegundo = fixture.handle.db
      .select({ readAt: notifications.readAt })
      .from(notifications)
      .where(eq(notifications.link, `/ia/pedidos?pedido=${pedidoDoSegundo.id}`))
      .get();
    expect(lidaDoPrimeiro?.readAt).toBe(agora);
    expect(naoLidaDoSegundo?.readAt).toBeNull();
  });
});
