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
  dayStartMs,
  DEFAULT_TIME_ZONE,
  formatDay,
  userCtx,
} from '@cupula/domain';
import type { Ctx, Logger, Vault } from '@cupula/domain';
import type {
  TravelBudgetCategory,
  TravelItineraryItemCreateInput,
  TravelReservationCreateInput,
} from '@cupula/contracts';
import {
  travelExpenses as travelExpensesTable,
  travelItineraryItems as travelItineraryItemsTable,
  travelStops as travelStopsTable,
  travelTrips as travelTripsTable,
} from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { createMapCache } from '../packages/domain/src/services/map-cache.ts';
import { createMapProxyService } from '../packages/domain/src/services/map-proxy.ts';
import { createFakeMapTileClient } from '../packages/domain/src/test-support/travel-fake-maps.ts';
import { rawHandle } from '../packages/domain/src/test-helpers.ts';
import { createApp } from '../apps/server/src/app.ts';
import type { App } from '../apps/server/src/env.ts';
import { API, call, sessionCookie } from '../apps/server/src/test-helpers.ts';

const PORT = 4489;
const HOST = `cupula.localhost:${String(PORT)}`;
const ORIGIN = `http://${HOST}`;
const PASSWORD = 'senha mestra de medição de viagens';
const TIME_ZONE = DEFAULT_TIME_ZONE;
const HOUR_MS = 60 * 60_000;

const TRIPS = 500;
const ITINERARY_ITEMS = 20_000;
const EXPENSES = 20_000;
const BIG_ITEMS = 1_000;
const BIG_EXPENSES = 1_000;
const BIG_EXTRA_RESERVATIONS = 2;
const STOP_DAYS = 10;
const TAGS = 8;
const PAGE_SIZE = 50;
const AGENDA_DAYS = 31;

const REPS = 100;
const WARMUP = 10;
const DIAGNOSTIC_REPS = 30;

const TILE_Z = 8;
const TILE_X = 96;
const TILE_Y = 143;

const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 } as const;

interface City {
  readonly city: string;
  readonly country: string;
}

const CITIES: readonly City[] = [
  { city: 'Lisboa', country: 'Portugal' },
  { city: 'Porto', country: 'Portugal' },
  { city: 'Paris', country: 'França' },
  { city: 'Roma', country: 'Itália' },
  { city: 'Madrid', country: 'Espanha' },
  { city: 'Tóquio', country: 'Japão' },
  { city: 'Nova York', country: 'Estados Unidos' },
  { city: 'Buenos Aires', country: 'Argentina' },
  { city: 'Santiago', country: 'Chile' },
  { city: 'Cidade do México', country: 'México' },
  { city: 'Barcelona', country: 'Espanha' },
  { city: 'Berlim', country: 'Alemanha' },
];

const TRIP_ZONES = [TIME_ZONE, 'Europe/Lisbon', 'Europe/Paris'] as const;
const BUDGET_CATEGORIES: readonly TravelBudgetCategory[] = [
  'transport',
  'stay',
  'food',
  'tours',
  'shopping',
  'other',
];
const SPEND_DESCRIPTIONS = [
  'Café da manhã',
  'Jantar no centro',
  'Metrô do dia',
  'Ingresso do museu',
  'Passeio de barco',
  'Lembrança da viagem',
  'Táxi do aeroporto',
  'Hospedagem extra',
  'Almoço na praia',
  'Livro da livraria',
] as const;
const ITEM_TITLES = [
  'Caminhada pelo centro',
  'Visita ao museu',
  'Almoço no mercado',
  'Mirante ao pôr do sol',
  'Tour a pé',
  'Café histórico',
  'Praia de manhã',
  'Feira de rua',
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
    `${label.padEnd(58)} n=${String(stats.n).padStart(3)}  ` +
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

const warnings: string[] = [];

const captureLogger: Logger = {
  info: () => undefined,
  warn: (message, fields) => {
    warnings.push(`${message} ${JSON.stringify(fields ?? {})}`);
  },
  error: () => undefined,
};

async function openBench(): Promise<Bench> {
  const dir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-travel-'));
  const vault = createCupula({ dataDir: dir, logger: captureLogger, testKdf: TEST_KDF });
  const app = createApp({
    vault,
    port: PORT,
    logger: captureLogger,
    version: '9.9.9',
    webDist: path.join(dir, 'sem-front'),
  });

  const grant = await vault.setup(PASSWORD);
  const login = await call(app, `${API}/auth/login`, {
    json: { password: PASSWORD },
    headers: { Host: HOST, Origin: ORIGIN },
  });
  if (login.status !== 200) throw new Error(`login de medição falhou (${String(login.status)})`);
  const cookie = sessionCookie(login);
  const ctx = userCtx(grant.userId, 'bench-travel', Date.now);

  return {
    vault,
    app,
    cookie,
    ctx,
    dataDir: dir,
    close(): void {
      vault.close();
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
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
    fileStore: new DiskFileStore(path.join(bench.dataDir, 'files-bench-travel')),
    filesKey: Buffer.alloc(32, 71),
    dbKey: Buffer.alloc(32, 72),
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
        trips: count('travel_trips'),
        stops: count('travel_stops'),
        itinerary: count('travel_itinerary_items'),
        reservations: count('travel_reservations'),
        expenses: count('travel_expenses'),
        checklists: count('travel_checklists'),
      };
    },
    close(): void {
      handle.close();
    },
  };
}

