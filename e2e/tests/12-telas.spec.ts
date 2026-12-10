import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import ts from 'typescript';
import { instanteFixo } from '../relogio-fixo.ts';
import { CHANGE_HEADERS, PASSWORD } from '../support.ts';
import { expect, test } from './fixtures.ts';
import { expectAccessible } from './axe-check.ts';
import { expectLayout, layoutProblems } from './layout-check.ts';
import { addDays, signIn } from './helpers.ts';

const TEMA_CLARO = 'light';
const TEMA_ESCURO = 'dark';
const RELOGIO_FIXO = instanteFixo();
const FUSO_DO_TESTE = 'America/Sao_Paulo';
const FOLGA_DO_RELOGIO_MS = 60_000;

const TAREFA_LONGA = `Tarefa${'a'.repeat(74)}`;
const PROJETO_LONGO = `Projeto${'b'.repeat(73)}`;
const PESSOA_LONGA = `Pessoa${'c'.repeat(74)}`;
const NOTA_LONGA = `Nota${'d'.repeat(76)}`;
const META_LONGA = `Meta${'e'.repeat(76)}`;
const LANCAMENTO_LONGO = `Lancamento${'f'.repeat(70)}`;
const HABITO_LONGO = `Habito${'g'.repeat(74)}`;
const VIAGEM_LONGA = `Viagem${'h'.repeat(74)}`;
const QUADRO_LONGO = `Quadro${'i'.repeat(74)}`;
const SONHO_LONGO = `Sonho${'j'.repeat(75)}`;
const EVENTO_LONGO = `Evento${'k'.repeat(74)}`;
const CORPO_DA_NOTA = 'Corpo da nota semeada para o teste de telas.';
const CONTA_NOME = 'Conta das telas';

type Tema = typeof TEMA_CLARO | typeof TEMA_ESCURO;

interface Dados {
  areaId: string;
  areaNome: string;
  cupolaId: string;
  cupolaNome: string;
  projetoId: string;
  tarefaId: string;
  habitoId: string;
  metaId: string;
  pessoaId: string;
  notaId: string;
  contaId: string;
  viagemId: string;
  quadroId: string;
  sonhoId: string;
}

let dados: Dados = {
  areaId: '',
  areaNome: '',
  cupolaId: '',
  cupolaNome: '',
  projetoId: '',
  tarefaId: '',
  habitoId: '',
  metaId: '',
  pessoaId: '',
  notaId: '',
  contaId: '',
  viagemId: '',
  quadroId: '',
  sonhoId: '',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function diaLocal(instante: number): string {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: FUSO_DO_TESTE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instante));
  const valor = (tipo: string): string => partes.find((parte) => parte.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

function ultimoDiaDoMes(dia: string): string {
  const ano = Number(dia.slice(0, 4));
  const mes = Number(dia.slice(5, 7));
  return new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10);
}

function primeiroDiaDoMesSeguinte(dia: string): string {
  const ano = Number(dia.slice(0, 4));
  const mes = Number(dia.slice(5, 7));
  return new Date(Date.UTC(ano, mes, 1)).toISOString().slice(0, 10);
}

function instanteUtc(dia: string): number {
  const [ano, mes, numero] = dia.split('-').map(Number);
  return Date.UTC(ano ?? 0, (mes ?? 1) - 1, numero ?? 1);
}

function segundaAnterior(dia: string): string {
  let atual = addDays(dia, -56);
  while (new Date(`${atual}T00:00:00.000Z`).getUTCDay() !== 1) {
    atual = addDays(atual, -1);
  }
  return atual;
}

const DIA_FIXO = diaLocal(RELOGIO_FIXO);
const ANO_FIXO = DIA_FIXO.slice(0, 4);
const DIA_SEMEADO = addDays(DIA_FIXO, -13);
const MES_SEMEADO = DIA_SEMEADO.slice(0, 7);
const INICIO_MES_SEMEADO = `${MES_SEMEADO}-01`;
const FIM_MES_SEMEADO = ultimoDiaDoMes(DIA_SEMEADO);
const INICIO_LONGO = addDays(DIA_FIXO, -335);
const INICIO_PROJETO = addDays(DIA_FIXO, -31);
const PRAZO_PROJETO = addDays(DIA_FIXO, 18);
const INICIO_VIAGEM = addDays(DIA_FIXO, -16);
const FIM_VIAGEM = addDays(DIA_FIXO, -10);
const SEMANA_REVISAO = segundaAnterior(DIA_FIXO);
const INICIO_MES_UTC = instanteUtc(INICIO_MES_SEMEADO);
const FIM_MES_UTC = instanteUtc(primeiroDiaDoMesSeguinte(DIA_SEMEADO));

function itens(body: Record<string, unknown>): readonly Record<string, unknown>[] {
  const lista = body['items'];
  if (!isList(lista)) return [];
  return lista.filter(isRecord);
}

async function reqGet(
  request: APIRequestContext,
  target: string,
): Promise<Record<string, unknown>> {
  const response = await request.get(target);
  const corpo: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`GET ${target} (${String(response.status())}): ${JSON.stringify(corpo)}`);
  }
  if (!isRecord(corpo)) throw new Error(`GET ${target} não devolveu um objeto.`);
  return corpo;
}

async function reqSend(
  request: APIRequestContext,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  target: string,
  body?: unknown,
): Promise<Record<string, unknown>> {
  const response = await request.fetch(target, {
    method,
    headers: CHANGE_HEADERS,
    ...(body === undefined ? {} : { data: body }),
  });
  const corpo: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`${method} ${target} (${String(response.status())}): ${JSON.stringify(corpo)}`);
  }
  return isRecord(corpo) ? corpo : {};
}

async function criarTarefaDeMarco(request: APIRequestContext, titulo: string): Promise<number> {
  const corpo = await reqSend(request, 'POST', '/api/v1/tasks', { title: titulo });
  const createdAt = corpo['createdAt'];
  if (typeof createdAt !== 'number') throw new Error('POST /tasks não devolveu createdAt.');
  return createdAt;
}

