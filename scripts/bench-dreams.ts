import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { and, eq, isNull, sql } from 'drizzle-orm';
import {
  addDays,
  Core,
  createCupula,
  createRegistry,
  DEFAULT_TIME_ZONE,
  formatDay,
  userCtx,
} from '@cupula/domain';
import type { Ctx, Logger, Vault } from '@cupula/domain';
import {
  dreamBoardItems as dreamBoardItemsTable,
  dreamBoards as dreamBoardsTable,
  dreams as dreamsTable,
} from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { rawHandle } from '../packages/domain/src/test-helpers.ts';
import { createApp } from '../apps/server/src/app.ts';
import type { App } from '../apps/server/src/env.ts';
import { API } from '../apps/server/src/test-helpers.ts';
import { SESSION_COOKIE } from '../apps/server/src/session.ts';

const PORT = 4491;
const HOST = `cupula.localhost:${String(PORT)}`;
const ORIGIN = `http://${HOST}`;
const PASSWORD = 'senha mestra de medicao dos sonhos';
const TIME_ZONE = DEFAULT_TIME_ZONE;

const DREAMS = 1_000;
const BOARDS = 50;
const BIG_ITEMS = 300;
const BIG_DREAMS = 280;
const BIG_TEXTS = 10;
const BIG_IMAGES = 10;
const TAGS = 20;
const GOALS = 10;
const PROJECTS = 10;
const TRIPS = 5;
const PAGES = 60;
const IMAGE_PAIRS = 8;
const PAGE_SIZE = 50;

const BASE_BOARD_QUERIES = 4;
const GOAL_READING_QUERIES = 5;
const PROJECT_READING_QUERIES = 2;
const TRIP_READING_QUERIES = 4;
const BOARD_READ_BUDGET =
  BASE_BOARD_QUERIES + GOAL_READING_QUERIES + PROJECT_READING_QUERIES + TRIP_READING_QUERIES;
const LIBRARY_QUERY_BUDGET = 20;
const TODAY_QUERY_BUDGET = 3;

const REPS = 50;
const WARMUP = 10;
const LAYOUT_REPS = 30;
const LAYOUT_WARMUP = 5;
const DIAGNOSTIC_REPS = 20;

const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 } as const;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const DREAM_TITLES = [
  'Casa de pedra com vista para o mar',
  'Morar perto de um farol',
  'Aprender a velejar',
  'Ver a aurora boreal',
  'Ter uma horta no quintal',
  'Atravessar a Patagônia',
  'Publicar um livro',
  'Tocar violão na fogueira',
  'Passar um mês em Lisboa',
  'Fazer o caminho de Santiago',
] as const;
const PHRASES = [
  'Acordar com o mar ao fundo e a manhã inteira pela frente.',
  'Um lugar calmo, com tempo para ler e cozinhar devagar.',
  'Aprender sem pressa, com o caderno na mão.',
  'Um ano inteiro de viagens curtas e boas companhias.',
  'Cuidar do jardim e ver a primeira colheita.',
] as const;
const TAG_NAMES = [
  'Família',
  'Casa',
  'Viagem',
  'Trabalho',
  'Estudo',
  'Saúde',
  'Lazer',
  'Amigos',
  'Dinheiro',
  'Arte',
  'Mar',
  'Serra',
  'Cidade',
  'Campo',
  'Calma',
  'Coragem',
  'Tempo',
  'Música',
  'Cozinha',
  'Leitura',
] as const;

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

function percentiles(samples: readonly number[]): TimingStats {
  const sorted = [...samples].sort((left, right) => left - right);
  const n = sorted.length;
  if (n === 0) throw new Error('Nenhuma amostra cronometrada.');
  const at = (p: number): number => {
    const index = Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1));
    return sorted[index] ?? 0;
  };
  let total = 0;
  for (const value of sorted) total += value;
  return { n, min: at(0), p50: at(50), p95: at(95), p99: at(99), max: at(100), mean: total / n };
}

function printStats(label: string, stats: TimingStats): void {
  say(
    `${label.padEnd(56)} n=${String(stats.n).padStart(3)}  ` +
      `p50 ${fixed(stats.p50).padStart(8)} ms  ` +
      `p95 ${fixed(stats.p95).padStart(8)} ms  ` +
      `p99 ${fixed(stats.p99).padStart(8)} ms  ` +
      `média ${fixed(stats.mean).padStart(8)} ms  ` +
      `máx ${fixed(stats.max).padStart(8)} ms`,
  );
}

const metaResults: string[] = [];

function printCheck(label: string, passed: boolean, detail: string): void {
  const verdict = passed ? 'passou' : 'NÃO passou';
  say(`  contrato "${label}": ${detail} — ${verdict}`);
  metaResults.push(`${label}: ${detail} — ${verdict}`);
}

