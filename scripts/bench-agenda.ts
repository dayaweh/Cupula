// Medições de desempenho da agenda — contrato da fase 2, seção 9.6 F3.
// Uso: node scripts/bench-agenda.ts
//
// Cofre real em pasta temporária (`os.tmpdir()`), aplicação montada com `createApp` e chamada por
// `app.request` (sem abrir porta): passa por toda a pilha real (sessão, validação Zod da rota,
// serviço de domínio, SQLite e expansão de RRULE). Nada aqui toca a pasta `data/` do repositório.
//
// Cenários (os números vão para `docs/medicoes/fase-2.md`):
// 1. `GET /agenda/feed` num mês cheio: 42 dias, ~770 ocorrências das quatro fontes;
// 2. `POST /tasks/:id/complete` numa tarefa recorrente (a recorrência rola depois de concluir);
// 3. job `agenda.reminder_horizon` com ~1.000 pendências: primeira rodada, reconciliação e
//    estado estável — pelo caminho público (`scheduler.enqueue` + `scheduler.tick`), num cofre
//    próprio para não contaminar as medições do feed.
import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import { createCupula, JOB_KINDS, silentLogger, userCtx } from '@cupula/domain';
import { API, call, cleanup, readJson, signedIn } from '../apps/server/src/test-helpers.ts';
import type { App } from '../apps/server/src/env.ts';

const DAY_MS = 24 * 60 * 60_000;
const MINUTE_MS = 60_000;
const TIME_ZONE = 'America/Sao_Paulo';

/** Janela do "mês cheio": 42 dias, o teto de uma visão de mês no contrato (6.4). */
const WINDOW_DAYS = 42;
/** Eventos com hora espalhados pela janela. */
const TIMED_EVENTS = 120;
/** Séries diárias (cada uma gera uma ocorrência por dia na janela). */
const DAILY_SERIES = 5;
/** Tarefas com prazo dentro da janela. */
const TASKS = 120;
/** Rotinas ativas todos os dias. */
const ROUTINES = 5;
/** Lembretes avulsos dentro da janela. */
const STANDALONE_REMINDERS = 120;
/** Repetições cronometradas da primeira página do feed. */
const FEED_READS = 60;
/** Caminhadas completas do feed (todas as páginas). */
const FEED_WALKS = 10;
/** Aquecimento, fora dos percentis. */
const WARMUP = 10;
/** Conclusões cronometradas de uma tarefa recorrente. */
const COMPLETIONS = 300;
/** Séries diárias com lembrete do cenário do horizonte (~1.020 ocorrências em 30 dias). */
const HORIZON_SERIES = 34;
/** Horizonte do job `agenda.reminder_horizon` (2.11 e 6.4). */
const REMINDER_HORIZON_DAYS = 30;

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
    `${label.padEnd(44)} n=${String(stats.n).padStart(3)}  ` +
      `p50 ${fixed(stats.p50).padStart(7)} ms  ` +
      `p95 ${fixed(stats.p95).padStart(7)} ms  ` +
      `p99 ${fixed(stats.p99).padStart(7)} ms  ` +
      `média ${fixed(stats.mean).padStart(7)} ms  ` +
      `máx ${fixed(stats.max).padStart(7)} ms`,
  );
}

/* ------------------------------------------------------------------------------------------------
 * HTTP
 * ---------------------------------------------------------------------------------------------- */

interface Api {
  readonly app: App;
  readonly cookie: string;
}

function recordOf(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Resposta não é objeto JSON.');
  }
  const copy: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) copy[key] = item;
  return copy;
}

function textOf(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') throw new Error(`Campo ${key} ausente ou não textual.`);
  return value;
}

