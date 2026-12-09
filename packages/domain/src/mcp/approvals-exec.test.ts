import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import {
  activityLog,
  calendars,
  eventExceptions,
  events,
  mcpApprovals,
  mcpClients,
  newId,
  settings as settingsTable,
  users,
} from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import type { McpApproval } from '@cupula/contracts';
import { formatDay } from '../calendar-time.ts';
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
    expect(reasonOf(failed)).toBe('Ação não permitida.');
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

function googleCalendar(h: ToolsHarness, name: string, isDefault = false): string {
  const now = h.fixture.env.clock.now();
  const id = newId();
  if (isDefault) {
    h.fixture.handle.db
      .update(calendars)
      .set({ isDefault: false })
      .where(eq(calendars.userId, h.ctx.userId))
      .run();
  }
  h.fixture.handle.db
    .insert(calendars)
    .values({
      id,
      userId: h.ctx.userId,
      createdAt: now,
      updatedAt: now,
      name,
      palette: 'blue',
      position: 5,
      isVisible: true,
      isDefault,
      origin: 'google',
      googleCalendarId: `google-${String(now)}-${name}`,
    })
    .run();
  return id;
}

function setDefaultCalendar(h: ToolsHarness, id: string): void {
  h.fixture.handle.db
    .update(calendars)
    .set({ isDefault: false })
    .where(eq(calendars.userId, h.ctx.userId))
    .run();
  h.fixture.handle.db.update(calendars).set({ isDefault: true }).where(eq(calendars.id, id)).run();
}

function tamperArgs(
  h: ToolsHarness,
  id: string,
  args: JsonObject,
  subtaskCount?: number | null,
): void {
  const row = h.fixture.handle.db.select().from(mcpApprovals).where(eq(mcpApprovals.id, id)).get();
  if (row === undefined) {
    throw new Error('O pedido de teste sumiu.');
  }
  const envelope = row.argsJson as { itemUpdatedAt?: number; subtaskCount?: number | null };
  h.fixture.handle.db
    .update(mcpApprovals)
    .set({
      argsJson: {
        args,
        itemUpdatedAt: envelope.itemUpdatedAt ?? row.createdAt,
        subtaskCount: subtaskCount === undefined ? (envelope.subtaskCount ?? null) : subtaskCount,
      },
    })
    .where(eq(mcpApprovals.id, id))
    .run();
}

function forgeApproval(
  h: ToolsHarness,
  input: {
    tool: string;
    args: JsonObject;
    itemUpdatedAt?: number;
    subtaskCount?: number | null;
    summary?: string;
  },
): string {
  const now = h.fixture.env.clock.now();
  const id = newId();
  h.fixture.handle.db
    .insert(mcpApprovals)
    .values({
      id,
      userId: h.ctx.userId,
      clientId: h.client.id,
      createdAt: now,
      updatedAt: now,
      tool: input.tool,
      argsJson: {
        args: input.args,
        itemUpdatedAt: input.itemUpdatedAt ?? 0,
        subtaskCount: input.subtaskCount ?? null,
      },
      summary: input.summary ?? 'Pedido forjado',
      status: 'pending',
      expiresAt: now + 86_400_000,
    })
    .run();
  return id;
}

function trashedIds(h: ToolsHarness): string[] {
  return h.services.pages.listTrash(h.fixture.ctx, { limit: 100 }).items.map((item) => item.id);
}

function patchAi(
  h: ToolsHarness,
  patch: { enabled?: boolean; modules?: Record<string, boolean> },
): void {
  const db = h.fixture.handle.db;
  const row = db
    .select()
    .from(settingsTable)
    .all()
    .find((candidate) => candidate.userId === h.ctx.userId && candidate.key === 'ai');
  if (row === undefined) {
    throw new Error('A fixture não tem os ajustes da IA.');
  }
  const current = row.valueJson as { enabled: boolean; modules: Record<string, boolean> };
  db.update(settingsTable)
    .set({
      valueJson: {
        enabled: patch.enabled ?? current.enabled,
        modules: { ...current.modules, ...(patch.modules ?? {}) },
      },
      updatedAt: h.fixture.env.clock.now(),
    })
    .where(eq(settingsTable.id, row.id))
    .run();
}

