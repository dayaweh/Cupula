// Medições de desempenho de metas e hábitos — contrato da fase 4, seções 9.5 (F3) e 6.4.
// Uso: node scripts/bench-habits.ts [stats|today|feed|extras|todos]
//
// Cada cenário abre um cofre novo em `os.tmpdir()` (nunca a pasta `data/`) com o cofre e os
// serviços de verdade: `createCupula`, senha de teste e KDF mínimo (o KDF só pesa no setup e
// no login). As leituras cronometradas passam por `app.request` (sem abrir porta), então a
// pilha é a real: Host, Origin, CSRF, sessão, validação Zod, serviço de domínio e SQLite. O
// caminho só-serviço também é medido para separar o custo do domínio do custo da rota. Nenhuma
// rede é usada.
//
// Cenários (os números vão para `docs/medicoes/fase-4.md`):
// 1. `GET /habits/:id/stats` com 3 anos de logs diários num hábito de quantidade (meta < 50 ms);
// 2. `GET /habits/today` com 100 hábitos ativos e logs da semana (meta < 30 ms; no máximo 3
//    consultas por chamada, 6.4);
// 3. `GET /agenda/feed` de um mês com 50 hábitos (meta < 80 ms);
// 4. extra: `GET /goals` com 200 metas (metade com fonte `habit`) e `refreshReminderHorizon`
//    com 100 hábitos com lembrete (tempo e `capped`).
//
// A contagem de consultas instrumenta `prepare` do driver (`better-sqlite3`): cada `.get()`,
// `.all()` e `.run()` do drizzle prepara a instrução antes de executar, então uma preparação é
// uma consulta. A instrumentação fica neste processo de medição, nunca no código do app.
import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  addDays,
  createCupula,
  dayStartMs,
  DEFAULT_TIME_ZONE,
  formatDay,
  JOB_KINDS,
  userCtx,
  weekdayOfDay,
} from '@cupula/domain';
import type { Ctx, Logger, Vault } from '@cupula/domain';
import type {
  GoalCreateInput,
  GoalListQuery,
  HabitCreateInput,
  HabitDetail,
  HabitStatsBucket,
  HabitStatsQuery,
} from '@cupula/contracts';
import { MIN_START_DAY } from '@cupula/contracts';
import { createApp } from '../apps/server/src/app.ts';
import type { App } from '../apps/server/src/env.ts';
import { API, call, readJson, sessionCookie } from '../apps/server/src/test-helpers.ts';

const PORT = 4317;
const PASSWORD = 'senha mestra de medição de hábitos';
/** Fuso padrão do produto (2.2): é nele que o servidor calcula o dia do usuário. */
const TIME_ZONE = DEFAULT_TIME_ZONE;

/** Janela de estatística do contrato (6.3): três anos, o teto de `LIMITS.habitStatsWindowDays`. */
const STATS_WINDOW_DAYS = 1_095;
/** Dias de log semeados no cenário 1: a janela inteira mais o dia de início. */
const STATS_LOG_DAYS = STATS_WINDOW_DAYS + 1;
/** Hábitos ativos do cenário 2 (o teto de 6.3). */
const TODAY_HABITS = 100;
/** Hábitos do feed do mês (9.5 F3). */
const FEED_HABITS = 50;
/** Metas do cenário extra (o teto de 6.3), metade alimentada por hábito. */
const GOALS = 200;
/** Hábitos com lembrete no horizonte (9.5 F3 e 2.9). */
const HORIZON_HABITS = 100;
/** Leituras cronometradas por cenário e aquecimento fora dos percentis. */
const REPS = 200;
const WARMUP = 10;
/** Rodadas extras do horizonte depois da primeira (estado estável). */
const HORIZON_ROUNDS = 3;
/** Dias de log semeados para os hábitos do cenário extra. */
const EXTRA_LOG_DAYS = 7;

/** KDF mínimo só para o setup/login não pesarem nas medições (o servidor nunca usa isto). */
const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 } as const;

