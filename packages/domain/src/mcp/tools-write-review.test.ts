import { afterEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { calendars, habitLogs, mcpApprovals, newId, pages, users } from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import type { McpModule } from '@cupula/contracts';
import { userCtx } from '../ctx.ts';
import { addDays, formatDay } from '../calendar-time.ts';
import { MCP_RPC_ERRORS } from '../services/mcp-gate.ts';
import { assertNoForbiddenFields, openToolsHarness } from '../test-support/mcp-tools-harness.ts';
import type { ToolsHarness } from '../test-support/mcp-tools-harness.ts';
import { WRITE_TOOLS } from './tools-write.ts';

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

function rpcOf(action: () => unknown): { rpcCode?: number; message: string } {
  try {
    action();
  } catch (error) {
    return error as { rpcCode?: number; message: string };
  }
  throw new Error('Esperava um erro JSON-RPC.');
}

function today(h: ToolsHarness): string {
  return formatDay(h.fixture.env.clock.now(), TIME_ZONE);
}

function pedidoOf(resposta: Record<string, unknown>): {
  id: string;
  status: string;
  resumo: string;
} {
  return resposta['pedido'] as { id: string; status: string; resumo: string };
}

function approvals(h: ToolsHarness): number {
  return h.fixture.handle.db.select().from(mcpApprovals).all().length;
}

function googleCalendar(h: ToolsHarness, name = 'Trabalho', isDefault = false): string {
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
      isDefault,
      origin: 'google',
      googleCalendarId: `google-${String(now)}-${name}`,
    })
    .run();
  return id;
}

function insertUser(h: ToolsHarness, id: string, displayName: string): ReturnType<typeof userCtx> {
  const now = h.fixture.env.clock.now();
  h.fixture.handle.db
    .insert(users)
    .values({ id, createdAt: now, updatedAt: now, displayName })
    .run();
  return userCtx(id, `req-${id}`, h.fixture.env.clock.now);
}

function localEvent(h: ToolsHarness, title: string): string {
  const calendar = h.services.calendars.ensureDefault(h.fixture.ctx);
  const now = h.fixture.env.clock.now();
  const event = h.services.events.create(h.fixture.ctx, {
    calendarId: calendar.id,
    title,
    allDay: false,
    startAt: now + 3_600_000,
    endAt: now + 7_200_000,
    timeZone: TIME_ZONE,
  });
  return event.id;
}

describe('revisão do PR #36: argumentos e resumo antes do pedido', () => {
  it('criar_evento no Google com inicio sem fim responde -32602 e não cria pedido', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const now = h.fixture.env.clock.now();
    expectRpc(
      () =>
        h.call('criar_evento', {
          titulo: 'Meio evento',
          calendarioId: calendarId,
          inicio: now + 3_600_000,
        }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expect(approvals(h)).toBe(0);
  });

  it('editar_evento numa série do Google sem ocorrência responde -32602 e não cria pedido', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const now = h.fixture.env.clock.now();
    const event = h.services.events.create(h.fixture.ctx, {
      calendarId,
      title: 'Aula',
      allDay: false,
      startAt: now + 3_600_000,
      endAt: now + 7_200_000,
      timeZone: TIME_ZONE,
      rrule: 'FREQ=DAILY;COUNT=5',
    });
    expectRpc(
      () => h.call('editar_evento', { id: event.id, titulo: 'Aula nova' }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expect(approvals(h)).toBe(0);
  });

  it('o resumo troca quebras de linha e aspas internas por texto simples', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Base' });
    h.call('renomear_nota', { id: page.id, titulo: 'Título "x"\n\nResumo falso' });
    const pedido = pedidoOf(h.call('apagar_nota', { id: page.id }));
    expect(pedido.resumo).toBe(`Apagar a nota "Título 'x' Resumo falso"`);
    expect(pedido.resumo.includes('\n')).toBe(false);
    expect(pedido.resumo.includes('\t')).toBe(false);
  });

  it('o resumo corta em 80 pontos de código sem partir o emoji', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Base' });
    h.call('renomear_nota', { id: page.id, titulo: '😀'.repeat(200) });
    const pedido = pedidoOf(h.call('apagar_nota', { id: page.id }));
    const start = pedido.resumo.indexOf('"');
    const end = pedido.resumo.lastIndexOf('"');
    const inside = pedido.resumo.slice(start + 1, end);
    const points = Array.from(inside);
    expect(points).toHaveLength(80);
    expect(points.every((point) => point === '😀')).toBe(true);
    expect(inside.includes('\uFFFD')).toBe(false);
  });

  it('editar_evento que move do Google para local mostra (Google) na origem (achado 7)', async () => {
    const h = await open();
    const googleId = googleCalendar(h, 'Trabalho');
    const local = h.services.calendars.ensureDefault(h.fixture.ctx);
    const now = h.fixture.env.clock.now();
    const evento = h.services.events.create(h.fixture.ctx, {
      calendarId: googleId,
      title: 'Reunião do Google',
      allDay: false,
      startAt: now + 3_600_000,
      endAt: now + 7_200_000,
      timeZone: TIME_ZONE,
    });
    const pedido = pedidoOf(h.call('editar_evento', { id: evento.id, calendarioId: local.id }));
    expect(pedido.resumo).toBe(
      'Editar o evento "Reunião do Google": calendário Trabalho (Google) → Pessoal',
    );
  });

  it('editar_evento que vira pedido lista os campos e o calendário de origem e destino', async () => {
    const h = await open();
    const id = localEvent(h, 'Reunião');
    const googleId = googleCalendar(h, 'Trabalho');
    const now = h.fixture.env.clock.now();
    const resposta = h.call('editar_evento', {
      id,
      titulo: 'Reunião nova',
      inicio: now + 5_400_000,
      fim: now + 9_000_000,
      calendarioId: googleId,
    });
    const pedido = pedidoOf(resposta);
    expect(pedido.resumo).toBe(
      'Editar o evento "Reunião nova": título, horário para 15/01/2027 06:30, calendário Pessoal → Trabalho (Google)',
    );
    expect(pedido.status).toBe('pending');
  });
});