describe('revisão do PR #36: o executor revalida os args guardados (B1)', () => {
  it('apagar_evento sem ocorrência adulterado no banco falha e não apaga a série', async () => {
    const h = await open();
    const calendar = h.services.calendars.ensureDefault(h.fixture.ctx);
    const now = h.fixture.env.clock.now();
    const event = h.services.events.create(h.fixture.ctx, {
      calendarId: calendar.id,
      title: 'Aula',
      allDay: false,
      startAt: now + 3_600_000,
      endAt: now + 7_200_000,
      timeZone: TIME_ZONE,
      rrule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=6',
    });
    const pedido = pedidoOf(h.call('apagar_evento', { id: event.id, ocorrencia: now + 3_600_000 }));
    tamperArgs(h, pedido.id, { id: event.id });
    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).not.toBe('');
    expect(h.services.events.get(h.fixture.ctx, event.id).rrule).not.toBeNull();
  });

  it('apagar_tarefa com subtaskCount nulo adulterado falha e não apaga', async () => {
    const h = await open();
    const task = h.services.tasks.create(h.fixture.ctx, { title: 'Pagar IPTU' });
    h.services.tasks.create(h.fixture.ctx, { title: 'Separar boleto', parentId: task.id });
    const pedido = pedidoOf(h.call('apagar_tarefa', { id: task.id }));
    tamperArgs(h, pedido.id, { id: task.id }, null);
    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(h.services.tasks.get(h.fixture.ctx, task.id).id).toBe(task.id);
  });

  it('apagar_nota com campo inválido adulterado falha e a nota fica fora da lixeira', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Intocada' });
    const pedido = pedidoOf(h.call('apagar_nota', { id: page.id }));
    tamperArgs(h, pedido.id, { id: page.id, titulo: 'invasor' });
    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(h.services.pages.get(h.fixture.ctx, page.id).id).toBe(page.id);
    expect(trashedIds(h)).not.toContain(page.id);
  });
});

describe('revisão do PR #36: o executor só roda ferramentas de pedido (B2)', () => {
  it('pedido forjado de criar_nota falha e a nota não é criada', async () => {
    const h = await open();
    const before = h.services.pages.list(h.fixture.ctx, { limit: 100 }).items.length;
    const id = forgeApproval(h, {
      tool: 'criar_nota',
      args: { titulo: 'Invasora', texto: 'Conteúdo' },
    });
    const failed = approve(h, id);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).not.toBe('');
    expect(h.services.pages.list(h.fixture.ctx, { limit: 100 }).items).toHaveLength(before);
  });

  it('pedido de criar_evento com calendário local falha e nada é criado', async () => {
    const h = await open();
    const local = h.services.calendars.ensureDefault(h.fixture.ctx);
    const now = h.fixture.env.clock.now();
    const id = forgeApproval(h, {
      tool: 'criar_evento',
      args: {
        titulo: 'Local',
        calendarioId: local.id,
        inicio: now + 3_600_000,
        fim: now + 7_200_000,
      },
    });
    const failed = approve(h, id);
    expect(failed.status).toBe('failed');
    expect(h.fixture.handle.db.select().from(events).all()).toHaveLength(0);
  });
});