function printMeta(label: string, p95: number, meta: number): void {
  printCheck(label, p95 < meta, `p95 ${fixed(p95)} ms, meta < ${String(meta)} ms`);
}

const STATEMENT_PATTERN = /^\s*(?:select|insert|update|delete|with)\b/iu;

interface QueryCounter {
  reset(): void;
  read(): number;
}

function installQueryCounter(): QueryCounter {
  let count = 0;
  const prototype: object = Database.prototype;
  const original: unknown = Reflect.get(prototype, 'prepare');
  if (typeof original !== 'function') {
    throw new Error('O driver SQLite não expõe `prepare`; a contagem de consultas não funciona.');
  }
  const counted = function countedPrepare(this: unknown, source: string): unknown {
    if (STATEMENT_PATTERN.test(source)) {
      count += 1;
    }
    return Reflect.apply(original, this, [source]);
  };
  if (!Reflect.set(prototype, 'prepare', counted)) {
    throw new Error('Não foi possível instrumentar o `prepare` do driver SQLite.');
  }
  return {
    reset: () => {
      count = 0;
    },
    read: () => count,
  };
}

interface Bench {
  readonly vault: Vault;
  readonly app: App;
  readonly cookie: string;
  readonly ctx: Ctx;
  readonly dataDir: string;
  close(): void;
}

interface ApiOptions {
  readonly method?: string;
  readonly json?: unknown;
  readonly cookie?: string;
}

function api(bench: Bench, target: string, options: ApiOptions = {}): Promise<Response> {
  const method = options.method ?? (options.json === undefined ? 'GET' : 'POST');
  const headers = new Headers({ Host: HOST });
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('Origin', ORIGIN);
    headers.set('X-Cupula-Request', '1');
  }
  if (options.cookie !== undefined) {
    headers.set('Cookie', options.cookie);
  }
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  return Promise.resolve(
    bench.app.request(`${ORIGIN}${target}`, {
      method,
      headers,
      ...(options.json === undefined ? {} : { body: JSON.stringify(options.json) }),
    }),
  );
}

const warnings: string[] = [];

const captureLogger: Logger = {
  info: () => undefined,
  warn: (message, fields) => {
    warnings.push(`${message} ${JSON.stringify(fields ?? {})}`);
  },
  error: () => undefined,
};

async function openBench(): Promise<Bench> {
  const dir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-dreams-'));
  const vault = createCupula({ dataDir: dir, logger: captureLogger, testKdf: TEST_KDF });
  const app = createApp({
    vault,
    port: PORT,
    logger: captureLogger,
    version: '9.9.9',
    webDist: path.join(dir, 'sem-front'),
  });

  const grant = await vault.setup(PASSWORD);
  const bench: Bench = {
    vault,
    app,
    cookie: '',
    ctx: userCtx(grant.userId, 'bench-dreams', Date.now),
    dataDir: dir,
    close(): void {
      vault.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
  const login = await api(bench, `${API}/auth/login`, { json: { password: PASSWORD } });
  if (login.status !== 200) throw new Error(`login de medição falhou (${String(login.status)})`);
  const header = login.headers.getSetCookie().find((item) => item.startsWith(`${SESSION_COOKIE}=`));
  if (header === undefined) throw new Error('A resposta do login não definiu a sessão.');
  return { ...bench, cookie: header.split(';')[0] ?? '' };
}

interface SeedAccess {
  readonly core: Core;
  counts(): Record<string, number>;
  close(): void;
}

async function openSeedAccess(bench: Bench): Promise<SeedAccess> {
  const handle = await rawHandle(bench.dataDir, PASSWORD);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: bench.dataDir,
    fileStore: new DiskFileStore(path.join(bench.dataDir, 'files-bench-dreams')),
    filesKey: Buffer.alloc(32, 81),
    dbKey: Buffer.alloc(32, 82),
    logger: captureLogger,
    now: Date.now,
  });
  return {
    core,
    counts(): Record<string, number> {
      const count = (table: string): number => {
        const row = core.handle.sqlite
          .prepare(`select count(*) as n from ${table} where deleted_at is null`)
          .get() as { n: number } | undefined;
        return row?.n ?? 0;
      };
      return {
        dreams: count('dreams'),
        boards: count('dream_boards'),
        items: count('dream_board_items'),
        bigItems:
          (
            core.handle.sqlite
              .prepare(
                `select count(*) as n from dream_board_items where deleted_at is null and board_id = ?`,
              )
              .get(seedBigBoardId) as { n: number } | undefined
          )?.n ?? 0,
        links: count('dream_links'),
        files: count('files'),
        pages: count('pages'),
      };
    },
    close(): void {
      handle.close();
    },
  };
}

