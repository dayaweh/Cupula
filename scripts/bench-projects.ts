// Medições de desempenho de Projetos — contrato da fase 6, seção 9.5 (F3) e 6.5 (tetos).
// Uso: node scripts/bench-projects.ts [quadro|detalhe|agenda|metas|bloco|diagnostico|todos]
//
// Cada execução abre um cofre novo em `os.tmpdir()` (nunca a pasta `data/`) e mede as rotas
// reais por `app.request` (sem abrir porta): Host, Origin, CSRF, sessão, validação Zod, serviço
// de domínio e SQLite. Nenhuma rede é usada e a pasta temporária é apagada no fim.
//
// Conjunto semeado (9.5 F3 e 6.5): 200 projetos em duas cúpulas (o teto é 100 por cúpula), um
// deles com 1 000 tarefas e 50 marcos, 50 000 tarefas de primeiro nível no total, 50 metas de
// fonte `project` e blocos de tempo no projeto de detalhe. Tudo entra pelos serviços reais
// (`ProjectsService`, `TasksService`, `GoalsService` e `TasksService.createTimeBlock`); a única
// leitura por fora é a contagem final, para conferir a semeadura.
//
// Cenários (metas de 9.5 F3, números em `docs/medicoes/fase-6.md`):
// 1. `GET /projects?view=board` em cada cúpula (meta p95 < 120 ms);
// 2. `GET /projects/{id}` e `GET /projects/{id}/tasks` do projeto com 1 000 tarefas (p95 < 100 ms);
// 3. `GET /projects/{id}/agenda` e `GET /agenda/feed` em 62 dias, com a fonte Projetos e os
//    blocos (p95 < 80 ms);
// 4. `GET /goals` com 50 metas de fonte `project` — o `readMany` (p95 < 50 ms);
// 5. `POST /tasks/{id}/time-blocks` (p95 < 50 ms);
// 6. diagnóstico — lista, arquivo, visão Tarefas por cursor, overview, serviço sem a rota e o
//    filtro do quadro, todos fora das metas.
//
// A contagem de consultas instrumenta o `prepare` do driver (`better-sqlite3`): o drizzle
// prepara uma instrução por `.get()`/`.all()`/`.run()`, então uma preparação é uma consulta. A
// instrumentação fica neste processo de medição, nunca no código do app.
import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { sql } from 'drizzle-orm';
import type { AnySQLiteTable } from 'drizzle-orm/sqlite-core';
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
import type { GoalCreateInput, ProjectCreateInput } from '@cupula/contracts';
import { goals, projectMilestones, projects, tasks } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { rawHandle } from '../packages/domain/src/test-helpers.ts';
import { createApp } from '../apps/server/src/app.ts';
import type { App } from '../apps/server/src/env.ts';
import { API, call, readJson, sessionCookie } from '../apps/server/src/test-helpers.ts';

const PORT = 4317;
const PASSWORD = 'senha mestra de medição de projetos';
const TIME_ZONE = DEFAULT_TIME_ZONE;
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Tetos do contrato 6.5 que definem a forma do conjunto. */
const PROJECTS = 200;
const PROJECTS_PER_CUPOLA = 100;
const TASKS = 50_000;
const DETAIL_TASKS = 1_000;
const DETAIL_MILESTONES = 50;
const MILESTONES_PER_PROJECT = 5;
const PROJECT_GOALS = 50;
const COMPLETIONS_PER_GOAL = 10;
const DETAIL_COMPLETIONS = 100;
const BLOCKS = 200;
const AGENDA_DAYS = 62;
const TASK_HISTORY_DAYS = 1_095;

/** Leituras cronometradas por cenário e aquecimento fora dos percentis. */
const REPS = 200;
const WARMUP = 10;
/** Criação de bloco também é 200 medidas: cada uma grava uma linha nova, como na tela. */
const BLOCK_REPS = 200;
const BLOCK_WARMUP = 10;
/** Página da visão Tarefas: o padrão do contrato (100 por página). */
const TASK_PAGE_SIZE = 100;

const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 } as const;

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
  const dataDir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-projects-'));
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
  if (login.status !== 200) throw new Error(`login de medição falhou (${String(login.status)})`);
  const cookie = sessionCookie(login);
  const ctx = userCtx(grant.userId, 'bench-projects', Date.now);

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

interface SeedAccess {
  counts(): Record<string, number>;
  close(): void;
}

