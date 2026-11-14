// Medições de desempenho de Anotações — contrato da fase 1, seção 9.6 F3 e risco R5.
// Uso: node scripts/bench-notes.ts
//
// Cofre real em pasta temporária (`os.tmpdir()`), aplicação montada com `createApp` e chamada
// por `app.request` (sem abrir porta), senha de teste e KDF mínimo — o KDF só afeta login, não
// o salvamento medido. Nada aqui toca a pasta `data/` do repositório.
import { randomUUID } from 'node:crypto';
import { arch, cpus, platform, release, totalmem } from 'node:os';
import { DEFAULT_PAGE_SIZE, editorDocSchema, NOTE_LIMITS } from '@cupula/contracts';
import { API, call, cleanup, readJson, signedIn } from '../apps/server/src/test-helpers.ts';
import type { App } from '../apps/server/src/env.ts';

type JsonObject = Record<string, unknown>;
type MutableText = { type: 'text'; text: string };

/** Gravações cronometradas em cada cenário de salvamento. */
const REALISTIC_WRITES = 300;
const NEAR_LIMIT_WRITES = 100;
const TINY_WRITES = 100;
/** Gravações de aquecimento (não entram nos percentis). */
const WARMUP_WRITES = 15;
/** Repetições das leituras de grafo e de árvore. */
const GRAPH_READS = 30;
const TREE_FIRST_PAGE_READS = 20;
/** Grafo: 500 páginas com 4 menções cada = 2 000 arestas. */
const GRAPH_PAGES = 500;
const GRAPH_LINKS_PER_PAGE = 4;
/** Árvore: 1 000 filhas sob uma raiz. */
const TREE_CHILDREN = 1_000;
const TREE_PAGE_SIZE = 100;

/* ------------------------------------------------------------------------------------------------
 * Saída (sem `console`: o lint proíbe log em script de produção)
 * ---------------------------------------------------------------------------------------------- */

function say(line = ''): void {
  process.stdout.write(`${line}\n`);
}

function fixed(value: number): string {
  return value.toFixed(2).replace('.', ',');
}

function integer(value: number): string {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
}

interface TimingStats {
  readonly n: number;
  readonly min: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly mean: number;
}

/** Percentil por posto mais próximo: `ceil(p/100 * n) - 1`. */
function percentiles(samples: readonly number[]): TimingStats {
  const sorted = [...samples].sort((left, right) => left - right);
  const n = sorted.length;
  if (n === 0) {
    throw new Error('Nenhuma amostra cronometrada.');
  }
  const at = (p: number): number => {
    const index = Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1));
    return sorted[index] ?? 0;
  };
  let total = 0;
  for (const value of sorted) {
    total += value;
  }
  return {
    n,
    min: at(0),
    p50: at(50),
    p95: at(95),
    p99: at(99),
    max: at(100),
    mean: total / n,
  };
}

function printStats(label: string, stats: TimingStats): void {
  say(
    `${label.padEnd(46)} n=${String(stats.n).padStart(3)}  ` +
      `p50 ${fixed(stats.p50).padStart(7)} ms  ` +
      `p95 ${fixed(stats.p95).padStart(7)} ms  ` +
      `p99 ${fixed(stats.p99).padStart(7)} ms  ` +
      `média ${fixed(stats.mean).padStart(7)} ms  ` +
      `máx ${fixed(stats.max).padStart(7)} ms`,
  );
}

/* ------------------------------------------------------------------------------------------------
 * Documentos do editor (vocabulário fechado do contrato, seção 6.1)
 * ---------------------------------------------------------------------------------------------- */

function paragraph(text: string): JsonObject {
  return {
    type: 'paragraph',
    attrs: { blockId: randomUUID() },
    content: text.length === 0 ? [] : [{ type: 'text', text }],
  };
}

