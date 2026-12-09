import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MCP_LIMITS } from '@cupula/contracts';
import { activityLog, mcpAccessLog, mcpApprovals, newId } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { openMcpFixture } from '../test-support/mcp-fixture.ts';
import type { McpFixture } from '../test-support/mcp-fixture.ts';
import { createActivityService } from './activity.ts';
import { createPagesService } from './pages.ts';
import { createMcpAccessService } from './mcp-access.ts';
import type { McpAccessService } from './mcp-access.ts';
import { createMcpApprovalsService } from './mcp-approvals.ts';
import { createMcpClientsService } from './mcp-clients.ts';

const DAY = 86_400_000;

let fixture: McpFixture;
let service: McpAccessService;
let clientId: string;

beforeEach(async () => {
  fixture = await openMcpFixture();
  service = createMcpAccessService(fixture.core);
  clientId = createMcpClientsService(fixture.core).create(fixture.ctx, {
    name: 'Claude Code',
    scope: 'write',
  }).client.id;
});

afterEach(() => {
  fixture.close();
});

function insertWrite(createdAt: number, actorType: 'mcp' | 'user' = 'mcp'): string {
  const id = newId();
  fixture.handle.db
    .insert(activityLog)
    .values({
      id,
      userId: fixture.ctx.userId,
      createdAt,
      updatedAt: createdAt,
      actorType,
      actorId: actorType === 'mcp' ? clientId : fixture.ctx.userId,
      action: 'create',
      entityType: 'page',
      entityId: 'pagina-1',
      summary: 'Nota criada pela IA',
      undoable: true,
    })
    .run();
  return id;
}

describe('mcp-access (3.1)', () => {
  it('corta entityIds no teto de itens por resposta e não guarda conteúdo', () => {
    const ids = Array.from({ length: 60 }, (_, index) => `item-${String(index)}`);
    service.record(fixture.ctx, {
      clientId,
      tool: 'ler_nota',
      entityType: 'page',
      entityIds: ids,
      outcome: 'ok',
    });
    const rows = fixture.handle.db.select().from(mcpAccessLog).all();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.entityIdsJson).toHaveLength(MCP_LIMITS.maxItemsPerResponse);
    expect(rows[0]?.entityIdsJson?.[0]).toBe('item-0');
    expect(JSON.stringify(rows[0])).not.toContain('conteúdo');
  });

  it('lista leituras, pedidos e escritas misturados com nome do cliente', () => {
    const now = fixture.env.clock.now();
    service.record(fixture.ctx, {
      clientId,
      tool: 'ler_nota',
      entityType: 'page',
      entityIds: ['pagina-1'],
      outcome: 'ok',
    });
    fixture.env.clock.advance(1000);
    const approval = createMcpApprovalsService(fixture.core).create(fixture.ctx, {
      clientId,
      tool: 'apagar_nota',
      args: { id: 'pagina-1' },
      summary: 'Apagar a nota "Lista"',
      itemUpdatedAt: now,
    });
    fixture.env.clock.advance(1000);
    const writeId = insertWrite(fixture.env.clock.now());

    const page = service.list(fixture.ctx, { limit: 10 });
    expect(page.items.map((item) => item.kind)).toEqual(['write', 'approval', 'read']);
    expect(page.items.every((item) => item.clientName === 'Claude Code')).toBe(true);
    expect(page.items[0]).toMatchObject({
      kind: 'write',
      tool: 'page',
      summary: 'Nota criada pela IA',
      entityType: 'page',
      entityId: 'pagina-1',
      undoable: true,
    });
    expect(page.items[1]).toMatchObject({
      id: approval.id,
      kind: 'approval',
      tool: 'apagar_nota',
      summary: 'Apagar a nota "Lista"',
      outcome: null,
      undoable: false,
    });
    expect(page.items[2]).toMatchObject({
      kind: 'read',
      tool: 'ler_nota',
      entityType: 'page',
      outcome: 'ok',
      undoable: false,
    });
    expect(writeId).toBe(page.items[0]?.id);
  });

  it('filtra por cliente e por tipo', () => {
    const other = createMcpClientsService(fixture.core).create(fixture.ctx, {
      name: 'Outro cliente',
      scope: 'read',
    });
    service.record(fixture.ctx, {
      clientId,
      tool: 'ler_nota',
      entityType: 'page',
      entityIds: ['a'],
      outcome: 'ok',
    });
    service.record(fixture.ctx, {
      clientId: other.client.id,
      tool: 'ler_tarefa',
      entityType: 'task',
      entityIds: ['b'],
      outcome: 'denied',
    });
    insertWrite(fixture.env.clock.now());
    expect(service.list(fixture.ctx, { kind: 'read', limit: 10 }).items).toHaveLength(2);
    expect(service.list(fixture.ctx, { clientId: other.client.id, limit: 10 }).items).toHaveLength(
      1,
    );
    expect(service.list(fixture.ctx, { kind: 'write', limit: 10 }).items).toHaveLength(1);
  });

  it('recusa e falha de escrita aparecem no filtro Escrita, nunca em Leitura', () => {
    service.record(fixture.ctx, {
      clientId,
      tool: 'criar_tarefa',
      entityType: 'task',
      entityIds: null,
      outcome: 'denied',
    });
    service.record(fixture.ctx, {
      clientId,
      tool: 'editar_tarefa',
      entityType: 'task',
      entityIds: null,
      outcome: 'error',
    });
    service.record(fixture.ctx, {
      clientId,
      tool: 'ler_tarefa',
      entityType: 'task',
      entityIds: ['a'],
      outcome: 'ok',
    });
    const leitura = service.list(fixture.ctx, { kind: 'read', limit: 10 }).items;
    expect(leitura.map((item) => item.tool)).toEqual(['ler_tarefa']);
    expect(leitura[0]?.summary).toBe('Leitura em task');
    const escrita = service.list(fixture.ctx, { kind: 'write', limit: 10 }).items;
    const porFerramenta = new Map(escrita.map((item) => [item.tool, item]));
    expect(escrita).toHaveLength(2);
    expect(porFerramenta.get('criar_tarefa')).toMatchObject({
      kind: 'write',
      summary: 'Recusado · criar_tarefa',
      outcome: 'denied',
      undoable: false,
    });
    expect(porFerramenta.get('editar_tarefa')).toMatchObject({
      kind: 'write',
      summary: 'Falhou · editar_tarefa',
      outcome: 'error',
    });
    const todas = service.list(fixture.ctx, { limit: 10 }).items.map((item) => item.tool);
    expect(todas.sort()).toEqual(['criar_tarefa', 'editar_tarefa', 'ler_tarefa'].sort());
  });

  it('ignora escrita de ator que não é mcp', () => {
    insertWrite(fixture.env.clock.now(), 'user');
    expect(service.list(fixture.ctx, { limit: 10 }).items).toEqual([]);
  });

  it('pagina com cursor', () => {
    for (let index = 0; index < 3; index += 1) {
      service.record(fixture.ctx, {
        clientId,
        tool: `ler_${String(index)}`,
        entityType: 'page',
        entityIds: [`p${String(index)}`],
        outcome: 'ok',
      });
      fixture.env.clock.advance(1000);
    }
    const first = service.list(fixture.ctx, { limit: 2 });
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).not.toBeNull();
    const cursor = first.nextCursor;
    if (cursor === null) {
      throw new Error('A primeira página não teve cursor.');
    }
    const second = service.list(fixture.ctx, { limit: 2, cursor });
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
  });

  it('purga leitura e pedidos finais com mais de 90 dias e mantém pendentes', () => {
    const now = fixture.env.clock.now();
    const old = now - (MCP_LIMITS.retentionDays + 1) * DAY;
    const oldCtx: Ctx = { ...fixture.ctx, now: () => old };
    service.record(oldCtx, {
      clientId,
      tool: 'ler_nota',
      entityType: 'page',
      entityIds: ['a'],
      outcome: 'ok',
    });
    service.record(fixture.ctx, {
      clientId,
      tool: 'ler_nota',
      entityType: 'page',
      entityIds: ['b'],
      outcome: 'ok',
    });
    const approvals = createMcpApprovalsService(fixture.core);
    const final = approvals.create(oldCtx, {
      clientId,
      tool: 'apagar_nota',
      args: { id: 'a' },
      summary: 'Final',
      itemUpdatedAt: old,
    });
    approvals.create(oldCtx, {
      clientId,
      tool: 'apagar_nota',
      args: { id: 'b' },
      summary: 'Pendente',
      itemUpdatedAt: old,
    });
    fixture.handle.db
      .update(mcpApprovals)
      .set({ status: 'failed' })
      .where(and(eq(mcpApprovals.id, final.id), eq(mcpApprovals.userId, fixture.ctx.userId)))
      .run();

    expect(service.purge(now)).toEqual({ accessLogs: 1, approvals: 1 });
    expect(fixture.handle.db.select().from(mcpAccessLog).all()).toHaveLength(1);
    expect(fixture.handle.db.select().from(mcpApprovals).all()).toHaveLength(1);
  });
});