async function openSeedAccess(dataDir: string): Promise<SeedAccess> {
  const handle = await rawHandle(dataDir, PASSWORD);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir,
    fileStore: new DiskFileStore(path.join(dataDir, 'files-bench-projects')),
    filesKey: Buffer.alloc(32, 41),
    dbKey: Buffer.alloc(32, 42),
    logger: captureLogger,
    now: Date.now,
  });
  return {
    counts(): Record<string, number> {
      const count = (table: AnySQLiteTable): number => {
        const row = core.db
          .select({ n: sql<number>`count(*)` })
          .from(table)
          .get();
        return row?.n ?? 0;
      };
      return {
        projects: count(projects),
        tasks: count(tasks),
        milestones: count(projectMilestones),
        goals: count(goals),
      };
    },
    close(): void {
      handle.close();
    },
  };
}

interface Seed {
  readonly today: string;
  readonly from: number;
  readonly to: number;
  readonly personalCupolaId: string;
  readonly secondCupolaId: string;
  readonly detailProjectId: string;
  readonly detailTaskId: string;
  readonly goalProjectIds: readonly string[];
  readonly totalTasks: number;
}

function taskCountsOf(): number[] {
  const counts: number[] = [DETAIL_TASKS];
  const other = PROJECTS - 1;
  const base = Math.floor((TASKS - DETAIL_TASKS) / other);
  const remainder = (TASKS - DETAIL_TASKS) % other;
  for (let index = 1; index < PROJECTS; index += 1) {
    counts.push(base + (index <= remainder ? 1 : 0));
  }
  return counts;
}