function heading(level: 1 | 2 | 3, text: string): JsonObject {
  return {
    type: 'heading',
    attrs: { blockId: randomUUID(), level },
    content: [{ type: 'text', text }],
  };
}

function bulletList(items: readonly string[]): JsonObject {
  return {
    type: 'bulletList',
    attrs: { blockId: randomUUID() },
    content: items.map((item) => ({
      type: 'listItem',
      content: [paragraph(item)],
    })),
  };
}

function orderedList(items: readonly string[]): JsonObject {
  return {
    type: 'orderedList',
    attrs: { blockId: randomUUID() },
    content: items.map((item) => ({
      type: 'listItem',
      content: [paragraph(item)],
    })),
  };
}

function blockquote(text: string): JsonObject {
  return {
    type: 'blockquote',
    attrs: { blockId: randomUUID() },
    content: [paragraph(text)],
  };
}

function tableBlock(rows: readonly (readonly string[])[]): JsonObject {
  return {
    type: 'table',
    attrs: { blockId: randomUUID() },
    content: rows.map((cells, rowIndex) => ({
      type: 'tableRow',
      content: cells.map((cell) => ({
        type: rowIndex === 0 ? 'tableHeader' : 'tableCell',
        content: [paragraph(cell)],
      })),
    })),
  };
}

function docOf(content: readonly JsonObject[]): JsonObject {
  return { type: 'doc', attrs: { version: 1 }, content: [...content] };
}

function wordsOf(text: string): number {
  const trimmed = text.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/u).length;
}

/** Frases em pt-BR, com ~20 palavras cada, para o documento realista. */
const SENTENCES: readonly string[] = [
  'A revisão do planejamento semanal começa pelas tarefas que ficaram abertas e pelos compromissos confirmados na agenda.',
  'Cada nota guarda o contexto suficiente para a próxima conversa não precisar começar do zero outra vez.',
  'As listas curtas ajudam a decidir o que entra na semana e o que espera até o mês seguinte.',
  'O histórico de versões existe para que experimentar uma ideia nova não custe o texto anterior.',
  'A busca encontra a nota pelo título e pelo corpo, e a árvore mostra onde ela mora na estrutura.',
  'Anotar durante a reunião vale mais do que lembrar depois, desde que o registro seja rápido de fazer.',
];

interface BuiltDoc {
  readonly doc: JsonObject;
  readonly words: number;
  readonly textCharacters: number;
  readonly bytes: number;
  /** Nó de texto mutável que garante hash novo a cada gravação. */
  readonly counter: MutableText;
}