let seedBigBoardId = '';

interface BoardItemSeed {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
  readonly z: number;
}

interface Seed {
  readonly mainBoardId: string;
  readonly bigBoardId: string;
  readonly areaId: string;
  readonly tagId: string;
  readonly boardId: string;
  readonly layoutRevision: number;
  readonly items: readonly BoardItemSeed[];
  readonly searchTerm: string;
}

function pngWithSize(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(24);
  PNG_SIGNATURE.copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  return bytes;
}

function geometryOf(index: number): {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
  readonly z: number;
} {
  return {
    x: -4_000 + ((index * 137) % 8_000),
    y: -3_000 + ((index * 211) % 6_000),
    width: 200 + ((index * 17) % 300),
    height: 150 + ((index * 13) % 200),
    rotation: (index % 31) - 15,
    z: index,
  };
}

async function seed(bench: Bench, access: SeedAccess): Promise<Seed> {
  const services = bench.vault.services;
  const ctx = bench.ctx;
  const today = formatDay(ctx.now(), TIME_ZONE);
  const seedStart = performance.now();

  const areas = services.lifeAreas.list(ctx).items;
  if (areas.length === 0) throw new Error('O cofre não semeou as áreas da vida.');
  const areaIds = areas.map((area) => area.id);

  const tagIds: string[] = [];
  for (let index = 0; index < TAGS; index += 1) {
    tagIds.push(services.tags.create(ctx, { name: TAG_NAMES[index] ?? `Tag ${String(index)}` }).id);
  }

  const account = services.financeAccounts.create(ctx, {
    name: 'Conta dos sonhos',
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: today,
  });

  const goalIds: string[] = [];
  for (let index = 0; index < GOALS; index += 1) {
    goalIds.push(
      services.goals.create(ctx, {
        title: `Meta ${String(index + 1).padStart(2, '0')} do quadro`,
        kind: 'numeric',
        startValue: 0,
        targetValue: 100,
        startDay: addDays(today, -(index * 3)),
        lifeAreaId: areaIds[index % areaIds.length] ?? null,
      }).id,
    );
  }

  const projectIds: string[] = [];
  for (let index = 0; index < PROJECTS; index += 1) {
    projectIds.push(
      services.projects.create(ctx, {
        name: `Projeto ${String(index + 1).padStart(2, '0')} do quadro`,
        lifeAreaId: areaIds[index % areaIds.length] ?? null,
      }).id,
    );
  }

  const tripIds: string[] = [];
  for (let index = 0; index < TRIPS; index += 1) {
    const startDay = addDays(today, 30 + index * 15);
    tripIds.push(
      services.travelTrips.create(ctx, {
        name: `Viagem ${String(index + 1)} do quadro`,
        status: 'planning',
        defaultAccountId: account.id,
        startDay,
        endDay: addDays(startDay, 9),
        timeZone: TIME_ZONE,
        tagIds: [tagIds[index % tagIds.length] ?? ''],
        stops: [
          {
            city: 'Lisboa',
            country: 'Portugal',
            startDay,
            endDay: addDays(startDay, 9),
            timeZone: TIME_ZONE,
          },
        ],
      }).id,
    );
  }

  const main = services.dreamBoards.ensureMain(ctx);
  const boardIds = [main.id];
  for (let index = 1; index < BOARDS; index += 1) {
    boardIds.push(
      services.dreamBoards.create(ctx, {
        name: `Quadro ${String(index + 1).padStart(2, '0')}`,
        background: 'paper',
      }).id,
    );
  }
  const bigBoardId = main.id;
  seedBigBoardId = bigBoardId;

  const imagePairs: { fileId: string; thumbFileId: string }[] = [];
  for (let index = 0; index < IMAGE_PAIRS; index += 1) {
    const pair = await services.dreamImages.upload(
      ctx,
      { cupolaId: null },
      PNG,
      pngWithSize(480 - index * 10, 320 - index * 5),
      'upload',
    );
    imagePairs.push({ fileId: pair.fileId, thumbFileId: pair.thumbFileId });
  }
  say(
    `  semeadura: ${String(IMAGE_PAIRS)} pares de imagem em ${fixed(performance.now() - seedStart)} ms`,
  );

  const dreamIds: string[] = [];
  for (let index = 0; index < DREAMS; index += 1) {
    const onBigBoard = index < BIG_DREAMS;
    const boardId = onBigBoard
      ? bigBoardId
      : (boardIds[1 + ((index - BIG_DREAMS) % (BOARDS - 1))] ?? bigBoardId);
    const pair = imagePairs[index % imagePairs.length];
    const dreamTags = [tagIds[index % tagIds.length] ?? ''];
    if (index % 3 === 0) {
      dreamTags.push(tagIds[(index * 7 + 1) % tagIds.length] ?? '');
    }
    if (index % 11 === 0) {
      dreamTags.push(tagIds[(index * 5 + 3) % tagIds.length] ?? '');
    }
    const horizon =
      index % 3 === 0
        ? { kind: 'year' as const, year: 2024 + (index % 6) }
        : index % 3 === 1
          ? { kind: 'someday' as const }
          : { kind: 'date' as const, day: addDays(today, 30 + (index % 700)) };
    const pageId =
      index < PAGES && onBigBoard
        ? services.pages.create(ctx, { title: `Nota do sonho ${String(index + 1)}` }).id
        : undefined;
    const created = services.dreams.create(ctx, {
      title: `${DREAM_TITLES[index % DREAM_TITLES.length] ?? 'Sonho'} ${String(index + 1)}`,
      phrase: index % 5 === 4 ? null : (PHRASES[index % PHRASES.length] ?? 'Um sonho.'),
      lifeAreaId: areaIds[index % areaIds.length] ?? null,
      horizon,
      tagIds: [...new Set(dreamTags.filter((id) => id !== ''))],
      boardId,
      ...(pageId === undefined ? {} : { pageId }),
      ...(pair === undefined
        ? {}
        : {
            image: {
              fileId: pair.fileId,
              thumbFileId: pair.thumbFileId,
              source: 'upload' as const,
            },
          }),
      at: geometryOf(index),
    });
    dreamIds.push(created.id);
    if ((index + 1) % 100 === 0) {
      say(`  semeadura: ${String(index + 1)} sonhos em ${fixed(performance.now() - seedStart)} ms`);
    }
  }

  for (let index = 0; index < BIG_TEXTS; index += 1) {
    services.dreamBoards.addItem(ctx, bigBoardId, {
      kind: 'text',
      text: `Seção ${String(index + 1)}: o que vem depois`,
      textStyle: index % 2 === 0 ? 'title' : 'phrase',
      geometry: geometryOf(BIG_DREAMS + index),
    });
  }
  for (let index = 0; index < BIG_IMAGES; index += 1) {
    const pair = imagePairs[index % imagePairs.length];
    if (pair === undefined) throw new Error('Faltou par de imagem para o item decorativo.');
    services.dreamBoards.addItem(ctx, bigBoardId, {
      kind: 'image',
      upload: { fileId: pair.fileId, thumbFileId: pair.thumbFileId, source: 'upload' },
      geometry: geometryOf(BIG_DREAMS + BIG_TEXTS + index),
    });
  }

  let linkCount = 0;
  let linkStart = performance.now();
  for (let index = 0; index < DREAMS; index += 1) {
    const dreamId = dreamIds[index];
    if (dreamId === undefined) continue;
    if (index % 4 === 0) {
      const goalId = goalIds[(index / 4) % goalIds.length];
      if (goalId !== undefined) {
        services.dreamLinks.link(ctx, dreamId, { targetType: 'goal', targetId: goalId });
        linkCount += 1;
      }
    }
    if (index % 6 === 0) {
      const projectId = projectIds[(index / 6) % projectIds.length];
      if (projectId !== undefined) {
        services.dreamLinks.link(ctx, dreamId, { targetType: 'project', targetId: projectId });
        linkCount += 1;
      }
    }
    if (index % 10 === 0) {
      const tripId = tripIds[(index / 10) % tripIds.length];
      if (tripId !== undefined) {
        services.dreamLinks.link(ctx, dreamId, { targetType: 'travel_trip', targetId: tripId });
        linkCount += 1;
      }
    }
    if ((index + 1) % 200 === 0) {
      say(
        `  semeadura: ${String(linkCount)} ligações em ` +
          `${fixed(performance.now() - linkStart)} ms (${fixed(performance.now() - seedStart)} ms no total)`,
      );
      linkStart = performance.now();
    }
  }

  const detail = services.dreamBoards.get(ctx, bigBoardId);
  const counts = access.counts();
  say(
    `  semeadura: ${integer(counts['dreams'] ?? 0)} sonhos, ${integer(counts['boards'] ?? 0)} quadros, ` +
      `${integer(counts['items'] ?? 0)} itens (${integer(counts['bigItems'] ?? 0)} no quadro grande), ` +
      `${integer(counts['links'] ?? 0)} ligações, ${integer(counts['files'] ?? 0)} arquivos, ` +
      `${integer(counts['pages'] ?? 0)} notas em ${fixed(performance.now() - seedStart)} ms`,
  );

  return {
    mainBoardId: main.id,
    bigBoardId,
    areaId: areaIds[0] ?? '',
    tagId: tagIds[0] ?? '',
    boardId: bigBoardId,
    layoutRevision: detail.layoutRevision,
    items: detail.items.map((item) => ({
      id: item.id,
      x: item.x,
      y: item.y,
      width: item.width,
      height: item.height,
      rotation: item.rotation,
      z: item.z,
    })),
    searchTerm: 'farol',
  };
}