describe('escritas da IA com título e link (QA-11-04)', () => {
  function mcpCtx(): Ctx {
    return { ...fixture.ctx, actor: { type: 'mcp', id: clientId } };
  }

  function writes() {
    return service.list(fixture.ctx, { kind: 'write', limit: 10 }).items;
  }

  it('a criação traz o título do item e aponta para ele', () => {
    const page = createPagesService(fixture.core).create(mcpCtx(), { title: 'Lista de compras' });
    expect(writes()).toHaveLength(1);
    expect(writes()[0]).toMatchObject({
      summary: 'Página criada',
      title: 'Lista de compras',
      entityType: 'page',
      entityId: page.id,
      linkable: true,
    });
  });

  it('nota que já foi para a lixeira não aponta mais para ela, mas mantém o título', () => {
    const pages = createPagesService(fixture.core);
    const page = pages.create(mcpCtx(), { title: 'Rascunho' });
    pages.trash(fixture.ctx, page.id);
    expect(writes()[0]).toMatchObject({ title: 'Rascunho', linkable: false });
  });

  it('escrita desfeita não aponta para o item', () => {
    const page = createPagesService(fixture.core).create(mcpCtx(), { title: 'Desfeita' });
    const create = writes().find((item) => item.entityId === page.id);
    if (create === undefined) {
      throw new Error('Escrita da criação não apareceu.');
    }
    createActivityService(fixture.core).undo(fixture.ctx, create.id);
    expect(writes().find((item) => item.id === create.id)).toMatchObject({
      title: 'Desfeita',
      linkable: false,
    });
  });

  it('escrita sem título no registro segue sem título e sem quebrar a lista', () => {
    const id = insertWrite(fixture.env.clock.now());
    expect(writes().find((item) => item.id === id)).toMatchObject({ title: null, linkable: false });
  });
});