function numberOf(record: Record<string, unknown>, key: string): number {
  const value = record[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Campo ${key} ausente ou não numérico.`);
  }
  return value;
}

function listOf(record: Record<string, unknown>, key: string): readonly unknown[] {
  const value = record[key];
  if (!Array.isArray(value)) throw new Error(`Campo ${key} não é lista.`);
  return value;
}

async function get(api: Api, target: string): Promise<Record<string, unknown>> {
  const response = await call(api.app, `${API}${target}`, { cookie: api.cookie });
  if (response.status !== 200) throw new Error(`GET ${target} => ${response.status}`);
  return readJson(response);
}

async function post(api: Api, target: string, body: unknown): Promise<Record<string, unknown>> {
  const response = await call(api.app, `${API}${target}`, { cookie: api.cookie, json: body });
  if (response.status !== 201 && response.status !== 200) {
    throw new Error(`POST ${target} => ${response.status}: ${await response.text()}`);
  }
  return readJson(response);
}

/** Cronometra uma chamada da rota até o corpo da resposta ser lido. */
async function timed(target: string, request: () => Promise<Response>): Promise<number> {
  const start = performance.now();
  const response = await request();
  if (response.status !== 200) throw new Error(`${target} => ${response.status}`);
  await response.text();
  return performance.now() - start;
}

/* ------------------------------------------------------------------------------------------------
 * Datas
 * ---------------------------------------------------------------------------------------------- */

function dayKeyOf(instant: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

/** Instante UTC de um dia de calendário mais uma hora de parede em São Paulo (UTC−3). */
function instantOf(day: string, hour: number, minute = 0): number {
  const parts = day.split('-');
  const wallClock = Date.UTC(
    Number(parts[0] ?? '0'),
    Number(parts[1] ?? '1') - 1,
    Number(parts[2] ?? '1'),
    hour,
    minute,
  );
  return wallClock + 3 * 60 * MINUTE_MS;
}

function addDays(day: string, amount: number): string {
  const parts = day.split('-');
  const date = new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  );
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------------------------------------
 * Semeadura do mês cheio
 * ---------------------------------------------------------------------------------------------- */

async function calendarId(api: Api): Promise<string> {
  const body = await get(api, '/calendars');
  const first = listOf(body, 'items')[0];
  if (first === undefined) throw new Error('O cofre não tem calendário.');
  return textOf(recordOf(first), 'id');
}

async function seedMonth(api: Api, today: string): Promise<void> {
  const calendar = await calendarId(api);

  for (let index = 0; index < TIMED_EVENTS; index += 1) {
    const day = addDays(today, Math.floor(index / 3));
    const hour = 8 + (index % 8);
    await post(api, '/events', {
      calendarId: calendar,
      title: `Evento ${String(index + 1)}`,
      startAt: instantOf(day, hour),
      endAt: instantOf(day, hour + 1),
      timeZone: TIME_ZONE,
      reminderMinutes: index % 4 === 0 ? [10] : [],
    });
  }

  for (let index = 0; index < DAILY_SERIES; index += 1) {
    await post(api, '/events', {
      calendarId: calendar,
      title: `Série ${String(index + 1)}`,
      startAt: instantOf(today, 18, index),
      endAt: instantOf(today, 19, index),
      timeZone: TIME_ZONE,
      rrule: `FREQ=DAILY;COUNT=${String(WINDOW_DAYS)}`,
      reminderMinutes: [10],
    });
  }

  for (let index = 0; index < TASKS; index += 1) {
    const day = addDays(today, index % WINDOW_DAYS);
    await post(api, '/tasks', {
      title: `Tarefa ${String(index + 1)}`,
      ...(index % 4 === 0 ? { dueAt: instantOf(day, 9 + (index % 10)) } : { dueDate: day }),
      priority: index % 3 === 0 ? 'high' : 'none',
    });
  }

  for (let index = 0; index < ROUTINES; index += 1) {
    const created = await post(api, '/routines', {
      title: `Rotina ${String(index + 1)}`,
      startTime: '07:00',
      durationMinutes: 30,
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      reminderOffsetMinutes: 10,
    });
    const id = textOf(created, 'id');
    const steps = await call(api.app, `${API}/routines/${id}/steps`, {
      method: 'PUT',
      cookie: api.cookie,
      json: { baseRevision: 1, steps: [{ title: 'Passo A' }, { title: 'Passo B' }] },
    });
    if (steps.status !== 200) throw new Error(`PUT /routines/:id/steps => ${steps.status}`);
    await steps.text();
  }

  for (let index = 0; index < STANDALONE_REMINDERS; index += 1) {
    const day = addDays(today, index % WINDOW_DAYS);
    await post(api, '/reminders', {
      title: `Lembrete ${String(index + 1)}`,
      dueAt: instantOf(day, 20),
    });
  }
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 1: feed do mês cheio
 * ---------------------------------------------------------------------------------------------- */

interface FeedWalk {
  readonly items: number;
  readonly pages: number;
  readonly truncated: boolean;
}

async function feedPage(
  api: Api,
  from: number,
  to: number,
  cursor: string | null,
): Promise<{ body: Record<string, unknown>; elapsed: number }> {
  const query =
    `/agenda/feed?from=${String(from)}&to=${String(to)}&limit=100` +
    (cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`);
  const start = performance.now();
  const response = await call(api.app, `${API}${query}`, { cookie: api.cookie });
  if (response.status !== 200) throw new Error(`GET /agenda/feed => ${response.status}`);
  const body = await readJson(response);
  return { body, elapsed: performance.now() - start };
}

async function walkFeed(api: Api, from: number, to: number): Promise<FeedWalk> {
  let cursor: string | null = null;
  let items = 0;
  let pages = 0;
  let truncated = false;
  for (let guard = 0; guard < 50; guard += 1) {
    const { body } = await feedPage(api, from, to, cursor);
    items += listOf(body, 'items').length;
    pages += 1;
    truncated = truncated || body['truncated'] === true;
    const next: unknown = body['nextCursor'];
    if (typeof next !== 'string' || next.length === 0) break;
    cursor = next;
  }
  return { items, pages, truncated };
}