/* ------------------------------------------------------------------------------------------------
 * Saída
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
  if (n === 0) throw new Error('Nenhuma amostra cronometrada.');
  const at = (p: number): number => {
    const index = Math.min(n - 1, Math.max(0, Math.ceil((p / 100) * n) - 1));
    return sorted[index] ?? 0;
  };
  let total = 0;
  for (const value of sorted) total += value;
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
    `${label.padEnd(52)} n=${String(stats.n).padStart(3)}  ` +
      `p50 ${fixed(stats.p50).padStart(8)} ms  ` +
      `p95 ${fixed(stats.p95).padStart(8)} ms  ` +
      `p99 ${fixed(stats.p99).padStart(8)} ms  ` +
      `média ${fixed(stats.mean).padStart(8)} ms  ` +
      `máx ${fixed(stats.max).padStart(8)} ms`,
  );
}

const metaResults: string[] = [];

/** Registra e imprime o veredito de uma checagem do contrato. */
function printCheck(label: string, passed: boolean, detail: string): void {
  const verdict = passed ? 'passou' : 'NÃO passou';
  say(`  contrato "${label}": ${detail} — ${verdict}`);
  metaResults.push(`${label}: ${detail} — ${verdict}`);
}

/** Veredito de uma meta de tempo do contrato (9.5 F3). */
function printMeta(label: string, p95: number, meta: number): void {
  printCheck(label, p95 < meta, `p95 ${fixed(p95)} ms, meta < ${String(meta)} ms`);
}

/* ------------------------------------------------------------------------------------------------
 * Contador de consultas SQL
 * ---------------------------------------------------------------------------------------------- */

/** Uma instrução que chega ao SQLite (o `prepare` do driver nunca recebe outro tipo de texto). */
const STATEMENT_PATTERN = /^\s*(?:select|insert|update|delete|with)\b/iu;

interface QueryCounter {
  reset(): void;
  read(): number;
}

/**
 * Instrumenta o `prepare` do driver para contar instruções. O drizzle chama `prepare` uma vez
 * por `.get()`/`.all()`/`.run()`, então o contador é o número de consultas SQL da chamada.
 */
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

/* ------------------------------------------------------------------------------------------------
 * Datas
 * ---------------------------------------------------------------------------------------------- */

/** Dia local de hoje no fuso do usuário, calculado pela função do domínio. */
function todayKey(): string {
  return formatDay(Date.now(), TIME_ZONE);
}