interface Sample {
  readonly elapsed: number;
  readonly body: Record<string, unknown>;
}

async function callSample(bench: Bench, target: string): Promise<Sample> {
  const start = performance.now();
  const response = await api(bench, target, { cookie: bench.cookie });
  if (response.status !== 200) throw new Error(`GET ${target} => ${String(response.status)}`);
  const text = await response.text();
  const body: Record<string, unknown> = text.startsWith('{')
    ? (JSON.parse(text) as Record<string, unknown>)
    : { bytes: text.length };
  return { elapsed: performance.now() - start, body };
}

async function collectSamples(
  run: () => Promise<Sample>,
  reps = REPS,
  warmup = WARMUP,
): Promise<{ samples: number[]; last: Sample }> {
  for (let index = 0; index < warmup; index += 1) await run();
  const samples: number[] = [];
  let last: Sample | undefined;
  for (let index = 0; index < reps; index += 1) {
    last = await run();
    samples.push(last.elapsed);
  }
  if (last === undefined) throw new Error('Nenhuma amostra foi coletada.');
  return { samples, last };
}

interface Measurement {
  readonly label: string;
  readonly stats: TimingStats;
  readonly serviceQueries: number;
  readonly routeQueries: number;
}

async function measure(
  bench: Bench,
  counter: QueryCounter,
  label: string,
  target: string,
  service: () => unknown,
  describe: (body: Record<string, unknown>) => string,
  meta?: number,
): Promise<Measurement> {
  const { samples, last } = await collectSamples(() => callSample(bench, target));
  const stats = percentiles(samples);
  printStats(label, stats);
  say(`  resposta: ${describe(last.body)}`);

  service();
  counter.reset();
  service();
  const serviceQueries = counter.read();
  counter.reset();
  await callSample(bench, target);
  const routeQueries = counter.read();
  say(
    `  consultas por chamada: serviço ${String(serviceQueries)} · rota inteira ` +
      `${String(routeQueries)} (sessão e cabeçalhos entram aqui)`,
  );
  if (meta !== undefined) printMeta(label, stats.p95, meta);
  return { label, stats, serviceQueries, routeQueries };
}