function idDe(body: Record<string, unknown>, what: string): string {
  const id = body['id'];
  if (typeof id !== 'string' || id === '') throw new Error(`${what} sem id.`);
  return id;
}

async function acharPor(
  request: APIRequestContext,
  listUrl: string,
  chave: string,
  valor: string,
): Promise<Record<string, unknown> | null> {
  for (const item of itens(await reqGet(request, listUrl))) {
    if (item[chave] === valor && typeof item['id'] === 'string') return item;
  }
  return null;
}

async function garantirPor(
  request: APIRequestContext,
  listUrl: string,
  chave: string,
  valor: string,
  createUrl: string,
  corpo: Record<string, unknown>,
): Promise<string> {
  const achado = await acharPor(request, listUrl, chave, valor);
  if (achado !== null) return idDe(achado, `${listUrl} (item)`);
  return idDe(await reqSend(request, 'POST', createUrl, corpo), `POST ${createUrl}`);
}

function documentoDeNota(texto: string): Record<string, unknown> {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: randomUUID() },
        content: [{ type: 'text', text: texto }],
      },
    ],
  };
}

async function semear(request: APIRequestContext): Promise<void> {
  const status = await reqGet(request, '/api/v1/status');
  if (status['state'] === 'uninitialized') {
    await reqSend(request, 'POST', '/api/v1/auth/setup', { password: PASSWORD });
  } else {
    await reqSend(request, 'POST', '/api/v1/auth/login', { password: PASSWORD });
  }

  const areas = itens(await reqGet(request, '/api/v1/life-areas'));
  const area = areas[0];
  if (area === undefined || typeof area['id'] !== 'string' || typeof area['name'] !== 'string') {
    throw new Error('O cofre não tem área da vida.');
  }

  const cupolas = itens(await reqGet(request, '/api/v1/cupolas'));
  const cupola = cupolas.find((item) => item['isPersonal'] === true) ?? cupolas[0];
  if (
    cupola === undefined ||
    typeof cupola['id'] !== 'string' ||
    typeof cupola['name'] !== 'string'
  ) {
    throw new Error('O cofre não tem cúpula.');
  }

  const statusUrl = `/api/v1/projects/statuses?cupolaId=${encodeURIComponent(cupola['id'])}`;
  const statuses = itens(await reqGet(request, statusUrl));
  let statusId = '';
  for (const item of statuses) {
    if (item['kind'] === 'active' && typeof item['id'] === 'string') statusId = item['id'];
  }
  if (statusId === '' && statuses[0] !== undefined && typeof statuses[0]['id'] === 'string') {
    statusId = statuses[0]['id'];
  }
  if (statusId === '') {
    statusId = idDe(
      await reqSend(request, 'POST', '/api/v1/projects/statuses', {
        cupolaId: cupola['id'],
        name: 'Em andamento',
        kind: 'active',
        palette: 'amber',
      }),
      'POST /projects/statuses',
    );
  }

  const projetoId = await garantirPor(
    request,
    `/api/v1/projects?cupolaId=${encodeURIComponent(cupola['id'])}&view=list`,
    'name',
    PROJETO_LONGO,
    '/api/v1/projects',
    {
      cupolaId: cupola['id'],
      name: PROJETO_LONGO,
      statusId,
      palette: 'violet',
      priority: 'high',
      startDay: INICIO_PROJETO,
      dueDay: PRAZO_PROJETO,
    },
  );

  const tarefaId = await garantirPor(
    request,
    '/api/v1/tasks?view=all&limit=100',
    'title',
    TAREFA_LONGA,
    '/api/v1/tasks',
    { title: TAREFA_LONGA, projectId: projetoId },
  );

  const habitoId = await garantirPor(
    request,
    '/api/v1/habits',
    'title',
    HABITO_LONGO,
    '/api/v1/habits',
    {
      title: HABITO_LONGO,
      kind: 'check',
      frequency: 'daily',
      startDay: INICIO_LONGO,
      lifeAreaId: area['id'],
    },
  );

  const metaId = await garantirPor(
    request,
    '/api/v1/goals?archived=true',
    'title',
    META_LONGA,
    '/api/v1/goals',
    {
      title: META_LONGA,
      kind: 'numeric',
      unit: 'páginas',
      startValue: 0,
      targetValue: 50,
      startDay: INICIO_LONGO,
      lifeAreaId: area['id'],
    },
  );

  const pessoaId = await garantirPor(
    request,
    '/api/v1/people?limit=100',
    'name',
    PESSOA_LONGA,
    '/api/v1/people',
    { name: PESSOA_LONGA },
  );

  const notaId = await garantirPor(
    request,
    `/api/v1/pages/link-targets?q=${encodeURIComponent(NOTA_LONGA)}`,
    'title',
    NOTA_LONGA,
    '/api/v1/pages',
    { title: NOTA_LONGA, doc: documentoDeNota(CORPO_DA_NOTA) },
  );

  const contaId = await garantirPor(
    request,
    '/api/v1/finance/accounts?archived=true',
    'name',
    CONTA_NOME,
    '/api/v1/finance/accounts',
    {
      name: CONTA_NOME,
      kind: 'checking',
      openingBalanceCents: 250_000,
      openingDay: INICIO_LONGO,
    },
  );

  const lancamentos = itens(
    await reqGet(
      request,
      `/api/v1/finance/transactions?from=${INICIO_MES_SEMEADO}&to=${FIM_MES_SEMEADO}&limit=100`,
    ),
  );
  if (!lancamentos.some((item) => item['description'] === LANCAMENTO_LONGO)) {
    const categorias = itens(await reqGet(request, '/api/v1/finance/categories'));
    const categoria = categorias.find((item) => item['kind'] === 'expense');
    if (categoria === undefined || typeof categoria['id'] !== 'string') {
      throw new Error('O cofre não tem categoria de despesa.');
    }
    await reqSend(request, 'POST', '/api/v1/finance/transactions', {
      kind: 'expense',
      day: DIA_SEMEADO,
      amountCents: 4_590,
      accountId: contaId,
      categoryId: categoria['id'],
      description: LANCAMENTO_LONGO,
      status: 'cleared',
    });
  }

  const viagemId = await garantirPor(
    request,
    '/api/v1/travel/trips',
    'name',
    VIAGEM_LONGA,
    '/api/v1/travel/trips',
    { name: VIAGEM_LONGA, startDay: INICIO_VIAGEM, endDay: FIM_VIAGEM },
  );

  const quadroId = await garantirPor(
    request,
    '/api/v1/dreams/boards',
    'name',
    QUADRO_LONGO,
    '/api/v1/dreams/boards',
    { name: QUADRO_LONGO },
  );

  const sonhoId = await garantirPor(
    request,
    '/api/v1/dreams?limit=100',
    'title',
    SONHO_LONGO,
    '/api/v1/dreams',
    {
      title: SONHO_LONGO,
      boardId: quadroId,
      lifeAreaId: area['id'],
      horizon: { kind: 'someday' },
    },
  );

  const calendarios = itens(await reqGet(request, '/api/v1/calendars'));
  const calendario = calendarios[0];
  if (calendario === undefined || typeof calendario['id'] !== 'string') {
    throw new Error('O cofre não tem calendário.');
  }
  const eventos = itens(
    await reqGet(
      request,
      `/api/v1/events?from=${String(INICIO_MES_UTC)}&to=${String(FIM_MES_UTC)}`,
    ),
  );
  if (!eventos.some((item) => item['title'] === EVENTO_LONGO)) {
    await reqSend(request, 'POST', '/api/v1/events', {
      calendarId: calendario['id'],
      title: EVENTO_LONGO,
      allDay: true,
      startDate: DIA_SEMEADO,
      endDate: DIA_SEMEADO,
      timeZone: 'America/Sao_Paulo',
    });
  }

  await reqSend(request, 'POST', `/api/v1/journal/${DIA_SEMEADO}/open`, {});

  dados = {
    areaId: area['id'],
    areaNome: area['name'],
    cupolaId: cupola['id'],
    cupolaNome: cupola['name'],
    projetoId,
    tarefaId,
    habitoId,
    metaId,
    pessoaId,
    notaId,
    contaId,
    viagemId,
    quadroId,
    sonhoId,
  };
}