describe('revisão do PR #36: cliente e interruptores na aprovação (S8)', () => {
  function pageWithRequest(h: ToolsHarness, title: string): { pageId: string; pedidoId: string } {
    const page = h.services.pages.create(h.fixture.ctx, { title });
    const pedido = pedidoOf(h.call('apagar_nota', { id: page.id }));
    return { pageId: page.id, pedidoId: pedido.id };
  }

  it('cliente revogado depois do pedido dá failed com o motivo', async () => {
    const h = await open();
    const { pageId, pedidoId } = pageWithRequest(h, 'Revogada');
    h.fixture.handle.db
      .update(mcpClients)
      .set({ revokedAt: h.fixture.env.clock.now() })
      .where(eq(mcpClients.id, h.client.id))
      .run();
    const failed = approve(h, pedidoId);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).toBe('O cliente foi revogado depois do pedido.');
    expect(h.services.pages.get(h.fixture.ctx, pageId).id).toBe(pageId);
  });

  it('cliente rebaixado para read dá failed', async () => {
    const h = await open();
    const { pageId, pedidoId } = pageWithRequest(h, 'Rebaixada');
    h.fixture.handle.db
      .update(mcpClients)
      .set({ scope: 'read' })
      .where(eq(mcpClients.id, h.client.id))
      .run();
    const failed = approve(h, pedidoId);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).toContain('leitura');
    expect(h.services.pages.get(h.fixture.ctx, pageId).id).toBe(pageId);
  });

  it('interruptor geral da IA desligado dá failed', async () => {
    const h = await open();
    const { pageId, pedidoId } = pageWithRequest(h, 'IA desligada');
    patchAi(h, { enabled: false });
    const failed = approve(h, pedidoId);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).toContain('desligada');
    expect(h.services.pages.get(h.fixture.ctx, pageId).id).toBe(pageId);
  });

  it('módulo da ferramenta desligado dá failed', async () => {
    const h = await open();
    const { pageId, pedidoId } = pageWithRequest(h, 'Módulo desligado');
    patchAi(h, { modules: { notes: false } });
    const failed = approve(h, pedidoId);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).toContain('módulo');
    expect(h.services.pages.get(h.fixture.ctx, pageId).id).toBe(pageId);
  });
});

describe('revisão do PR #36: conteúdo, subpáginas e calendário (I1, I2, I3)', () => {
  it('texto acrescentado depois do pedido faz a aprovação falhar (I1)', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Caderno' });
    const pedido = pedidoOf(h.call('apagar_nota', { id: page.id }));
    h.fixture.env.clock.advance(1_000);
    h.call('acrescentar_na_nota', { id: page.id, texto: 'Texto novo' });
    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(h.services.pages.get(h.fixture.ctx, page.id).id).toBe(page.id);
  });

  it('subpágina criada depois do pedido de apagar_nota falha (I2)', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Casa' });
    const child = h.services.pages.create(h.fixture.ctx, {
      title: 'Cozinha',
      parentId: page.id,
    });
    const pedido = pedidoOf(h.call('apagar_nota', { id: page.id }));
    expect(pedido.resumo).toBe('Apagar a nota "Casa" e 1 subpágina');
    h.services.pages.create(h.fixture.ctx, { title: 'Armário', parentId: child.id });
    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(h.services.pages.get(h.fixture.ctx, page.id).id).toBe(page.id);
    expect(trashedIds(h)).not.toContain(page.id);
  });

  it('o calendário padrão que muda entre pedido e aprovação não troca o destino (I3)', async () => {
    const h = await open();
    const first = googleCalendar(h, 'Agenda A', true);
    const second = googleCalendar(h, 'Agenda B');
    const now = h.fixture.env.clock.now();
    const resposta = h.call('criar_evento', {
      titulo: 'Time',
      inicio: now + 3_600_000,
      fim: now + 7_200_000,
    });
    const pedido = pedidoOf(resposta);
    expect(pedido.resumo).toBe(
      'Criar o evento "Time" no calendário Agenda A (Google) em 15/01/2027 06:00',
    );
    setDefaultCalendar(h, second);
    expect(approve(h, pedido.id).status).toBe('executed');
    const created = h.fixture.handle.db
      .select()
      .from(events)
      .all()
      .find((row) => row.title === 'Time');
    expect(created?.calendarId).toBe(first);
  });
});