function countOf(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  return Array.isArray(value) ? value.length : 0;
}

function boardDescription(body: Record<string, unknown>): string {
  return (
    `${String(countOf(body, 'items'))} itens, ${String(countOf(body, 'dreams'))} sonhos, ` +
    `layout ${String(body['layoutRevision'])}`
  );
}

function listDescription(body: Record<string, unknown>): string {
  const hasCursor = typeof body['nextCursor'] === 'string';
  return `${String(countOf(body, 'items'))} sonhos, cursor ${hasCursor ? 'sim' : 'não'}`;
}

function todayDescription(body: Record<string, unknown>): string {
  const dream = body['dream'];
  if (typeof dream !== 'object' || dream === null) return 'sem sonho';
  const title: unknown = Reflect.get(dream, 'title');
  return `sonho ${typeof title === 'string' ? `"${title}"` : 'sem título'}`;
}

function layoutDescription(body: Record<string, unknown>): string {
  return `${String(countOf(body, 'items'))} itens devolvidos, layout ${String(body['layoutRevision'])}`;
}

async function benchBoard(bench: Bench, counter: QueryCounter, seeded: Seed): Promise<Measurement> {
  say(
    `Cenário 1 — GET /dreams/boards/{id} do quadro com ${integer(BIG_ITEMS)} itens ` +
      '(meta p95 < 100 ms; contrato 6.9: quatro consultas)',
  );
  const services = bench.vault.services;
  const result = await measure(
    bench,
    counter,
    `quadro com ${integer(BIG_DREAMS)} sonhos, ${String(BIG_TEXTS)} frases e ${String(BIG_IMAGES)} imagens`,
    `${API}/dreams/boards/${seeded.bigBoardId}`,
    () => services.dreamBoards.get(bench.ctx, seeded.bigBoardId),
    boardDescription,
    100,
  );
  printCheck(
    'leitura do quadro, os itens, os sonhos e as ligações em quatro consultas, mais as leituras em lote por tipo (6.9)',
    result.serviceQueries === BOARD_READ_BUDGET,
    `${String(result.serviceQueries)} consultas: ${String(BASE_BOARD_QUERIES)} de base + ` +
      `${String(GOAL_READING_QUERIES)} de metas + ${String(PROJECT_READING_QUERIES)} de projetos + ` +
      `${String(TRIP_READING_QUERIES)} de viagens`,
  );
  return result;
}