const ROTAS_REDIRECIONADAS = new Set(['calendario/tarefas', 'revisao', 'meu-ano', 'sonhos']);

const WEB = path.resolve(import.meta.dirname, '..', '..', 'apps', 'web', 'src');

function analisar(nome: string, conteudo: string): ts.SourceFile {
  return ts.createSourceFile(nome, conteudo, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
}

function constantesDeTexto(fonte: ts.SourceFile): Map<string, string> {
  const valores = new Map<string, string>();
  const visitar = (no: ts.Node): void => {
    if (
      ts.isVariableDeclaration(no) &&
      ts.isIdentifier(no.name) &&
      no.initializer !== undefined &&
      ts.isStringLiteral(no.initializer)
    ) {
      valores.set(no.name.text, no.initializer.text);
    }
    ts.forEachChild(no, visitar);
  };
  visitar(fonte);
  return valores;
}

function textoDaExpressao(
  expressao: ts.Expression,
  constantes: ReadonlyMap<string, string>,
): string {
  if (ts.isStringLiteralLike(expressao)) return expressao.text;
  if (ts.isIdentifier(expressao)) {
    const valor = constantes.get(expressao.text);
    if (valor !== undefined) return valor;
  }
  if (
    ts.isCallExpression(expressao) &&
    ts.isPropertyAccessExpression(expressao.expression) &&
    expressao.expression.name.text === 'slice' &&
    expressao.arguments.length === 1 &&
    expressao.arguments[0]?.getText() === '1'
  ) {
    return textoDaExpressao(expressao.expression.expression, constantes).slice(1);
  }
  if (ts.isTemplateExpression(expressao)) {
    return expressao.templateSpans.reduce(
      (texto, parte) => texto + textoDaExpressao(parte.expression, constantes) + parte.literal.text,
      expressao.head.text,
    );
  }
  throw new Error(`Rota não reconhecida no roteador: ${expressao.getText()}`);
}

function rotasDoRoteador(roteador: string, areas: string): string[] {
  const constantes = constantesDeTexto(analisar('areas.ts', areas));
  const rotas: string[] = [];
  const percorrer = (lista: ts.Expression, pai: string): void => {
    if (!ts.isArrayLiteralExpression(lista)) {
      throw new Error(`Lista de rotas não reconhecida: ${lista.getText().slice(0, 80)}`);
    }
    for (const item of lista.elements) {
      if (!ts.isObjectLiteralExpression(item)) {
        throw new Error(`Rota não reconhecida no roteador: ${item.getText().slice(0, 80)}`);
      }
      let atual = pai;
      let filhos: ts.Expression | null = null;
      for (const propriedade of item.properties) {
        if (!ts.isPropertyAssignment(propriedade)) {
          throw new Error(`Propriedade de rota não reconhecida: ${propriedade.getText()}`);
        }
        const nome = propriedade.name.getText();
        if (nome === 'path') {
          const trecho = normalizar(textoDaExpressao(propriedade.initializer, constantes));
          atual = pai === '' || pai === '/' ? trecho : `${pai}/${trecho}`;
          rotas.push(atual);
        }
        if (nome === 'children') filhos = propriedade.initializer;
      }
      if (filhos !== null) percorrer(filhos, atual);
    }
  };
  const visitar = (no: ts.Node): void => {
    if (
      ts.isVariableDeclaration(no) &&
      no.name.getText() === 'routes' &&
      no.initializer !== undefined
    ) {
      percorrer(no.initializer, '');
      return;
    }
    ts.forEachChild(no, visitar);
  };
  visitar(analisar('router.tsx', roteador));
  if (rotas.length === 0) throw new Error('Nenhuma rota encontrada no roteador.');
  return rotas.filter((rota) => !ROTAS_REDIRECIONADAS.has(rota));
}

function normalizar(rota: string): string {
  const caminho = rota.split('?')[0] ?? rota;
  return caminho === '/' ? '/' : caminho.replace(/^\/+/u, '');
}

function rotasSemTela(rotas: readonly string[], cobertas: ReadonlySet<string>): string[] {
  return rotas.filter((rota) => !cobertas.has(rota));
}

interface Alvo {
  readonly papel: 'heading' | 'dialog' | 'textbox';
  readonly nome: string | RegExp;
  readonly nivel?: number;
}

interface Tela {
  readonly nome: string;
  readonly padrao: string | null;
  readonly rota: () => string;
  readonly alvo: Alvo;
  readonly autenticada?: boolean;
  readonly conteudo?: (page: Page) => Promise<void>;
}

function texto(valor: string | (() => string)): (page: Page) => Promise<void> {
  return async (page) => {
    const conteudo = (typeof valor === 'function' ? valor() : valor).trim();
    if (conteudo === '') {
      throw new Error('Texto semeado vazio: a espera não verificaria nada.');
    }
    await expect(page.getByText(conteudo, { exact: false }).first()).toBeVisible();
  };
}

function regiao(nome: string): (page: Page) => Promise<void> {
  return async (page) => {
    await expect(page.getByRole('region', { name: nome }).first()).toBeVisible();
  };
}

function grupo(nome: string): (page: Page) => Promise<void> {
  return async (page) => {
    await expect(page.getByRole('group', { name: nome }).first()).toBeVisible();
  };
}

function titulo(nome: string | RegExp, nivel?: number): Alvo {
  return { papel: 'heading', nome, ...(nivel === undefined ? {} : { nivel }) };
}

const TELAS: readonly Tela[] = [
  {
    nome: 'Início',
    padrao: '/',
    rota: () => '/',
    alvo: titulo(/^(Bom dia|Boa tarde|Boa noite)\.$/u),
    conteudo: grupo('Cartões da Início'),
  },
  {
    nome: 'Entrar',
    padrao: null,
    rota: () => '/',
    autenticada: false,
    alvo: titulo('Que bom ver você'),
    conteudo: async (page) => {
      await expect(page.getByLabel('Senha mestra')).toBeVisible();
    },
  },
  {
    nome: 'Calendário',
    padrao: 'calendario',
    rota: () => `/calendario?data=${DIA_SEMEADO}&view=agenda`,
    alvo: titulo('Calendário'),
    conteudo: texto(EVENTO_LONGO),
  },
  {
    nome: 'Rotinas',
    padrao: 'calendario/rotinas',
    rota: () => '/calendario/rotinas',
    alvo: titulo('Rotinas'),
    conteudo: async (page) => {
      await expect(page.getByRole('navigation', { name: 'Seções do calendário' })).toBeVisible();
    },
  },
  {
    nome: 'Anotações',
    padrao: 'anotacoes',
    rota: () => '/anotacoes',
    alvo: titulo('Anotações'),
    conteudo: async (page) => {
      await expect(page.getByRole('textbox', { name: 'Captura rápida' })).toBeVisible();
    },
  },
  {
    nome: 'Lixeira',
    padrao: 'anotacoes/lixeira',
    rota: () => '/anotacoes/lixeira',
    alvo: titulo('Lixeira'),
    conteudo: texto('A lixeira está vazia'),
  },
  {
    nome: 'Modelos de nota',
    padrao: 'anotacoes/modelos',
    rota: () => '/anotacoes/modelos',
    alvo: titulo('Modelos'),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Seus modelos' })).toBeVisible();
    },
  },
  {
    nome: 'Grafo de links',
    padrao: 'anotacoes/grafo',
    rota: () => '/anotacoes/grafo',
    alvo: titulo('Grafo de links'),
    conteudo: regiao('Filtros do grafo'),
  },
  {
    nome: 'Nota',
    padrao: 'anotacoes/:pageId',
    rota: () => `/anotacoes/${dados.notaId}`,
    alvo: { papel: 'textbox', nome: NOTA_LONGA },
    conteudo: texto(CORPO_DA_NOTA),
  },
  {
    nome: 'Diário',
    padrao: 'diario',
    rota: () => '/diario',
    alvo: titulo('Diário'),
    conteudo: async (page) => {
      await expect(page.getByRole('group', { name: 'Resumo do mês' })).toBeVisible();
    },
  },
  {
    nome: 'Dia do diário',
    padrao: 'diario/:day',
    rota: () => `/diario/${DIA_SEMEADO}`,
    alvo: titulo(/^Diário: /u),
    conteudo: async (page) => {
      await expect(page.getByRole('complementary', { name: 'O dia' })).toBeVisible();
    },
  },
  {
    nome: 'Revisão',
    padrao: 'revisao/:weekStart',
    rota: () => `/revisao/${SEMANA_REVISAO}`,
    alvo: titulo(/^Revisão: semana \d+$/u),
    conteudo: async (page) => {
      await expect(page.getByRole('navigation', { name: 'Passos da revisão' })).toBeVisible();
    },
  },
  {
    nome: 'Meu ano',
    padrao: 'meu-ano/:ano',
    rota: () => `/meu-ano/${ANO_FIXO}`,
    alvo: titulo('Meu ano'),
    conteudo: regiao('Destaques'),
  },
  {
    nome: 'Área da vida',
    padrao: 'areas/:id',
    rota: () => `/areas/${dados.areaId}`,
    alvo: titulo(/^\S/u),
    conteudo: texto(() => dados.areaNome),
  },
  {
    nome: 'Busca',
    padrao: 'busca',
    rota: () => `/busca?q=${encodeURIComponent(NOTA_LONGA)}`,
    alvo: titulo('Buscar em tudo'),
    conteudo: regiao('Notas'),
  },
  {
    nome: 'Metas e hábitos',
    padrao: 'metas',
    rota: () => '/metas',
    alvo: titulo('Metas e Hábitos'),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Hoje', exact: true })).toBeVisible();
    },
  },
  {
    nome: 'Hábitos',
    padrao: 'metas/habitos',
    rota: () => '/metas/habitos',
    alvo: titulo('Hábitos'),
    conteudo: texto(HABITO_LONGO),
  },
  {
    nome: 'Detalhe do hábito',
    padrao: 'metas/habitos/:habitId',
    rota: () => `/metas/habitos/${dados.habitoId}`,
    alvo: titulo(HABITO_LONGO),
    conteudo: async (page) => {
      await expect(page.getByRole('group', { name: /^Calendário de calor de /u })).toBeVisible();
      await expect(page.getByText('Recorde', { exact: true })).toBeVisible();
    },
  },
  {
    nome: 'Lista de metas',
    padrao: 'metas/metas',
    rota: () => '/metas/metas',
    alvo: titulo('Metas'),
    conteudo: texto(META_LONGA),
  },
  {
    nome: 'Detalhe da meta',
    padrao: 'metas/metas/:goalId',
    rota: () => `/metas/metas/${dados.metaId}`,
    alvo: titulo(META_LONGA),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Registros de progresso' })).toBeVisible();
    },
  },
  {
    nome: 'Roda da Vida',
    padrao: 'metas/roda-da-vida',
    rota: () => '/metas/roda-da-vida',
    alvo: titulo('Roda da Vida'),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Avaliação do mês' })).toBeVisible();
    },
  },
  {
    nome: 'Finanças',
    padrao: 'financas',
    rota: () => '/financas',
    alvo: titulo('Finanças'),
    conteudo: async (page) => {
      await expect(page.getByRole('navigation', { name: 'Seções de Finanças' })).toBeVisible();
    },
  },
  {
    nome: 'Lançamentos',
    padrao: 'financas/lancamentos',
    rota: () => `/financas/lancamentos?from=${INICIO_MES_SEMEADO}&to=${FIM_MES_SEMEADO}`,
    alvo: titulo('Lançamentos'),
    conteudo: texto(LANCAMENTO_LONGO),
  },
  {
    nome: 'Contas',
    padrao: 'financas/contas',
    rota: () => '/financas/contas',
    alvo: titulo('Contas'),
    conteudo: texto(CONTA_NOME),
  },
  {
    nome: 'Detalhe da conta',
    padrao: 'financas/contas/:accountId',
    rota: () => `/financas/contas/${dados.contaId}?mes=${MES_SEMEADO}`,
    alvo: titulo(CONTA_NOME),
    conteudo: texto(LANCAMENTO_LONGO),
  },
  {
    nome: 'Orçamento',
    padrao: 'financas/orcamento',
    rota: () => '/financas/orcamento',
    alvo: titulo('Orçamento'),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Total do mês' })).toBeVisible();
    },
  },
  {
    nome: 'Recorrências',
    padrao: 'financas/recorrencias',
    rota: () => '/financas/recorrencias',
    alvo: titulo('Recorrências'),
    conteudo: async (page) => {
      await expect(page.getByRole('tab', { name: 'Assinaturas' })).toBeVisible();
    },
  },
  {
    nome: 'Relatórios',
    padrao: 'financas/relatorios',
    rota: () => '/financas/relatorios',
    alvo: titulo('Relatórios'),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Gastos por categoria' })).toBeVisible();
    },
  },
  {
    nome: 'Importar extrato',
    padrao: 'financas/importar',
    rota: () => '/financas/importar',
    alvo: titulo('Finanças'),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Envio' })).toBeVisible();
    },
  },
  {
    nome: 'Projetos',
    padrao: 'projetos',
    rota: () => '/projetos',
    alvo: titulo('Projetos'),
    conteudo: texto(PROJETO_LONGO),
  },
  {
    nome: 'Projetos em lista',
    padrao: 'projetos/lista',
    rota: () => '/projetos/lista',
    alvo: titulo('Projetos'),
    conteudo: texto(PROJETO_LONGO),
  },
  {
    nome: 'Arquivo de projetos',
    padrao: 'projetos/arquivo',
    rota: () => '/projetos/arquivo',
    alvo: titulo('Projetos'),
    conteudo: async (page) => {
      await expect(page.getByText('Arquivo', { exact: true }).first()).toBeVisible();
    },
  },
  {
    nome: 'Cúpulas',
    padrao: 'projetos/cupulas',
    rota: () => '/projetos/cupulas',
    alvo: titulo('Cúpulas'),
    conteudo: texto(() => dados.cupolaNome),
  },
  {
    nome: 'Tarefas',
    padrao: 'projetos/tarefas',
    rota: () => '/projetos/tarefas',
    alvo: titulo('Tarefas'),
    conteudo: texto(TAREFA_LONGA),
  },
  {
    nome: 'Detalhe do projeto',
    padrao: 'projetos/:projectId',
    rota: () => `/projetos/${dados.projetoId}`,
    alvo: titulo(PROJETO_LONGO),
    conteudo: texto(TAREFA_LONGA),
  },
  {
    nome: 'Pessoas',
    padrao: 'pessoas',
    rota: () => '/pessoas',
    alvo: titulo('Pessoas'),
    conteudo: texto(PESSOA_LONGA),
  },
  {
    nome: 'A contatar',
    padrao: 'pessoas/a-contatar',
    rota: () => '/pessoas/a-contatar',
    alvo: titulo('Pessoas'),
    conteudo: regiao('Pessoas a contatar'),
  },
  {
    nome: 'Aniversários',
    padrao: 'pessoas/aniversarios',
    rota: () => '/pessoas/aniversarios',
    alvo: titulo('Pessoas'),
    conteudo: async (page) => {
      await expect(page.getByLabel('Mês', { exact: true })).toBeVisible();
    },
  },
  {
    nome: 'Detalhe da pessoa',
    padrao: 'pessoas/:personId',
    rota: () => `/pessoas/${dados.pessoaId}`,
    alvo: titulo(PESSOA_LONGA),
    conteudo: async (page) => {
      await expect(page.getByRole('tab', { name: 'Visão geral' })).toBeVisible();
    },
  },
  {
    nome: 'Viagens',
    padrao: 'viagens',
    rota: () => '/viagens',
    alvo: titulo('Viagens'),
    conteudo: texto(VIAGEM_LONGA),
  },
  {
    nome: 'Nova viagem',
    padrao: 'viagens/nova',
    rota: () => '/viagens/nova',
    alvo: { papel: 'dialog', nome: 'Nova viagem' },
    conteudo: async (page) => {
      await expect(page.getByLabel('Nome', { exact: true })).toBeVisible();
    },
  },
  {
    nome: 'Quero conhecer',
    padrao: 'viagens/quero-conhecer',
    rota: () => '/viagens/quero-conhecer',
    alvo: titulo('Quero conhecer'),
    conteudo: texto('Nenhum lugar desejado ainda.'),
  },
  {
    nome: 'Por onde andei',
    padrao: 'viagens/por-onde-andei',
    rota: () => '/viagens/por-onde-andei',
    alvo: titulo('Por onde andei'),
    conteudo: texto('Nenhum lugar visitado ainda.'),
  },
  {
    nome: 'Modelos de checklist',
    padrao: 'viagens/modelos',
    rota: () => '/viagens/modelos',
    alvo: titulo('Modelos de checklist'),
    conteudo: async (page) => {
      await expect(page.getByRole('button', { name: 'Novo modelo' }).first()).toBeVisible();
    },
  },
  {
    nome: 'Detalhe da viagem',
    padrao: 'viagens/:tripId',
    rota: () => `/viagens/${dados.viagemId}`,
    alvo: titulo(VIAGEM_LONGA),
    conteudo: async (page) => {
      await expect(page.getByRole('tab', { name: 'Visão geral' })).toBeVisible();
    },
  },
  {
    nome: 'Quadros dos Sonhos',
    padrao: 'sonhos/quadros',
    rota: () => '/sonhos/quadros',
    alvo: titulo('Quadros dos Sonhos'),
    conteudo: texto(QUADRO_LONGO),
  },
  {
    nome: 'Quadro dos Sonhos',
    padrao: 'sonhos/quadros/:boardId',
    rota: () => `/sonhos/quadros/${dados.quadroId}?visao=mosaico`,
    alvo: titulo(QUADRO_LONGO),
    conteudo: texto(SONHO_LONGO),
  },
  {
    nome: 'Todos os sonhos',
    padrao: 'sonhos/todos',
    rota: () => '/sonhos/todos',
    alvo: titulo('Todos os sonhos'),
    conteudo: texto(SONHO_LONGO),
  },
  {
    nome: 'Sonhos realizados',
    padrao: 'sonhos/realizados',
    rota: () => '/sonhos/realizados',
    alvo: titulo('Realizados'),
    conteudo: texto('Nenhum sonho realizado ainda'),
  },
  {
    nome: 'Detalhe do sonho',
    padrao: 'sonhos/sonho/:dreamId',
    rota: () => `/sonhos/sonho/${dados.sonhoId}`,
    alvo: titulo(SONHO_LONGO),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Caminho' })).toBeVisible();
    },
  },
  {
    nome: 'Atividades',
    padrao: 'atividades',
    rota: () => '/atividades',
    alvo: titulo('Atividades'),
    conteudo: async (page) => {
      await expect(
        page.locator('main ol').or(page.getByText('Nenhuma atividade ainda')),
      ).toBeVisible();
    },
  },
  {
    nome: 'Configurações',
    padrao: 'configuracoes',
    rota: () => '/configuracoes',
    alvo: titulo('Configurações'),
    conteudo: async (page) => {
      await expect(page.getByRole('link', { name: 'Aparência', exact: true })).toBeVisible();
    },
  },
  {
    nome: 'Configurações de aparência',
    padrao: 'configuracoes/:section',
    rota: () => '/configuracoes/aparencia',
    alvo: titulo('Configurações'),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Aparência' })).toBeVisible();
    },
  },
  {
    nome: 'Pedidos da IA',
    padrao: 'ia/pedidos',
    rota: () => '/ia/pedidos',
    alvo: titulo('Pedidos da IA', 1),
    conteudo: async (page) => {
      await expect(page.getByRole('tab', { name: /^Esperando \(\d+\)$/u })).toBeVisible();
    },
  },
  {
    nome: 'Atividade da IA',
    padrao: 'ia/atividade',
    rota: () => '/ia/atividade',
    alvo: titulo('Atividade da IA', 1),
    conteudo: async (page) => {
      await expect(page.getByRole('link', { name: 'Pedidos da IA' })).toBeVisible();
    },
  },
  {
    nome: 'Guia de estilo',
    padrao: 'styleguide',
    rota: () => '/styleguide',
    alvo: titulo('Guia de estilo'),
    conteudo: async (page) => {
      await expect(page.getByRole('heading', { name: 'Cores', exact: true })).toBeVisible();
    },
  },
  {
    nome: 'Página não encontrada',
    padrao: '*',
    rota: () => '/esta-rota-nao-existe',
    alvo: titulo('Esta página não existe'),
    conteudo: async (page) => {
      await expect(page.getByRole('link', { name: 'Voltar para o Início' })).toBeVisible();
    },
  },
];