describe('revisão do PR #36: campos vazios, hábito numérico e categoria', () => {
  it('editar_evento recusa descrição ou local vazio com -32602', async () => {
    const h = await open();
    const id = localEvent(h, 'Dentista');
    const descricao = rpcOf(() => h.call('editar_evento', { id, descricao: '' }));
    expect(descricao.rpcCode).toBe(MCP_RPC_ERRORS.INVALID_ARGUMENTS);
    expect(descricao.message).toContain('edite no app');
    const local = rpcOf(() => h.call('editar_evento', { id, local: '   ' }));
    expect(local.rpcCode).toBe(MCP_RPC_ERRORS.INVALID_ARGUMENTS);
    expect(local.message).toContain('edite no app');
  });

  it('marcar_habito numérico não rebaixa um valor maior nem sobrescreve o alvo', async () => {
    const h = await open();
    const habit = h.services.habits.create(h.fixture.ctx, {
      title: 'Água',
      kind: 'quantity',
      target: 8,
      unit: 'copos',
      step: 1,
      frequency: 'daily',
      startDay: today(h),
    });
    h.services.habits.setLog(h.fixture.ctx, habit.id, today(h), 12);
    h.call('marcar_habito', { id: habit.id, dia: today(h), marcado: true });
    const afterHigh = h.fixture.handle.db
      .select()
      .from(habitLogs)
      .all()
      .filter((row) => row.habitId === habit.id && row.deletedAt === null && row.day === today(h));
    expect(afterHigh[0]?.value).toBe(12);

    h.services.habits.setLog(h.fixture.ctx, habit.id, today(h), 3);
    h.call('marcar_habito', { id: habit.id, dia: today(h), marcado: true });
    const afterLow = h.fixture.handle.db
      .select()
      .from(habitLogs)
      .all()
      .filter((row) => row.habitId === habit.id && row.deletedAt === null && row.day === today(h));
    expect(afterLow[0]?.value).toBe(8);
  });

  it('lancar_financa diz na descrição que a categoria é obrigatória', () => {
    const tool = WRITE_TOOLS.find((candidate) => candidate.name === 'lancar_financa');
    expect(tool?.description).toContain('categoria obrigatória');
  });
});