/** Documento realista: ~2 000 palavras, títulos, listas, citação e tabela pequena. */
function buildRealisticDoc(withTable: boolean): BuiltDoc {
  const counter: MutableText = { type: 'text', text: 'revisão 000000' };
  const content: JsonObject[] = [];
  let words = 0;
  let characters = 0;
  const add = (block: JsonObject): void => {
    content.push(block);
  };
  const countText = (text: string): void => {
    words += wordsOf(text);
    characters += text.length;
  };

  const intro = 'Planejamento do trimestre';
  add(heading(1, intro));
  countText(intro);

  const sectionTitles = ['Prioridades', 'Rotina', 'Projetos', 'Revisão'];
  for (let section = 0; section < sectionTitles.length; section += 1) {
    const title = sectionTitles[section] ?? 'Seção';
    add(heading(2, title));
    countText(title);

    for (let entry = 0; entry < 6; entry += 1) {
      const parts: string[] = [];
      for (let offset = 0; offset < 4; offset += 1) {
        parts.push(
          SENTENCES[(section * 5 + entry + offset) % SENTENCES.length] ?? SENTENCES[0] ?? '',
        );
      }
      const text = `Nota ${section + 1}.${entry + 1}: ${parts.join(' ')}`;
      add(paragraph(text));
      countText(text);
    }

    const bullets = [
      'Fechar as pendências da semana antes de abrir frentes novas',
      'Reservar um bloco de manhã para o trabalho que pede concentração',
      'Deixar o resto do dia para conversas, revisão e imprevistos',
      'Anotar o que ficou de fora para não perder o fio na sexta',
    ];
    add(bulletList(bullets));
    for (const bullet of bullets) {
      countText(bullet);
    }
  }

  const steps = ['Capturar a ideia', 'Organizar na árvore', 'Revisar no fim do dia'];
  add(orderedList(steps));
  for (const step of steps) {
    countText(step);
  }

  const quote = 'O que não está escrito compete com o que está: anotar é reduzir o ruído.';
  add(blockquote(quote));
  countText(quote);

  const table: readonly (readonly string[])[] = [
    ['Etapa', 'Quando', 'Responsável', 'Estado'],
    ['Captura', 'Durante o dia', 'Eu', 'Feito'],
    ['Organização', 'Sexta de manhã', 'Eu', 'Em curso'],
    ['Revisão', 'Domingo à noite', 'Eu', 'Pendente'],
  ];
  if (withTable) {
    add(tableBlock(table));
    for (const row of table) {
      for (const cell of row) {
        countText(cell);
      }
    }
  }

  add({
    type: 'paragraph',
    attrs: { blockId: randomUUID() },
    content: [{ type: 'text', text: 'Marcador: ' }, counter],
  });
  words += wordsOf('Marcador:');
  characters += 'Marcador: '.length + counter.text.length;

  const doc = docOf(content);
  return {
    doc,
    words,
    textCharacters: characters,
    bytes: Buffer.byteLength(JSON.stringify(doc)),
    counter,
  };
}

/** Corpo minúsculo: um parágrafo curto, para separar o custo do conteúdo do custo fixo. */
function buildTinyDoc(): BuiltDoc {
  const counter: MutableText = { type: 'text', text: 'texto 000000' };
  const text = counter.text;
  const doc = docOf([
    {
      type: 'paragraph',
      attrs: { blockId: randomUUID() },
      content: [counter],
    },
  ]);
  return {
    doc,
    words: wordsOf(text),
    textCharacters: text.length,
    bytes: Buffer.byteLength(JSON.stringify(doc)),
    counter,
  };
}

/**
 * Documento perto do teto de 512 KiB (seção 2.1): caracteres acentuados (`ã`, 2 bytes em UTF-8)
 * gastam bytes sem estourar o teto de 300 000 caracteres de texto somado.
 */