async function esperarTitulo(page: Page, tela: Tela): Promise<void> {
  if (tela.alvo.papel === 'heading') {
    const seletor =
      tela.alvo.nivel === undefined
        ? page.getByRole('heading', { name: tela.alvo.nome })
        : page.getByRole('heading', { name: tela.alvo.nome, level: tela.alvo.nivel });
    await expect(seletor.first()).toBeVisible();
    return;
  }
  if (tela.alvo.papel === 'dialog') {
    await expect(page.getByRole('dialog', { name: tela.alvo.nome })).toBeVisible();
    return;
  }
  await expect(page.getByRole('textbox', { name: tela.alvo.nome })).toBeVisible();
}

async function esperarCarregamento(page: Page): Promise<void> {
  const main = page.locator('main#conteudo');
  await expect(main.locator('.animate-shimmer')).toHaveCount(0);
  await expect(main.locator('[aria-busy="true"]')).toHaveCount(0);
}

async function visitar(page: Page, tela: Tela, tema: Tema): Promise<string[]> {
  await page.emulateMedia({ colorScheme: tema });
  await page.goto(tela.rota(), { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', tema);
  await esperarTitulo(page, tela);
  if (tela.conteudo !== undefined) await tela.conteudo(page);
  if (tela.nome !== 'Guia de estilo') await esperarCarregamento(page);
  const problemas: string[] = [];
  try {
    await expectLayout(page, `${tela.nome}, tema ${tema}`);
  } catch (error) {
    problemas.push(error instanceof Error ? error.message : String(error));
  }
  try {
    await expectAccessible(page, `${tela.nome}, tema ${tema}`);
  } catch (error) {
    problemas.push(error instanceof Error ? error.message : String(error));
  }
  const temaMedido = await page.locator('html').getAttribute('data-theme');
  if (temaMedido !== tema) {
    problemas.push(`${tela.nome}: o tema pedido era ${tema} e o medido foi ${String(temaMedido)}`);
  }
  return problemas;
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(RELOGIO_FIXO));
});