async function benchLibrary(bench: Bench, counter: QueryCounter, seeded: Seed): Promise<void> {
  say(`Cenário 2 — GET /dreams da biblioteca com ${integer(DREAMS)} sonhos (meta p95 < 100 ms)`);
  const services = bench.vault.services;
  const base = `limit=${String(PAGE_SIZE)}`;
  await measure(
    bench,
    counter,
    'biblioteca, primeira página (50, ordem por posição)',
    `${API}/dreams?${base}`,
    () => services.dreams.list(bench.ctx, { limit: PAGE_SIZE }),
    listDescription,
    100,
  );
  await measure(
    bench,
    counter,
    'biblioteca, página do meio pelo cursor',
    `${API}/dreams?${base}&cursor=${encodeURIComponent(middleCursor)}`,
    () => services.dreams.list(bench.ctx, { limit: PAGE_SIZE, cursor: middleCursor }),
    listDescription,
    100,
  );
  const filters: { readonly label: string; readonly query: string; readonly run: () => unknown }[] =
    [
      {
        label: 'filtro por área',
        query: `areaId=${seeded.areaId}`,
        run: () => services.dreams.list(bench.ctx, { limit: PAGE_SIZE, areaId: seeded.areaId }),
      },
      {
        label: 'filtro por tag',
        query: `tagId=${seeded.tagId}`,
        run: () => services.dreams.list(bench.ctx, { limit: PAGE_SIZE, tagId: seeded.tagId }),
      },
      {
        label: 'filtro por quadro',
        query: `boardId=${seeded.bigBoardId}`,
        run: () =>
          services.dreams.list(bench.ctx, { limit: PAGE_SIZE, boardId: seeded.bigBoardId }),
      },
      {
        label: 'filtro por horizonte de ano',
        query: 'horizon=year',
        run: () => services.dreams.list(bench.ctx, { limit: PAGE_SIZE, horizon: 'year' }),
      },
      {
        label: 'filtro por status a caminho',
        query: 'status=on_the_way',
        run: () => services.dreams.list(bench.ctx, { limit: PAGE_SIZE, status: 'on_the_way' }),
      },
      {
        label: `busca por \`${seeded.searchTerm}\``,
        query: `q=${encodeURIComponent(seeded.searchTerm)}`,
        run: () => services.dreams.list(bench.ctx, { limit: PAGE_SIZE, q: seeded.searchTerm }),
      },
    ];
  for (const filter of filters) {
    await measure(
      bench,
      counter,
      filter.label,
      `${API}/dreams?${base}&${filter.query}`,
      filter.run,
      listDescription,
      100,
    );
  }

  const limits = [1, 10, 50, 100];
  const counts: number[] = [];
  for (const limit of limits) {
    services.dreams.list(bench.ctx, { limit });
    counter.reset();
    services.dreams.list(bench.ctx, { limit });
    counts.push(counter.read());
  }
  const first = counts[0] ?? 0;
  say(
    `  consultas por tamanho de página: ${limits
      .map((limit, index) => `${String(limit)}=${String(counts[index] ?? 0)}`)
      .join(' · ')}`,
  );
  printCheck(
    'biblioteca sem N+1 (2.5)',
    counts.every((count) => count === first) && first <= LIBRARY_QUERY_BUDGET,
    `${String(first)} consultas em qualquer página (1 a 100 itens)`,
  );
}

