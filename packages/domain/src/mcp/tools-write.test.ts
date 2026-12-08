import { afterEach, describe, expect, it } from 'vitest';
import {
  activityLog,
  calendars,
  events,
  financeTransactions,
  habitLogs,
  newId,
  pages,
} from '@cupula/db';
import { eq } from 'drizzle-orm';
import type { McpModule } from '@cupula/contracts';
import type { EditorBlock } from '@cupula/contracts';
import { addDays, formatDay } from '../calendar-time.ts';
import { weekStartOf } from '../today/week.ts';
import { MCP_RPC_ERRORS } from '../services/mcp-gate.ts';
import { assertNoForbiddenFields, openToolsHarness } from '../test-support/mcp-tools-harness.ts';
import type { ToolsHarness } from '../test-support/mcp-tools-harness.ts';
import { listMcpTools } from './tools.ts';
import { executeMcpApproval } from './approvals-exec.ts';

const TIME_ZONE = 'America/Sao_Paulo';

let harness: ToolsHarness | undefined;

afterEach(() => {
  harness?.fixture.close();
  harness = undefined;
});

async function open(
  options: { modules?: Partial<Record<McpModule, boolean>>; scope?: 'read' | 'write' } = {},
): Promise<ToolsHarness> {
  harness?.fixture.close();
  harness = undefined;
  harness = await openToolsHarness({
    scope: options.scope ?? 'write',
    ...(options.modules === undefined ? {} : { modules: options.modules }),
  });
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

function mcpActivity(h: ToolsHarness, entityId: string): (typeof activityLog.$inferSelect)[] {
  return h.fixture.handle.db
    .select()
    .from(activityLog)
    .all()
    .filter((row) => row.actorType === 'mcp' && row.entityId === entityId);
}

function blockIdOf(block: EditorBlock): string {
  const attrs = (block as { attrs?: { blockId?: string } }).attrs;
  return attrs?.blockId ?? '';
}

function today(h: ToolsHarness): string {
  return formatDay(h.fixture.env.clock.now(), TIME_ZONE);
}

function seedAccount(h: ToolsHarness): { accountId: string; categoryId: string } {
  const ctx = h.fixture.ctx;
  const account = h.services.financeAccounts.create(ctx, {
    name: 'Conta corrente',
    kind: 'checking',
    openingBalanceCents: 100_000,
    openingDay: today(h),
  });
  const category = h.services.financeCategories.create(ctx, {
    name: 'Mercado',
    kind: 'expense',
  });
  return { accountId: account.id, categoryId: category.id };
}

function googleCalendar(h: ToolsHarness, name = 'Trabalho'): string {
  const now = h.fixture.env.clock.now();
  const id = newId();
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
      isDefault: false,
      origin: 'google',
      googleCalendarId: `google-${String(now)}`,
    })
    .run();
  return id;
}

describe('ferramentas de escrita: notas (2.5)', () => {
  it('criar_nota grava pelo serviço, aparece na Atividade com o ator mcp e desfaz', async () => {
    const h = await open();
    const resposta = h.call('criar_nota', {
      titulo: 'Reunião de segunda',
      texto: '# Pauta\n\n- orçamento',
    });
    assertNoForbiddenFields(resposta);
    const id = resposta['id'] as string;
    const page = h.services.pages.get(h.fixture.ctx, id);
    expect(page.title).toBe('Reunião de segunda');
    const blocks = page.doc.content as EditorBlock[];
    expect(blocks.some((block) => block.type === 'heading')).toBe(true);

    const entry = mcpActivity(h, id).find((row) => row.action === 'create');
    expect(entry?.actorId).toBe(h.client.id);
    if (entry === undefined) {
      throw new Error('A criação da nota não foi para a Atividade.');
    }

    h.services.activity.undo(h.fixture.ctx, entry.id);
    expect(() => h.services.pages.get(h.fixture.ctx, id)).toThrow();
  });

  it('acrescentar_na_nota mantém os blocos antigos e usa ids novos', async () => {
    const h = await open();
    const original = h.services.pages.create(h.fixture.ctx, {
      title: 'Caderno',
      doc: h.newDoc(h.paragraph([h.text('Texto original')])),
    });
    const before = h.services.pages.get(h.fixture.ctx, original.id);

    h.call('acrescentar_na_nota', {
      id: original.id,
      texto: 'Primeiro acréscimo\n\nSegundo acréscimo',
    });
    h.call('acrescentar_na_nota', { id: original.id, texto: 'Terceiro acréscimo' });

    const after = h.services.pages.get(h.fixture.ctx, original.id);
    expect(after.doc.content[0]).toEqual(before.doc.content[0]);
    expect(after.doc.content.length).toBeGreaterThan(before.doc.content.length);
    const ids = (after.doc.content as EditorBlock[]).map((block) => blockIdOf(block));
    expect(new Set(ids).size).toBe(ids.length);
    const existing = (before.doc.content as EditorBlock[]).map((block) => blockIdOf(block));
    for (const id of existing) {
      expect(ids).toContain(id);
    }
    expect(mcpActivity(h, original.id).length).toBeGreaterThan(0);
  });

  it('renomear_nota muda só o título', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Rascunho' });
    const resposta = h.call('renomear_nota', { id: page.id, titulo: 'Rascunho final' });
    assertNoForbiddenFields(resposta);
    expect(h.services.pages.get(h.fixture.ctx, page.id).title).toBe('Rascunho final');
    expect(mcpActivity(h, page.id).some((row) => row.action === 'update')).toBe(true);
  });

  it('texto acima de maxWriteBytes responde -32602', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Curta' });
    expectRpc(
      () => h.call('acrescentar_na_nota', { id: page.id, texto: 'a'.repeat(65_537) }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
  });
});