test.describe('telas: layout e acessibilidade', () => {
  test.beforeAll(async ({ request }) => {
    const baseURL = test.info().project.use.baseURL;
    if (typeof baseURL === 'string' && baseURL !== '') {
      process.env.CUPULA_E2E_ORIGIN = baseURL;
    }
    await semear(request);
  });

  test('o relógio do servidor parte do instante fixo e anda, e o do navegador está no mesmo dia', async ({
    page,
  }) => {
    const esperado = diaLocal(RELOGIO_FIXO);
    await signIn(page);
    const primeiro = await criarTarefaDeMarco(page.request, 'Marco do relógio 1');
    await page.waitForTimeout(1_100);
    const segundo = await criarTarefaDeMarco(page.request, 'Marco do relógio 2');
    expect(segundo, 'o relógio do servidor não andou').toBeGreaterThan(primeiro);
    expect(primeiro, 'o servidor começou antes do instante fixo').toBeGreaterThanOrEqual(
      RELOGIO_FIXO,
    );
    const inicioReal = Number(process.env.CUPULA_E2E_INICIO_REAL);
    expect(Number.isFinite(inicioReal), 'o início real dos servidores não foi registrado').toBe(
      true,
    );
    expect(inicioReal, 'o início real dos servidores está no futuro').toBeLessThanOrEqual(
      Date.now(),
    );
    expect(
      primeiro - RELOGIO_FIXO,
      'o servidor andou mais do que o tempo real desde o início da suíte',
    ).toBeLessThan(Date.now() - inicioReal + FOLGA_DO_RELOGIO_MS);
    expect(diaLocal(primeiro), 'dia do servidor').toBe(esperado);
    expect(diaLocal(segundo), 'dia do servidor').toBe(esperado);
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/u }),
    ).toBeVisible();
    const noNavegador = await page.evaluate(() => Date.now());
    expect(diaLocal(noNavegador), 'dia do navegador').toBe(esperado);
  });

  test('o roteador e a lista de telas têm as mesmas rotas', () => {
    const rotas = rotasDoRoteador(
      readFileSync(path.join(WEB, 'router.tsx'), 'utf8'),
      readFileSync(path.join(WEB, 'areas.ts'), 'utf8'),
    );
    const cobertas = new Set(
      TELAS.flatMap((tela) => (tela.padrao === null ? [] : [normalizar(tela.padrao)])),
    );
    expect(rotasSemTela(rotas, cobertas), 'rotas do roteador sem tela coberta').toEqual([]);
    expect(
      [...cobertas].filter((rota) => !rotas.includes(rota)),
      'telas que não existem mais no roteador',
    ).toEqual([]);
  });

  test('o inventário acusa rota filha com nome repetido e rota vinda de constante', () => {
    const areas = "export const NOVA_PATH = '/nova-area';";
    const roteador = `export const routes = [{ path: '/', children: [
      { path: 'viagens/modelos' },
      { path: 'metas', children: [{ index: true }, { path: 'modelos' }] },
      { path: NOVA_PATH.slice(1) },
    ] }];`;
    const rotas = rotasDoRoteador(roteador, areas);
    expect(rotasSemTela(rotas, new Set(['/', 'viagens/modelos', 'metas']))).toEqual([
      'metas/modelos',
      'nova-area',
    ]);
  });

  for (const tela of TELAS) {
    test(`${tela.nome}: layout e acessibilidade no claro e no escuro`, async ({
      page,
      pageHealth,
    }) => {
      test.setTimeout(120_000);
      if (tela.autenticada !== false) await signIn(page);
      const problemas = [
        ...(await visitar(page, tela, TEMA_CLARO)),
        ...(await visitar(page, tela, TEMA_ESCURO)),
      ];
      expect(pageHealth.foreignRequests, 'requisições para fora do app').toEqual([]);
      if (problemas.length > 0) throw new Error(problemas.join('\n\n'));
    });
  }
});