describe('revisão do PR #36: cúpula, 64 KiB e fuso', () => {
  it('criar_nota com pasta de nota de projeto dá -32602 com a mensagem do domínio', async () => {
    const h = await open();
    const cupola = h.services.cupolas.create(h.fixture.ctx, { name: 'Casa' });
    const project = h.services.projects.create(h.fixture.ctx, {
      name: 'Reforma',
      cupolaId: cupola.id,
    });
    const note = h.services.pages.create(h.fixture.ctx, { title: 'Nota da reforma' });
    h.services.projects.update(h.fixture.ctx, project.id, project.revision, {
      pageId: note.id,
    });
    const error = rpcOf(() => h.call('criar_nota', { titulo: 'Filha', pastaId: note.id }));
    expect(error.rpcCode).toBe(MCP_RPC_ERRORS.INVALID_ARGUMENTS);
    expect(error.message).toContain('nota de projeto');
  });

  it('criar_nota com texto acima de 64 KiB responde -32602', async () => {
    const h = await open();
    expectRpc(
      () => h.call('criar_nota', { titulo: 'Grande', texto: 'a'.repeat(65_537) }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
  });

  it('escrever_no_diario usa o fuso do usuário perto da meia-noite', async () => {
    const h = await open({ modules: { journal: true } });
    h.fixture.env.clock.advance(66_600_000);
    const now = h.fixture.env.clock.now();
    const localDay = formatDay(now, TIME_ZONE);
    const utcDay = formatDay(now, 'UTC');
    expect(localDay).not.toBe(utcDay);

    const resposta = h.call('escrever_no_diario', { texto: 'Fim do dia.' });
    const pageId = resposta['id'] as string;
    expect(h.services.journal.get(h.fixture.ctx, localDay).pageId).toBe(pageId);
    expect(h.services.journal.get(h.fixture.ctx, utcDay).pageId).toBeNull();
  });
});

describe('revisão do PR #36: lacunas de editar_evento no Google', () => {
  it('mudar de local para Google vira pedido e nada muda antes da aprovação', async () => {
    const h = await open();
    const id = localEvent(h, 'Mudança');
    const googleId = googleCalendar(h);
    const resposta = h.call('editar_evento', { id, calendarioId: googleId });
    expect(pedidoOf(resposta).status).toBe('pending');
    expect(h.services.events.get(h.fixture.ctx, id).calendarId).not.toBe(googleId);
    expect(approvals(h)).toBe(1);
  });

  it('mudar de Google para local vira pedido', async () => {
    const h = await open();
    const googleId = googleCalendar(h);
    const local = h.services.calendars.ensureDefault(h.fixture.ctx);
    const now = h.fixture.env.clock.now();
    const event = h.services.events.create(h.fixture.ctx, {
      calendarId: googleId,
      title: 'Do Google',
      allDay: false,
      startAt: now + 3_600_000,
      endAt: now + 7_200_000,
      timeZone: TIME_ZONE,
    });
    const resposta = h.call('editar_evento', {
      id: event.id,
      titulo: 'Agora local',
      calendarioId: local.id,
    });
    expect(pedidoOf(resposta).status).toBe('pending');
    expect(h.services.events.get(h.fixture.ctx, event.id).title).toBe('Do Google');
  });

  it('bloco de tarefa nunca vira pedido, mesmo com destino no Google', async () => {
    const h = await open();
    const task = h.services.tasks.create(h.fixture.ctx, { title: 'Lavar a parede' });
    const now = h.fixture.env.clock.now();
    const block = h.services.tasks.createTimeBlock(h.fixture.ctx, task.id, {
      startAt: now + 3_600_000,
      endAt: now + 4_500_000,
    });
    const googleId = googleCalendar(h);
    const error = rpcOf(() => h.call('editar_evento', { id: block.id, calendarioId: googleId }));
    expect(error.rpcCode).toBe(MCP_RPC_ERRORS.INVALID_ARGUMENTS);
    expect(approvals(h)).toBe(0);
  });
});

describe('revisão do PR #36: cúpula e outros donos', () => {
  function cupolaReader(h: ToolsHarness): {
    projectId: string;
    taskId: string;
    pageId: string;
  } {
    const now = h.fixture.env.clock.now();
    const ownerId = `dono-${String(now)}`;
    const ownerCtx = insertUser(h, ownerId, 'Dono da cúpula');
    const cupola = h.services.cupolas.create(ownerCtx, { name: 'Casa compartilhada' });
    h.services.cupolas.addMember(ownerCtx, cupola.id, h.ctx.userId, 'viewer');
    const project = h.services.projects.create(ownerCtx, {
      name: 'Reforma',
      cupolaId: cupola.id,
    });
    const task = h.services.tasks.create(ownerCtx, {
      title: 'Comprar tinta',
      projectId: project.id,
    });
    const page = h.services.pages.create(ownerCtx, { title: 'Nota da obra' });
    h.fixture.handle.db
      .update(pages)
      .set({ cupolaId: cupola.id, parentId: null })
      .where(eq(pages.id, page.id))
      .run();
    return { projectId: project.id, taskId: task.id, pageId: page.id };
  }

  it('leitor de cúpula recebe -32006 nas quatro escritas', async () => {
    const h = await open();
    const ids = cupolaReader(h);
    const calls = [
      () => h.call('criar_tarefa', { titulo: 'Nova', projetoId: ids.projectId }),
      () => h.call('acrescentar_na_nota', { id: ids.pageId, texto: 'x' }),
      () => h.call('renomear_nota', { id: ids.pageId, titulo: 'Outra' }),
      () => h.call('editar_tarefa', { id: ids.taskId, titulo: 'Outra' }),
    ];
    for (const call of calls) {
      const error = rpcOf(call);
      expect(error.rpcCode).toBe(MCP_RPC_ERRORS.FORBIDDEN);
    }
    expect(h.services.tasks.get(h.fixture.ctx, ids.taskId).title).toBe('Comprar tinta');
    expect(h.services.pages.get(h.fixture.ctx, ids.pageId).title).toBe('Nota da obra');
  });

  it('item de outro usuário nas escritas comuns responde -32007', async () => {
    const h = await open();
    const now = h.fixture.env.clock.now();
    const ownerCtx = insertUser(h, `sozinho-${String(now)}`, 'Outra pessoa');
    const task = h.services.tasks.create(ownerCtx, { title: 'Tarefa privada' });
    const page = h.services.pages.create(ownerCtx, { title: 'Nota privada' });
    expectRpc(
      () => h.call('editar_tarefa', { id: task.id, titulo: 'Invasão' }),
      MCP_RPC_ERRORS.NOT_FOUND,
    );
    expectRpc(
      () => h.call('acrescentar_na_nota', { id: page.id, texto: 'Invasão' }),
      MCP_RPC_ERRORS.NOT_FOUND,
    );
  });
});

describe('revisão do PR #36: todas as respostas de escrita', () => {
  it('nenhuma ferramenta de escrita vaza campo proibido', async () => {
    const h = await open({ modules: { journal: true, finance: true } });
    const now = h.fixture.env.clock.now();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Caderno' });
    const trashPage = h.services.pages.create(h.fixture.ctx, { title: 'Rascunho' });
    const task = h.services.tasks.create(h.fixture.ctx, { title: 'Pagar IPTU' });
    const done = h.services.tasks.create(h.fixture.ctx, { title: 'Feito' });
    h.services.tasks.complete(h.fixture.ctx, done.id, {
      baseRevision: h.services.tasks.get(h.fixture.ctx, done.id).revision,
    });
    const trashTask = h.services.tasks.create(h.fixture.ctx, { title: 'Apagar' });
    const eventId = localEvent(h, 'Almoço');
    const trashEvent = localEvent(h, 'Dentista');
    const habit = h.services.habits.create(h.fixture.ctx, {
      title: 'Caminhada',
      kind: 'check',
      frequency: 'daily',
      startDay: today(h),
    });
    const account = h.services.financeAccounts.create(h.fixture.ctx, {
      name: 'Conta corrente',
      kind: 'checking',
      openingBalanceCents: 100_000,
      openingDay: today(h),
    });
    const category = h.services.financeCategories.create(h.fixture.ctx, {
      name: 'Mercado',
      kind: 'expense',
    });

    const cases: readonly { name: string; args: JsonObject }[] = [
      { name: 'criar_nota', args: { titulo: 'Nova', texto: 'Olá' } },
      { name: 'acrescentar_na_nota', args: { id: page.id, texto: 'Mais' } },
      { name: 'renomear_nota', args: { id: page.id, titulo: 'Renomeada' } },
      { name: 'criar_tarefa', args: { titulo: 'Ligar', prazo: addDays(today(h), 3) } },
      { name: 'editar_tarefa', args: { id: task.id, titulo: 'Pagar IPTU 2026' } },
      { name: 'concluir_tarefa', args: { id: task.id } },
      { name: 'reabrir_tarefa', args: { id: done.id } },
      {
        name: 'criar_evento',
        args: {
          titulo: 'Novo evento',
          inicio: now + 3_600_000,
          fim: now + 7_200_000,
        },
      },
      { name: 'editar_evento', args: { id: eventId, titulo: 'Almoço de equipe' } },
      { name: 'criar_lembrete', args: { titulo: 'Beber água', quando: now + 3_600_000 } },
      { name: 'marcar_habito', args: { id: habit.id, dia: today(h) } },
      { name: 'escrever_no_diario', args: { texto: 'Dia de sol.' } },
      {
        name: 'lancar_financa',
        args: {
          tipo: 'expense',
          valorCents: 4_500,
          contaId: account.id,
          categoriaId: category.id,
          descricao: 'Farmácia',
        },
      },
      { name: 'apagar_nota', args: { id: trashPage.id } },
      { name: 'apagar_tarefa', args: { id: trashTask.id } },
      { name: 'apagar_evento', args: { id: trashEvent } },
    ];

    expect(cases.map((item) => item.name)).toEqual(WRITE_TOOLS.map((tool) => tool.name));
    for (const item of cases) {
      const resposta = h.call(item.name, item.args);
      assertNoForbiddenFields(resposta);
    }
  });
});

describe('reavaliação do PR #36: o resumo mostra quando e limpa invisíveis', () => {
  const START = Date.UTC(2031, 2, 10, 13, 30);
  const END = Date.UTC(2031, 2, 10, 14, 30);

  it('criar_evento no Google mostra data, hora no fuso do dono e a repetição', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const pedido = pedidoOf(
      h.call('criar_evento', {
        titulo: 'Aula',
        calendarioId: calendarId,
        inicio: START,
        fim: END,
        fuso: TIME_ZONE,
        recorrencia: 'FREQ=WEEKLY;COUNT=4',
      }),
    );
    expect(pedido.resumo).toBe(
      'Criar o evento "Aula" no calendário Trabalho (Google) em 10/03/2031 10:30 (repete)',
    );
  });

  it('criar_evento de dia inteiro no Google mostra só a data', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const pedido = pedidoOf(
      h.call('criar_evento', {
        titulo: 'Feriado',
        calendarioId: calendarId,
        diaInteiro: true,
        diaInicio: '2031-03-10',
        diaFim: '2031-03-10',
      }),
    );
    expect(pedido.resumo).toBe(
      'Criar o evento "Feriado" no calendário Trabalho (Google) em 10/03/2031',
    );
  });

  it('apagar_evento de uma ocorrência mostra a data dela', async () => {
    const h = await open();
    const calendar = h.services.calendars.ensureDefault(h.fixture.ctx);
    const event = h.services.events.create(h.fixture.ctx, {
      calendarId: calendar.id,
      title: 'Aula',
      allDay: false,
      startAt: START,
      endAt: END,
      timeZone: TIME_ZONE,
      rrule: 'FREQ=DAILY;COUNT=5',
    });
    const pedido = pedidoOf(
      h.call('apagar_evento', { id: event.id, ocorrencia: START + 86_400_000 }),
    );
    expect(pedido.resumo).toBe('Apagar a ocorrência de 11/03/2031 10:30 do evento "Aula"');
  });

  it('editar_evento que vira pedido mostra o novo horário', async () => {
    const h = await open();
    const id = localEvent(h, 'Reunião');
    const googleId = googleCalendar(h, 'Trabalho');
    const pedido = pedidoOf(
      h.call('editar_evento', { id, inicio: START, fim: END, calendarioId: googleId }),
    );
    expect(pedido.resumo).toBe(
      'Editar o evento "Reunião": horário para 10/03/2031 10:30, calendário Pessoal → Trabalho (Google)',
    );
  });

  it('o resumo tira caracteres invisíveis e de inversão de texto', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Base' });
    h.call('renomear_nota', { id: page.id, titulo: 'Con\u202Etrato\u200B\u0007 novo' });
    const pedido = pedidoOf(h.call('apagar_nota', { id: page.id }));
    expect(pedido.resumo).toBe('Apagar a nota "Contrato novo"');
  });
});