async function benchLayout(bench: Bench, counter: QueryCounter, seeded: Seed): Promise<void> {
  say(
    `Cenário 3 — PUT /dreams/boards/{id}/layout com ${integer(BIG_ITEMS)} itens ` +
      '(meta p95 < 80 ms)',
  );
  let revision = seeded.layoutRevision;
  const runOnce = async (
    shift: number,
  ): Promise<{ elapsed: number; body: Record<string, unknown> }> => {
    const items = seeded.items.map((item) => ({
      id: item.id,
      x: Math.max(-20_000, Math.min(20_000, item.x + shift)),
      y: item.y,
      width: item.width,
      height: item.height,
      rotation: item.rotation,
      z: item.z,
    }));
    const start = performance.now();
    const response = await api(bench, `${API}/dreams/boards/${seeded.bigBoardId}/layout`, {
      method: 'PUT',
      json: { layoutRevision: revision, items },
      cookie: bench.cookie,
    });
    const elapsed = performance.now() - start;
    if (response.status !== 200) {
      const text = await response.text();
      throw new Error(`PUT layout => ${String(response.status)} ${text.slice(0, 200)}`);
    }
    const body = (await response.json()) as Record<string, unknown>;
    revision = Number(body['layoutRevision']);
    return { elapsed, body };
  };

  for (let index = 0; index < LAYOUT_WARMUP; index += 1) await runOnce(index % 3);
  const samples: number[] = [];
  let last: Record<string, unknown> | undefined;
  for (let index = 0; index < LAYOUT_REPS; index += 1) {
    const sample = await runOnce(index % 3);
    samples.push(sample.elapsed);
    last = sample.body;
  }
  if (last === undefined) throw new Error('Nenhuma amostra de layout foi coletada.');
  const stats = percentiles(samples);
  printStats(`layout com ${integer(BIG_ITEMS)} itens numa chamada`, stats);
  say(`  resposta: ${layoutDescription(last)}`);
  printMeta('gravar o layout de 300 itens', stats.p95, 80);

  const services = bench.vault.services;
  const items = seeded.items.map((item) => ({
    id: item.id,
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.height,
    rotation: item.rotation,
    z: item.z,
  }));
  counter.reset();
  services.dreamBoards.saveLayout(bench.ctx, seeded.bigBoardId, revision, items);
  const serviceQueries = counter.read();
  say(`  consultas por chamada: serviço ${String(serviceQueries)}`);
  printCheck(
    'layout de 300 itens em lote (4.3)',
    serviceQueries < 40,
    `${String(serviceQueries)} consultas para ${String(BIG_ITEMS)} itens`,
  );
}

async function benchToday(bench: Bench, counter: QueryCounter): Promise<void> {
  say(
    'Cenário 4 — GET /dreams/today (meta p95 < 30 ms; contrato 6.9: uma consulta e o módulo puro)',
  );
  const services = bench.vault.services;
  const result = await measure(
    bench,
    counter,
    'sonho do dia do quadro principal pessoal',
    `${API}/dreams/today`,
    () => services.dreams.today(bench.ctx),
    todayDescription,
    30,
  );
  printCheck(
    'sonho do dia: quadro e candidatos numa consulta, mais o fuso e as ligações do sonho (6.9)',
    result.serviceQueries <= TODAY_QUERY_BUDGET,
    `${String(result.serviceQueries)} consultas: 1 de candidatos com quadro e relações, ` +
      '1 de fuso e 1 de ligações',
  );
}

async function benchLists(bench: Bench, counter: QueryCounter): Promise<void> {
  say(`Cenário 5 — leituras de apoio (fora das metas)`);
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    `lista de ${String(BOARDS)} quadros`,
    `${API}/dreams/boards`,
    () => services.dreamBoards.list(bench.ctx, {}),
    (body) => `${String(countOf(body, 'items'))} quadros`,
  );
  await measure(
    bench,
    counter,
    'detalhe de um sonho do quadro grande',
    `${API}/dreams/${seededFirstDreamId}`,
    () => services.dreams.get(bench.ctx, seededFirstDreamId),
    (body) => `sonho "${String(body['title'])}", ${String(countOf(body, 'progress'))} progressos`,
  );
}

let seededFirstDreamId = '';
let middleCursor = '';

function loadCursors(bench: Bench): void {
  const page = bench.vault.services.dreams.list(bench.ctx, { limit: PAGE_SIZE });
  const last = page.items.at(-1);
  if (last === undefined) throw new Error('A biblioteca não devolveu a primeira página.');
  middleCursor = page.nextCursor ?? '';
  if (middleCursor.length === 0) throw new Error('A primeira página não devolveu cursor.');
  seededFirstDreamId = page.items[0]?.id ?? '';
}