interface BlocoDoBuild {
  readonly file: string;
  readonly name?: string;
}

function arquivoDoBloco(nome: string): string {
  const manifesto = JSON.parse(
    readFileSync(path.join(WEB, '..', 'dist', '.vite', 'manifest.json'), 'utf8'),
  ) as Record<string, BlocoDoBuild>;
  const blocos = Object.values(manifesto).filter((bloco) => bloco.name === nome);
  expect(blocos, `bloco ${nome} no manifesto`).toHaveLength(1);
  return `/${blocos[0]?.file ?? ''}`;
}

test.describe('carregamento sob demanda', () => {
  test('a Início não baixa editor, mapa nem quadro, e Anotações baixa o editor', async ({
    page,
  }) => {
    const editor = arquivoDoBloco('src');
    const pesados = [editor, arquivoDoBloco('globe-maplibre'), arquivoDoBloco('board-canvas')];
    const baixados = new Set<string>();
    page.on('request', (request) => {
      baixados.add(new URL(request.url()).pathname);
    });
    await signIn(page);
    await page.goto('/', { waitUntil: 'networkidle' });
    await esperarCarregamento(page);
    expect(baixados.size).toBeGreaterThan(0);
    expect(pesados.filter((arquivo) => baixados.has(arquivo))).toEqual([]);

    await page.goto('/anotacoes');
    await expect.poll(() => baixados.has(editor)).toBe(true);
  });
});