function seed(bench: Bench, access: SeedAccess): Seed {
  const services = bench.vault.services;
  const ctx = bench.ctx;
  const today = formatDay(ctx.now(), TIME_ZONE);
  const seedStart = performance.now();
  const counts = taskCountsOf();
  if (counts.reduce((sum, value) => sum + value, 0) !== TASKS) {
    throw new Error('A distribuição de tarefas por projeto não fecha em 50 000.');
  }

  const cupolaList = services.cupolas.list(ctx).items;
  const personal = cupolaList.find((item) => item.isPersonal);
  if (personal === undefined) throw new Error('O cofre de medição abriu sem cúpula pessoal.');
  const second = services.cupolas.create(ctx, { name: 'Casa' });
  const cupolas = [personal.id, second.id];
  const statuses = cupolas.map((cupolaId) => services.projectStatuses.list(ctx, cupolaId).items);
  const palette = (index: number) =>
    (['blue', 'violet', 'amber', 'orange', 'green', 'red'] as const)[index % 6] ?? 'blue';

  const projectIds: string[] = [];
  const taskIdsByProject: string[][] = [];
  const detailTaskIds: string[] = [];
  let taskCount = 0;

  for (let index = 0; index < PROJECTS; index += 1) {
    const cupolaIndex = index < PROJECTS_PER_CUPOLA ? 0 : 1;
    const cupolaId = cupolas[cupolaIndex] ?? personal.id;
    const cupolaStatuses = statuses[cupolaIndex] ?? [];
    const status = cupolaStatuses[index % cupolaStatuses.length];
    if (status === undefined) throw new Error('A cúpula de medição ficou sem status.');
    const input: ProjectCreateInput = {
      cupolaId,
      statusId: status.id,
      name: `Projeto ${String(index + 1).padStart(3, '0')}`,
      description: `Conjunto de medição ${String(index + 1).padStart(3, '0')}`,
      palette: palette(index),
      priority: index % 4 === 0 ? 'high' : index % 4 === 1 ? 'medium' : 'none',
      startDay: addDays(today, -120),
      // Todos os prazos caem na janela de 62 dias: é o pior caso da fonte Projetos.
      dueDay: addDays(today, index % AGENDA_DAYS),
    };
    const project = services.projects.create(ctx, input);
    projectIds.push(project.id);
    taskIdsByProject.push([]);

    const milestones = index === 0 ? DETAIL_MILESTONES : MILESTONES_PER_PROJECT;
    const milestoneIds: string[] = [];
    for (let step = 0; step < milestones; step += 1) {
      const milestone = services.projects.addMilestone(ctx, project.id, {
        title: `Marco ${String(step + 1).padStart(2, '0')}`,
        day: addDays(today, (step * 7 + index) % AGENDA_DAYS),
      });
      milestoneIds.push(milestone.id);
    }

    const total = counts[index] ?? 0;
    for (let step = 0; step < total; step += 1) {
      const milestoneId =
        step % 3 === 0 ? null : (milestoneIds[step % milestoneIds.length] ?? null);
      const day =
        index === 0
          ? addDays(today, step % AGENDA_DAYS)
          : addDays(
              today,
              -TASK_HISTORY_DAYS + Math.floor((step * TASK_HISTORY_DAYS) / Math.max(1, total)),
            );
      const task = services.tasks.create(ctx, {
        title: `Tarefa ${String(index + 1).padStart(3, '0')}-${String(step + 1).padStart(4, '0')}`,
        projectId: project.id,
        ...(milestoneId === null ? {} : { milestoneId }),
        ...(step % 7 === 0
          ? { dueAt: dayStartMs(day, TIME_ZONE) + 14 * HOUR_MS }
          : { dueDate: day }),
        priority: step % 5 === 0 ? 'medium' : 'none',
        ...(step % 4 === 0 ? { estimateMinutes: 45 } : {}),
      });
      taskIdsByProject[index]?.push(task.id);
      taskCount += 1;
      if (index === 0) detailTaskIds.push(task.id);
    }

    if ((index + 1) % 25 === 0) {
      say(
        `  semeadura: ${String(index + 1)} projetos e ` +
          `${integer(taskCount)} tarefas em ` +
          `${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  const goalProjectIds = projectIds.slice(0, PROJECT_GOALS);
  for (const index of goalProjectIds.keys()) {
    const ids = taskIdsByProject[index] ?? [];
    for (const taskId of ids.slice(0, COMPLETIONS_PER_GOAL)) {
      services.tasks.complete(ctx, taskId, { baseRevision: 1 });
    }
  }
  for (const taskId of detailTaskIds.slice(COMPLETIONS_PER_GOAL, DETAIL_COMPLETIONS)) {
    services.tasks.complete(ctx, taskId, { baseRevision: 1 });
  }

  for (let index = 0; index < PROJECT_GOALS; index += 1) {
    const projectId = goalProjectIds[index];
    if (projectId === undefined) throw new Error('Faltou projeto para a meta de medição.');
    const goal: GoalCreateInput = {
      title: `Concluir tarefas do projeto ${String(index + 1).padStart(2, '0')}`,
      kind: 'numeric',
      source: 'project',
      projectId,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 100,
      startDay: addDays(today, -90),
      dueDay: addDays(today, 90),
    };
    services.goals.create(ctx, goal);
  }

  const calendar =
    services.calendars.list(ctx).items.find((item) => item.origin === 'local') ??
    services.calendars.create(ctx, { name: 'Pessoal', palette: 'blue', isDefault: true });
  for (let index = 0; index < BLOCKS; index += 1) {
    const taskId = detailTaskIds[index];
    if (taskId === undefined) throw new Error('Faltou tarefa para o bloco de medição.');
    const day = addDays(today, index % AGENDA_DAYS);
    const startAt = dayStartMs(day, TIME_ZONE) + 14 * HOUR_MS;
    services.tasks.createTimeBlock(ctx, taskId, {
      startAt,
      endAt: startAt + 60 * MINUTE_MS,
      calendarId: calendar.id,
    });
  }

  const seeded = access.counts();
  say(
    `  semeadura: 2 cúpulas, ${String(PROJECTS)} projetos, ` +
      `${String(DETAIL_MILESTONES)} marcos no projeto de detalhe e ` +
      `${String(MILESTONES_PER_PROJECT)} nos demais, ${String(PROJECT_GOALS)} metas de fonte ` +
      `projeto e ${String(BLOCKS)} blocos em ${fixed(performance.now() - seedStart)} ms`,
  );
  say(
    `  ${integer(seeded['tasks'] ?? 0)} tarefas vivas (teto do contrato: ` +
      `${integer(TASKS)}), ${String(seeded['projects'] ?? 0)} projetos, ` +
      `${String(seeded['milestones'] ?? 0)} marcos, ${String(seeded['goals'] ?? 0)} metas`,
  );

  const from = dayStartMs(today, TIME_ZONE);
  const to = dayStartMs(addDays(today, AGENDA_DAYS), TIME_ZONE);
  const detailProjectId = projectIds[0];
  const detailTaskId = detailTaskIds[DETAIL_COMPLETIONS];
  if (detailProjectId === undefined || detailTaskId === undefined) {
    throw new Error('O projeto de detalhe não foi semeado.');
  }

  return {
    today,
    from,
    to,
    personalCupolaId: personal.id,
    secondCupolaId: second.id,
    detailProjectId,
    detailTaskId,
    goalProjectIds,
    totalTasks: seeded['tasks'] ?? 0,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Amostras
 * ---------------------------------------------------------------------------------------------- */

interface Sample {
  readonly elapsed: number;
  readonly body: Record<string, unknown>;
}

async function callSample(
  bench: Bench,
  target: string,
  options: { method?: string; json?: unknown } = {},
  expected = 200,
): Promise<Sample> {
  const start = performance.now();
  const response = await call(bench.app, target, {
    cookie: bench.cookie,
    ...(options.method === undefined ? {} : { method: options.method }),
    ...(options.json === undefined ? {} : { json: options.json }),
  });
  if (response.status !== expected) {
    throw new Error(`${options.method ?? 'GET'} ${target} => ${String(response.status)}`);
  }
  const body = await readJson(response);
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

function nestedLength(value: unknown, field: string): number {
  if (typeof value !== 'object' || value === null) return 0;
  const list: unknown = Reflect.get(value, field);
  return Array.isArray(list) ? list.length : 0;
}

function itemCount(body: Record<string, unknown>): number {
  const items = body['items'];
  if (Array.isArray(items)) return items.length;
  const groups: unknown = body['groups'];
  if (Array.isArray(groups)) {
    let total = 0;
    for (const group of groups as unknown[]) total += nestedLength(group, 'tasks');
    return total;
  }
  const statuses: unknown = body['statuses'];
  if (Array.isArray(statuses)) {
    let total = 0;
    for (const column of statuses as unknown[]) total += nestedLength(column, 'projects');
    return total;
  }
  return nestedLength(body, 'milestones');
}

interface Measurement {
  readonly label: string;
  readonly stats: TimingStats;
  readonly items: number;
  readonly serviceQueries: number;
  readonly routeQueries: number;
}

async function measure(
  bench: Bench,
  counter: QueryCounter,
  label: string,
  target: string,
  service: () => unknown,
  meta?: number,
): Promise<Measurement> {
  const { samples, last } = await collectSamples(() => callSample(bench, target));
  const stats = percentiles(samples);
  printStats(label, stats);
  say(`  itens devolvidos: ${String(itemCount(last.body))}`);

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
  return { label, stats, items: itemCount(last.body), serviceQueries, routeQueries };
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 1: quadro
 * ---------------------------------------------------------------------------------------------- */

async function benchBoard(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 1 — GET /projects?view=board (meta p95 < 120 ms)');
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    'quadro da cúpula pessoal (100 projetos, ~25 000 tarefas)',
    `${API}/projects?cupolaId=${seed.personalCupolaId}&view=board`,
    () => services.projects.board(bench.ctx, seed.personalCupolaId),
    120,
  );
  await measure(
    bench,
    counter,
    'quadro da segunda cúpula (100 projetos, ~25 000 tarefas)',
    `${API}/projects?cupolaId=${seed.secondCupolaId}&view=board`,
    () => services.projects.board(bench.ctx, seed.secondCupolaId),
    120,
  );
  const { samples } = await collectSamples(async () => {
    const first = await callSample(
      bench,
      `${API}/projects?cupolaId=${seed.personalCupolaId}&view=board`,
    );
    const second = await callSample(
      bench,
      `${API}/projects?cupolaId=${seed.secondCupolaId}&view=board`,
    );
    return { elapsed: first.elapsed + second.elapsed, body: second.body };
  });
  printStats('as duas cúpulas em sequência (200 projetos, 50 000 tarefas)', percentiles(samples));
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 2: detalhe
 * ---------------------------------------------------------------------------------------------- */

async function benchDetail(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 2 — detalhe do projeto com 1 000 tarefas (meta p95 < 100 ms)');
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    'GET /projects/{id} (detalhe: progresso, marcos e nota)',
    `${API}/projects/${seed.detailProjectId}`,
    () => services.projects.get(bench.ctx, seed.detailProjectId),
    100,
  );
  await measure(
    bench,
    counter,
    'GET /projects/{id}/tasks (1 000 tarefas por marco)',
    `${API}/projects/${seed.detailProjectId}/tasks`,
    () => services.projects.tasks(bench.ctx, seed.detailProjectId),
    100,
  );
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 3: agenda
 * ---------------------------------------------------------------------------------------------- */

async function benchAgenda(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 3 — agenda de 62 dias com a fonte Projetos e blocos (meta p95 < 80 ms)');
  const services = bench.vault.services;
  const range = `from=${String(seed.from)}&to=${String(seed.to)}`;
  await measure(
    bench,
    counter,
    'GET /projects/{id}/agenda (marcadores, 1 000 tarefas e blocos)',
    `${API}/projects/${seed.detailProjectId}/agenda?${range}`,
    () =>
      services.projects.agenda(bench.ctx, seed.detailProjectId, { from: seed.from, to: seed.to }),
    80,
  );
  await measure(
    bench,
    counter,
    'GET /agenda/feed com todas as fontes (Projetos e blocos dentro)',
    `${API}/agenda/feed?${range}&limit=100`,
    () =>
      services.agenda.feed(bench.ctx, {
        from: seed.from,
        to: seed.to,
        limit: 100,
      }),
    80,
  );
  await measure(
    bench,
    counter,
    'extra: GET /agenda/feed só com `projects,events`',
    `${API}/agenda/feed?${range}&limit=100&sources=projects,events`,
    () =>
      services.agenda.feed(bench.ctx, {
        from: seed.from,
        to: seed.to,
        limit: 100,
        sources: ['projects', 'events'],
      }),
  );
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 4: metas de fonte projeto (readMany)
 * ---------------------------------------------------------------------------------------------- */

async function benchGoals(bench: Bench, counter: QueryCounter): Promise<void> {
  say(`Cenário 4 — GET /goals com ${String(PROJECT_GOALS)} metas de fonte projeto (p95 < 50 ms)`);
  const services = bench.vault.services;
  await measure(
    bench,
    counter,
    `metas de fonte projeto (${String(PROJECT_GOALS)}, readMany)`,
    `${API}/goals`,
    () => services.goals.list(bench.ctx, { archived: false }),
    50,
  );
}

/* ------------------------------------------------------------------------------------------------
 * Cenário 5: criar bloco de tempo
 * ---------------------------------------------------------------------------------------------- */

async function benchBlock(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Cenário 5 — POST /tasks/{id}/time-blocks (meta p95 < 50 ms)');
  const services = bench.vault.services;
  const day = addDays(seed.today, 30);
  const startAt = dayStartMs(day, TIME_ZONE) + 10 * HOUR_MS;
  const body = { startAt, endAt: startAt + 30 * MINUTE_MS };
  const run = (): Promise<Sample> =>
    callSample(
      bench,
      `${API}/tasks/${seed.detailTaskId}/time-blocks`,
      { method: 'POST', json: body },
      201,
    );

  const { samples } = await collectSamples(run, BLOCK_REPS, BLOCK_WARMUP);
  const stats = percentiles(samples);
  printStats('criar bloco de tempo ligado à tarefa', stats);

  services.tasks.createTimeBlock(bench.ctx, seed.detailTaskId, body);
  counter.reset();
  services.tasks.createTimeBlock(bench.ctx, seed.detailTaskId, body);
  const serviceQueries = counter.read();
  counter.reset();
  await run();
  const routeQueries = counter.read();
  say(
    `  consultas por chamada: serviço ${String(serviceQueries)} · rota inteira ` +
      `${String(routeQueries)} (sessão e cabeçalhos entram aqui)`,
  );
  printMeta('criar bloco de tempo ligado à tarefa', stats.p95, 50);
}

/* ------------------------------------------------------------------------------------------------
 * Diagnóstico
 * ---------------------------------------------------------------------------------------------- */

function serviceSamples(run: () => void, reps = 50): TimingStats {
  for (let index = 0; index < WARMUP; index += 1) run();
  const samples: number[] = [];
  for (let index = 0; index < reps; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return percentiles(samples);
}

async function benchDiagnostics(bench: Bench, counter: QueryCounter, seed: Seed): Promise<void> {
  say('Diagnóstico — o resto do caminho de Projetos (50 repetições, fora das metas)');
  const services = bench.vault.services;

  const views: readonly { label: string; url: string; run: () => void }[] = [
    {
      label: 'lista da cúpula pessoal (100 projetos)',
      url: `${API}/projects?cupolaId=${seed.personalCupolaId}&view=list`,
      run: () => services.projects.list(bench.ctx, seed.personalCupolaId),
    },
    {
      label: 'arquivo da cúpula pessoal',
      url: `${API}/projects?cupolaId=${seed.personalCupolaId}&view=archive`,
      run: () => services.projects.archive(bench.ctx, seed.personalCupolaId),
    },
    {
      label: 'quadro filtrado por tipo `active`',
      url: `${API}/projects?cupolaId=${seed.personalCupolaId}&view=board&statusKind=active`,
      run: () =>
        services.projects.board(bench.ctx, seed.personalCupolaId, { statusKind: 'active' }),
    },
    {
      label: 'quadro com busca `Projeto 01`',
      url: `${API}/projects?cupolaId=${seed.personalCupolaId}&view=board&q=Projeto%2001`,
      run: () => services.projects.board(bench.ctx, seed.personalCupolaId, { q: 'Projeto 01' }),
    },
    {
      label: 'visão Tarefas, 1ª página (100)',
      url: `${API}/projects/tasks?limit=${String(TASK_PAGE_SIZE)}`,
      run: () => services.projects.allTasks(bench.ctx, { limit: 100 }),
    },
    {
      label: 'visão Tarefas, filtrada pelo projeto de detalhe',
      url: `${API}/projects/tasks?limit=${String(TASK_PAGE_SIZE)}&projectId=${seed.detailProjectId}`,
      run: () =>
        services.projects.allTasks(bench.ctx, { limit: 100, projectId: seed.detailProjectId }),
    },
    {
      label: 'cartão da Início (overview)',
      url: `${API}/projects/overview`,
      run: () => services.projects.overview(bench.ctx),
    },
  ];

  for (const view of views) {
    const { samples } = await collectSamples(() => callSample(bench, view.url), 50);
    printStats(view.label, percentiles(samples));
  }

  const secondPage = await callSample(
    bench,
    `${API}/projects/tasks?limit=${String(TASK_PAGE_SIZE)}`,
  );
  const cursor = secondPage.body['nextCursor'];
  if (typeof cursor === 'string') {
    const { samples } = await collectSamples(
      () =>
        callSample(
          bench,
          `${API}/projects/tasks?limit=${String(TASK_PAGE_SIZE)}&cursor=${encodeURIComponent(cursor)}`,
        ),
      50,
    );
    printStats('visão Tarefas, 2ª página por cursor (100)', percentiles(samples));
  }

  const years = { from: seed.from, to: seed.to };
  printStats(
    'serviço projects.board sem a rota',
    serviceSamples(() => {
      services.projects.board(bench.ctx, seed.personalCupolaId);
    }),
  );
  printStats(
    'serviço projects.get do projeto de 1 000 tarefas',
    serviceSamples(() => {
      services.projects.get(bench.ctx, seed.detailProjectId);
    }),
  );
  printStats(
    'serviço projects.tasks do projeto de 1 000 tarefas',
    serviceSamples(() => {
      services.projects.tasks(bench.ctx, seed.detailProjectId);
    }),
  );
  printStats(
    'serviço projects.agenda (62 dias)',
    serviceSamples(() => {
      services.projects.agenda(bench.ctx, seed.detailProjectId, years);
    }),
  );
  printStats(
    'serviço goals.list (50 metas de projeto)',
    serviceSamples(() => {
      services.goals.list(bench.ctx, { archived: false });
    }),
  );

  counter.reset();
  services.projects.board(bench.ctx, seed.personalCupolaId);
  say(`  consultas do quadro: ${String(counter.read())}`);
  counter.reset();
  services.goals.list(bench.ctx, { archived: false });
  say(`  consultas de GET /goals com ${String(PROJECT_GOALS)} metas: ${String(counter.read())}`);
}

/* ------------------------------------------------------------------------------------------------
 * Execução
 * ---------------------------------------------------------------------------------------------- */

async function main(): Promise<void> {
  say('Cúpula — medições de Projetos (fase 6, 9.5 F3)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('');

  const counter = installQueryCounter();

  const only = process.argv[2] ?? 'todos';
  const bench = await openBench();
  const access = await openSeedAccess(bench.dataDir);
  try {
    const seeded = seed(bench, access);
    printCheck(
      'conjunto semeado',
      seeded.totalTasks === TASKS,
      `${integer(seeded.totalTasks)} tarefas de primeiro nível, esperado ${integer(TASKS)}`,
    );
    say('');

    if (only === 'todos' || only === 'quadro') {
      await benchBoard(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'detalhe') {
      await benchDetail(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'agenda') {
      await benchAgenda(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'metas') {
      await benchGoals(bench, counter);
      say('');
    }
    if (only === 'todos' || only === 'bloco') {
      await benchBlock(bench, counter, seeded);
      say('');
    }
    if (only === 'todos' || only === 'diagnostico') {
      await benchDiagnostics(bench, counter, seeded);
      say('');
    }

    if (only === 'todos') {
      say('Metas do contrato (9.5 F3):');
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