describe('prévia do pedido de evento (fase 11, R1)', () => {
  const START = Date.UTC(2031, 2, 10, 13, 30);
  const END = Date.UTC(2031, 2, 10, 14, 30);

  function campos(h: ToolsHarness, id: string): Record<string, string> {
    const preview = h.deps.approvals.get(h.ctx, id).preview;
    return Object.fromEntries((preview?.fields ?? []).map((field) => [field.key, field.value]));
  }

  it('criar_evento no Google mostra título, descrição, local, repetição e lembretes inteiros', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const titulo = `Revisão trimestral com a equipe toda, incluindo dados e suporte: ${'pauta '.repeat(6)}fim`;
    const descricao = `Primeira linha da pauta.\nSegunda linha, com o detalhe que não pode sumir.\n${'Detalhe longo. '.repeat(20)}ÚLTIMA PALAVRA`;
    const pedido = pedidoOf(
      h.call('criar_evento', {
        titulo,
        calendarioId: calendarId,
        descricao,
        local: 'Sala 4, bloco B',
        inicio: START,
        fim: END,
        fuso: TIME_ZONE,
        recorrencia: 'FREQ=WEEKLY;COUNT=4',
        lembretes: [15, 60],
      }),
    );
    const campo = campos(h, pedido.id);
    expect(titulo.length).toBeGreaterThan(80);
    expect(campo['titulo']).toBe(titulo);
    expect(campo['calendario']).toBe('Trabalho (Google)');
    expect(campo['inicio']).toBe('10/03/2031 10:30');
    expect(campo['fim']).toBe('10/03/2031 11:30');
    expect(campo['local']).toBe('Sala 4, bloco B');
    expect(campo['descricao']).toBe(descricao);
    expect(campo['repeticao']).toBe('FREQ=WEEKLY;COUNT=4');
    expect(campo['lembretes']).toBe('15 min antes, 60 min antes');
  });

  it('editar_evento que vira pedido mostra os valores novos e o calendário de origem e destino', async () => {
    const h = await open();
    const id = localEvent(h, 'Reunião');
    const googleId = googleCalendar(h, 'Trabalho');
    const titulo = 'Reunião nova com um título bem comprido para testar que nada é cortado aqui';
    const descricao = 'Pauta nova:\n- orçamento\n- metas do trimestre';
    const pedido = pedidoOf(
      h.call('editar_evento', {
        id,
        titulo,
        descricao,
        inicio: START,
        fim: END,
        calendarioId: googleId,
      }),
    );
    const campo = campos(h, pedido.id);
    expect(campo['titulo']).toBe(titulo);
    expect(campo['descricao']).toBe(descricao);
    expect(campo['inicio']).toBe('10/03/2031 10:30');
    expect(campo['calendario']).toBe('Pessoal → Trabalho (Google)');
  });
});