describe('subárvore protegida na aprovação de apagar_nota (S4)', () => {
  it('nota com pessoa dentro: Pessoas desligado depois do pedido dá failed e nada vai para a lixeira', async () => {
    harness?.fixture.close();
    harness = await openToolsHarness({ scope: 'write', modules: { people: true } });
    const h = harness;
    const ctx = h.fixture.ctx;
    const parent = h.services.pages.create(ctx, { title: 'Casa' });
    const child = h.services.pages.create(ctx, { title: 'Ficha', parentId: parent.id });
    h.services.people.create(ctx, { name: 'Marina', pageId: child.id });
    const pedido = pedidoOf(h.call('apagar_nota', { id: parent.id }));
    h.services.settings.patch(ctx, { ai: { modules: { people: false } } });
    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).toContain('módulo');
    expect(h.services.pages.get(ctx, parent.id).id).toBe(parent.id);
    expect(h.services.pages.get(ctx, child.id).id).toBe(child.id);
  });

  it('filha de diário pedida com Diário ligado e aprovada depois de desligar dá failed', async () => {
    harness?.fixture.close();
    harness = await openToolsHarness({ scope: 'write', modules: { journal: true } });
    const h = harness;
    const ctx = h.fixture.ctx;
    const day = formatDay(h.fixture.env.clock.now(), TIME_ZONE);
    const journal = h.services.journal.open(ctx, day);
    const child = h.services.pages.create(ctx, {
      title: 'Filha do diário',
      parentId: journal.pageId,
    });
    const pedido = pedidoOf(h.call('apagar_nota', { id: child.id }));
    h.services.settings.patch(ctx, { ai: { modules: { journal: false } } });
    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(reasonOf(failed)).toContain('módulo');
    expect(h.services.pages.get(ctx, child.id).id).toBe(child.id);
  });
});

describe('reavaliação do PR #36: apagar_nota exige a contagem de subpáginas', () => {
  it('apagar_nota com subtaskCount nulo adulterado falha e a nota fica fora da lixeira', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Pasta' });
    h.services.pages.create(h.fixture.ctx, { title: 'Filha', parentId: page.id });
    const pedido = pedidoOf(h.call('apagar_nota', { id: page.id }));
    tamperArgs(h, pedido.id, { id: page.id }, null);
    const failed = approve(h, pedido.id);
    expect(failed.status).toBe('failed');
    expect(trashedIds(h)).not.toContain(page.id);
  });
});

describe('revisão do PR #41 (R4): aprovar a edição de uma ocorrência do Google', () => {
  const START = Date.UTC(2031, 2, 10, 13, 30);
  const END = Date.UTC(2031, 2, 10, 14, 30);
  const SEMANA = 7 * 24 * 60 * 60 * 1_000;

  it('aprovar o título de uma ocorrência de série do Google grava a exceção na ocorrência', async () => {
    const h = await open();
    const calendarId = googleCalendar(h, 'Trabalho');
    const id = h.services.events.create(h.fixture.ctx, {
      calendarId,
      title: 'Aula',
      allDay: false,
      startAt: START,
      endAt: END,
      timeZone: TIME_ZONE,
      rrule: 'FREQ=WEEKLY;COUNT=4',
    }).id;
    const pedido = pedidoOf(
      h.call('editar_evento', { id, ocorrencia: START + SEMANA, titulo: 'Aula especial' }),
    );
    const approved = approve(h, pedido.id);
    expect(approved.status).toBe('executed');
    const excecoes = h.fixture.handle.db
      .select()
      .from(eventExceptions)
      .all()
      .filter((row) => row.eventId === id);
    expect(excecoes).toHaveLength(1);
    expect(excecoes[0]?.kind).toBe('override');
    expect(excecoes[0]?.recurrenceAt).toBe(START + SEMANA);
    expect(excecoes[0]?.title).toBe('Aula especial');
  });
});