async function benchFeed(api: Api): Promise<void> {
  const from = Date.now();
  const to = from + WINDOW_DAYS * DAY_MS;
  const walk = await walkFeed(api, from, to);

  for (let index = 0; index < WARMUP; index += 1) await feedPage(api, from, to, null);

  const firstPage: number[] = [];
  for (let index = 0; index < FEED_READS; index += 1) {
    const { elapsed } = await feedPage(api, from, to, null);
    firstPage.push(elapsed);
  }
  printStats('GET /agenda/feed — 1ª página (100 itens)', percentiles(firstPage));

  const walks: number[] = [];
  for (let index = 0; index < FEED_WALKS; index += 1) {
    const start = performance.now();
    await walkFeed(api, from, to);
    walks.push(performance.now() - start);
  }
  printStats(`GET /agenda/feed — caminhada (${String(walk.pages)} páginas)`, percentiles(walks));
  say(
    `  itens no mês cheio: ${integer(walk.items)} em ${String(walk.pages)} página(s), ` +
      `truncated=${walk.truncated ? 'true' : 'false'}`,
  );
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 2: concluir tarefa recorrente
 * ---------------------------------------------------------------------------------------------- */

async function benchComplete(api: Api, today: string): Promise<void> {
  const created = await post(api, '/tasks', {
    title: 'Tarefa recorrente medida',
    dueDate: today,
    rrule: 'FREQ=DAILY',
  });
  const id = textOf(created, 'id');
  let revision = numberOf(created, 'revision');

  for (let index = 0; index < WARMUP; index += 1) {
    const result = await post(api, `/tasks/${id}/complete`, { baseRevision: revision });
    revision = numberOf(recordOf(result['task']), 'revision');
  }

  const samples: number[] = [];
  for (let index = 0; index < COMPLETIONS; index += 1) {
    const elapsed = await timed('/tasks/:id/complete', () =>
      call(api.app, `${API}/tasks/${id}/complete`, {
        cookie: api.cookie,
        json: { baseRevision: revision },
      }),
    );
    samples.push(elapsed);
    revision += 1;
  }
  printStats('POST /tasks/:id/complete (recorrente)', percentiles(samples));
  const detail = await get(api, `/tasks/${id}`);
  say(
    `  depois de ${String(COMPLETIONS)} conclusões: dueDate=${String(detail['dueDate'])} ` +
      `revision=${String(detail['revision'])} status=${String(detail['status'])}`,
  );
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 3: horizonte de lembretes com ~1.000 pendências
 * ---------------------------------------------------------------------------------------------- */

async function benchHorizon(): Promise<void> {
  const dataDir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-horizonte-'));
  const vault = createCupula({
    dataDir,
    logger: silentLogger,
    testKdf: { memoryKiB: 8, iterations: 1, parallelism: 1 },
  });
  try {
    const grant = await vault.setup('senha de medição do horizonte');
    const ctx = userCtx(grant.userId, 'bench-horizonte', Date.now);
    const calendar = vault.services.calendars.ensureDefault(ctx);
    const today = dayKeyOf(Date.now());

    for (let index = 0; index < HORIZON_SERIES; index += 1) {
      vault.services.events.create(ctx, {
        calendarId: calendar.id,
        title: `Série do horizonte ${String(index + 1)}`,
        allDay: false,
        startAt: instantOf(today, 19, index % 60),
        endAt: instantOf(today, 20, index % 60),
        timeZone: TIME_ZONE,
        rrule: 'FREQ=DAILY',
        reminderMinutes: [10],
      });
    }

    const runJob = async (): Promise<number> => {
      vault.scheduler.enqueue(grant.userId, JOB_KINDS.agendaReminderHorizon, Date.now());
      const start = performance.now();
      await vault.scheduler.tick();
      return performance.now() - start;
    };

    const firstMs = await runJob();
    const secondMs = await runJob();
    const steady: number[] = [];
    for (let index = 0; index < 5; index += 1) steady.push(await runJob());

    const expected = HORIZON_SERIES * REMINDER_HORIZON_DAYS;
    say(
      `horizonte — 1ª rodada (cria ${integer(expected)} linhas): ${fixed(firstMs)} ms ` +
        `(${String(HORIZON_SERIES)} séries diárias × ${String(REMINDER_HORIZON_DAYS)} dias)`,
    );
    say(
      `horizonte — 2ª rodada (reconcilia ~${integer(expected)} pendentes): ` +
        `${fixed(secondMs)} ms`,
    );
    printStats('horizonte — rodadas seguintes (estado estável)', percentiles(steady));
  } finally {
    vault.close();
    rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

/* ------------------------------------------------------------------------------------------------
 * Execução
 * ---------------------------------------------------------------------------------------------- */

async function main(): Promise<void> {
  say('Cúpula — medições da agenda (fase 2, 9.6 F3)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('');

  const session = await signedIn();
  const api: Api = { app: session.app, cookie: session.cookie };
  const today = dayKeyOf(Date.now());

  say('Semeando o mês cheio…');
  const seedStart = performance.now();
  await seedMonth(api, today);
  say(`  ${fixed(performance.now() - seedStart)} ms para semear`);
  say('');

  await benchFeed(api);
  say('');
  await benchComplete(api, today);
  say('');
  await benchHorizon();
  say('');

  cleanup();
}

await main();