function serviceSamples(run: () => void, reps = DIAGNOSTIC_REPS): TimingStats {
  for (let index = 0; index < 3; index += 1) run();
  const samples: number[] = [];
  for (let index = 0; index < reps; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return percentiles(samples);
}

function planOf(
  access: SeedAccess,
  query: { toSQL(): { sql: string; params: unknown[] } },
): string[] {
  const built = query.toSQL();
  const rows: unknown[] = access.core.handle.sqlite
    .prepare(`EXPLAIN QUERY PLAN ${built.sql}`)
    .all(...built.params);
  const details: string[] = [];
  for (const row of rows) {
    if (typeof row !== 'object' || row === null) continue;
    const detail: unknown = Reflect.get(row, 'detail');
    if (typeof detail === 'string') details.push(detail);
  }
  return details;
}

function benchDiagnostics(bench: Bench, access: SeedAccess, seeded: Seed): void {
  say('Diagnóstico — peças isoladas do caminho (fora das metas)');
  const db = access.core.db;
  const services = bench.vault.services;

  printStats(
    `SQL: select dos ${integer(DREAMS)} sonhos`,
    serviceSamples(() => {
      db.select().from(dreamsTable).where(isNull(dreamsTable.deletedAt)).all();
    }),
  );
  printStats(
    `SQL: select dos ${integer(BOARDS)} quadros`,
    serviceSamples(() => {
      db.select().from(dreamBoardsTable).where(isNull(dreamBoardsTable.deletedAt)).all();
    }),
  );
  printStats(
    `SQL: select dos ${integer(BIG_ITEMS)} itens do quadro grande`,
    serviceSamples(() => {
      db.select()
        .from(dreamBoardItemsTable)
        .where(
          and(
            eq(dreamBoardItemsTable.boardId, seeded.bigBoardId),
            isNull(dreamBoardItemsTable.deletedAt),
          ),
        )
        .all();
    }),
  );
  printStats(
    'serviço boards.get: quadro grande (sem a rota)',
    serviceSamples(() => {
      services.dreamBoards.get(bench.ctx, seeded.bigBoardId);
    }),
  );
  printStats(
    'serviço dreams.list: primeira página (sem a rota)',
    serviceSamples(() => {
      services.dreams.list(bench.ctx, { limit: PAGE_SIZE });
    }),
  );
  printStats(
    'serviço dreams.today (sem a rota)',
    serviceSamples(() => {
      services.dreams.today(bench.ctx);
    }),
  );

  const itemsQuery = db
    .select({ item: dreamBoardItemsTable })
    .from(dreamBoardItemsTable)
    .where(
      and(
        eq(dreamBoardItemsTable.boardId, seeded.bigBoardId),
        isNull(dreamBoardItemsTable.deletedAt),
      ),
    )
    .orderBy(sql`${dreamBoardItemsTable.z} asc`, sql`${dreamBoardItemsTable.id} asc`);
  const libraryQuery = db
    .select()
    .from(dreamsTable)
    .where(isNull(dreamsTable.deletedAt))
    .orderBy(sql`${dreamsTable.position} asc`, sql`${dreamsTable.id} asc`);

  say('');
  say('Planos consultados (EXPLAIN QUERY PLAN):');
  for (const line of planOf(access, itemsQuery)) say(`  itens do quadro: ${line}`);
  for (const line of planOf(access, libraryQuery)) say(`  biblioteca por posição: ${line}`);
}

async function main(): Promise<void> {
  say('Cúpula — medições do Quadro dos Sonhos (fase 9, 9.6, pista M)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('Rede: fetch bloqueado durante toda a medição; nenhum cliente externo é chamado.');
  globalThis.fetch = () => Promise.reject(new Error('A medição dos Sonhos não usa rede.'));
  say('');

  const counter = installQueryCounter();
  const only = process.argv[2] ?? 'todos';
  const bench = await openBench();
  const access = await openSeedAccess(bench);
  try {
    const seeded = await seed(bench, access);
    const counts = access.counts();
    printCheck(
      'conjunto semeado',
      counts['dreams'] === DREAMS &&
        counts['boards'] === BOARDS &&
        counts['bigItems'] === BIG_ITEMS,
      `${integer(counts['dreams'] ?? 0)} sonhos, ${integer(counts['boards'] ?? 0)} quadros, ` +
        `${integer(counts['bigItems'] ?? 0)} itens no quadro grande, esperado ${integer(DREAMS)}, ` +
        `${String(BOARDS)} e ${String(BIG_ITEMS)}`,
    );
    loadCursors(bench);
    say('');

    if (only === 'todos' || only === 'quadro') {
      await benchBoard(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'biblioteca') {
      await benchLibrary(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'layout') {
      await benchLayout(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'hoje') {
      await benchToday(bench, counter);
      say('');
    }
    if (only === 'todos' || only === 'apoio') {
      await benchLists(bench, counter);
      say('');
    }
    if (only === 'todos' || only === 'diagnostico') {
      benchDiagnostics(bench, access, seeded);
      say('');
    }

    if (only === 'todos') {
      say('Metas do contrato (9.6, pista M):');
      for (const result of metaResults) say(`  ${result}`);
      if (warnings.length > 0) {
        say('');
        say(`Avisos do cofre durante a medição: ${String(warnings.length)}`);
        for (const warning of warnings.slice(-5)) say(`  ${warning}`);
      }
      say('');
      say('Tudo em cofre temporário com os serviços reais: nenhuma rede, nada em `data/`.');
    }
  } finally {
    access.close();
    bench.close();
  }
}

await main();
