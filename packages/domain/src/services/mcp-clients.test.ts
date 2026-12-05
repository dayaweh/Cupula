import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import { openMcpFixture } from '../test-support/mcp-fixture.ts';
import type { McpFixture } from '../test-support/mcp-fixture.ts';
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

  it('o touch grava last_used_at no máximo uma vez por minuto', () => {
    const { client } = service.create(fixture.ctx, { name: 'Claude Code', scope: 'read' });
    const now = fixture.env.clock.now();
    service.touch(client.id, now);
    expect(service.list(fixture.ctx).items[0]?.lastUsedAt).toBe(now);
    service.touch(client.id, now + 30_000);
    expect(service.list(fixture.ctx).items[0]?.lastUsedAt).toBe(now);
    service.touch(client.id, now + 60_000);
    expect(service.list(fixture.ctx).items[0]?.lastUsedAt).toBe(now + 60_000);
  });

  it('cliente de outro usuário dá NotFoundError', () => {
    const { client } = service.create(fixture.ctx, { name: 'Claude Code', scope: 'read' });
    const other = otherUserCtx();
    expect(() => service.rename(other, client.id, 'Outro')).toThrow();
    expect(() => service.setScope(other, client.id, 'write')).toThrow();
    expect(() => service.revoke(other, client.id)).toThrow();
  });
});
