import { afterEach, describe, expect, it } from 'vitest';
import { cupolas, newId, pages, users } from '@cupula/db';
import { LIMITS } from '@cupula/contracts';
import type { McpModule } from '@cupula/contracts';
import { addDays, formatDay, weekdayOfDay } from '../calendar-time.ts';
import { userCtx } from '../ctx.ts';
import { MCP_RPC_ERRORS } from '../services/mcp-gate.ts';
import {
  SEED_LITERALS,
  assertNoForbiddenFields,
  openToolsHarness,
} from '../test-support/mcp-tools-harness.ts';
import type { ToolsHarness } from '../test-support/mcp-tools-harness.ts';

const TIME_ZONE = 'America/Sao_Paulo';

interface Seed {
  readonly today: string;
  readonly noteId: string;
  readonly taskId: string;
  readonly projectId: string;
  readonly personId: string;
  readonly personPageId: string;
  readonly habitId: string;
  readonly goalId: string;
  readonly tripId: string;
  readonly dreamId: string;
  readonly journalPageId: string;
  readonly reviewWeek: string;
}

function seed(harness: ToolsHarness): Seed {
  const ctx = harness.ctx;
  const today = formatDay(harness.fixture.env.clock.now(), TIME_ZONE);
  const services = harness.services;

  const personPage = services.pages.create(ctx, { title: 'Ficha de Marina' });
  const person = services.people.create(ctx, {
    name: 'Marina Lopes',
    nickname: 'Mari',
    company: 'Ateliê Norte',
    role: 'Fotógrafa',
    metWhere: 'Na feira de arte',
    birthday: { month: 4, day: 12, year: 1988 },
    phones: [{ label: 'Celular', number: SEED_LITERALS.phone }],
    emails: [{ label: 'Casa', address: SEED_LITERALS.email }],
    pageId: personPage.id,
  });

  const note = services.pages.create(ctx, {
    title: 'Planejamento',
    doc: harness.newDoc(
      harness.paragraph([
        harness.text('Rever o portfólio com '),
        harness.personMention(person.id, person.name),
        harness.text('.'),
      ]),
    ),
  });

  const task = services.tasks.create(ctx, {
    title: 'Ligar sobre o ensaio',
    notes: 'Falar do portfólio.',
    dueDate: today,
    priority: 'high',
    personIds: [person.id],
  });

  const project = services.projects.create(ctx, {
    name: 'Casa nova',
    description: 'Mudança no fim do ano.',
  });

  const calendar = services.calendars.ensureDefault(ctx);
  services.events.create(ctx, {
    calendarId: calendar.id,
    title: 'Dentista',
    allDay: false,
    startAt: harness.fixture.env.clock.now() + 3_600_000,
    endAt: harness.fixture.env.clock.now() + 7_200_000,
    timeZone: TIME_ZONE,
  });

  const habit = services.habits.create(ctx, {
    title: 'Caminhada',
    kind: 'check',
    frequency: 'daily',
    startDay: today,
  });
  services.habits.setLog(ctx, habit.id, today, 1);

  const goal = services.goals.create(ctx, {
    title: 'Ler 12 livros',
    kind: 'numeric',
    startValue: 0,
    targetValue: 12,
    startDay: today,
    dueDay: addDays(today, 120),
  });

  const account = services.financeAccounts.create(ctx, {
    name: 'Conta corrente',
    kind: 'checking',
    openingBalanceCents: 100_000,
    openingDay: today,
  });
  const category = services.financeCategories.create(ctx, {
    name: 'Mercado',
    kind: 'expense',
  });
  services.financeTransactions.create(ctx, {
    kind: 'expense',
    day: today,
    amountCents: 12_500,
    accountId: account.id,
    categoryId: category.id,
    description: 'Mercado',
    note: 'Compra da semana',
  });

  const trip = services.travelTrips.create(ctx, {
    name: 'Lisboa',
    startDay: today,
    endDay: addDays(today, 5),
    timeZone: TIME_ZONE,
    budgetTotalCents: 500_000,
    stops: [
      {
        city: 'Lisboa',
        country: 'Portugal',
        startDay: today,
        endDay: addDays(today, 5),
      },
    ],
  });
  services.travelItinerary.create(ctx, trip.id, {
    day: today,
    title: 'Passeio no Chiado',
    time: '10:00',
    place: 'Chiado',
  });

  const dream = services.dreams.create(ctx, {
    title: 'Ver o mar de perto',
    phrase: 'Casa branca com vista.',
  });

  const journal = services.journal.open(ctx, today);
  const journalDetail = services.pages.get(ctx, journal.pageId);
  services.pages.saveContent(ctx, journal.pageId, {
    baseRevision: journalDetail.revision,
    doc: harness.newDoc(harness.paragraph([harness.text('Dia de sol e café.')])),
  });
  services.journal.update(ctx, today, { mood: 4, highlight: 'Café da manhã' });

  const offset = (weekdayOfDay(today) + 6) % 7;
  const reviewWeek = addDays(today, -offset);
  services.weeklyReviews.complete(ctx, reviewWeek, {
    answers: { good: 'Semana calma', highlight: 'Passeio' },
    keepFocus: [],
    newFocus: [],
  });

  return {
    today,
    noteId: note.id,
    taskId: task.id,
    projectId: project.id,
    personId: person.id,
    personPageId: personPage.id,
    habitId: habit.id,
    goalId: goal.id,
    tripId: trip.id,
    dreamId: dream.id,
    journalPageId: journal.pageId,
    reviewWeek,
  };
}