describe('ferramentas de escrita: tarefas (2.5)', () => {
  it('criar, editar, concluir e reabrir gravam com o ator mcp', async () => {
    const h = await open();
    const project = h.services.projects.create(h.fixture.ctx, { name: 'Casa' });
    const created = h.call('criar_tarefa', {
      titulo: 'Pagar IPTU',
      projetoId: project.id,
      prazo: addDays(today(h), 5),
      prioridade: 'high',
      foco: true,
    });
    assertNoForbiddenFields(created);
    const id = created['id'] as string;
    expect(h.services.tasks.get(h.fixture.ctx, id).title).toBe('Pagar IPTU');

    const edited = h.call('editar_tarefa', {
      id,
      titulo: 'Pagar IPTU 2026',
      prioridade: 'medium',
    });
    assertNoForbiddenFields(edited);
    expect(h.services.tasks.get(h.fixture.ctx, id).title).toBe('Pagar IPTU 2026');

    const done = h.call('concluir_tarefa', { id });
    assertNoForbiddenFields(done);
    expect(h.services.tasks.get(h.fixture.ctx, id).status).toBe('done');

    const reopened = h.call('reabrir_tarefa', { id });
    assertNoForbiddenFields(reopened);
    expect(h.services.tasks.get(h.fixture.ctx, id).status).toBe('open');

    expect(mcpActivity(h, id).length).toBeGreaterThan(0);
  });

  it('editar_tarefa com status done conclui a tarefa', async () => {
    const h = await open();
    const task = h.services.tasks.create(h.fixture.ctx, { title: 'Ligar' });
    h.call('editar_tarefa', { id: task.id, status: 'done' });
    expect(h.services.tasks.get(h.fixture.ctx, task.id).status).toBe('done');
  });
});