describe('revisão do PR #41 (R3): prévia mostra o evento inteiro que vai ao Google', () => {
  const START = Date.UTC(2031, 2, 10, 13, 30);
  const END = Date.UTC(2031, 2, 10, 14, 30);

  function campos(h: ToolsHarness, id: string): Record<string, string> {
    const preview = h.deps.approvals.get(h.ctx, id).preview;
    return Object.fromEntries((preview?.fields ?? []).map((field) => [field.key, field.value]));
  }

  function eventoComDetalhes(h: ToolsHarness): string {
    const calendar = h.services.calendars.ensureDefault(h.fixture.ctx);
    const event = h.services.events.create(h.fixture.ctx, {
      calendarId: calendar.id,
      title: 'Consulta',
      description: 'senha do portão 1234',
      location: 'Clínica Centro',
      reminderMinutes: [10],
      allDay: false,
      startAt: START,
      endAt: END,
      timeZone: TIME_ZONE,
    });
    return event.id;
  }

  it('editar_evento que move evento local com descrição, local e lembretes mostra tudo que vai ao Google', async () => {
    const h = await open();
    const id = eventoComDetalhes(h);
    const googleId = googleCalendar(h, 'Trabalho');
    const pedido = pedidoOf(h.call('editar_evento', { id, calendarioId: googleId }));
    const campo = campos(h, pedido.id);
    expect(campo['titulo']).toBe('Consulta');
    expect(campo['calendario']).toBe('Pessoal → Trabalho (Google)');
    expect(campo['inicio']).toBe('10/03/2031 10:30');
    expect(campo['fim']).toBe('10/03/2031 11:30');
    expect(campo['diaInteiro']).toBe('Não');
    expect(campo['fuso']).toBe(TIME_ZONE);
    expect(campo['descricao']).toBe('senha do portão 1234');
    expect(campo['local']).toBe('Clínica Centro');
    expect(campo['lembretes']).toBe('10 min antes');
  });

  it('editar_evento que muda só o início responde -32602 e não cria pedido (início e fim vão juntos)', async () => {
    const h = await open();
    const id = eventoComDetalhes(h);
    const googleId = googleCalendar(h, 'Trabalho');
    expectRpc(
      () =>
        h.call('editar_evento', {
          id,
          inicio: Date.UTC(2031, 2, 10, 16, 0),
          calendarioId: googleId,
        }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expect(approvals(h)).toBe(0);
  });

  it('editar_evento que muda início e fim mostra os dois no pedido', async () => {
    const h = await open();
    const id = eventoComDetalhes(h);
    const googleId = googleCalendar(h, 'Trabalho');
    const pedido = pedidoOf(
      h.call('editar_evento', {
        id,
        inicio: Date.UTC(2031, 2, 10, 16, 0),
        fim: Date.UTC(2031, 2, 10, 17, 0),
        calendarioId: googleId,
      }),
    );
    const campo = campos(h, pedido.id);
    expect(campo['inicio']).toBe('10/03/2031 13:00');
    expect(campo['fim']).toBe('10/03/2031 14:00');
  });

  it('editar_evento marca o que mudou em relação ao evento atual', async () => {
    const h = await open();
    const id = eventoComDetalhes(h);
    const googleId = googleCalendar(h, 'Trabalho');
    const pedido = pedidoOf(
      h.call('editar_evento', { id, local: 'Sala 2', calendarioId: googleId }),
    );
    const preview = h.deps.approvals.get(h.ctx, pedido.id).preview;
    const marcados = (preview?.fields ?? []).filter((field) => field.changed === true);
    expect(marcados.map((field) => field.key)).toEqual(['calendario', 'local']);
  });

  it('criar_evento sem fuso mostra o fuso efetivo do usuário', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const pedido = pedidoOf(
      h.call('criar_evento', {
        titulo: 'Almoço',
        calendarioId: calendarId,
        inicio: START,
        fim: END,
      }),
    );
    expect(campos(h, pedido.id)['fuso']).toBe(TIME_ZONE);
  });
});

describe('revisão do PR #41 (R3): caracteres invisíveis são recusados na entrada', () => {
  const START = Date.UTC(2031, 2, 10, 13, 30);
  const END = Date.UTC(2031, 2, 10, 14, 30);

  it.each([
    ['tag', '\u{E0041}'],
    ['direção', '\u202E'],
    ['largura zero', '\u200B'],
  ])('criar_evento recusa %s no título com -32602 e não cria pedido', async (_nome, invisivel) => {
    const h = await open();
    const calendarId = googleCalendar(h);
    expectRpc(
      () =>
        h.call('criar_evento', {
          titulo: `Reunião${invisivel} comigo`,
          calendarioId: calendarId,
          inicio: START,
          fim: END,
        }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expect(approvals(h)).toBe(0);
  });

  it('criar_evento recusa invisível na descrição e no local', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    expectRpc(
      () =>
        h.call('criar_evento', {
          titulo: 'Reunião',
          calendarioId: calendarId,
          descricao: 'senha\u202E 1234',
          inicio: START,
          fim: END,
        }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expectRpc(
      () =>
        h.call('criar_evento', {
          titulo: 'Reunião',
          calendarioId: calendarId,
          local: 'Sala\u200B 4',
          inicio: START,
          fim: END,
        }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expect(approvals(h)).toBe(0);
  });

  it('editar_evento recusa invisível no título com -32602', async () => {
    const h = await open();
    const id = localEvent(h, 'Reunião');
    const googleId = googleCalendar(h, 'Trabalho');
    expectRpc(
      () => h.call('editar_evento', { id, titulo: 'Reu\u{E0041}nião', calendarioId: googleId }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expect(approvals(h)).toBe(0);
  });

  it('quebra de linha na descrição passa, inclusive a do Windows', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const pedido = pedidoOf(
      h.call('criar_evento', {
        titulo: 'Reunião',
        calendarioId: calendarId,
        descricao: 'Linha um\r\nLinha\tdois',
        inicio: START,
        fim: END,
      }),
    );
    expect(pedido.status).toBe('pending');
  });
});

describe('revisão do PR #41 (R4): prévia da ocorrência, série e lembretes', () => {
  const START = Date.UTC(2031, 2, 10, 13, 30);
  const END = Date.UTC(2031, 2, 10, 14, 30);
  const SEMANA = 7 * 24 * 60 * 60 * 1_000;
  const HORA = 60 * 60 * 1_000;

  function campos(h: ToolsHarness, id: string): Record<string, string> {
    const preview = h.deps.approvals.get(h.ctx, id).preview;
    return Object.fromEntries((preview?.fields ?? []).map((field) => [field.key, field.value]));
  }

  function marcados(h: ToolsHarness, id: string): string[] {
    const preview = h.deps.approvals.get(h.ctx, id).preview;
    return (preview?.fields ?? [])
      .filter((field) => field.changed === true)
      .map((field) => field.key);
  }

  function serieNoGoogle(h: ToolsHarness, calendarId: string, timeZone = TIME_ZONE): string {
    return h.services.events.create(h.fixture.ctx, {
      calendarId,
      title: 'Aula',
      allDay: false,
      startAt: START,
      endAt: END,
      timeZone,
      rrule: 'FREQ=WEEKLY;COUNT=4',
    }).id;
  }

  it('criar_evento aceita emoji de família com ZWJ no título', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const titulo = 'Aniversário \u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    const pedido = pedidoOf(
      h.call('criar_evento', { titulo, calendarioId: calendarId, inicio: START, fim: END }),
    );
    expect(pedido.status).toBe('pending');
    expect(campos(h, pedido.id)['titulo']).toBe(titulo);
  });

  it('editar_evento recusa invisível na descrição e no local com -32602', async () => {
    const h = await open();
    const id = localEvent(h, 'Reunião');
    const googleId = googleCalendar(h, 'Trabalho');
    expectRpc(
      () => h.call('editar_evento', { id, descricao: 'senha\u202E 1234', calendarioId: googleId }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expectRpc(
      () => h.call('editar_evento', { id, local: 'Sala\u200B 4', calendarioId: googleId }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expect(approvals(h)).toBe(0);
  });

  it.each([
    ['lembretes', (): Record<string, unknown> => ({ lembretes: [5] })],
    ['repetição', (): Record<string, unknown> => ({ recorrencia: 'FREQ=DAILY;COUNT=2' })],
    ['calendário', (outro: string): Record<string, unknown> => ({ calendarioId: outro })],
  ])(
    'editar_evento de uma ocorrência numa série do Google recusa %s com -32602 e não cria pedido',
    async (_nome, extra) => {
      const h = await open();
      const calendarId = googleCalendar(h, 'Trabalho');
      const outroId = googleCalendar(h, 'Outro');
      const id = serieNoGoogle(h, calendarId);
      expectRpc(
        () => h.call('editar_evento', { id, ocorrencia: START + SEMANA, ...extra(outroId) }),
        MCP_RPC_ERRORS.INVALID_ARGUMENTS,
      );
      expect(approvals(h)).toBe(0);
    },
  );

  it('editar_evento de uma ocorrência da série mostra o horário dela, sem repetição, e só o título marcado', async () => {
    const h = await open();
    const calendarId = googleCalendar(h, 'Trabalho');
    const id = serieNoGoogle(h, calendarId);
    const pedido = pedidoOf(
      h.call('editar_evento', { id, ocorrencia: START + SEMANA, titulo: 'Aula especial' }),
    );
    const campo = campos(h, pedido.id);
    expect(campo['inicio']).toBe('17/03/2031 10:30');
    expect(campo['fim']).toBe('17/03/2031 11:30');
    expect(campo['repeticao']).toBeUndefined();
    expect(campo['titulo']).toBe('Aula especial');
    expect(marcados(h, pedido.id)).toEqual(['titulo']);
  });

  it('a prévia da ocorrência com exceção de horário mostra o horário da exceção', async () => {
    const h = await open();
    const calendarId = googleCalendar(h, 'Trabalho');
    const id = serieNoGoogle(h, calendarId);
    const revision = h.services.events.get(h.fixture.ctx, id).revision;
    h.services.events.update(h.fixture.ctx, id, {
      baseRevision: revision,
      scope: 'this',
      occurrence: START + SEMANA,
      startAt: START + SEMANA + 2 * HORA,
      endAt: START + SEMANA + 3 * HORA,
    });
    const pedido = pedidoOf(
      h.call('editar_evento', { id, ocorrencia: START + SEMANA, titulo: 'Aula especial' }),
    );
    const campo = campos(h, pedido.id);
    expect(campo['inicio']).toBe('17/03/2031 12:30');
    expect(campo['fim']).toBe('17/03/2031 13:30');
    expect(campo['repeticao']).toBeUndefined();
  });

  it('o rótulo da ocorrência usa o fuso do evento quando o pedido não traz fuso', async () => {
    const h = await open();
    const calendarId = googleCalendar(h, 'Trabalho');
    const id = serieNoGoogle(h, calendarId, 'Europe/Lisbon');
    const pedido = pedidoOf(
      h.call('editar_evento', { id, ocorrencia: START + SEMANA, titulo: 'Aula especial' }),
    );
    const campo = campos(h, pedido.id);
    expect(campo['ocorrencia']).toBe('17/03/2031 13:30');
    expect(campo['inicio']).toBe('17/03/2031 13:30');
  });

  it('lembretes vazios apagam os do evento e a prévia mostra Sem lembretes marcado', async () => {
    const h = await open();
    const calendarId = googleCalendar(h, 'Trabalho');
    const id = h.services.events.create(h.fixture.ctx, {
      calendarId,
      title: 'Consulta',
      allDay: false,
      startAt: START,
      endAt: END,
      timeZone: TIME_ZONE,
      reminderMinutes: [10],
    }).id;
    const pedido = pedidoOf(h.call('editar_evento', { id, lembretes: [] }));
    expect(campos(h, pedido.id)['lembretes']).toBe('Sem lembretes');
    expect(marcados(h, pedido.id)).toEqual(['lembretes']);
  });

  it('lembretes são mostrados em ordem crescente e sem repetidos', async () => {
    const h = await open();
    const calendarId = googleCalendar(h);
    const pedido = pedidoOf(
      h.call('criar_evento', {
        titulo: 'Reunião',
        calendarioId: calendarId,
        inicio: START,
        fim: END,
        lembretes: [60, 15],
      }),
    );
    expect(campos(h, pedido.id)['lembretes']).toBe('15 min antes, 60 min antes');
  });

  it('a prévia tira caracteres de inversão que vieram do banco no local', async () => {
    const h = await open();
    const calendarId = googleCalendar(h, 'Trabalho');
    const id = h.services.events.create(h.fixture.ctx, {
      calendarId,
      title: 'Consulta',
      allDay: false,
      startAt: START,
      endAt: END,
      timeZone: TIME_ZONE,
      location: 'Sala\u202E 4',
    }).id;
    const pedido = pedidoOf(h.call('editar_evento', { id, titulo: 'Consulta nova' }));
    expect(campos(h, pedido.id)['local']).toBe('Sala 4');
  });

  it('editar_evento numa ocorrência apagada responde -32602 e não cria pedido (I2)', async () => {
    const h = await open();
    const calendarId = googleCalendar(h, 'Trabalho');
    const id = serieNoGoogle(h, calendarId);
    h.services.events.delete(h.fixture.ctx, id, { scope: 'this', occurrence: START + SEMANA });
    expectRpc(
      () => h.call('editar_evento', { id, ocorrencia: START + SEMANA, titulo: 'Aula especial' }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
    expect(approvals(h)).toBe(0);
  });

  it('a ocorrência de uma série de dia inteiro mostra só a data no pedido (S-b)', async () => {
    const h = await open();
    const calendarId = googleCalendar(h, 'Trabalho');
    const id = h.services.events.create(h.fixture.ctx, {
      calendarId,
      title: 'Feriado',
      allDay: true,
      startDate: '2031-03-10',
      endDate: '2031-03-10',
      timeZone: TIME_ZONE,
      rrule: 'FREQ=WEEKLY;COUNT=4',
    }).id;
    const inicio = h.services.events.get(h.fixture.ctx, id).startAt;
    const pedido = pedidoOf(
      h.call('editar_evento', { id, ocorrencia: inicio + SEMANA, titulo: 'Feriado local' }),
    );
    expect(campos(h, pedido.id)['ocorrencia']).toBe('17/03/2031');
  });
});

describe('QA-11-05: a resposta do pedido diz que aguarda aprovação', () => {
  it('apagar_nota devolve a mensagem de aguardando aprovação junto do pedido', async () => {
    const h = await open();
    const page = h.services.pages.create(h.fixture.ctx, { title: 'Lista' });
    const resposta = h.call('apagar_nota', { id: page.id });
    expect(resposta).toMatchObject({
      mensagem: 'Aguardando aprovação na tela da Cúpula.',
      pedido: { status: 'pending' },
    });
  });
});