test.describe('verificadores', () => {
  test('o verificador de layout acusa um elemento que vaza do contêiner', async ({ page }) => {
    await page.setContent(
      '<div id="cartao" style="width:200px;border:1px solid #000"><div id="conteudo-largo" style="width:400px">texto largo</div></div>',
    );
    const problemas = await layoutProblems(page);
    expect(problemas.length).toBeGreaterThan(0);
    const vazamento = problemas.find((item) => item.seletor.includes('conteudo-largo'));
    expect(vazamento, JSON.stringify(problemas)).toBeDefined();
    expect(vazamento?.pixels).toBeGreaterThan(1);
    expect(vazamento?.motivo).toContain('borda direita');
    await expect(expectLayout(page, 'página de teste')).rejects.toThrow(/borda direita/u);
  });

  test('o verificador de layout aceita um contêiner que rola de propósito', async ({ page }) => {
    await page.setContent(
      '<div id="cartao" style="width:200px;overflow-x:auto"><div id="conteudo-largo" style="width:400px">texto largo</div></div>',
    );
    expect(await layoutProblems(page)).toEqual([]);
    await expectLayout(page, 'página de teste');
  });

  test('o verificador aceita uma faixa rolável com sangria dentro da janela', async ({ page }) => {
    await page.setContent(
      '<div id="bloco" style="width:200px;margin-inline-start:20px;padding:12px;box-sizing:border-box"><ul id="faixa" style="display:flex;gap:8px;margin-inline:-24px;padding-inline:24px;width:calc(100% + 48px);box-sizing:border-box;overflow-x:auto;list-style:none"><li style="flex:0 0 auto">um</li><li style="flex:0 0 auto">dois</li><li style="flex:0 0 auto">três</li></ul></div>',
    );
    expect(await layoutProblems(page)).toEqual([]);
    await expectLayout(page, 'página de teste');
  });

  test('o verificador acusa uma faixa rolável que sai da janela', async ({ page }) => {
    await page.setContent(
      '<div style="width:200px;padding:12px"><ul id="faixa" style="display:flex;gap:8px;margin-inline:-24px;padding-inline:24px;width:4000px;overflow-x:auto;list-style:none"><li style="flex:0 0 auto">um</li><li style="flex:0 0 auto">dois</li></ul></div>',
    );
    const problemas = await layoutProblems(page);
    const vazamento = problemas.find((item) => item.seletor.includes('faixa'));
    expect(vazamento, JSON.stringify(problemas)).toBeDefined();
    expect(vazamento?.motivo).toContain('janela');
    expect(vazamento?.pixels).toBeGreaterThan(1);
    await expect(expectLayout(page, 'página de teste')).rejects.toThrow(/janela/u);
  });

  test('o verificador acusa um bloco comum com a mesma sangria', async ({ page }) => {
    await page.setContent(
      '<div id="bloco" style="width:200px;margin-inline-start:20px;padding:12px;box-sizing:border-box"><div id="faixa" style="margin-inline:-24px;width:calc(100% + 48px);box-sizing:border-box">um dois três</div></div>',
    );
    const problemas = await layoutProblems(page);
    const vazamento = problemas.find((item) => item.seletor.includes('faixa'));
    expect(vazamento, JSON.stringify(problemas)).toBeDefined();
    expect(vazamento?.motivo).toContain('borda');
    expect(vazamento?.pixels).toBeGreaterThan(1);
    await expect(expectLayout(page, 'página de teste')).rejects.toThrow(/borda/u);
  });

  test('o verificador acusa vazamento dentro de um cartão comum dentro de um contêiner rolável', async ({
    page,
  }) => {
    await page.setContent(
      '<div id="rolavel" style="width:220px;overflow-x:auto"><div id="cartao" style="width:200px"><div id="vaza" style="width:400px">texto largo</div></div></div>',
    );
    const problemas = await layoutProblems(page);
    const vazamento = problemas.find((item) => item.seletor.includes('vaza'));
    expect(vazamento, JSON.stringify(problemas)).toBeDefined();
    expect(vazamento?.pixels).toBeGreaterThan(1);
    expect(vazamento?.motivo).toContain('borda direita');
    await expect(expectLayout(page, 'página de teste')).rejects.toThrow(/vaza/u);
  });

  test('o verificador aceita texto truncado de propósito', async ({ page }) => {
    await page.setContent(
      '<div id="caixa" style="width:120px"><span id="curto" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">uma frase longa que vai ser cortada</span></div>',
    );
    expect(await layoutProblems(page)).toEqual([]);
    await expectLayout(page, 'página de teste');
  });

  test('o verificador acusa texto longo sem espaço em bloco de largura fixa', async ({ page }) => {
    await page.setContent(
      `<div id="bloco" style="width:100px"><span id="palavra">${'a'.repeat(80)}</span></div>`,
    );
    const problemas = await layoutProblems(page);
    const vazamento = problemas.find(
      (item) =>
        (item.motivo.startsWith('texto passa') || item.motivo.startsWith('passa da borda')) &&
        item.seletor.includes('palavra'),
    );
    expect(vazamento, JSON.stringify(problemas)).toBeDefined();
    expect(vazamento?.pixels).toBeGreaterThan(1);
    await expect(expectLayout(page, 'página de teste')).rejects.toThrow(/borda direita/u);
  });

  test('o verificador acusa vazamento dentro de um elemento fixo', async ({ page }) => {
    await page.setContent(
      '<div id="fixo" style="position:fixed;top:0;left:0;width:200px"><div id="dentro" style="width:150px"><div id="largo" style="width:190px">texto</div></div></div>',
    );
    const problemas = await layoutProblems(page);
    expect(
      problemas.some((item) => item.seletor.includes('largo')),
      JSON.stringify(problemas),
    ).toBe(true);
  });

  test('o verificador de acessibilidade acusa um botão sem nome', async ({ page }) => {
    await page.setContent('<main><button type="button"></button></main>');
    await expect(expectAccessible(page, 'página de teste')).rejects.toThrow(
      /button-name|nome acessível|Botões/iu,
    );
  });
});