interface Subpaginas {
  readonly filhaDoDiario: string;
  readonly netaDoDiario: string;
  readonly filhaDaPessoa: string;
}

function criarSubpaginas(h: ToolsHarness, s: Seed): Subpaginas {
  const pessoaPage = h.services.pages.create(h.ctx, { title: 'Ficha com filhas' });
  h.services.people.create(h.ctx, { name: 'Pessoa com filhas', pageId: pessoaPage.id });
  const filhaDoDiario = h.services.pages.create(h.ctx, {
    title: 'Filha secreta do diário',
    parentId: s.journalPageId,
  });
  const netaDoDiario = h.services.pages.create(h.ctx, {
    title: 'Neta secreta do diário',
    parentId: filhaDoDiario.id,
  });
  const filhaDaPessoa = h.services.pages.create(h.ctx, {
    title: 'Filha secreta da pessoa',
    parentId: pessoaPage.id,
  });
  return {
    filhaDoDiario: filhaDoDiario.id,
    netaDoDiario: netaDoDiario.id,
    filhaDaPessoa: filhaDaPessoa.id,
  };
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

let harness: ToolsHarness | undefined;

afterEach(() => {
  harness?.fixture.close();
  harness = undefined;
});

async function open(modules: Partial<Record<McpModule, boolean>> = {}): Promise<ToolsHarness> {
  harness?.fixture.close();
  harness = undefined;
  harness = await openToolsHarness({
    modules: { finance: true, people: true, journal: true, ...modules },
  });
  return harness;
}

describe('ferramentas de leitura (2.4)', () => {
  it('buscar devolve notas e tarefas e filtra módulos desligados', async () => {
    const h = await open();
    seed(h);
    const resposta = h.call('buscar', { texto: 'ensaio' });
    assertNoForbiddenFields(resposta);
    const itens = resposta['itens'] as { tipo: string; id: string }[];
    expect(itens.some((item) => item.tipo === 'task')).toBe(true);

    const h2 = await open({ people: false });
    const s2 = seed(h2);
    expect(s2.noteId.length).toBeGreaterThan(0);
    const resposta2 = h2.call('buscar', { texto: 'Marina' });
    const itens2 = resposta2['itens'] as { tipo: string; id: string }[];
    expect(itens2.some((item) => item.tipo === 'person')).toBe(false);
    expect(itens2.every((item) => item.id !== s2.personPageId)).toBe(true);
  });

  it('listar_notas e ler_nota devolvem árvore e markdown', async () => {
    const h = await open();
    const s = seed(h);
    const lista = h.call('listar_notas', {});
    const itens = lista['itens'] as { id: string; titulo: string }[];
    expect(itens.some((item) => item.id === s.noteId)).toBe(true);
    const nota = h.call('ler_nota', { id: s.noteId });
    expect(nota['texto']).toContain('Rever o portfólio com Marina Lopes');
    assertNoForbiddenFields(nota);
  });

  it('com Pessoas desligado a nota e a tarefa saem com "[pessoa]"', async () => {
    const h = await open({ people: false });
    const s = seed(h);
    const nota = h.call('ler_nota', { id: s.noteId });
    expect(nota['texto']).toContain('[pessoa]');
    expect(nota['texto']).not.toContain('Marina Lopes');
    const tarefa = h.call('ler_tarefa', { id: s.taskId });
    expect(tarefa['pessoas']).toEqual(['[pessoa]']);
    expect(JSON.stringify(tarefa)).not.toContain('Marina');
  });

  it('listar_tarefas e ler_tarefa devolvem os dados da tarefa', async () => {
    const h = await open();
    const s = seed(h);
    const lista = h.call('listar_tarefas', { visao: 'todas' });
    const itens = lista['itens'] as { id: string; titulo: string }[];
    expect(itens.some((item) => item.id === s.taskId)).toBe(true);
    const tarefa = h.call('ler_tarefa', { id: s.taskId });
    expect(tarefa).toMatchObject({ titulo: 'Ligar sobre o ensaio', prioridade: 'high' });
    expect(tarefa['pessoas']).toEqual(['Marina Lopes']);
    assertNoForbiddenFields(tarefa);
  });

  it('listar_projetos e ler_projeto mostram o quadro', async () => {
    const h = await open();
    const s = seed(h);
    const lista = h.call('listar_projetos', {});
    const itens = lista['itens'] as { id: string; nome: string }[];
    expect(itens.some((item) => item.id === s.projectId)).toBe(true);
    const projeto = h.call('ler_projeto', { id: s.projectId });
    expect(projeto).toMatchObject({ nome: 'Casa nova', descricao: 'Mudança no fim do ano.' });
    assertNoForbiddenFields(projeto);
  });

  it('ver_agenda devolve o evento e recusa intervalo acima de 62 dias', async () => {
    const h = await open();
    const s = seed(h);
    const agenda = h.call('ver_agenda', { de: s.today, ate: addDays(s.today, 7) });
    const itens = agenda['itens'] as { tipo: string; titulo: string }[];
    expect(itens.some((item) => item.tipo === 'event' && item.titulo === 'Dentista')).toBe(true);
    assertNoForbiddenFields(agenda);
    expectRpc(
      () => h.call('ver_agenda', { de: s.today, ate: addDays(s.today, 63) }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
  });

  it('listar_habitos, listar_metas e ler_meta trazem progresso e sequência', async () => {
    const h = await open();
    const s = seed(h);
    const habitos = h.call('listar_habitos', {});
    const habitosItens = habitos['itens'] as { id: string; sequencia: { atual: number } }[];
    expect(habitosItens.some((item) => item.id === s.habitId)).toBe(true);
    const metas = h.call('listar_metas', {});
    const metasItens = metas['itens'] as { id: string }[];
    expect(metasItens.some((item) => item.id === s.goalId)).toBe(true);
    const meta = h.call('ler_meta', { id: s.goalId });
    expect(meta).toMatchObject({ titulo: 'Ler 12 livros', alvo: 12 });
    assertNoForbiddenFields(meta);
  });

  it('resumo_financas e listar_lancamentos devolvem o mês', async () => {
    const h = await open();
    const s = seed(h);
    const resumo = h.call('resumo_financas', {});
    expect(typeof resumo['patrimonioCents']).toBe('number');
    assertNoForbiddenFields(resumo);
    const lancamentos = h.call('listar_lancamentos', {
      de: s.today,
      ate: s.today,
    });
    const itens = lancamentos['itens'] as { descricao: string }[];
    expect(itens.some((item) => item.descricao === 'Mercado')).toBe(true);
    assertNoForbiddenFields(lancamentos);
  });

  it('listar_pessoas e ler_pessoa não expõem telefone, e-mail, foto nem aniversário com ano', async () => {
    const h = await open();
    const s = seed(h);
    const pessoas = h.call('listar_pessoas', {});
    const itens = pessoas['itens'] as { id: string; aniversario: unknown }[];
    const pessoa = itens.find((item) => item.id === s.personId);
    expect(pessoa?.aniversario).toEqual({ mes: 4, dia: 12 });
    assertNoForbiddenFields(pessoas);
    const detalhe = h.call('ler_pessoa', { id: s.personId });
    expect(JSON.stringify(detalhe)).not.toContain('marina@example.com');
    expect(JSON.stringify(detalhe)).not.toContain('99999');
    expect(detalhe['aniversario']).toEqual({ mes: 4, dia: 12 });
    assertNoForbiddenFields(detalhe);
  });

  it('listar_viagens e ler_viagem mostram paradas e roteiro', async () => {
    const h = await open();
    const s = seed(h);
    const viagens = h.call('listar_viagens', {});
    const itens = viagens['itens'] as { id: string }[];
    expect(itens.some((item) => item.id === s.tripId)).toBe(true);
    const viagem = h.call('ler_viagem', { id: s.tripId });
    const paradas = viagem['paradas'] as { cidade: string }[];
    expect(paradas[0]?.cidade).toBe('Lisboa');
    const roteiro = viagem['roteiro'] as { titulo: string }[];
    expect(roteiro.some((item) => item.titulo === 'Passeio no Chiado')).toBe(true);
    assertNoForbiddenFields(viagem);
  });

  it('listar_sonhos e ler_sonho mostram o quadro', async () => {
    const h = await open();
    const s = seed(h);
    const sonhos = h.call('listar_sonhos', {});
    const itens = sonhos['itens'] as { id: string }[];
    expect(itens.some((item) => item.id === s.dreamId)).toBe(true);
    const sonho = h.call('ler_sonho', { id: s.dreamId });
    expect(sonho).toMatchObject({ titulo: 'Ver o mar de perto' });
    assertNoForbiddenFields(sonho);
  });

  it('ler_diario e ler_revisao só devolvem o que é do dono', async () => {
    const h = await open();
    const s = seed(h);
    const diario = h.call('ler_diario', { dia: s.today });
    expect(diario['texto']).toContain('Dia de sol e café.');
    assertNoForbiddenFields(diario);
    const revisao = h.call('ler_revisao', { semana: s.reviewWeek });
    expect((revisao['respostas'] as Record<string, string>)['good']).toBe('Semana calma');
    assertNoForbiddenFields(revisao);
  });

  it('consultar_pedido devolve o estado do pedido', async () => {
    const h = await open();
    const now = h.fixture.env.clock.now();
    const pedido = h.deps.approvals.create(h.ctx, {
      clientId: h.client.id,
      tool: 'apagar_tarefa',
      args: { id: 'x' },
      summary: 'Apagar a tarefa',
      itemUpdatedAt: now,
    });
    const resposta = h.call('consultar_pedido', { id: pedido.id });
    expect(resposta).toMatchObject({ status: 'pending', ferramenta: 'apagar_tarefa' });
    assertNoForbiddenFields(resposta);
  });

  it('diário, revisão e nota de pessoa por id respondem -32004 com o módulo desligado', async () => {
    const h = await open({ journal: false, people: false });
    const s = seed(h);
    const personPage = h.services.pages.create(h.ctx, { title: 'Ficha da pessoa' });
    h.services.people.create(h.ctx, { name: 'Pessoa com nota', pageId: personPage.id });
    const reviewPageId = h.services.weeklyReviews.get(h.ctx, s.reviewWeek).pageId;
    if (reviewPageId === null) {
      throw new Error('A revisão de teste não ganhou nota.');
    }
    expectRpc(() => h.call('ler_nota', { id: s.journalPageId }), MCP_RPC_ERRORS.MODULE_DISABLED);
    expectRpc(() => h.call('ler_nota', { id: reviewPageId }), MCP_RPC_ERRORS.MODULE_DISABLED);
    expectRpc(() => h.call('ler_nota', { id: personPage.id }), MCP_RPC_ERRORS.MODULE_DISABLED);
  });

  it('filha e neta de diário ou de nota de pessoa fecham com o módulo dono desligado', async () => {
    const h = await open({ journal: false, people: false });
    const s = seed(h);
    const filhas = criarSubpaginas(h, s);
    for (const id of [filhas.filhaDoDiario, filhas.netaDoDiario, filhas.filhaDaPessoa]) {
      expectRpc(() => h.call('ler_nota', { id }), MCP_RPC_ERRORS.MODULE_DISABLED);
    }
    expectRpc(
      () => h.call('listar_notas', { pastaId: filhas.filhaDoDiario }),
      MCP_RPC_ERRORS.MODULE_DISABLED,
    );
    const busca = h.call('buscar', { texto: 'secreta' });
    const ids = (busca['itens'] as { id: string }[]).map((item) => item.id);
    expect(ids).not.toContain(filhas.filhaDoDiario);
    expect(ids).not.toContain(filhas.netaDoDiario);
    expect(ids).not.toContain(filhas.filhaDaPessoa);
  });

  it('com diário e pessoas ligados, filha e neta voltam a ler e a buscar', async () => {
    const h = await open({ journal: true, people: true });
    const s = seed(h);
    const filhas = criarSubpaginas(h, s);
    for (const id of [filhas.filhaDoDiario, filhas.netaDoDiario, filhas.filhaDaPessoa]) {
      expect(h.call('ler_nota', { id })['id']).toBe(id);
    }
    const busca = h.call('buscar', { texto: 'secreta' });
    const ids = (busca['itens'] as { id: string }[]).map((item) => item.id);
    expect(ids).toContain(filhas.filhaDoDiario);
    expect(ids).toContain(filhas.netaDoDiario);
    expect(ids).toContain(filhas.filhaDaPessoa);
  });

  it('nota de cúpula em que o dono não é membro responde -32007', async () => {
    const h = await open();
    const otherUser = 'usuario-de-outra-cupula';
    const now = h.fixture.env.clock.now();
    const cupolaId = newId();
    const pageId = newId();
    h.fixture.handle.db
      .insert(users)
      .values({
        id: otherUser,
        createdAt: now,
        updatedAt: now,
        displayName: 'Outra pessoa',
      })
      .run();
    h.fixture.handle.db
      .insert(cupolas)
      .values({
        id: cupolaId,
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        name: 'Cúpula alheia',
        isPersonal: false,
      })
      .run();
    h.fixture.handle.db
      .insert(pages)
      .values({
        id: pageId,
        userId: otherUser,
        createdAt: now,
        updatedAt: now,
        title: 'Nota alheia',
        titleKey: 'nota alheia',
        cupolaId,
      })
      .run();
    expectRpc(() => h.call('ler_nota', { id: pageId }), MCP_RPC_ERRORS.NOT_FOUND);
  });

  it('corta listas em 50 itens e diz truncado', async () => {
    const h = await open();
    for (let index = 0; index < 55; index += 1) {
      h.services.pages.create(h.ctx, { title: `Nota ${String(index)}` });
    }
    const lista = h.call('listar_notas', {});
    expect((lista['itens'] as unknown[]).length).toBe(50);
    expect(lista['truncado']).toBe(true);
  });

  it('nenhuma resposta de leitura traz campo proibido', async () => {
    const h = await open();
    const s = seed(h);
    const now = h.fixture.env.clock.now();
    const pedido = h.deps.approvals.create(h.ctx, {
      clientId: h.client.id,
      tool: 'apagar_tarefa',
      args: { id: 'x' },
      summary: 'Apagar a tarefa',
      itemUpdatedAt: now,
    });
    const chamadas: [string, unknown][] = [
      ['buscar', { texto: 'Marina' }],
      ['listar_notas', {}],
      ['ler_nota', { id: s.noteId }],
      ['listar_tarefas', { visao: 'todas' }],
      ['ler_tarefa', { id: s.taskId }],
      ['listar_projetos', {}],
      ['ler_projeto', { id: s.projectId }],
      ['ver_agenda', { de: s.today, ate: addDays(s.today, 7) }],
      ['listar_habitos', {}],
      ['listar_metas', {}],
      ['ler_meta', { id: s.goalId }],
      ['resumo_financas', {}],
      ['listar_lancamentos', { de: s.today, ate: s.today }],
      ['listar_pessoas', {}],
      ['ler_pessoa', { id: s.personId }],
      ['listar_viagens', {}],
      ['ler_viagem', { id: s.tripId }],
      ['listar_sonhos', {}],
      ['ler_sonho', { id: s.dreamId }],
      ['ler_diario', { dia: s.today }],
      ['ler_revisao', { semana: s.reviewWeek }],
      ['consultar_pedido', { id: pedido.id }],
    ];
    for (const [nome, args] of chamadas) {
      const resposta = h.call(nome, args);
      assertNoForbiddenFields(resposta);
    }
  });
});

describe('correções da revisão do PR #35 (fase 11)', () => {
  it('ver_agenda devolve ocorrencia e repete, para a IA passar a editar_evento o que é (achado 7)', async () => {
    const h = await open();
    const now = h.fixture.env.clock.now();
    const hoje = formatDay(now, TIME_ZONE);
    const calendarId = h.services.calendars.ensureDefault(h.ctx).id;
    h.services.events.create(h.ctx, {
      calendarId,
      title: 'Academia em série',
      allDay: false,
      startAt: now + 3_600_000,
      endAt: now + 7_200_000,
      timeZone: TIME_ZONE,
      rrule: 'FREQ=DAILY;COUNT=3',
    });
    h.services.events.create(h.ctx, {
      calendarId,
      title: 'Dentista avulso',
      allDay: false,
      startAt: now + 10_800_000,
      endAt: now + 14_400_000,
      timeZone: TIME_ZONE,
    });
    const agenda = h.call('ver_agenda', { de: hoje, ate: hoje });
    const itens = agenda['itens'] as { titulo: string; ocorrencia: number; repete: boolean }[];
    const emSerie = itens.find((item) => item.titulo === 'Academia em série');
    const avulso = itens.find((item) => item.titulo === 'Dentista avulso');
    expect(emSerie).toMatchObject({ ocorrencia: now + 3_600_000, repete: true });
    expect(avulso).toMatchObject({ ocorrencia: now + 10_800_000, repete: false });
  });

  it('ver_agenda não expõe idade nem ano de nascimento de Pessoas', async () => {
    const h = await open();
    const s = seed(h);
    const [, mesTexto, diaTexto] = s.today.split('-');
    const mes = Number(mesTexto);
    const dia = Number(diaTexto);
    const pessoa = h.services.people.create(h.ctx, {
      name: 'Clara Nunes',
      birthday: { month: mes, day: dia, year: 1990 },
    });
    const agenda = h.call('ver_agenda', { de: s.today, ate: addDays(s.today, 1) });
    const itens = agenda['itens'] as { tipo: string; id: string; titulo: string }[];
    const aniversario = itens.find((item) => item.tipo === 'person' && item.id === pessoa.id);
    expect(aniversario?.titulo).toBe('Clara Nunes');
    expect(aniversario?.titulo).not.toMatch(/\d/);
    expect(JSON.stringify(agenda)).not.toContain('anos');
    expect(JSON.stringify(agenda)).not.toContain('1990');
  });

  it('buscar com Pessoas desligado não devolve trecho de página', async () => {
    const h = await open({ people: false });
    const s = seed(h);
    const nota = h.services.pages.create(h.ctx, {
      title: 'Conversa',
      doc: h.newDoc(
        h.paragraph([
          h.text('Falei com '),
          h.personMention(s.personId, 'Marina Lopes'),
          h.text(' sobre bolo'),
        ]),
      ),
    });
    const resposta = h.call('buscar', { texto: 'bolo' });
    expect(JSON.stringify(resposta)).not.toContain('Marina');
    const itens = resposta['itens'] as { id: string; trecho: unknown }[];
    const item = itens.find((hit) => hit.id === nota.id);
    expect(item?.trecho).toBeNull();
  });

  it('buscar com Sonhos desligado também esconde o trecho de página', async () => {
    const h = await open({ dreams: false });
    const s = seed(h);
    const nota = h.services.pages.create(h.ctx, {
      title: 'Sonho anotado',
      doc: h.newDoc(
        h.paragraph([
          h.text('Planejei '),
          h.dreamMention(s.dreamId, 'Ver o mar de perto'),
          h.text(' com bolo'),
        ]),
      ),
    });
    const resposta = h.call('buscar', { texto: 'bolo' });
    expect(JSON.stringify(resposta)).not.toContain('Ver o mar de perto');
    const itens = resposta['itens'] as { id: string; trecho: unknown }[];
    const item = itens.find((hit) => hit.id === nota.id);
    expect(item?.trecho).toBeNull();
  });

  it('ver_agenda aceita exatamente 62 dias e recusa um dia a mais', async () => {
    const h = await open();
    const s = seed(h);
    expect(() => h.call('ver_agenda', { de: s.today, ate: addDays(s.today, 61) })).not.toThrow();
    try {
      h.call('ver_agenda', { de: s.today, ate: addDays(s.today, 62) });
      throw new Error('Esperava erro.');
    } catch (error) {
      const rpc = error as { rpcCode?: number; message: string };
      expect(rpc.rpcCode).toBe(MCP_RPC_ERRORS.INVALID_ARGUMENTS);
      expect(rpc.message).toBe('O intervalo da agenda vai até 62 dias.');
    }
  });

  it('ler_nota com Sonhos desligado troca a menção de sonho por "[sonho]"', async () => {
    const h = await open({ dreams: false });
    const s = seed(h);
    const nota = h.services.pages.create(h.ctx, {
      title: 'Sonho anotado',
      doc: h.newDoc(
        h.paragraph([
          h.text('Planejei '),
          h.dreamMention(s.dreamId, 'Ver o mar de perto'),
          h.text('.'),
        ]),
      ),
    });
    const resposta = h.call('ler_nota', { id: nota.id });
    expect(resposta['texto']).toContain('[sonho]');
    expect(resposta['texto']).not.toContain('Ver o mar de perto');
  });

  it('ler_projeto devolve nota nula com Notas desligado', async () => {
    const h = await open({ notes: false });
    const nota = h.services.pages.create(h.ctx, { title: 'Nota do projeto' });
    const projeto = h.services.projects.create(h.ctx, {
      name: 'Projeto com nota',
      pageId: nota.id,
    });
    const detalhe = h.call('ler_projeto', { id: projeto.id });
    expect(detalhe['nota']).toBeNull();
  });

  it('ler_sonho esconde vínculo cujo módulo de destino está desligado', async () => {
    const h = await open({ projects: false });
    const s = seed(h);
    const meta = h.services.goals.create(h.ctx, { title: 'Meta do sonho', kind: 'boolean' });
    const sonho = h.services.dreams.create(h.ctx, { title: 'Casa na praia' });
    h.services.dreamLinks.link(h.ctx, sonho.id, {
      targetType: 'project',
      targetId: s.projectId,
    });
    h.services.dreamLinks.link(h.ctx, sonho.id, { targetType: 'goal', targetId: meta.id });
    const detalhe = h.call('ler_sonho', { id: sonho.id });
    const progresso = detalhe['progresso'] as { titulo: string }[];
    expect(progresso.map((link) => link.titulo)).not.toContain('Casa nova');
    expect(progresso.map((link) => link.titulo)).toContain('Meta do sonho');
  });

  it('meta de Finanças fica oculta com Finanças desligado', async () => {
    const h = await open({ finance: false });
    const s = seed(h);
    const conta = h.services.financeAccounts.create(h.ctx, {
      name: 'Poupança da meta',
      kind: 'savings',
      openingBalanceCents: 0,
      openingDay: s.today,
    });
    const meta = h.services.goals.create(h.ctx, {
      title: 'Guardar para a reforma',
      kind: 'numeric',
      startValue: 0,
      targetValue: 1_000_000,
      unit: 'R$',
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [conta.id],
      startDay: s.today,
    });
    const resposta = h.call('listar_metas', {});
    const itens = resposta['itens'] as Record<string, unknown>[];
    const item = itens.find((row) => row['id'] === meta.id);
    expect(item).toMatchObject({ atual: null, percentual: null, fonteOculta: true });
  });

  it('meta de Projeto fica oculta com Projetos desligado', async () => {
    const h = await open({ projects: false });
    const s = seed(h);
    const meta = h.services.goals.create(h.ctx, {
      title: 'Concluir as tarefas da casa',
      kind: 'numeric',
      startValue: 0,
      targetValue: 10,
      unit: 'tarefas',
      source: 'project',
      projectId: s.projectId,
      startDay: s.today,
    });
    const resposta = h.call('ler_meta', { id: meta.id });
    expect(resposta).toMatchObject({ atual: null, percentual: null, fonteOculta: true });
  });

  it('buscar recusa texto acima do limite da busca', async () => {
    const h = await open();
    seed(h);
    expectRpc(
      () => h.call('buscar', { texto: 'a'.repeat(LIMITS.searchQuery + 1) }),
      MCP_RPC_ERRORS.INVALID_ARGUMENTS,
    );
  });

  it('busca não gasta o limite com itens de módulo desligado', async () => {
    const h = await open({ people: false });
    for (let index = 0; index < 60; index += 1) {
      h.services.people.create(h.ctx, { name: `Pessoa do bolo ${String(index)}` });
    }
    const nota = h.services.pages.create(h.ctx, {
      title: 'Receita',
      doc: h.newDoc(h.paragraph([h.text('Receita de bolo de cenoura')])),
    });
    const resposta = h.call('buscar', { texto: 'bolo', limite: 10 });
    const itens = resposta['itens'] as { tipo: string; id: string }[];
    expect(itens.some((item) => item.id === nota.id)).toBe(true);
    expect(itens.every((item) => item.tipo !== 'person')).toBe(true);
  });

  it('tarefa e projeto de cúpula sem ser membro respondem -32007', async () => {
    const h = await open();
    const now = h.fixture.env.clock.now();
    const otherUser = newId();
    h.fixture.handle.db
      .insert(users)
      .values({ id: otherUser, createdAt: now, updatedAt: now, displayName: 'Outra pessoa' })
      .run();
    const otherCtx = userCtx(otherUser, 'req-outro', h.fixture.env.clock.now);
    const cupola = h.services.cupolas.create(otherCtx, { name: 'Cúpula alheia' });
    const projeto = h.services.projects.create(otherCtx, {
      name: 'Projeto alheio',
      cupolaId: cupola.id,
    });
    const tarefa = h.services.tasks.create(otherCtx, {
      title: 'Tarefa alheia',
      projectId: projeto.id,
    });
    expectRpc(() => h.call('ler_projeto', { id: projeto.id }), MCP_RPC_ERRORS.NOT_FOUND);
    expectRpc(() => h.call('ler_tarefa', { id: tarefa.id }), MCP_RPC_ERRORS.NOT_FOUND);
  });
});

describe('busca de pessoas pela IA só por nome (I1)', () => {
  function criarAna(h: ToolsHarness) {
    return h.services.people.create(h.ctx, {
      name: 'Ana Souza',
      nickname: 'Aninha',
      company: 'Estúdio Norte',
      role: 'Designer',
      phones: [{ label: 'Celular', number: '11998887766' }],
      emails: [{ label: 'Casa', address: 'ana@exemplo.com' }],
    });
  }

  it('listar_pessoas não casa com telefone nem e-mail, mas casa com nome', async () => {
    const h = await open();
    const ana = criarAna(h);
    const ids = (texto: string) =>
      (h.call('listar_pessoas', { texto })['itens'] as { id: string }[]).map((item) => item.id);
    expect(ids('1199')).not.toContain(ana.id);
    expect(ids('11998887766')).not.toContain(ana.id);
    expect(ids('exemplo.com')).not.toContain(ana.id);
    expect(ids('Ana')).toContain(ana.id);
    expect(ids('Aninha')).toContain(ana.id);
    expect(ids('Norte')).toContain(ana.id);
    expect(ids('Designer')).toContain(ana.id);
  });

  it('buscar não devolve pessoa por telefone nem e-mail, mas devolve pelo nome', async () => {
    const h = await open();
    const ana = criarAna(h);
    const ids = (texto: string) =>
      (h.call('buscar', { texto, tipos: ['person'] })['itens'] as { id: string }[]).map(
        (item) => item.id,
      );
    expect(ids('1199')).not.toContain(ana.id);
    expect(ids('exemplo.com')).not.toContain(ana.id);
    expect(ids('Ana')).toContain(ana.id);
  });

  it('a busca da interface (ator usuário) continua achando por telefone', async () => {
    const h = await open();
    const ana = criarAna(h);
    const ctxUsuario = userCtx(h.ctx.userId, 'req-ui', h.fixture.env.clock.now);
    const achados = h.services.people.list(ctxUsuario, { q: '1199', limit: 50, sort: 'name' });
    expect(achados.items.map((item) => item.id)).toContain(ana.id);
  });
});