interface Seed {
  readonly today: string;
  readonly bigTripId: string;
  readonly bigReservationCount: number;
  readonly monthFrom: number;
  readonly monthTo: number;
  readonly searchTerm: string;
}

function itemCounts(): number[] {
  const counts = new Array<number>(TRIPS).fill(0);
  counts[0] = BIG_ITEMS;
  const rest = ITINERARY_ITEMS - BIG_ITEMS;
  const share = TRIPS - 1;
  const base = Math.floor(rest / share);
  const remainder = rest % share;
  for (let index = 1; index < TRIPS; index += 1) {
    counts[index] = base + (index <= remainder ? 1 : 0);
  }
  const total = counts.reduce((sum, value) => sum + value, 0);
  if (total !== ITINERARY_ITEMS) {
    throw new Error(`A distribuição de itens não fecha em ${String(ITINERARY_ITEMS)}.`);
  }
  return counts;
}

function expenseCounts(): number[] {
  const counts = new Array<number>(TRIPS).fill(0);
  counts[0] = BIG_EXPENSES;
  const rest = EXPENSES - BIG_EXPENSES;
  const share = TRIPS - 1;
  const base = Math.floor(rest / share);
  const remainder = rest % share;
  for (let index = 1; index < TRIPS; index += 1) {
    counts[index] = base + (index <= remainder ? 1 : 0);
  }
  const total = counts.reduce((sum, value) => sum + value, 0);
  if (total !== EXPENSES) {
    throw new Error(`A distribuição de gastos não fecha em ${String(EXPENSES)}.`);
  }
  return counts;
}

function cityPairOf(index: number): { readonly from: City; readonly to: City } {
  const from = CITIES[index % CITIES.length] ??
    CITIES[0] ?? { city: 'Lisboa', country: 'Portugal' };
  const offset = 1 + ((index * 3) % (CITIES.length - 1));
  const to = CITIES[(index + offset) % CITIES.length] ??
    CITIES[1] ?? { city: 'Porto', country: 'Portugal' };
  return { from: from.city === to.city ? { ...to, city: 'Porto' } : from, to };
}