describe('ferramentas de escrita: agenda, metas e diário (2.5)', () => {
  it('criar_lembrete grava no sino', async () => {
    const h = await open();
    const resposta = h.call('criar_lembrete', {
      titulo: 'Tomar água',
      quando: h.fixture.env.clock.now() + 3_600_000,
    });
    assertNoForbiddenFields(resposta);
    const itens = h.services.reminders.list(h.fixture.ctx, { limit: 20 }).items;
    expect(itens.some((item) => item.id === resposta['id'])).toBe(true);
    expect(mcpActivity(h, resposta['id'] as string).length).toBeGreaterThan(0);
  });

  it('marcar_habito marca e desmarca um dia', async () => {
    const h = await open();
    const habit = h.services.habits.create(h.fixture.ctx, {
      title: 'Caminhada',
      kind: 'check',
      frequency: 'daily',
      startDay: today(h),
    });
    h.call('marcar_habito', { id: habit.id, dia: today(h) });
    const db = h.fixture.handle.db;
    const marked = db
      .select()
      .from(habitLogs)
      .all()
      .filter((row) => row.habitId === habit.id && row.deletedAt === null);
    expect(marked[0]?.value).toBe(1);
    h.call('marcar_habito', { id: habit.id, dia: today(h), marcado: false });
    const cleared = db
      .select()
      .from(habitLogs)
      .all()
      .filter((row) => row.habitId === habit.id && row.deletedAt === null);
    expect(cleared).toHaveLength(0);
    const logActivity = h.fixture.handle.db
      .select()
      .from(activityLog)
      .all()
      .filter((row) => row.actorType === 'mcp' && row.entityType === 'habit_log');
    expect(logActivity.length).toBeGreaterThan(0);
  });

  it('escrever_no_diario cria a nota do dia e acrescenta sem apagar', async () => {
    const h = await open({ modules: { journal: true } });
    const day = today(h);
    expect(h.services.journal.get(h.fixture.ctx, day).pageId).toBeNull();

    const first = h.call('escrever_no_diario', { texto: 'Dia de sol.' });
    assertNoForbiddenFields(first);
    const pageId = first['id'] as string;
    expect(h.services.journal.get(h.fixture.ctx, day).pageId).toBe(pageId);

    h.call('escrever_no_diario', { texto: 'Choveu à tarde.' });
    const page = h.services.pages.get(h.fixture.ctx, pageId);
    const ids = (page.doc.content as EditorBlock[]).map((block) => blockIdOf(block));
    expect(new Set(ids).size).toBe(ids.length);
    expect(page.doc.content.length).toBeGreaterThanOrEqual(2);
    expect(mcpActivity(h, pageId).length).toBeGreaterThan(0);
  });

  it('lancar_financa cria a despesa com categoria', async () => {
    const h = await open({ modules: { finance: true } });
    const { accountId, categoryId } = seedAccount(h);
    const resposta = h.call('lancar_financa', {
      tipo: 'expense',
      valorCents: 4_500,
      contaId: accountId,
      categoriaId: categoryId,
      descricao: 'Farmácia',
    });
    assertNoForbiddenFields(resposta);
    const rows = h.fixture.handle.db
      .select()
      .from(financeTransactions)
      .all()
      .filter((row) => row.id === (resposta['id'] as string));
    expect(rows[0]?.amountCents).toBe(4_500);
    expect(mcpActivity(h, resposta['id'] as string).length).toBeGreaterThan(0);
  });

  it('lancar_financa sem categoria responde -32602', async () => {
    const h = await open({ modules: { finance: true } });
    const { accountId } = seedAccount(h);
    expectRpc(
      () =>
        h.call('lancar_financa', {
          tipo: 'expense',
          valorCents: 4_500,
          contaId: accountId,
          descricao: 'Farmácia',
        }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
  });
});

describe('ferramentas de escrita: escopo e módulos (2.8)', () => {
  it('apagar_nota de nota com pessoa dentro, com Pessoas desligado, dá -32004 e não cria pedido', async () => {
    const h = await open();
    const ctx = h.fixture.ctx;
    const parent = h.services.pages.create(ctx, { title: 'Casa' });
    const child = h.services.pages.create(ctx, { title: 'Ficha', parentId: parent.id });
    h.services.people.create(ctx, { name: 'Marina', pageId: child.id });
    expectRpc(() => h.call('apagar_nota', { id: parent.id }), MCP_RPC_ERRORS.MODULE_DISABLED);
    expect(h.services.pages.get(ctx, parent.id).id).toBe(parent.id);
  });

  it('acrescentar_na_nota numa filha de diário com Diário desligado dá -32004', async () => {
    const h = await open();
    const ctx = h.fixture.ctx;
    const journal = h.services.journal.open(ctx, today(h));
    const child = h.services.pages.create(ctx, {
      title: 'Filha do diário',
      parentId: journal.pageId,
    });
    expectRpc(
      () => h.call('acrescentar_na_nota', { id: child.id, texto: 'x' }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );
  });

  it('cliente read não vê nem chama as ferramentas de escrita', async () => {
    const h = await open({ scope: 'read' });
    const names = listMcpTools(h.deps, h.ctx.userId, h.client).map((tool) => tool.name);
    expect(names).not.toContain('criar_nota');
    expect(names).not.toContain('apagar_tarefa');
    expectRpc(() => h.call('criar_nota', { titulo: 'Bloqueada' }), MCP_RPC_ERRORS.FORBIDDEN);
  });

  it('nota de diário, pessoa, viagem e sonho com o módulo desligado dão -32004', async () => {
    const h = await open({
      modules: { journal: false, people: false, travel: false, dreams: false },
    });
    const ctx = h.fixture.ctx;

    const journal = h.services.journal.open(ctx, today(h));
    expectRpc(
      () => h.call('acrescentar_na_nota', { id: journal.pageId, texto: 'x' }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );

    const personPage = h.services.pages.create(ctx, { title: 'Ficha' });
    h.services.people.create(ctx, { name: 'Marina', pageId: personPage.id });
    expectRpc(
      () => h.call('acrescentar_na_nota', { id: personPage.id, texto: 'x' }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );

    const tripPage = h.services.pages.create(ctx, { title: 'Diário da viagem' });
    const trip = h.services.travelTrips.create(ctx, {
      name: 'Lisboa',
      startDay: today(h),
      endDay: addDays(today(h), 3),
      timeZone: TIME_ZONE,
    });
    h.services.travelTrips.setPage(ctx, trip.id, tripPage.id);
    expectRpc(
      () => h.call('acrescentar_na_nota', { id: tripPage.id, texto: 'x' }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );

    const dreamPage = h.services.pages.create(ctx, { title: 'Sonho' });
    const dream = h.services.dreams.create(ctx, { title: 'Ver o mar' });
    h.services.dreams.setPage(ctx, dream.id, dreamPage.id);
    expectRpc(
      () => h.call('acrescentar_na_nota', { id: dreamPage.id, texto: 'x' }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );

    const week = weekStartOf(today(h));
    h.services.weeklyReviews.complete(ctx, week, {
      answers: { good: 'Semana calma' },
      keepFocus: [],
      newFocus: [],
    });
    const reviewPageId = h.services.weeklyReviews.get(ctx, week).pageId;
    if (reviewPageId === null) {
      throw new Error('A revisão de teste não ganhou nota.');
    }
    expectRpc(
      () => h.call('acrescentar_na_nota', { id: reviewPageId, texto: 'x' }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );
  });
});

describe('ferramentas de escrita: eventos (2.5)', () => {
  it('evento em calendário local executa direto e aparece na Atividade', async () => {
    const h = await open();
    const calendar = h.services.calendars.ensureDefault(h.fixture.ctx);
    const now = h.fixture.env.clock.now();
    const resposta = h.call('criar_evento', {
      titulo: 'Almoço',
      calendarioId: calendar.id,
      inicio: now + 3_600_000,
      fim: now + 7_200_000,
    });
    assertNoForbiddenFields(resposta);
    const id = resposta['id'] as string;
    const row = h.fixture.handle.db
      .select()
      .from(events)
      .all()
      .find((event) => event.id === id);
    expect(row?.title).toBe('Almoço');
    expect(mcpActivity(h, id).some((entry) => entry.entityType === 'event')).toBe(true);

    h.call('editar_evento', { id, titulo: 'Almoço de equipe' });
    expect(h.services.events.get(h.fixture.ctx, id).title).toBe('Almoço de equipe');
    expect(mcpActivity(h, id).some((entry) => entry.action === 'update')).toBe(true);
  });

  it('evento em calendário do Google vira pedido e nada é escrito antes da aprovação', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const now = h.fixture.env.clock.now();
    const resposta = h.call('criar_evento', {
      titulo: 'Reunião',
      calendarioId: calendarId,
      inicio: now + 3_600_000,
      fim: now + 7_200_000,
    });
    assertNoForbiddenFields(resposta);
    const pedido = resposta['pedido'] as { id: string; status: string; resumo: string };
    expect(pedido.status).toBe('pending');
    expect(pedido.resumo).toBe(
      'Criar o evento "Reunião" no calendário Trabalho (Google) em 15/01/2027 06:00',
    );
    expect(h.fixture.handle.db.select().from(events).all()).toHaveLength(0);

    const approved = h.deps.approvals.approve(h.ctx, pedido.id, (order) =>
      executeMcpApproval(h.deps, h.ctx, order),
    );
    expect(approved.status).toBe('executed');
    expect(h.fixture.handle.db.select().from(events).all()).toHaveLength(1);
  });

  it('editar a ocorrência de uma série mexe só nela', async () => {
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
      rrule: 'FREQ=DAILY;COUNT=6',
    });

    const resposta = h.call('editar_evento', {
      id: event.id,
      ocorrencia: now + 3_600_000,
      titulo: 'Aula especial',
    });
    assertNoForbiddenFields(resposta);
    const base = h.services.events.get(h.fixture.ctx, event.id);
    expect(base.title).toBe('Aula');
    expect(base.exceptions).toHaveLength(1);
    expect(base.exceptions[0]?.kind).toBe('override');
  });

  it('apagar a série inteira responde -32602 e a ocorrência vira pedido', async () => {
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
    expectRpc(() => h.call('apagar_evento', { id: event.id }), MCP_RPC_ERRORS.INVALID_ARGUMENTS);
    const resposta = h.call('apagar_evento', { id: event.id, ocorrencia: now + 3_600_000 });
    assertNoForbiddenFields(resposta);
    expect((resposta['pedido'] as { status: string }).status).toBe('pending');
    expect(h.services.events.get(h.fixture.ctx, event.id).id).toBe(event.id);
  });
});

describe('ferramentas de escrita: subpáginas vivas (achado 5)', () => {
  it('apagar_nota conta a subpágina viva embaixo de uma subpágina apagada, como o trash', async () => {
    const h = await open();
    const ctx = h.fixture.ctx;
    const casa = h.services.pages.create(ctx, { title: 'Casa' });
    const meio = h.services.pages.create(ctx, { title: 'Meio', parentId: casa.id });
    h.services.pages.create(ctx, { title: 'Filha', parentId: meio.id });
    h.fixture.handle.db
      .update(pages)
      .set({ deletedAt: h.fixture.env.clock.now() })
      .where(eq(pages.id, meio.id))
      .run();
    const resposta = h.call('apagar_nota', { id: casa.id }) as {
      pedido: { resumo: string };
    };
    expect(resposta.pedido.resumo).toBe('Apagar a nota "Casa" e 1 subpágina');
  });
});