/** Primeiro dia do mês de `day` (`AAAA-MM-01`). */
function monthStartOf(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** Primeiro dia do mês seguinte: o fim exclusivo da janela de um mês. */
function nextMonthStartOf(day: string): string {
  const parts = day.split('-');
  const year = Number(parts[0] ?? '0');
  const month = Number(parts[1] ?? '1');
  return month === 12
    ? `${String(year + 1)}-01-01`
    : `${String(year)}-${String(month + 1).padStart(2, '0')}-01`;
}

/* ------------------------------------------------------------------------------------------------
 * Cofre + aplicação
 * ---------------------------------------------------------------------------------------------- */

interface Bench {
  readonly vault: Vault;
  readonly app: App;
  readonly cookie: string;
  readonly ctx: Ctx;
  readonly dataDir: string;
  close(): void;
}

/** Log de avisos: só para diagnóstico de medição (nunca sai no fluxo normal). */
const warnings: string[] = [];

const captureLogger: Logger = {
  info: () => undefined,
  warn: (message, fields) => {
    warnings.push(`${message} ${JSON.stringify(fields ?? {})}`);
  },
  error: () => undefined,
};

/** Cofre novo em pasta temporária, aplicação por cima e sessão aberta (sem porta). */
async function openBench(): Promise<Bench> {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-habits-'));
  const vault = createCupula({ dataDir, logger: captureLogger, testKdf: TEST_KDF });
  const app = createApp({
    vault,
    port: PORT,
    logger: captureLogger,
    version: '9.9.9',
    webDist: path.join(dataDir, 'sem-front'),
  });

  const grant = await vault.setup(PASSWORD);
  const login = await call(app, `${API}/auth/login`, { json: { password: PASSWORD } });
  if (login.status !== 200) throw new Error(`login de medição falhou (${login.status})`);
  const cookie = sessionCookie(login);
  const ctx = userCtx(grant.userId, 'bench-habits', Date.now);

  return {
    vault,
    app,
    cookie,
    ctx,
    dataDir,
    close(): void {
      vault.close();
      rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    },
  };
}

/* ------------------------------------------------------------------------------------------------
 * Semeadura pelos serviços de verdade
 * ---------------------------------------------------------------------------------------------- */

/** Dias da semana do grupo `weekdays` quando o cenário não pede outros. */
const DEFAULT_WEEKDAYS = [1, 3, 5] as const;

/** Campos de frequência da mistura `daily`/`weekdays`/`weekly` (2.4), ciclando pelo índice. */
function frequencyFields(
  index: number,
  weekdays: readonly number[] = DEFAULT_WEEKDAYS,
): Pick<HabitCreateInput, 'frequency' | 'daysOfWeek' | 'timesPerWeek'> {
  switch (index % 3) {
    case 1:
      return { frequency: 'weekdays', daysOfWeek: [...weekdays] };
    case 2:
      return { frequency: 'weekly', timesPerWeek: 3 };
    default:
      return { frequency: 'daily' };
  }
}

function createHabit(bench: Bench, input: HabitCreateInput): HabitDetail {
  return bench.vault.services.habits.create(bench.ctx, input);
}

/** Parâmetros comuns da semeadura de hábito, com um índice para a mistura de frequências. */
interface HabitSeed {
  readonly startDay: string;
  readonly index: number;
  /** Dias do grupo `weekdays`; o padrão é `[1, 3, 5]` (segunda, quarta e sexta). */
  readonly weekdays?: readonly number[];
  readonly reminderTime?: string;
}

/** Um hábito está agendado no dia pelo índice da mistura? Só o grupo `weekdays` filtra. */
function seedScheduled(seed: HabitSeed, day: string): boolean {
  if (seed.index % 3 !== 1) {
    return true;
  }
  return (seed.weekdays ?? DEFAULT_WEEKDAYS).includes(weekdayOfDay(day));
}

/** Hábito de quantidade com meta, unidade e incremento (3 L de água, 20 páginas). */
function quantityInput(title: string, seed: HabitSeed): HabitCreateInput {
  return {
    title,
    kind: 'quantity',
    target: 3,
    unit: 'L',
    step: 0.25,
    startDay: seed.startDay,
    ...frequencyFields(seed.index, seed.weekdays),
    ...(seed.reminderTime === undefined ? {} : { reminderTime: seed.reminderTime }),
  };
}

/** Hábito de caixa, metade da mistura do cenário 2. */
function checkInput(title: string, seed: HabitSeed): HabitCreateInput {
  return {
    title,
    kind: 'check',
    startDay: seed.startDay,
    ...frequencyFields(seed.index, seed.weekdays),
  };
}

function setLog(bench: Bench, habitId: string, day: string, value: number): void {
  bench.vault.services.habits.setLog(bench.ctx, habitId, day, value);
}

/** Valor determinístico do dia (sem aleatoriedade: duas rodadas medem o mesmo dado). */
function logValue(offset: number): number {
  return 1.75 + (offset % 6) * 0.25;
}

/* ------------------------------------------------------------------------------------------------
 * Amostras
 * ---------------------------------------------------------------------------------------------- */

interface RouteSample {
  readonly elapsed: number;
  readonly body: Record<string, unknown>;
}

/** Uma leitura pela rota real, cronometrada da requisição até o corpo ser lido. */
async function routeSample(bench: Bench, url: string): Promise<RouteSample> {
  const start = performance.now();
  const response = await call(bench.app, url, { cookie: bench.cookie });
  if (response.status !== 200) throw new Error(`GET ${url} => ${String(response.status)}`);
  const body = await readJson(response);
  return { elapsed: performance.now() - start, body };
}

function itemCount(body: Record<string, unknown>): number {
  const items = body['items'];
  return Array.isArray(items) ? items.length : 0;
}

/** `n` amostras cronometradas depois do aquecimento (que não entra nos percentis). */
async function collectSamples(
  run: () => Promise<RouteSample>,
  reps = REPS,
): Promise<{ samples: number[]; last: RouteSample }> {
  for (let index = 0; index < WARMUP; index += 1) await run();
  const samples: number[] = [];
  let last: RouteSample | undefined;
  for (let index = 0; index < reps; index += 1) {
    last = await run();
    samples.push(last.elapsed);
  }
  if (last === undefined) throw new Error('Nenhuma amostra foi coletada.');
  return { samples, last };
}

/** Repetições da chamada só-serviço, que serve de comparação com a rota. */
const SERVICE_REPS = 20;

/** Amostras cronometradas de uma chamada síncrona ao serviço (aquecimento fora). */
function collectServiceSamples(run: () => void, reps = SERVICE_REPS): number[] {
  for (let index = 0; index < WARMUP; index += 1) run();
  const samples: number[] = [];
  for (let index = 0; index < reps; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return samples;
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 1: estatística com 3 anos de logs diários
 * ---------------------------------------------------------------------------------------------- */

async function benchStats(): Promise<void> {
  say('Cenário 1 — GET /habits/:id/stats com 3 anos de logs diários (meta p95 < 50 ms)');
  const bench = await openBench();
  try {
    const today = todayKey();
    const startDay = addDays(today, -STATS_WINDOW_DAYS);
    const habit = createHabit(bench, {
      title: 'Água da medição de três anos',
      kind: 'quantity',
      target: 3,
      unit: 'L',
      step: 0.25,
      frequency: 'daily',
      startDay,
    });

    const seedStart = performance.now();
    for (let offset = 0; offset < STATS_LOG_DAYS; offset += 1) {
      setLog(bench, habit.id, addDays(startDay, offset), logValue(offset));
    }
    say(
      `  ${integer(STATS_LOG_DAYS)} registros diários semeados em ` +
        `${fixed(performance.now() - seedStart)} ms`,
    );
    say(`  janela: ${startDay} a ${today} (${String(STATS_WINDOW_DAYS)} dias)`);

    interface StatsVariant {
      readonly id: 'month' | 'dayService' | 'dayRoute' | 'weekRoute';
      readonly label: string;
      readonly bucket: HabitStatsBucket;
      readonly from: string;
      readonly viaRoute: boolean;
    }

    const variants: readonly StatsVariant[] = [
      {
        id: 'month',
        label: 'rota — 3 anos, balde mensal (37 pontos)',
        bucket: 'month',
        from: startDay,
        viaRoute: true,
      },
      {
        id: 'dayService',
        label: 'serviço — 3 anos, balde diário (1 096 pontos)',
        bucket: 'day',
        from: startDay,
        viaRoute: false,
      },
      {
        id: 'dayRoute',
        label: 'rota — 3 anos, balde diário (1 096 pontos)',
        bucket: 'day',
        from: startDay,
        viaRoute: true,
      },
      {
        id: 'weekRoute',
        label: 'rota — 1 ano, balde semanal (53 pontos, gráfico da tela)',
        bucket: 'week',
        from: addDays(today, -364),
        viaRoute: true,
      },
    ];

    const p95ById = new Map<string, number>();
    let pointCount = 0;
    for (const variant of variants) {
      const query: HabitStatsQuery = { from: variant.from, to: today, bucket: variant.bucket };
      const url =
        `${API}/habits/${habit.id}/stats?from=${variant.from}&to=${today}` +
        `&bucket=${variant.bucket}`;
      if (variant.viaRoute) {
        const { samples, last } = await collectSamples(() => routeSample(bench, url));
        const points = last.body['series'];
        pointCount = Array.isArray(points) ? points.length : pointCount;
        const stats = percentiles(samples);
        p95ById.set(variant.id, stats.p95);
        printStats(variant.label, stats);
        say(`  ${integer(pointCount)} pontos na série desta variante`);
      } else {
        // Serviço sem a rota: separa o custo do domínio do custo de HTTP + serialização.
        // Também com 200 repetições: é a variante "serviço equivalente" da tarefa.
        const samples = collectServiceSamples(() => {
          bench.vault.services.habits.stats(bench.ctx, habit.id, query);
        }, REPS);
        const stats = percentiles(samples);
        p95ById.set(variant.id, stats.p95);
        printStats(variant.label, stats);
        say(`  ${query.from} a ${today}: a resposta do serviço tem os mesmos pontos`);
      }
    }

    const monthP95 = p95ById.get('month');
    const dayRouteP95 = p95ById.get('dayRoute');
    if (monthP95 === undefined || dayRouteP95 === undefined) {
      throw new Error('Faltou a medição principal do cenário 1.');
    }
    printMeta('stats 3 anos, por mês, pela rota', monthP95, 50);
    printMeta('stats 3 anos, por dia, pela rota (pior caso)', dayRouteP95, 50);

    // Piso do dia de início (SEG-4-01): com `2000-01-01`, sequência e recorde varrem ~9 800
    // dias; antes do piso, `0100-01-01` fazia a mesma chamada varrer ~700 mil (~900 ms).
    const ancient = createHabit(bench, {
      title: 'Hábito desde 2000',
      kind: 'check',
      frequency: 'daily',
      startDay: MIN_START_DAY,
    });
    const ancientQuery: HabitStatsQuery = {
      from: addDays(today, -STATS_WINDOW_DAYS),
      to: today,
      bucket: 'day',
    };
    const ancientSamples = collectServiceSamples(() => {
      bench.vault.services.habits.stats(bench.ctx, ancient.id, ancientQuery);
    }, REPS);
    printStats(
      'serviço — início em 2000, 3 anos, balde diário (SEG-4-01)',
      percentiles(ancientSamples),
    );
  } finally {
    bench.close();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 2: hábitos do dia com 100 hábitos ativos
 * ---------------------------------------------------------------------------------------------- */

async function benchToday(counter: QueryCounter): Promise<void> {
  say('Cenário 2 — GET /habits/today com 100 hábitos ativos (meta p95 < 30 ms, 3 consultas)');
  const bench = await openBench();
  try {
    const today = todayKey();
    const startDay = addDays(today, -30);
    // O grupo `weekdays` inclui o dia de hoje (e outro dia da semana): os 100 hábitos ativos
    // ficam agendados hoje, que é o pior caso de `GET /habits/today` (o teto de 6.3).
    const todayWeekday = weekdayOfDay(today);
    const seeds: HabitSeed[] = [];
    const habitIds: string[] = [];
    for (let index = 0; index < TODAY_HABITS; index += 1) {
      const title = `Hábito do dia ${String(index + 1).padStart(3, '0')}`;
      const seed: HabitSeed = {
        startDay,
        index,
        weekdays: [todayWeekday, (todayWeekday + 2) % 7],
      };
      const input = index % 2 === 0 ? quantityInput(title, seed) : checkInput(title, seed);
      seeds.push(seed);
      habitIds.push(createHabit(bench, input).id);
    }

    // Logs da semana corrente (domingo a hoje, `weekStartsOn` padrão 0) nos dias agendados.
    const seedStart = performance.now();
    const weekStart = addDays(today, -todayWeekday);
    let seededLogs = 0;
    for (const [index, habitId] of habitIds.entries()) {
      const seed = seeds[index];
      if (seed === undefined) throw new Error('Semente do cenário 2 ausente.');
      for (let day = weekStart; day <= today; day = addDays(day, 1)) {
        if (!seedScheduled(seed, day)) {
          continue;
        }
        const value = index % 2 === 0 ? logValue(index + seededLogs) : 1;
        setLog(bench, habitId, day, value);
        seededLogs += 1;
      }
    }
    say(
      `  ${String(TODAY_HABITS)} hábitos e ${integer(seededLogs)} registros da semana em ` +
        `${fixed(performance.now() - seedStart)} ms`,
    );

    const url = `${API}/habits/today`;
    const { samples, last } = await collectSamples(() => routeSample(bench, url));
    printStats('GET /habits/today (100 ativos, logs da semana)', percentiles(samples));
    say(`  itens devolvidos: ${String(itemCount(last.body))}`);

    // Consultas por chamada: no serviço (o número do contrato, 6.4) e na rota inteira.
    // Uma chamada aquece o cache de preferências (SEG-4-07): depois dela, o fuso não custa
    // consulta nenhuma e o número medido é o do estado normal de uma sessão.
    bench.vault.services.habits.today(bench.ctx);
    counter.reset();
    const service = bench.vault.services.habits.today(bench.ctx);
    const serviceQueries = counter.read();
    const serviceStats = percentiles(
      collectServiceSamples(() => {
        bench.vault.services.habits.today(bench.ctx);
      }),
    );

    counter.reset();
    const route = await routeSample(bench, url);
    const routeQueries = counter.read();

    printStats('serviço habits.today (sem a rota)', serviceStats);
    say(
      `  consultas por chamada: serviço ${String(serviceQueries)} ` +
        `(hábitos 1 + logs do dia 1 + logs da semana 1 + fuso ` +
        `${String(Math.max(0, serviceQueries - 3))}), rota inteira ${String(routeQueries)} ` +
        `(sessão e cabeçalhos entram aqui)`,
    );
    say(
      `  itens: ${String(service.items.length)} no serviço, ` +
        `${String(itemCount(route.body))} na rota`,
    );
    printMeta('habits/today com 100 hábitos', percentiles(samples).p95, 30);
    printCheck(
      'consultas em GET /habits/today',
      serviceQueries <= 3,
      `${String(Math.min(3, serviceQueries))} do contrato (hábitos, logs do dia e logs da ` +
        `semana) + ${String(Math.max(0, serviceQueries - 3))} de fuso ` +
        `(total ${String(serviceQueries)})`,
    );
  } finally {
    bench.close();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 3: feed da agenda de um mês com 50 hábitos
 * ---------------------------------------------------------------------------------------------- */

interface FeedWalk {
  readonly pages: number;
  readonly items: number;
  readonly truncated: boolean;
  readonly elapsed: number;
}

/** Caminhada completa pela janela (cursor até o fim), como a tela faria com "carregar mais". */
async function feedWalk(bench: Bench, from: number, to: number): Promise<FeedWalk> {
  const start = performance.now();
  let cursor: string | null = null;
  let pages = 0;
  let items = 0;
  let truncated = false;
  for (let guard = 0; guard < 20; guard += 1) {
    const suffix = cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`;
    const sample = await routeSample(
      bench,
      `${API}/agenda/feed?from=${String(from)}&to=${String(to)}&limit=100${suffix}`,
    );
    pages += 1;
    items += itemCount(sample.body);
    truncated = truncated || sample.body['truncated'] === true;
    const next = sample.body['nextCursor'];
    if (typeof next !== 'string' || next.length === 0) break;
    cursor = next;
  }
  return { pages, items, truncated, elapsed: performance.now() - start };
}

async function benchFeed(): Promise<void> {
  say('Cenário 3 — GET /agenda/feed de um mês com 50 hábitos (meta p95 < 80 ms)');
  const bench = await openBench();
  try {
    const today = todayKey();
    const monthStart = monthStartOf(today);
    const nextMonthStart = nextMonthStartOf(today);
    const startDay = addDays(monthStart, -30);
    const seeds: HabitSeed[] = [];
    const habitIds: string[] = [];
    for (let index = 0; index < FEED_HABITS; index += 1) {
      const title = `Hábito do feed ${String(index + 1).padStart(3, '0')}`;
      const seed: HabitSeed = { startDay, index };
      const input = index % 2 === 0 ? quantityInput(title, seed) : checkInput(title, seed);
      seeds.push(seed);
      habitIds.push(createHabit(bench, input).id);
    }

    const seedStart = performance.now();
    let seededLogs = 0;
    for (const [index, habitId] of habitIds.entries()) {
      const seed = seeds[index];
      if (seed === undefined) throw new Error('Semente do cenário 3 ausente.');
      for (let day = monthStart; day <= today; day = addDays(day, 1)) {
        if (!seedScheduled(seed, day)) {
          continue;
        }
        setLog(bench, habitId, day, logValue(index + seededLogs));
        seededLogs += 1;
      }
    }
    say(
      `  ${String(FEED_HABITS)} hábitos e ${integer(seededLogs)} registros do mês em ` +
        `${fixed(performance.now() - seedStart)} ms`,
    );

    const from = dayStartMs(monthStart, TIME_ZONE);
    const to = dayStartMs(nextMonthStart, TIME_ZONE);
    const url = `${API}/agenda/feed?from=${String(from)}&to=${String(to)}&limit=100`;
    const { samples, last } = await collectSamples(() => routeSample(bench, url));
    printStats('GET /agenda/feed — 1ª página (100 itens)', percentiles(samples));
    say(
      `  janela ${monthStart} a ${nextMonthStart} (fim exclusivo) · ` +
        `1ª página com ${String(itemCount(last.body))} itens · ` +
        `truncated=${String(last.body['truncated'] === true)}`,
    );

    const walks: number[] = [];
    let lastWalk: FeedWalk | undefined;
    for (let index = 0; index < 10; index += 1) {
      lastWalk = await feedWalk(bench, from, to);
      walks.push(lastWalk.elapsed);
    }
    if (lastWalk !== undefined) {
      say(
        `  caminhada completa: ${String(lastWalk.pages)} páginas, ` +
          `${integer(lastWalk.items)} itens, truncated=${String(lastWalk.truncated)}`,
      );
    }
    printStats('GET /agenda/feed — caminhada completa', percentiles(walks));
    printMeta('feed de um mês com 50 hábitos', percentiles(samples).p95, 80);
  } finally {
    bench.close();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 4: metas com 200 itens e horizonte com 100 hábitos
 * ---------------------------------------------------------------------------------------------- */

interface HorizonRun {
  readonly elapsed: number;
  readonly ran: number;
  readonly failed: number;
  readonly lastError: string | null;
}

/** Executa o job do horizonte pelo caminho público (`enqueue` + `tick`), como o agendador. */
async function runHorizon(bench: Bench): Promise<HorizonRun> {
  bench.vault.scheduler.enqueue(bench.ctx.userId, JOB_KINDS.agendaReminderHorizon, Date.now());
  const start = performance.now();
  const tick = await bench.vault.scheduler.tick();
  const elapsed = performance.now() - start;
  const jobs = bench.vault.scheduler.list(bench.ctx, { limit: 100 }).items;
  const failedJob = jobs.find(
    (job) => job.kind === JOB_KINDS.agendaReminderHorizon && job.lastError !== null,
  );
  return {
    elapsed,
    ran: tick.ran,
    failed: tick.failed,
    lastError: failedJob?.lastError ?? null,
  };
}

async function benchExtras(counter: QueryCounter): Promise<void> {
  say('Cenário 4 — extras: GET /goals com 200 metas e horizonte com 100 hábitos');

  const bench = await openBench();
  try {
    // A rodada inicial do agendador roda as tarefas padrão (todas vencem na abertura do
    // cofre) antes da semeadura: depois dela, só o job enfileirado por nós fica vencido.
    const preTick = await bench.vault.scheduler.tick();
    say(
      `  aquecimento do agendador: ${String(preTick.ran)} tarefas padrão em cofre vazio ` +
        `(${String(preTick.failed)} falhas)`,
    );

    const today = todayKey();
    const startDay = addDays(today, -30);
    const habitIds: string[] = [];
    for (let index = 0; index < HORIZON_HABITS; index += 1) {
      const title = `Hábito do extra ${String(index + 1).padStart(3, '0')}`;
      const reminderTime = `${String(6 + (index % 12)).padStart(2, '0')}:${String(index % 60).padStart(2, '0')}`;
      habitIds.push(createHabit(bench, quantityInput(title, { startDay, index, reminderTime })).id);
    }

    const seedStart = performance.now();
    for (const [index, habitId] of habitIds.entries()) {
      for (let offset = EXTRA_LOG_DAYS - 1; offset >= 0; offset -= 1) {
        setLog(bench, habitId, addDays(today, -offset), logValue(index + offset));
      }
    }

    let checkins = 0;
    for (let index = 0; index < GOALS / 2; index += 1) {
      const habitId = habitIds[index];
      if (habitId === undefined) throw new Error('Hábito do extra ausente.');
      const habitGoal: GoalCreateInput = {
        title: `Meta de hábito ${String(index + 1).padStart(3, '0')}`,
        kind: 'numeric',
        source: 'habit',
        habitId,
        habitMetric: index % 2 === 0 ? 'sum' : 'days',
        unit: 'L',
        startValue: 0,
        targetValue: 600,
        startDay,
        dueDay: addDays(today, 30),
      };
      bench.vault.services.goals.create(bench.ctx, habitGoal);
    }
    for (let index = 0; index < GOALS / 2; index += 1) {
      const manualGoal: GoalCreateInput = {
        title: `Meta manual ${String(index + 1).padStart(3, '0')}`,
        kind: 'numeric',
        source: 'manual',
        unit: 'páginas',
        startValue: 0,
        targetValue: 600,
        startDay: addDays(today, -60),
        dueDay: addDays(today, 30),
      };
      const goal = bench.vault.services.goals.create(bench.ctx, manualGoal);
      for (let step = 1; step <= 5; step += 1) {
        bench.vault.services.goals.addCheckin(bench.ctx, goal.id, {
          day: addDays(today, -60 + step * 10),
          value: step * 40,
        });
        checkins += 1;
      }
    }
    say(
      `  ${String(HORIZON_HABITS)} hábitos, ${String(GOALS)} metas e ${integer(checkins)} ` +
        `registros de progresso em ${fixed(performance.now() - seedStart)} ms`,
    );

    const goalQuery: GoalListQuery = { archived: false };
    const goalsRun = await collectSamples(() => routeSample(bench, `${API}/goals`));
    printStats('GET /goals (200 metas, 100 com fonte habit)', percentiles(goalsRun.samples));
    say(`  metas devolvidas: ${String(itemCount(goalsRun.last.body))}`);

    counter.reset();
    const list = bench.vault.services.goals.list(bench.ctx, goalQuery);
    const serviceQueries = counter.read();
    const serviceStats = percentiles(
      collectServiceSamples(() => {
        bench.vault.services.goals.list(bench.ctx, goalQuery);
      }),
    );

    counter.reset();
    const route = await routeSample(bench, `${API}/goals`);
    const routeQueries = counter.read();

    printStats('serviço goals.list (sem a rota)', serviceStats);
    say(
      `  consultas por chamada: serviço ${String(serviceQueries)} para ` +
        `${String(list.items.length)} metas (1 da lista + 1 dos marcos + 1 de fuso + 1 dos ` +
        `check-ins + 1 dos hábitos + 1 dos logs, em lote), rota inteira ${String(routeQueries)}`,
    );
    say(
      `  itens: ${String(list.items.length)} no serviço, ` +
        `${String(itemCount(route.body))} na rota · ` +
        `${fixed(serviceStats.p50 / Math.max(1, list.items.length))} ms por meta no p50`,
    );
    // REV-4-07: o número não cresce com o número de metas (antes eram 701 para 200 metas).
    printCheck(
      'consultas em GET /goals com 200 metas',
      serviceQueries <= 7,
      `${String(serviceQueries)} no serviço e ${String(routeQueries)} na rota, constante ` +
        `(antes 701 / 702)`,
    );

    // Horizonte: 7 dias por hábito (divergência registrada da 2.9, SEG-4-06); a rodada cabe
    // no teto de 2 000 pendentes, então `capped` deve ser falso.
    const first = await runHorizon(bench);
    const capped = first.lastError !== null && first.lastError.includes('atingiu');
    say(
      `  horizonte — 1ª rodada: ${fixed(first.elapsed)} ms · ran=${String(first.ran)} · ` +
        `failed=${String(first.failed)} · capped=${String(capped)}`,
    );
    if (first.lastError !== null) say(`    lastError: ${first.lastError}`);

    const rounds: number[] = [];
    for (let index = 0; index < HORIZON_ROUNDS; index += 1) {
      const round = await runHorizon(bench);
      rounds.push(round.elapsed);
      const roundCapped = round.lastError !== null && round.lastError.includes('atingiu');
      say(
        `  horizonte — rodada ${String(index + 2)}: ${fixed(round.elapsed)} ms · ` +
          `capped=${String(roundCapped)}`,
      );
    }
    printStats('agenda.reminder_horizon — estado estável', percentiles(rounds));
  } finally {
    bench.close();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Execução
 * ---------------------------------------------------------------------------------------------- */

async function main(): Promise<void> {
  say('Cúpula — medições de metas e hábitos (fase 4, 9.5 F3)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('');

  // Antes de qualquer cofre: o contador é do processo de medição, nunca do app.
  const counter = installQueryCounter();

  // `node scripts/bench-habits.ts <cenário>` roda um só, para ajustar sem repetir tudo.
  const only = process.argv[2] ?? 'todos';
  if (only === 'todos' || only === 'stats') await benchStats();
  if (only === 'stats') return;
  say('');
  if (only === 'todos' || only === 'today') await benchToday(counter);
  if (only === 'today') return;
  say('');
  if (only === 'todos' || only === 'feed') await benchFeed();
  if (only === 'feed') return;
  say('');
  if (only === 'todos' || only === 'extras') await benchExtras(counter);
  if (only === 'extras') return;

  say('');
  say('Metas do contrato (9.5 F3 e 6.4):');
  for (const result of metaResults) say(`  ${result}`);
  if (warnings.length > 0) {
    say('');
    say(`Avisos do cofre durante a medição: ${String(warnings.length)}`);
    for (const warning of warnings.slice(-5)) say(`  ${warning}`);
  }
  say('');
  say('Tudo em cofre temporário com os serviços reais: nenhuma rede, nada em `data/`.');
}

await main();