function timeOf(index: number): string {
  const hour = 8 + (index % 12);
  const minute = (index * 7) % 60;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

async function seed(bench: Bench, access: SeedAccess): Promise<Seed> {
  const services = bench.vault.services;
  const ctx = bench.ctx;
  const today = formatDay(ctx.now(), TIME_ZONE);
  const seedStart = performance.now();
  const itemTotals = itemCounts();
  const expenseTotals = expenseCounts();

  const account = services.financeAccounts.create(ctx, {
    name: 'Conta das viagens',
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: today,
  });

  const tagNames = [
    'Lazer',
    'Família',
    'Trabalho',
    'Sonho',
    'Europa',
    'América',
    'Praia',
    'Cidade',
  ] as const;
  const tagIds: string[] = [];
  for (let index = 0; index < TAGS; index += 1) {
    tagIds.push(services.tags.create(ctx, { name: tagNames[index] ?? `Tag ${String(index)}` }).id);
  }

  const tripIds: string[] = [];
  const startDays: string[] = [];
  for (let index = 0; index < TRIPS; index += 1) {
    const pair = cityPairOf(index);
    const startDay = index === 0 ? addDays(today, 30) : addDays(today, -180 + index);
    const zone = TRIP_ZONES[index % TRIP_ZONES.length] ?? TIME_ZONE;
    const tripTags = [tagIds[index % tagIds.length] ?? ''];
    if (index % 5 === 0) {
      tripTags.push(tagIds[(index * 3 + 1) % tagIds.length] ?? '');
    }
    const detail = services.travelTrips.create(ctx, {
      name: `Viagem ${String(index + 1).padStart(3, '0')} · ${pair.from.city} e ${pair.to.city}`,
      timeZone: zone,
      defaultAccountId: account.id,
      budgetTotalCents: 500_000 + ((index * 37_000) % 1_500_000),
      tagIds: [...new Set(tripTags.filter((id) => id !== ''))],
      stops: [
        {
          city: pair.from.city,
          country: pair.from.country,
          startDay,
          endDay: addDays(startDay, STOP_DAYS / 2 - 1),
          timeZone: zone,
        },
        {
          city: pair.to.city,
          country: pair.to.country,
          startDay: addDays(startDay, STOP_DAYS / 2 - 1),
          endDay: addDays(startDay, STOP_DAYS - 1),
          timeZone: zone,
        },
      ],
    });
    tripIds.push(detail.id);
    startDays.push(startDay);

    const flightStart = dayStartMs(startDay, zone) + 10 * HOUR_MS;
    const flight: TravelReservationCreateInput = {
      type: 'flight',
      title: `Voo para ${pair.from.city}`,
      startAt: flightStart,
      endAt: flightStart + 2 * HOUR_MS,
      timeZone: zone,
      place: `${pair.from.city} · ${pair.from.country}`,
      confirmationCode: `BEN${String(index + 1).padStart(5, '0')}`,
      amountMinor: 42_000 + ((index * 1_300) % 80_000),
      currency: 'BRL',
      status: 'confirmed',
      airline: 'Companhia Aérea',
      flightNumber: `CA${String(100 + (index % 800))}`,
      origin: 'GRU',
      destination: 'LIS',
    };
    services.travelReservations.create(ctx, detail.id, flight);

    const stayStart = dayStartMs(addDays(startDay, STOP_DAYS / 2 - 1), zone) + 14 * HOUR_MS;
    const stay: TravelReservationCreateInput = {
      type: 'stay',
      title: `Hospedagem em ${pair.to.city}`,
      startAt: stayStart,
      endAt: stayStart + 3 * 24 * HOUR_MS,
      timeZone: zone,
      place: pair.to.city,
      confirmationCode: `EST${String(index + 1).padStart(5, '0')}`,
      amountMinor: 120_000 + ((index * 2_100) % 200_000),
      currency: 'BRL',
      status: index % 4 === 0 ? 'confirmed' : 'pending',
      address: `Rua Central, ${String(10 + (index % 300))}`,
      checkIn: '15:00',
      checkOut: '11:00',
    };
    services.travelReservations.create(ctx, detail.id, stay);

    if (index === 0) {
      for (let extra = 0; extra < BIG_EXTRA_RESERVATIONS; extra += 1) {
        const extraStart = dayStartMs(addDays(startDay, 2 + extra * 3), zone) + 9 * HOUR_MS;
        services.travelReservations.create(ctx, detail.id, {
          type: extra === 0 ? 'tour' : 'restaurant',
          title: extra === 0 ? 'Passeio guiado' : 'Jantar reservado',
          startAt: extraStart,
          endAt: extraStart + 2 * HOUR_MS,
          timeZone: zone,
          place: pair.from.city,
          amountMinor: 15_000 + extra * 10_000,
          currency: 'BRL',
          status: 'confirmed',
        });
      }
    }

    if ((index + 1) % 100 === 0) {
      say(
        `  semeadura: ${String(index + 1)} viagens em ${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  let itineraryCount = 0;
  for (let tripIndex = 0; tripIndex < TRIPS; tripIndex += 1) {
    const tripId = tripIds[tripIndex];
    const startDay = startDays[tripIndex];
    if (tripId === undefined || startDay === undefined) {
      throw new Error('Faltou viagem para semear o roteiro.');
    }
    const total = itemTotals[tripIndex] ?? 0;
    for (let step = 0; step < total; step += 1) {
      const input: TravelItineraryItemCreateInput = {
        day: addDays(startDay, step % STOP_DAYS),
        title: `${ITEM_TITLES[step % ITEM_TITLES.length] ?? 'Passeio'} ${String(step + 1)}`,
        time: step % 2 === 0 ? timeOf(step) : null,
        place: CITIES[step % CITIES.length]?.city ?? null,
        position: Math.floor(step / STOP_DAYS),
      };
      services.travelItinerary.create(ctx, tripId, input);
      itineraryCount += 1;
    }
    if ((tripIndex + 1) % 50 === 0) {
      say(
        `  semeadura: ${integer(itineraryCount)} itens de roteiro em ` +
          `${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  let expenseCount = 0;
  for (let tripIndex = 0; tripIndex < TRIPS; tripIndex += 1) {
    const tripId = tripIds[tripIndex];
    if (tripId === undefined) throw new Error('Faltou viagem para semear os gastos.');
    const total = expenseTotals[tripIndex] ?? 0;
    for (let step = 0; step < total; step += 1) {
      const foreign = step % 10 === 0;
      const category = BUDGET_CATEGORIES[(tripIndex + step) % BUDGET_CATEGORIES.length] ?? 'other';
      await services.travelMoney.createExpense(ctx, tripId, {
        category,
        description: SPEND_DESCRIPTIONS[(tripIndex + step) % SPEND_DESCRIPTIONS.length] ?? 'Gasto',
        day: addDays(today, -(1 + ((tripIndex * 17 + step * 13) % 500))),
        amountMinor: 500 + ((tripIndex * 31 + step * 17) % 45_000),
        currency: foreign ? 'EUR' : 'BRL',
        ...(foreign ? { rateScaled: 612_000_000, rateSource: 'manual' as const } : {}),
      });
      expenseCount += 1;
    }
    if ((tripIndex + 1) % 25 === 0) {
      say(
        `  semeadura: ${integer(expenseCount)} gastos em ` +
          `${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  const bigTripId = tripIds[0];
  if (bigTripId === undefined) throw new Error('A viagem grande não foi semeada.');
  const counts = access.counts();
  say(
    `  semeadura: ${integer(counts['trips'] ?? 0)} viagens, ${integer(counts['stops'] ?? 0)} paradas, ` +
      `${integer(counts['reservations'] ?? 0)} reservas, ${integer(counts['checklists'] ?? 0)} checklists`,
  );
  say(
    `  ${integer(counts['itinerary'] ?? 0)} itens de roteiro (teto do contrato: ` +
      `${integer(ITINERARY_ITEMS)}, ${integer(BIG_ITEMS)} na viagem grande), ` +
      `${integer(counts['expenses'] ?? 0)} gastos (teto: ${integer(EXPENSES)}, ` +
      `${integer(BIG_EXPENSES)} na viagem grande) em ${fixed(performance.now() - seedStart)} ms`,
  );

  const monthStart = `${today.slice(0, 7)}-01`;
  return {
    today,
    bigTripId,
    bigReservationCount: 2 + BIG_EXTRA_RESERVATIONS,
    monthFrom: dayStartMs(monthStart, TIME_ZONE),
    monthTo: dayStartMs(addDays(monthStart, AGENDA_DAYS), TIME_ZONE),
    searchTerm: 'Lisboa',
  };
}

interface Sample {
  readonly elapsed: number;
  readonly body: Record<string, unknown>;
}

async function callSample(bench: Bench, target: string): Promise<Sample> {
  const start = performance.now();
  const response = await call(bench.app, target, {
    cookie: bench.cookie,
    headers: { Host: HOST },
  });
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

function listDescription(body: Record<string, unknown>): string {
  const items = Array.isArray(body['items']) ? body['items'] : [];
  const hasCursor = typeof body['nextCursor'] === 'string';
  return `${String(items.length)} viagens, cursor ${hasCursor ? 'sim' : 'não'}`;
}

function detailDescription(body: Record<string, unknown>): string {
  const stops = Array.isArray(body['stops']) ? body['stops'] : [];
  const checklists = Array.isArray(body['checklists']) ? body['checklists'] : [];
  const counts = body['counts'];
  const expenses =
    typeof counts === 'object' && counts !== null
      ? String(Reflect.get(counts, 'expenses'))
      : 'desconhecido';
  return `${String(stops.length)} paradas, ${String(checklists.length)} checklists, ${expenses} gastos`;
}

function itineraryDescription(body: Record<string, unknown>): string {
  const days = Array.isArray(body['days']) ? body['days'] : [];
  let items = 0;
  for (const day of days) {
    if (typeof day === 'object' && day !== null && Array.isArray(Reflect.get(day, 'items'))) {
      items += (Reflect.get(day, 'items') as unknown[]).length;
    }
  }
  const undated = body['undated'];
  const undatedItems =
    typeof undated === 'object' && undated !== null && Array.isArray(Reflect.get(undated, 'items'))
      ? (Reflect.get(undated, 'items') as unknown[]).length
      : 0;
  return `${String(days.length)} dias, ${String(items)} itens, ${String(undatedItems)} sem dia`;
}

function budgetDescription(body: Record<string, unknown>): string {
  const categories = Array.isArray(body['categories']) ? body['categories'] : [];
  const payers = Array.isArray(body['payers']) ? body['payers'] : [];
  return `${String(categories.length)} categorias, ${String(payers.length)} pagadores, realizado ${String(
    body['realizedCents'],
  )} centavos`;
}

function overviewDescription(body: Record<string, unknown>): string {
  const next = body['next'];
  const current = body['current'];
  const nameOf = (value: unknown): string => {
    if (typeof value === 'object' && value !== null) {
      const name: unknown = Reflect.get(value, 'name');
      return typeof name === 'string' ? name : 'sem nome';
    }
    return 'nenhuma';
  };
  return `próxima ${nameOf(next)}, em andamento ${nameOf(current)}`;
}

function tileDescription(body: Record<string, unknown>): string {
  const bytes = body['bytes'];
  return `${typeof bytes === 'number' ? String(bytes) : '?'} bytes`;
}

function agendaDescription(body: Record<string, unknown>): string {
  const items = Array.isArray(body['items']) ? body['items'] : [];
  const kinds = new Map<string, number>();
  for (const item of items) {
    if (typeof item === 'object' && item !== null) {
      const kind: unknown = Reflect.get(item, 'kind');
      if (typeof kind === 'string') kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
  }
  const parts = [...kinds.entries()].map(([kind, count]) => `${kind} ${String(count)}`);
  return `${String(items.length)} itens${parts.length === 0 ? '' : ` (${parts.join(', ')})`}`;
}

async function benchList(bench: Bench, counter: QueryCounter, seedValue: Seed): Promise<void> {
  say('Cenário 1 — GET /travel/trips (meta p95 < 100 ms)');
  const services = bench.vault.services;
  const base = `limit=${String(PAGE_SIZE)}`;
  await measure(
    bench,
    counter,
    'lista, primeira página (50, ordem por data)',
    `${API}/travel/trips?${base}`,
    () => services.travelTrips.list(bench.ctx, { limit: PAGE_SIZE, sort: 'date' }),
    listDescription,
    100,
  );

  let cursor: string | undefined;
  for (let page = 0; page < 4; page += 1) {
    const sample = await callSample(
      bench,
      `${API}/travel/trips?${base}${cursor === undefined ? '' : `&cursor=${encodeURIComponent(cursor)}`}`,
    );
    const next = sample.body['nextCursor'];
    if (typeof next !== 'string') {
      throw new Error(`A página ${String(page + 1)} não devolveu cursor.`);
    }
    cursor = next;
  }
  const middleCursor = cursor;
  if (middleCursor === undefined) throw new Error('Faltou o cursor da página do meio.');
  await measure(
    bench,
    counter,
    'lista, página do meio pelo cursor (página 5)',
    `${API}/travel/trips?${base}&cursor=${encodeURIComponent(middleCursor)}`,
    () =>
      services.travelTrips.list(bench.ctx, {
        limit: PAGE_SIZE,
        cursor: middleCursor,
        sort: 'date',
      }),
    listDescription,
    100,
  );
  await measure(
    bench,
    counter,
    `extra: busca por parada \`${seedValue.searchTerm}\``,
    `${API}/travel/trips?${base}&q=${encodeURIComponent(seedValue.searchTerm)}`,
    () =>
      services.travelTrips.list(bench.ctx, {
        limit: PAGE_SIZE,
        sort: 'date',
        q: seedValue.searchTerm,
      }),
    listDescription,
  );
  say(
    '  nota: a lista carrega, além da página, as paradas, as tags, as contagens e o progresso de ' +
      'checklist dela; a viagem em si vem do índice por data.',
  );
}

async function benchDetail(bench: Bench, counter: QueryCounter, seedValue: Seed): Promise<void> {
  say(
    `Cenário 2 — GET /travel/trips/{id} da viagem grande (${integer(BIG_EXPENSES)} gastos, ` +
      `${integer(BIG_ITEMS)} itens; meta p95 < 100 ms)`,
  );
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    'detalhe com paradas, orçamento, checklists e próxima reserva',
    `${API}/travel/trips/${seedValue.bigTripId}`,
    () => services.travelTrips.get(bench.ctx, seedValue.bigTripId),
    detailDescription,
    100,
  );
  await measure(
    bench,
    counter,
    'extra: reservas da viagem grande',
    `${API}/travel/trips/${seedValue.bigTripId}/reservations`,
    () => services.travelReservations.list(bench.ctx, seedValue.bigTripId, {}),
    (body) => `${String(Array.isArray(body['items']) ? body['items'].length : 0)} reservas`,
  );
}

async function benchItinerary(bench: Bench, counter: QueryCounter, seedValue: Seed): Promise<void> {
  say(
    `Cenário 3 — GET /travel/trips/{id}/itinerary da viagem grande ` +
      `(${integer(BIG_ITEMS)} itens em ${String(STOP_DAYS)} dias)`,
  );
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    'roteiro completo com dias, reservas derivadas e Sem dia',
    `${API}/travel/trips/${seedValue.bigTripId}/itinerary`,
    () => services.travelItinerary.days(bench.ctx, seedValue.bigTripId),
    itineraryDescription,
  );
}

async function benchBudget(bench: Bench, counter: QueryCounter, seedValue: Seed): Promise<void> {
  say(`Cenário 4 — GET /travel/trips/{id}/budget da viagem grande (meta p95 < 80 ms)`);
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    `orçamento com ${integer(BIG_EXPENSES)} gastos e ${String(seedValue.bigReservationCount)} reservas`,
    `${API}/travel/trips/${seedValue.bigTripId}/budget`,
    () => services.travelMoney.budget(bench.ctx, seedValue.bigTripId),
    budgetDescription,
    80,
  );
}

async function benchTile(bench: Bench, counter: QueryCounter): Promise<void> {
  say(
    `Cenário 5 — GET /api/v1/map/tiles/${String(TILE_Z)}/${String(TILE_X)}/${String(TILE_Y)} em cache (meta p95 < 30 ms)`,
  );
  const cache = await createMapCache({ dir: path.join(bench.dataDir, 'map-cache') });
  const fakeMaps = createFakeMapTileClient();
  const proxy = createMapProxyService({ client: fakeMaps.client, cache, online: () => true });
  const key = `tile:${String(TILE_Z)}/${String(TILE_X)}/${String(TILE_Y)}`;
  const warm = await cache.read(key);
  if (warm === null) {
    await proxy.tile(bench.ctx, TILE_Z, TILE_X, TILE_Y);
  }
  if (fakeMaps.callCount() !== 1) {
    throw new Error(`O fake de mapas foi chamado ${String(fakeMaps.callCount())} vezes.`);
  }
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    'tile já em cache no map-proxy (fonte falsa, sem rede)',
    `${API}/map/tiles/${String(TILE_Z)}/${String(TILE_X)}/${String(TILE_Y)}`,
    () => services.mapProxy.tile(bench.ctx, TILE_Z, TILE_X, TILE_Y),
    tileDescription,
    30,
  );
  if (fakeMaps.callCount() !== 1) {
    throw new Error(`A rota foi à fonte externa: ${String(fakeMaps.callCount())} chamadas.`);
  }
  say('  a fonte falsa foi chamada uma vez (para encher o cache) e a rota não a chamou de novo.');
}

async function benchOverview(bench: Bench, counter: QueryCounter): Promise<void> {
  say('Cenário 6 — GET /travel/trips/overview (cartão da Início)');
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    `cartão da Início com ${integer(TRIPS)} viagens`,
    `${API}/travel/trips/overview`,
    () => services.travelTrips.overview(bench.ctx),
    overviewDescription,
  );
}

async function benchAgenda(bench: Bench, counter: QueryCounter, seedValue: Seed): Promise<void> {
  say(`Cenário 7 — GET /agenda/feed com a fonte Viagens (mês de ${String(AGENDA_DAYS)} dias)`);
  const services = bench.vault.services;
  const range = `from=${String(seedValue.monthFrom)}&to=${String(seedValue.monthTo)}&limit=100`;
  await measure(
    bench,
    counter,
    'feed do mês só com `travel` (faixa, reservas e itens com hora)',
    `${API}/agenda/feed?${range}&sources=travel`,
    () =>
      services.agenda.feed(bench.ctx, {
        from: seedValue.monthFrom,
        to: seedValue.monthTo,
        limit: 100,
        sources: ['travel'],
      }),
    agendaDescription,
  );
  await measure(
    bench,
    counter,
    'extra: feed do mês com todas as fontes',
    `${API}/agenda/feed?${range}`,
    () =>
      services.agenda.feed(bench.ctx, {
        from: seedValue.monthFrom,
        to: seedValue.monthTo,
        limit: 100,
      }),
    agendaDescription,
  );
}

function serviceSamples(run: () => void, reps = DIAGNOSTIC_REPS): TimingStats {
  for (let index = 0; index < 5; index += 1) run();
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
    if (typeof row !== 'object' || row === null) {
      continue;
    }
    const detail: unknown = Reflect.get(row, 'detail');
    if (typeof detail === 'string') {
      details.push(detail);
    }
  }
  return details;
}

function benchDiagnostics(bench: Bench, access: SeedAccess, seedValue: Seed): void {
  say('Diagnóstico — peças isoladas do caminho (fora das metas)');
  const db = access.core.db;
  const services = bench.vault.services;

  printStats(
    `SQL: select das ${integer(TRIPS)} viagens`,
    serviceSamples(() => {
      db.select().from(travelTripsTable).where(isNull(travelTripsTable.deletedAt)).all();
    }),
  );
  printStats(
    `SQL: select das ${integer(TRIPS * 2)} paradas`,
    serviceSamples(() => {
      db.select().from(travelStopsTable).where(isNull(travelStopsTable.deletedAt)).all();
    }),
  );
  printStats(
    `SQL: select dos ${integer(BIG_ITEMS)} itens da viagem grande`,
    serviceSamples(() => {
      db.select()
        .from(travelItineraryItemsTable)
        .where(
          and(
            eq(travelItineraryItemsTable.tripId, seedValue.bigTripId),
            isNull(travelItineraryItemsTable.deletedAt),
          ),
        )
        .all();
    }),
  );
  printStats(
    `SQL: select dos ${integer(ITINERARY_ITEMS)} itens do cofre (referência, fora do caminho)`,
    serviceSamples(() => {
      db.select()
        .from(travelItineraryItemsTable)
        .where(isNull(travelItineraryItemsTable.deletedAt))
        .all();
    }),
  );
  printStats(
    `serviço list: primeira página (sem a rota)`,
    serviceSamples(() => {
      services.travelTrips.list(bench.ctx, { limit: PAGE_SIZE, sort: 'date' });
    }),
  );
  printStats(
    'serviço get: viagem grande (sem a rota)',
    serviceSamples(() => {
      services.travelTrips.get(bench.ctx, seedValue.bigTripId);
    }),
  );
  printStats(
    'serviço itinerary: viagem grande (sem a rota)',
    serviceSamples(() => {
      services.travelItinerary.days(bench.ctx, seedValue.bigTripId);
    }),
  );
  printStats(
    'serviço budget: viagem grande (sem a rota)',
    serviceSamples(() => {
      services.travelMoney.budget(bench.ctx, seedValue.bigTripId);
    }),
  );
  printStats(
    'serviço overview (sem a rota)',
    serviceSamples(() => {
      services.travelTrips.overview(bench.ctx);
    }),
  );
  printStats(
    'serviço agenda: feed do mês só com travel (sem a rota)',
    serviceSamples(() => {
      services.agenda.feed(bench.ctx, {
        from: seedValue.monthFrom,
        to: seedValue.monthTo,
        limit: 100,
        sources: ['travel'],
      });
    }),
  );

  const dateQuery = db
    .select()
    .from(travelTripsTable)
    .where(isNull(travelTripsTable.deletedAt))
    .orderBy(
      sql`coalesce((select min(s.start_day) from travel_stops s where s.trip_id = ${travelTripsTable.id} and s.deleted_at is null), ${travelTripsTable.startDay}, '9999-12-31') asc`,
      sql`${travelTripsTable.position} asc`,
      sql`${travelTripsTable.id} asc`,
    )
    .limit(PAGE_SIZE + 1);
  const stopsQuery = db
    .select()
    .from(travelStopsTable)
    .where(isNull(travelStopsTable.deletedAt))
    .orderBy(sql`${travelStopsTable.tripId} asc`, sql`${travelStopsTable.position} asc`);
  const expensesQuery = db
    .select({ category: travelExpensesTable.category, cents: sql<number>`sum(brl_cents)` })
    .from(travelExpensesTable)
    .where(
      and(
        eq(travelExpensesTable.tripId, seedValue.bigTripId),
        isNull(travelExpensesTable.deletedAt),
      ),
    )
    .groupBy(travelExpensesTable.category);

  say('');
  say('Planos consultados (EXPLAIN QUERY PLAN):');
  for (const line of planOf(access, dateQuery)) say(`  lista por data: ${line}`);
  for (const line of planOf(access, stopsQuery)) say(`  paradas: ${line}`);
  for (const line of planOf(access, expensesQuery)) say(`  gastos por categoria: ${line}`);
}

async function main(): Promise<void> {
  say('Cúpula — medições de Viagens (fase 8, 9.6, pista M)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('Rede: fetch bloqueado durante toda a medição; os clientes externos são os fakes de teste.');
  globalThis.fetch = () => Promise.reject(new Error('A medição de Viagens não usa rede.'));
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
      counts['trips'] === TRIPS &&
        counts['itinerary'] === ITINERARY_ITEMS &&
        counts['expenses'] === EXPENSES,
      `${integer(counts['trips'] ?? 0)} viagens, ${integer(counts['itinerary'] ?? 0)} itens e ` +
        `${integer(counts['expenses'] ?? 0)} gastos, esperado ${integer(TRIPS)}, ` +
        `${integer(ITINERARY_ITEMS)} e ${integer(EXPENSES)}`,
    );
    say('');

    if (only === 'todos' || only === 'lista') {
      await benchList(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'detalhe') {
      await benchDetail(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'roteiro') {
      await benchItinerary(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'orcamento') {
      await benchBudget(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'mapa') {
      await benchTile(bench, counter);
      say('');
    }
    if (only === 'todos' || only === 'inicio') {
      await benchOverview(bench, counter);
      say('');
    }
    if (only === 'todos' || only === 'agenda') {
      await benchAgenda(bench, counter, seeded);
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