function buildNearLimitDoc(): BuiltDoc {
  const filler = 'ã'.repeat(4_000);
  const counter: MutableText = { type: 'text', text: `${'ã'.repeat(3_994)}000000` };
  const content: JsonObject[] = [
    { type: 'paragraph', attrs: { blockId: randomUUID() }, content: [counter] },
  ];
  const budget = NOTE_LIMITS.contentBytes - 4_096;
  let characters = counter.text.length;

  let added = 0;
  while (added < 200) {
    added += 1;
    content.push(paragraph(filler));
    characters += filler.length;
    const bytes = Buffer.byteLength(JSON.stringify(docOf(content)));
    if (bytes > budget) {
      content.pop();
      characters -= filler.length;
      break;
    }
  }

  // Último parágrafo do tamanho que sobra até o orçamento, mantendo a folga dos metadados.
  const partial = Math.floor(
    (budget - Buffer.byteLength(JSON.stringify(docOf(content))) - 300) / 2,
  );
  if (partial > 100) {
    content.push(paragraph('ã'.repeat(partial)));
    characters += partial;
  }

  const doc = docOf(content);
  return {
    doc,
    // Preenchimento sem palavras reais: só bytes e caracteres importam neste cenário.
    words: 0,
    textCharacters: characters,
    bytes: Buffer.byteLength(JSON.stringify(doc)),
    counter,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Chamadas HTTP
 * ---------------------------------------------------------------------------------------------- */

function assertStatus(response: Response, expected: number): void {
  if (response.status !== expected) {
    throw new Error(`Esperava status ${expected}, veio ${response.status}.`);
  }
}

function numberField(record: JsonObject, key: string): number {
  const value = record[key];
  if (typeof value !== 'number') {
    throw new Error(`A resposta não trouxe "${key}" numérico.`);
  }
  return value;
}

function textField(record: JsonObject, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') {
    throw new Error(`A resposta não trouxe "${key}" textual.`);
  }
  return value;
}

function idOf(page: JsonObject): string {
  return textField(page, 'id');
}

async function createPage(app: App, cookie: string, body: JsonObject): Promise<JsonObject> {
  const response = await call(app, `${API}/pages`, { cookie, json: body });
  assertStatus(response, 201);
  return readJson(response);
}

/** `PATCH /pages/:id/content` cronometrado da chamada ao corpo lido; devolve a revisão nova. */
async function saveContent(
  app: App,
  cookie: string,
  pageId: string,
  baseRevision: number,
  doc: JsonObject,
  samples: number[],
): Promise<number> {
  const started = performance.now();
  const response = await call(app, `${API}/pages/${pageId}/content`, {
    method: 'PATCH',
    cookie,
    json: { baseRevision, doc },
  });
  const body = await readJson(response);
  const elapsed = performance.now() - started;
  if (response.status !== 200) {
    throw new Error(`PATCH /pages/:id/content respondeu ${response.status}.`);
  }
  samples.push(elapsed);
  return numberField(body, 'revision');
}

/** Grava o mesmo documento com o marcador trocado, `count` vezes, com revisão em dia. */
async function writeRepeatedly(
  app: App,
  cookie: string,
  pageId: string,
  built: BuiltDoc,
  startRevision: number,
  count: number,
  samples: number[],
): Promise<number> {
  let revision = startRevision;
  for (let index = 1; index <= count; index += 1) {
    built.counter.text = built.counter.text.replace(/\d{6}$/u, String(index).padStart(6, '0'));
    revision = await saveContent(app, cookie, pageId, revision, built.doc, samples);
  }
  return revision;
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 1–3: gravação de conteúdo
 * ---------------------------------------------------------------------------------------------- */

interface SaveScenario {
  readonly label: string;
  readonly built: BuiltDoc;
  readonly writes: number;
  readonly stats: TimingStats;
}

interface SavesResult {
  readonly realistic: SaveScenario;
  readonly nearLimit: SaveScenario;
  readonly tiny: SaveScenario;
  /** Mesmo texto do realista, sem a tabela: validação barata, para isolar o FTS. */
  readonly realisticNoTable: SaveScenario;
}

async function measureSaves(): Promise<SavesResult> {
  const { app, cookie } = await signedIn();

  const realisticBuilt = buildRealisticDoc(true);
  const realisticPage = await createPage(app, cookie, { title: 'Benchmark — documento realista' });
  const realisticId = idOf(realisticPage);
  await writeRepeatedly(
    app,
    cookie,
    realisticId,
    realisticBuilt,
    numberField(realisticPage, 'revision'),
    WARMUP_WRITES,
    [],
  );
  const realisticSamples: number[] = [];
  const realisticRevision = await writeRepeatedly(
    app,
    cookie,
    realisticId,
    realisticBuilt,
    numberField(realisticPage, 'revision') + WARMUP_WRITES,
    REALISTIC_WRITES,
    realisticSamples,
  );
  if (
    realisticRevision !==
    numberField(realisticPage, 'revision') + WARMUP_WRITES + REALISTIC_WRITES
  ) {
    throw new Error('A revisão do cenário realista não subiu uma vez por gravação.');
  }

  const nearLimitBuilt = buildNearLimitDoc();
  if (nearLimitBuilt.bytes > NOTE_LIMITS.contentBytes) {
    throw new Error('O documento perto do teto passou de 512 KiB antes da gravação.');
  }
  const nearLimitPage = await createPage(app, cookie, { title: 'Benchmark — perto do teto' });
  const nearLimitId = idOf(nearLimitPage);
  await writeRepeatedly(
    app,
    cookie,
    nearLimitId,
    nearLimitBuilt,
    numberField(nearLimitPage, 'revision'),
    WARMUP_WRITES,
    [],
  );
  const nearLimitSamples: number[] = [];
  await writeRepeatedly(
    app,
    cookie,
    nearLimitId,
    nearLimitBuilt,
    numberField(nearLimitPage, 'revision') + WARMUP_WRITES,
    NEAR_LIMIT_WRITES,
    nearLimitSamples,
  );

  const tinyBuilt = buildTinyDoc();
  const tinyPage = await createPage(app, cookie, { title: 'Benchmark — corpo mínimo' });
  const tinyId = idOf(tinyPage);
  await writeRepeatedly(
    app,
    cookie,
    tinyId,
    tinyBuilt,
    numberField(tinyPage, 'revision'),
    WARMUP_WRITES,
    [],
  );
  const tinySamples: number[] = [];
  await writeRepeatedly(
    app,
    cookie,
    tinyId,
    tinyBuilt,
    numberField(tinyPage, 'revision') + WARMUP_WRITES,
    TINY_WRITES,
    tinySamples,
  );

  const noTableBuilt = buildRealisticDoc(false);
  const noTablePage = await createPage(app, cookie, { title: 'Benchmark — realista sem tabela' });
  const noTableId = idOf(noTablePage);
  await writeRepeatedly(
    app,
    cookie,
    noTableId,
    noTableBuilt,
    numberField(noTablePage, 'revision'),
    WARMUP_WRITES,
    [],
  );
  const noTableSamples: number[] = [];
  await writeRepeatedly(
    app,
    cookie,
    noTableId,
    noTableBuilt,
    numberField(noTablePage, 'revision') + WARMUP_WRITES,
    TINY_WRITES,
    noTableSamples,
  );

  return {
    realistic: {
      label: 'documento realista (~2 000 palavras, com tabela)',
      built: realisticBuilt,
      writes: REALISTIC_WRITES,
      stats: percentiles(realisticSamples),
    },
    nearLimit: {
      label: 'documento perto do teto (512 KiB)',
      built: nearLimitBuilt,
      writes: NEAR_LIMIT_WRITES,
      stats: percentiles(nearLimitSamples),
    },
    tiny: {
      label: 'corpo mínimo (sem texto relevante)',
      built: tinyBuilt,
      writes: TINY_WRITES,
      stats: percentiles(tinySamples),
    },
    realisticNoTable: {
      label: 'documento realista sem tabela (isolando validação)',
      built: noTableBuilt,
      writes: TINY_WRITES,
      stats: percentiles(noTableSamples),
    },
  };
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 4: grafo com 500 nós e ~2 000 arestas
 * ---------------------------------------------------------------------------------------------- */

function linkDoc(targets: readonly string[]): JsonObject {
  const inline: JsonObject[] = [];
  targets.forEach((target, index) => {
    if (index > 0) {
      inline.push({ type: 'text', text: ' e ' });
    }
    inline.push({ type: 'wikilink', attrs: { target } });
  });
  return docOf([{ type: 'paragraph', attrs: { blockId: randomUUID() }, content: inline }]);
}

interface GraphResult {
  readonly pages: number;
  readonly links: number;
  readonly nodes: number;
  readonly edges: number;
  readonly truncated: boolean;
  readonly stats: TimingStats;
}

async function measureGraph(): Promise<GraphResult> {
  const { app, cookie } = await signedIn();
  const ids: string[] = [];
  const titles: string[] = [];

  for (let index = 0; index < GRAPH_PAGES; index += 1) {
    const title = `Nota ${String(index + 1).padStart(4, '0')}`;
    const page = await createPage(app, cookie, { title });
    ids.push(idOf(page));
    titles.push(title);
  }

  let links = 0;
  for (let index = 0; index < GRAPH_PAGES; index += 1) {
    const sourceId = ids[index];
    if (sourceId === undefined) {
      continue;
    }
    const targets: string[] = [];
    for (let step = 1; targets.length < GRAPH_LINKS_PER_PAGE && step < GRAPH_PAGES * 2; step += 1) {
      const candidateId = ids[(index + step * 37) % ids.length];
      const candidateTitle = titles[(index + step * 37) % titles.length];
      if (
        candidateId !== undefined &&
        candidateTitle !== undefined &&
        candidateId !== sourceId &&
        !targets.includes(candidateTitle)
      ) {
        targets.push(candidateTitle);
      }
    }
    links += targets.length;
    await saveContent(app, cookie, sourceId, 1, linkDoc(targets), []);
  }

  const samples: number[] = [];
  let nodes = 0;
  let edges = 0;
  let truncated = false;
  for (let index = 0; index < GRAPH_READS; index += 1) {
    const started = performance.now();
    const response = await call(app, `${API}/pages/graph`, { cookie });
    const body = await readJson(response);
    const elapsed = performance.now() - started;
    assertStatus(response, 200);
    samples.push(elapsed);
    const nodeList = body['nodes'];
    const edgeList = body['edges'];
    nodes = Array.isArray(nodeList) ? nodeList.length : 0;
    edges = Array.isArray(edgeList) ? edgeList.length : 0;
    truncated = body['truncated'] === true;
  }

  return { pages: GRAPH_PAGES, links, nodes, edges, truncated, stats: percentiles(samples) };
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 5: árvore com 1 000 filhas, paginada
 * ---------------------------------------------------------------------------------------------- */

interface PageListBody {
  readonly items: readonly JsonObject[];
  readonly nextCursor: string | null;
}

function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPageList(body: JsonObject): PageListBody {
  const items = body['items'];
  if (!Array.isArray(items)) {
    throw new Error('A lista de páginas não trouxe "items".');
  }
  const records: JsonObject[] = [];
  for (const item of items) {
    const value: unknown = item;
    if (!isRecord(value)) {
      throw new Error('Item de página não é objeto.');
    }
    records.push(value);
  }
  const next = body['nextCursor'];
  return { items: records, nextCursor: typeof next === 'string' ? next : null };
}

interface TreeWalk {
  readonly requests: number;
  readonly items: number;
  readonly totalMs: number;
  readonly stats: TimingStats;
}

interface TreeResult {
  readonly children: number;
  readonly firstPage: TimingStats;
  readonly walk: TreeWalk;
}

async function measureTree(): Promise<TreeResult> {
  const { app, cookie } = await signedIn();
  const root = await createPage(app, cookie, { title: 'Projeto' });
  const rootId = idOf(root);

  for (let index = 0; index < TREE_CHILDREN; index += 1) {
    await createPage(app, cookie, {
      title: `Tarefa ${String(index + 1).padStart(4, '0')}`,
      parentId: rootId,
    });
  }

  const firstPageSamples: number[] = [];
  for (let index = 0; index < TREE_FIRST_PAGE_READS; index += 1) {
    const started = performance.now();
    const response = await call(app, `${API}/pages?parentId=${rootId}`, { cookie });
    const body = await readJson(response);
    const elapsed = performance.now() - started;
    assertStatus(response, 200);
    firstPageSamples.push(elapsed);
    if (readPageList(body).items.length === 0) {
      throw new Error('A árvore voltou vazia.');
    }
  }

  const walkSamples: number[] = [];
  const walkStarted = performance.now();
  let cursor: string | null = null;
  let requests = 0;
  let items = 0;
  do {
    const query =
      cursor === null
        ? `parentId=${rootId}&limit=${TREE_PAGE_SIZE}`
        : `parentId=${rootId}&limit=${TREE_PAGE_SIZE}&cursor=${encodeURIComponent(cursor)}`;
    const started = performance.now();
    const response = await call(app, `${API}/pages?${query}`, { cookie });
    const body = await readJson(response);
    const elapsed = performance.now() - started;
    assertStatus(response, 200);
    walkSamples.push(elapsed);
    const page = readPageList(body);
    requests += 1;
    items += page.items.length;
    cursor = page.nextCursor;
  } while (cursor !== null);
  const totalMs = performance.now() - walkStarted;

  return {
    children: TREE_CHILDREN,
    firstPage: percentiles(firstPageSamples),
    walk: { requests, items, totalMs, stats: percentiles(walkSamples) },
  };
}

/* ------------------------------------------------------------------------------------------------
 * Máquina e execução
 * ---------------------------------------------------------------------------------------------- */

function describeMachine(): readonly string[] {
  const cpu = cpus()[0];
  const model = cpu?.model ?? 'CPU não identificada';
  const cores = cpus().length;
  const memory = totalmem() / 1024 ** 3;
  return [
    `CPU: ${model} (${String(cores)} threads)`,
    `RAM: ${fixed(memory)} GiB`,
    `Sistema: ${platform()} ${release()} (${arch()})`,
    `Node: ${process.version} (V8 ${process.versions.v8}, SQLite do node:sqlite)`,
  ];
}

function printHeader(): void {
  say('CÚPULA — medições de desempenho de Anotações (fase 1, seção 9.6 F3 / risco R5)');
  say('Cofre temporário, createApp + app.request, sem porta, senha de teste, KDF mínimo.');
  for (const line of describeMachine()) {
    say(line);
  }
  say();
}

function printSaves(result: SavesResult): void {
  say('1–2) PATCH /api/v1/pages/:id/content (revisão otimista em dia, gravações seguidas)');
  const scenarios: readonly SaveScenario[] = [result.realistic, result.nearLimit];
  for (const scenario of scenarios) {
    const words = scenario.built.words > 0 ? `${integer(scenario.built.words)} palavras, ` : '';
    say(
      `   ${scenario.label}: ${integer(scenario.built.bytes)} bytes JSON, ` +
        words +
        `${integer(scenario.built.textCharacters)} caracteres de texto, ` +
        `${integer(scenario.writes)} gravações cronometradas (+${String(WARMUP_WRITES)} de aquecimento)`,
    );
    printStats('   ', scenario.stats);
  }
  say();

  say('3) Custo do índice FTS por gravação (estimativa pela diferença entre corpos)');
  const bodies: readonly SaveScenario[] = [result.tiny, result.realisticNoTable];
  for (const scenario of bodies) {
    const words = scenario.built.words > 0 ? `${integer(scenario.built.words)} palavras, ` : '';
    say(
      `   ${scenario.label}: ${integer(scenario.built.bytes)} bytes JSON, ` +
        words +
        `${integer(scenario.built.textCharacters)} caracteres de texto, ` +
        `${integer(scenario.writes)} gravações cronometradas (+${String(WARMUP_WRITES)} de aquecimento)`,
    );
    printStats('   ', scenario.stats);
  }
  const ftsUpperBound = result.realisticNoTable.stats.p50 - result.tiny.stats.p50;
  say(
    `   diferença realista sem tabela − corpo mínimo (p50): ${fixed(ftsUpperBound)} ms ` +
      '= limite superior de docToPlainText + upsert no FTS + JSON maior',
  );
  const nearOverhead = result.nearLimit.stats.p50 - result.tiny.stats.p50;
  say(`   diferença perto do teto − corpo mínimo (p50): ${fixed(nearOverhead)} ms`);
  const tableEffect = result.realistic.stats.p50 - result.realisticNoTable.stats.p50;
  say(
    `   efeito da tabela 4x4 no mesmo texto (realista − realista sem tabela, p50): ${fixed(tableEffect)} ms`,
  );
  say();
}

/* ------------------------------------------------------------------------------------------------
 * Diagnóstico: custo da validação Zod do documento (3–4 validações por gravação)
 * ---------------------------------------------------------------------------------------------- */

interface ValidationProbe {
  readonly label: string;
  readonly runs: number;
  readonly stats: TimingStats;
}

function buildTableDoc(size: number): JsonObject {
  const rows: string[][] = [];
  for (let row = 0; row < size; row += 1) {
    const cells: string[] = [];
    for (let column = 0; column < size; column += 1) {
      cells.push('célula');
    }
    rows.push(cells);
  }
  return docOf([tableBlock(rows)]);
}

function measureParse(label: string, doc: JsonObject, runs = 30): ValidationProbe {
  const check = (): void => {
    const parsed = editorDocSchema.safeParse(doc);
    if (!parsed.success) {
      throw new Error(`Documento de diagnóstico inválido: ${label}.`);
    }
  };
  for (let index = 0; index < 5; index += 1) {
    check();
  }
  const samples: number[] = [];
  for (let index = 0; index < runs; index += 1) {
    const started = performance.now();
    check();
    samples.push(performance.now() - started);
  }
  return { label, runs, stats: percentiles(samples) };
}

function printValidationDiagnostic(result: SavesResult): void {
  say('3b) Diagnóstico do gargalo: editorDocSchema.safeParse do documento (puro, sem HTTP)');
  const probes: readonly ValidationProbe[] = [
    measureParse('realista com tabela 4x4', result.realistic.built.doc),
    measureParse('realista sem tabela', result.realisticNoTable.built.doc),
    measureParse('tabela 8x8 isolada (64 células)', buildTableDoc(8)),
  ];
  for (const probe of probes) {
    printStats(`   ${probe.label} (${String(probe.runs)} execuções)`, probe.stats);
  }
  say(
    `   em cada gravação o mesmo documento é validado mais de uma vez: entrada, documento ` +
      'gravado, versão automática e última versão',
  );
  say();
}

function printGraph(result: GraphResult): void {
  say('4) GET /api/v1/pages/graph');
  say(
    `   ${integer(result.pages)} páginas, ${integer(result.links)} menções gravadas; ` +
      `resposta com ${integer(result.nodes)} nós, ${integer(result.edges)} arestas, ` +
      `truncated=${String(result.truncated)}`,
  );
  printStats('   ', result.stats);
  say();
}

function printTree(result: TreeResult): void {
  say('5) GET /api/v1/pages?parentId= (árvore com 1 000 filhas)');
  printStats(`   primeira página (padrão, ${String(DEFAULT_PAGE_SIZE)} itens)`, result.firstPage);
  printStats(`   páginas da caminhada (limit=${String(TREE_PAGE_SIZE)})`, result.walk.stats);
  say(
    `   caminhada completa: ${String(result.walk.requests)} requisições, ` +
      `${integer(result.walk.items)} itens, ${fixed(result.walk.totalMs)} ms no total`,
  );
  say();
}

async function run(): Promise<void> {
  printHeader();
  const saves = await measureSaves();
  printSaves(saves);
  printValidationDiagnostic(saves);
  const graph = await measureGraph();
  printGraph(graph);
  const tree = await measureTree();
  printTree(tree);

  const p95 = saves.realistic.stats.p95;
  say(
    p95 < 50
      ? `Conclusão: p95 do salvamento realista = ${fixed(p95)} ms < 50 ms. R5 NÃO dispara.`
      : `Conclusão: p95 do salvamento realista = ${fixed(p95)} ms >= 50 ms. R5 DISPARA.`,
  );
}

try {
  await run();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Falha na medição: ${message}\n`);
  process.exitCode = 1;
} finally {
  cleanup();
}
