import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MCP_LIMITS } from '@cupula/contracts';
import type { Ctx } from '../ctx.ts';
import { Scheduler } from '../scheduler.ts';
import { openMcpFixture } from '../test-support/mcp-fixture.ts';
import type { McpFixture } from '../test-support/mcp-fixture.ts';
import { JOB_KINDS, registerDefaultJobs } from './index.ts';
import { createMcpClientsService } from './mcp-clients.ts';
import { createServices } from './index.ts';

const DAY = 86_400_000;

let fixture: McpFixture;
let scheduler: Scheduler;
let services: ReturnType<typeof createServices>;
let clientId: string;

beforeEach(async () => {
  fixture = await openMcpFixture();
  scheduler = new Scheduler(fixture.core);
  services = createServices(fixture.core);
  registerDefaultJobs(scheduler, fixture.core, services);
  clientId = createMcpClientsService(fixture.core).create(fixture.ctx, {
    name: 'Claude Code',
    scope: 'write',
  }).client.id;
});

afterEach(() => {
  fixture.close();
});

function oldCtx(now: number): Ctx {
  return { ...fixture.ctx, now: () => now };
}

describe('tarefas do MCP (fase 11, seção 4)', () => {
  it('mcpExpireApprovals vence os pedidos pendentes a cada cinco minutos', async () => {
    const approval = services.mcp.approvals.create(fixture.ctx, {
      clientId,
      tool: 'apagar_tarefa',
      args: { id: 'tarefa-1' },
      summary: "Apagar a tarefa 'Pagar IPTU'",
      itemUpdatedAt: fixture.env.clock.now(),
      subtaskCount: 0,
    });
    fixture.env.clock.advance(MCP_LIMITS.approvalTtlMs + 1);
    scheduler.ensureJob(fixture.ctx.userId, JOB_KINDS.mcpExpireApprovals, fixture.env.clock.now());

    await scheduler.tick();

    expect(services.mcp.approvals.get(fixture.ctx, approval.id).status).toBe('expired');
    const job = scheduler
      .list(fixture.ctx, { limit: 100 })
      .items.find((item) => item.kind === JOB_KINDS.mcpExpireApprovals);
    expect(job?.runAt).toBe(fixture.env.clock.now() + 5 * 60_000);
  });

  it('mcpPurge apaga o registro e os pedidos finais com mais de 90 dias', async () => {
    const old = fixture.env.clock.now() - 100 * DAY;
    const past = oldCtx(old);
    services.mcp.access.record(past, {
      clientId,
      tool: 'ler_nota',
      entityType: 'page',
      entityIds: ['pagina-1'],
      outcome: 'ok',
    });
    const approval = services.mcp.approvals.create(past, {
      clientId,
      tool: 'apagar_tarefa',
      args: { id: 'tarefa-1' },
      summary: "Apagar a tarefa 'Pagar IPTU'",
      itemUpdatedAt: old,
      subtaskCount: 0,
    });
    services.mcp.approvals.reject(past, approval.id);
    expect(services.mcp.access.list(fixture.ctx, { kind: 'read' }).items).toHaveLength(1);

    fixture.env.clock.advance(91 * DAY);
    scheduler.ensureJob(fixture.ctx.userId, JOB_KINDS.mcpPurge, fixture.env.clock.now());
    await scheduler.tick();

    expect(services.mcp.access.list(fixture.ctx).items).toEqual([]);
    expect(services.mcp.approvals.list(fixture.ctx, {})).toEqual({ items: [] });
    const job = scheduler
      .list(fixture.ctx, { limit: 100 })
      .items.find((item) => item.kind === JOB_KINDS.mcpPurge);
    expect(job?.runAt).toBe(fixture.env.clock.now() + DAY);
  });
});
