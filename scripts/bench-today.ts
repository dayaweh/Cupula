import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { arch, cpus, platform, release, tmpdir, totalmem } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq, gte, inArray, isNotNull, isNull, lt, lte, notExists, sql } from 'drizzle-orm';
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
import type { Ctx, Logger } from '@cupula/domain';
import type {
  EventCreateInput,
  GoalCreateInput,
  SearchQuery,
  TravelTripCreateInput,
} from '@cupula/contracts';
import {
  calendars as calendarsTable,
  dreams as dreamsTable,
  financeTransactions as financeTransactionsTable,
  habitLogs as habitLogsTable,
  habits as habitsTable,
  journalDays as journalDaysTable,
  taskCompletions as taskCompletionsTable,
  tasks as tasksTable,
  travelTrips as travelTripsTable,
  weeklyReviews as weeklyReviewsTable,
} from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { createServices } from '../packages/domain/src/services/index.ts';
import type { Services } from '../packages/domain/src/services/index.ts';
import type { FinanceTransactionBatchItem } from '../packages/domain/src/services/finance-transactions.ts';
import {
  createFakeWeatherClient,
  FAKE_WEATHER_PLACES,
} from '../packages/domain/src/test-support/weather-fake.ts';
import { rawHandle } from '../packages/domain/src/test-helpers.ts';

const PASSWORD = 'senha mestra de medição do hoje';
const TIME_ZONE = DEFAULT_TIME_ZONE;
const HOUR_MS = 60 * 60_000;

const YEARS = 5;
const JOURNAL_DAYS = 1_800;
const REVIEWS = 260;
const TASKS = 20_000;
const TRANSACTIONS = 30_000;
const EVENTS = 500;
const GOALS = 40;
const HABITS = 12;
const DREAMS = 60;
const REALIZED_DREAMS = 20;
const TRIPS = 40;
const PEOPLE = 40;
const PROJECTS = 30;
const SHARED_TASKS = 80;
const HABIT_LOGS_PER_HABIT = 600;

const REPS = 40;
const WARMUP = 8;
const HOME_REPS = 50;
const SEARCH_REPS = 50;
const SEARCH_WARMUP = 10;

const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 } as const;

const TASK_TITLES = [
  'Reunião de equipe',
  'Revisar proposta do cliente',
  'Pagar a conta de luz',
  'Ler um capítulo do livro',
  'Caminhada no parque',
  'Comprar remédio na farmácia',
  'Organizar a viagem de fim de ano',
  'Responder os e-mails',
  'Planejar o orçamento do mês',
  'Estudar para o concurso',
] as const;

const EXPENSE_WORDS = [
  'Mercado do bairro',
  'Farmácia da esquina',
  'Café da manhã',
  'Almoço no trabalho',
  'Combustível',
  'Livraria',
  'Conta de água',
  'Internet',
  'Cinema',
  'Feira',
] as const;

const TRIP_CITIES = [
  { city: 'Lisboa', country: 'Portugal' },
  { city: 'Porto', country: 'Portugal' },
  { city: 'Paris', country: 'França' },
  { city: 'Roma', country: 'Itália' },
  { city: 'Santiago', country: 'Chile' },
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

interface Bench {
  readonly core: Core;
  readonly services: Services;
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

async function openBench(dir: string): Promise<Bench> {
  const weather = createFakeWeatherClient();
  const vault = createCupula({
    dataDir: dir,
    logger: captureLogger,
    testKdf: TEST_KDF,
    external: { weather: weather.client },
  });
  const grant =
    vault.state === 'uninitialized' ? await vault.setup(PASSWORD) : await vault.login(PASSWORD);
  const handle = await rawHandle(dir, PASSWORD);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: dir,
    fileStore: new DiskFileStore(path.join(dir, 'files-bench-today')),
    filesKey: Buffer.alloc(32, 61),
    dbKey: Buffer.alloc(32, 62),
    logger: captureLogger,
    now: Date.now,
  });
  const services = createServices(core, { external: { weather: weather.client } });
  const ctx = userCtx(grant.userId, 'bench-today', Date.now);
  return {
    core,
    services,
    ctx,
    dataDir: dir,
    close(): void {
      handle.close();
      vault.close();
    },
  };
}

function countsOf(bench: Bench): Record<string, number> {
  const count = (table: string): number => {
    const row = bench.core.handle.sqlite
      .prepare(`select count(*) as n from ${table} where deleted_at is null`)
      .get() as { n: number } | undefined;
    return row?.n ?? 0;
  };
  const searchDocs = bench.core.handle.sqlite
    .prepare('select count(*) as n from search_docs')
    .get() as { n: number } | undefined;
  return {
    tasks: count('tasks'),
    transactions: count('finance_transactions'),
    journalDays: count('journal_days'),
    reviews: count('weekly_reviews'),
    habits: count('habits'),
    habitLogs: count('habit_logs'),
    goals: count('goals'),
    dreams: count('dreams'),
    trips: count('travel_trips'),
    people: count('people'),
    projects: count('projects'),
    pages: count('pages'),
    events: count('events'),
    searchDocs: searchDocs?.n ?? 0,
  };
}

interface Seed {
  readonly today: string;
  readonly weekStart: string;
  readonly year: number;
  readonly areaId: string;
  readonly secondAreaId: string;
  readonly cupolaId: string;
}

function weekStartOf(day: string): string {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return addDays(day, -((weekday + 6) % 7));
}

function currentSeed(bench: Bench): Seed {
  const ctx = bench.ctx;
  const today = formatDay(ctx.now(), TIME_ZONE);
  const areas = bench.services.lifeAreas.list(ctx).items;
  const areaId = areas[0]?.id;
  const secondAreaId = areas[1]?.id;
  if (areaId === undefined || secondAreaId === undefined) {
    throw new Error('O cofre de medição abriu sem as áreas da vida.');
  }
  const cupola = bench.services.cupolas.list(ctx).items.find((item) => item.name === 'Família');
  if (cupola === undefined) {
    throw new Error('A cúpula de medição não está no cofre.');
  }
  return {
    today,
    weekStart: weekStartOf(today),
    year: Number(today.slice(0, 4)),
    areaId,
    secondAreaId,
    cupolaId: cupola.id,
  };
}

function seed(bench: Bench): Seed {
  const services = bench.services;
  const ctx = bench.ctx;
  const today = formatDay(ctx.now(), TIME_ZONE);
  const weekStart = weekStartOf(today);
  const year = Number(today.slice(0, 4));
  const seedStart = performance.now();
  const areasList = services.lifeAreas.list(ctx).items;
  const areaId = areasList[0]?.id;
  const secondAreaId = areasList[1]?.id;
  if (areaId === undefined || secondAreaId === undefined) {
    throw new Error('O cofre de medição abriu sem as áreas da vida.');
  }
  const areaIds = areasList.map((area) => area.id);

  services.settings.patch(ctx, {
    online: { enabled: true },
    weather: { city: { ...(FAKE_WEATHER_PLACES[0] as (typeof FAKE_WEATHER_PLACES)[number]) } },
  });

  const account = services.financeAccounts.create(ctx, {
    name: 'Conta corrente',
    kind: 'checking',
    openingBalanceCents: 250_000,
    openingDay: addDays(today, -YEARS * 365),
  });
  const card = services.financeAccounts.create(ctx, {
    name: 'Cartão de crédito',
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: addDays(today, -YEARS * 365),
    closingDay: 20,
    dueDay: 28,
    creditLimitCents: 800_000,
  });
  const expenseCategories: string[] = [];
  const incomeCategories: string[] = [];
  for (let index = 0; index < EXPENSE_WORDS.length; index += 1) {
    expenseCategories.push(
      services.financeCategories.create(ctx, {
        name: EXPENSE_WORDS[index] ?? `Categoria ${String(index)}`,
        kind: 'expense',
      }).id,
    );
  }
  for (const name of ['Salário', 'Freelance']) {
    incomeCategories.push(services.financeCategories.create(ctx, { name, kind: 'income' }).id);
  }
  const startMonth = `${String(year - YEARS + 1)}-01`;
  for (const [index, categoryId] of expenseCategories.entries()) {
    services.financeBudgets.setDefault(ctx, categoryId, 60_000 + index * 10_000, startMonth);
  }

  for (let index = 0; index < 5; index += 1) {
    services.quotes.create(ctx, {
      text: `Frase de medição ${String(index + 1)}: devagar também é caminho.`,
      author: 'Autora de Medição',
    });
  }

  services.cupolas.create(ctx, { name: 'Casa' });
  const otherUser = randomUUID();
  const now = ctx.now();
  bench.core.handle.sqlite
    .prepare(
      `insert into users (id, created_at, updated_at, deleted_at, display_name, locale, timezone)
       values (?, ?, ?, null, 'Outra pessoa', 'pt-BR', ?)`,
    )
    .run(otherUser, now, now, TIME_ZONE);
  const cupola = services.cupolas.create(ctx, { name: 'Família' });
  services.cupolas.addMember(ctx, cupola.id, otherUser, 'editor');

  const habitIds: string[] = [];
  for (let index = 0; index < HABITS; index += 1) {
    const habit = services.habits.create(ctx, {
      title: `Hábito de medição ${String(index + 1).padStart(2, '0')}`,
      kind: 'check',
      frequency: 'daily',
      startDay: addDays(today, -YEARS * 365),
      lifeAreaId: areaIds[index % areaIds.length],
    });
    habitIds.push(habit.id);
    for (let step = 0; step < HABIT_LOGS_PER_HABIT; step += 1) {
      const day = addDays(today, -((step * 3 + index) % (YEARS * 365)));
      services.habits.setLog(ctx, habit.id, day, 1);
    }
    if ((index + 1) % 4 === 0) {
      say(
        `  semeadura: ${String(index + 1)} hábitos e ${integer(
          (index + 1) * HABIT_LOGS_PER_HABIT,
        )} marcações em ${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  const projectIds: string[] = [];
  for (let index = 0; index < PROJECTS; index += 1) {
    const project = services.projects.create(ctx, {
      name: `Projeto de medição ${String(index + 1).padStart(2, '0')}`,
      lifeAreaId: areaIds[index % areaIds.length],
      startDay: addDays(today, -YEARS * 300),
      dueDay: addDays(today, (index % 200) - 100),
    });
    projectIds.push(project.id);
  }
  const sharedProject = services.projects.create(ctx, {
    cupolaId: cupola.id,
    name: 'Reforma da família',
    lifeAreaId: areaId,
  });

  const goalIds: string[] = [];
  for (let index = 0; index < GOALS; index += 1) {
    const input: GoalCreateInput = {
      title: `Meta de medição ${String(index + 1).padStart(2, '0')}`,
      kind: 'numeric',
      source: 'manual',
      unit: 'páginas',
      startValue: 0,
      targetValue: 600,
      startDay: addDays(today, -YEARS * 365 + index * 10),
      dueDay: addDays(today, 30 - (index % 120)),
      lifeAreaId: areaIds[index % areaIds.length],
    };
    const goal = services.goals.create(ctx, input);
    goalIds.push(goal.id);
    const checkins = index < 30 ? 6 : 2;
    for (let step = 1; step <= checkins; step += 1) {
      services.goals.addCheckin(ctx, goal.id, {
        day: addDays(today, -YEARS * 365 + index * 10 + step * 15),
        value: Math.min(600, step * (index < 10 ? 120 : 30)),
      });
    }
  }

  const board = services.dreamBoards.ensureMain(ctx);
  const dreamIds: string[] = [];
  for (let index = 0; index < DREAMS; index += 1) {
    const dream = services.dreams.create(ctx, {
      title: `Sonho de medição ${String(index + 1).padStart(2, '0')}`,
      phrase: 'Uma frase curta para o sonho.',
      boardId: board.id,
      lifeAreaId: areaIds[index % areaIds.length],
      at: { x: index, y: index },
    });
    dreamIds.push(dream.id);
  }
  for (let index = 0; index < REALIZED_DREAMS; index += 1) {
    const dreamId = dreamIds[index];
    if (dreamId === undefined) throw new Error('Faltou sonho para realizar.');
    const realizedDay = addDays(today, -(index * 47 + 10));
    services.dreams.realize(ctx, dreamId, { day: realizedDay });
  }

  for (let index = 0; index < TRIPS; index += 1) {
    const from = TRIP_CITIES[index % TRIP_CITIES.length] ?? TRIP_CITIES[0];
    const to = TRIP_CITIES[(index + 1) % TRIP_CITIES.length] ?? TRIP_CITIES[1];
    const startDay = addDays(today, -YEARS * 300 + index * 30);
    const input: TravelTripCreateInput = {
      name: `Viagem de medição ${String(index + 1).padStart(2, '0')} · ${from.city}`,
      timeZone: TIME_ZONE,
      defaultAccountId: account.id,
      budgetTotalCents: 500_000 + index * 10_000,
      stops: [
        {
          city: from.city,
          country: from.country,
          startDay,
          endDay: addDays(startDay, 4),
          timeZone: TIME_ZONE,
        },
        {
          city: to.city,
          country: to.country,
          startDay: addDays(startDay, 5),
          endDay: addDays(startDay, 9),
          timeZone: TIME_ZONE,
        },
      ],
    };
    const trip = services.travelTrips.create(ctx, input);
    services.travelTrips.update(ctx, trip.id, trip.revision, {
      lifeAreaId: areaIds[index % areaIds.length],
    });
  }

  for (let index = 0; index < PEOPLE; index += 1) {
    services.people.create(ctx, {
      name: `Pessoa de medição ${String(index + 1).padStart(2, '0')}`,
      lifeAreaId: areaIds[index % areaIds.length],
    });
  }

  const calendarId = services.calendars.ensureDefault(ctx).id;
  for (let index = 0; index < EVENTS; index += 1) {
    const day = addDays(today, -YEARS * 365 + index * 3);
    const startAt = dayStartMs(day, TIME_ZONE) + (8 + (index % 10)) * HOUR_MS;
    const input: EventCreateInput = {
      calendarId,
      title: `Evento de medição ${String(index + 1).padStart(3, '0')}`,
      allDay: false,
      startAt,
      endAt: startAt + HOUR_MS,
      timeZone: TIME_ZONE,
    };
    services.events.create(ctx, input);
  }

  const baseMonth = year * 12 + Number(today.slice(5, 7)) - 1;
  for (let index = 0; index < 24; index += 1) {
    const monthIndex = baseMonth - index;
    const monthYear = Math.floor(monthIndex / 12);
    const monthNumber = monthIndex - monthYear * 12 + 1;
    const month = `${String(monthYear)}-${String(monthNumber).padStart(2, '0')}`;
    services.lifeWheel.save(ctx, month, {
      scores: [
        { lifeAreaId: areaId, score: 6 + (index % 4), note: null },
        { lifeAreaId: secondAreaId, score: 5 + (index % 5), note: null },
      ],
    });
  }

  let completed = 0;
  let taskCount = 0;
  for (let index = 0; index < TASKS; index += 1) {
    const title = TASK_TITLES[index % TASK_TITLES.length] ?? 'Tarefa';
    const projectId = index % 5 === 0 ? null : (projectIds[index % projectIds.length] ?? null);
    const dueDate = addDays(today, -YEARS * 365 + Math.round((index / TASKS) * (YEARS * 365 + 60)));
    const task = services.tasks.create(ctx, {
      title: `${title} ${String(index + 1).padStart(5, '0')}`,
      dueDate,
      priority: index % 7 === 0 ? 'high' : 'none',
      lifeAreaId: areaIds[index % areaIds.length],
      ...(projectId === null ? {} : { projectId }),
    });
    taskCount += 1;
    if (dueDate < addDays(today, -30)) {
      const completedAt = dayStartMs(dueDate, TIME_ZONE) + 12 * HOUR_MS;
      services.tasks.complete(
        userCtx(ctx.userId, 'bench-today-done', () => completedAt),
        task.id,
        {
          baseRevision: task.revision,
        },
      );
      completed += 1;
    }
    if ((index + 1) % 2_000 === 0) {
      say(
        `  semeadura: ${integer(taskCount)} tarefas (${integer(completed)} concluídas) em ` +
          `${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  for (let index = 0; index < SHARED_TASKS; index += 1) {
    const task = services.tasks.create(ctx, {
      title: `Tarefa da família ${String(index + 1).padStart(3, '0')}`,
      projectId: sharedProject.id,
      dueDate: addDays(today, (index % 30) - 10),
      lifeAreaId: areaId,
    });
    if (index % 3 === 0) {
      services.tasks.complete(ctx, task.id, { baseRevision: task.revision });
    }
  }

  let batch: FinanceTransactionBatchItem[] = [];
  for (let index = 0; index < TRANSACTIONS; index += 1) {
    const income = index % 10 === 0;
    const day = addDays(today, -((index * 13) % (YEARS * 365)));
    batch.push({
      kind: income ? 'income' : 'expense',
      day,
      amountCents: income ? 300_000 + (index % 5) * 25_000 : 500 + ((index * 37) % 45_000),
      accountId: index % 4 === 0 ? card.id : account.id,
      categoryId: income
        ? (incomeCategories[index % incomeCategories.length] ?? null)
        : (expenseCategories[index % expenseCategories.length] ?? null),
      description: income
        ? 'Recebimento do mês'
        : `${EXPENSE_WORDS[index % EXPENSE_WORDS.length] ?? 'Gasto'} ${String(index + 1)}`,
      status: 'cleared',
    });
    if (batch.length === 500) {
      services.financeTransactions.createMany(ctx, batch);
      batch = [];
    }
    if ((index + 1) % 10_000 === 0) {
      say(
        `  semeadura: ${integer(index + 1)} lançamentos em ` +
          `${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }
  if (batch.length > 0) {
    services.financeTransactions.createMany(ctx, batch);
  }

  for (let index = 0; index < JOURNAL_DAYS; index += 1) {
    const day = addDays(today, index - (JOURNAL_DAYS - 1));
    services.journal.open(ctx, day);
    const mood = index % 5 === 0 ? null : 1 + (index % 5);
    const starred = index % 40 === 0;
    if (mood !== null || starred) {
      services.journal.update(ctx, day, {
        ...(mood === null ? {} : { mood }),
        ...(starred ? { starred: true } : {}),
        ...(starred ? { highlight: `Destaque do dia ${day}.` } : {}),
      });
    }
    if ((index + 1) % 400 === 0) {
      say(
        `  semeadura: ${integer(index + 1)} dias de diário em ` +
          `${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  for (let index = 2; index <= REVIEWS + 1; index += 1) {
    const reviewWeek = addDays(weekStart, -7 * index);
    services.weeklyReviews.complete(ctx, reviewWeek, {
      answers: {
        good: `Semana ${String(index)} rendeu.`,
        blocked: 'Faltou tempo para o lazer.',
        learning: 'Melhor dividir as tarefas grandes.',
        highlight: `Destaque da semana ${String(index)}: a caminhada de domingo.`,
      },
      keepFocus: [],
      newFocus: [],
    });
    if (index % 40 === 0) {
      say(
        `  semeadura: ${String(index - 1)} revisões em ${fixed(performance.now() - seedStart)} ms`,
      );
    }
  }

  say('');
  const counts = countsOf(bench);
  say(
    `  semeadura: ${integer(counts['tasks'] ?? 0)} tarefas, ` +
      `${integer(counts['transactions'] ?? 0)} lançamentos, ` +
      `${integer(counts['journalDays'] ?? 0)} dias de diário, ` +
      `${integer(counts['reviews'] ?? 0)} revisões, ` +
      `${integer(counts['searchDocs'] ?? 0)} documentos de busca em ` +
      `${fixed(performance.now() - seedStart)} ms`,
  );
  return currentSeed(bench);
}

interface Card {
  readonly label: string;
  readonly run: () => unknown;
}

function homeCards(bench: Bench, seeded: Seed): Card[] {
  const services = bench.services;
  const ctx = bench.ctx;
  const from = dayStartMs(seeded.today, TIME_ZONE);
  const to = dayStartMs(addDays(seeded.today, 1), TIME_ZONE);
  return [
    { label: 'finanças do mês', run: () => services.home.finance(ctx) },
    { label: 'metas em andamento', run: () => services.home.goals(ctx) },
    { label: 'foco da semana', run: () => services.taskFocus.list(ctx, seeded.weekStart) },
    { label: 'diário de hoje', run: () => services.journal.get(ctx, seeded.today) },
    { label: 'frase do dia', run: () => services.quotes.today(ctx) },
    { label: 'clima com cache', run: () => services.weather.read(ctx) },
    {
      label: 'agenda de hoje',
      run: () => services.agenda.feed(ctx, { from, to, limit: 100 }),
    },
    { label: 'tarefas de hoje', run: () => services.tasks.today(ctx) },
    { label: 'hábitos de hoje', run: () => services.habits.today(ctx) },
    { label: 'projetos', run: () => services.projects.overview(ctx) },
    { label: 'pessoas', run: () => services.people.overview(ctx) },
    { label: 'viagem', run: () => services.travelTrips.overview(ctx) },
    { label: 'sonho do dia', run: () => services.dreams.today(ctx) },
    { label: 'lembretes', run: () => services.reminders.list(ctx, { limit: 50 }) },
    { label: 'revisão pendente', run: () => services.weeklyReviews.pending(ctx) },
  ];
}

async function collectSamples(
  run: () => unknown,
  reps: number,
  warmup: number,
): Promise<TimingStats> {
  for (let index = 0; index < warmup; index += 1) await Promise.resolve(run());
  const samples: number[] = [];
  for (let index = 0; index < reps; index += 1) {
    const start = performance.now();
    await Promise.resolve(run());
    samples.push(performance.now() - start);
  }
  return percentiles(samples);
}

async function benchInicio(bench: Bench, seeded: Seed): Promise<void> {
  say(`Cenário 1 — Início inteira (soma dos cartões; meta p95 < 150 ms)`);
  const cards = homeCards(bench, seeded);
  for (const card of cards) {
    const stats = await collectSamples(card.run, REPS, WARMUP);
    printStats(`  ${card.label}`, stats);
  }
  const total = await collectSamples(
    async () => {
      for (const card of cards) await card.run();
    },
    HOME_REPS,
    WARMUP,
  );
  printStats('  soma das quinze leituras', total);
  printMeta('Início inteira', total.p95, 150);
}

async function benchJournal(bench: Bench, seeded: Seed): Promise<void> {
  say('Cenário 2 — GET /journal/:day/summary (meta p95 < 50 ms)');
  const stats = await collectSamples(
    () => bench.services.journal.summary(bench.ctx, seeded.today),
    REPS,
    WARMUP,
  );
  printStats('resumo do dia com agenda, tarefas, hábitos e gastos', stats);
  printMeta('summary do dia', stats.p95, 50);
}

async function benchReview(bench: Bench, seeded: Seed): Promise<void> {
  say('Cenário 3 — GET /reviews/:weekStart/summary (meta p95 < 80 ms)');
  const stats = await collectSamples(
    () => bench.services.weeklyReviews.summary(bench.ctx, seeded.weekStart),
    REPS,
    WARMUP,
  );
  printStats('resumo da semana com números, dinheiro e foco', stats);
  printMeta('summary da semana', stats.p95, 80);
}

async function benchYear(bench: Bench, seeded: Seed): Promise<void> {
  say('Cenário 4 — GET /year/:year (meta p95 < 300 ms)');
  const services = bench.services;
  const current = await collectSamples(
    () => services.yearSummary.read(bench.ctx, seeded.year),
    REPS,
    WARMUP,
  );
  printStats(`ano corrente (${String(seeded.year)}, parcial)`, current);
  const past = await collectSamples(
    () => services.yearSummary.read(bench.ctx, seeded.year - 1),
    REPS,
    WARMUP,
  );
  printStats(`ano fechado (${String(seeded.year - 1)})`, past);
  printMeta('GET /year', Math.max(current.p95, past.p95), 300);
}

async function benchAreaPanel(bench: Bench, seeded: Seed): Promise<void> {
  say('Cenário 5 — GET /life-areas/:id/panel (meta p95 < 100 ms)');
  const stats = await collectSamples(
    () => bench.services.lifeAreaPanel.read(bench.ctx, seeded.areaId),
    REPS,
    WARMUP,
  );
  printStats('painel da área com projetos, tarefas, metas e notas', stats);
  printMeta('painel por área', stats.p95, 100);
}

async function benchSearch(bench: Bench, seeded: Seed): Promise<void> {
  say('Cenário 6 — GET /search com filtros (meta p95 < 100 ms)');
  const services = bench.services;
  const yearFrom = `${String(seeded.year)}-01-01`;
  const fiveYearsAgo = addDays(seeded.today, -YEARS * 365);
  const variants: { readonly label: string; readonly query: SearchQuery }[] = [
    { label: 'termo livre (reunião)', query: { q: 'reunião', limit: 20 } },
    { label: 'termo livre (mercado)', query: { q: 'mercado', limit: 20 } },
    { label: 'termo do diário', query: { q: 'diário', limit: 20 } },
    {
      label: 'filtro por área',
      query: { q: 'reunião', limit: 20, lifeAreaId: seeded.areaId },
    },
    {
      label: 'filtro por data do ano corrente',
      query: { q: 'mercado', limit: 20, from: yearFrom, to: seeded.today },
    },
    { label: 'escopo pessoal', query: { q: 'reunião', limit: 20, scope: 'personal' } },
    { label: 'escopo da cúpula', query: { q: 'reunião', limit: 20, scope: seeded.cupolaId } },
    {
      label: 'área e data juntas',
      query: {
        q: 'proposta',
        limit: 50,
        lifeAreaId: seeded.secondAreaId,
        from: fiveYearsAgo,
        to: seeded.today,
      },
    },
    {
      label: 'um tipo só (paleta)',
      query: { q: 'livro', limit: 20, entityTypes: ['task'] },
    },
  ];
  let worst = 0;
  for (const variant of variants) {
    const stats = await collectSamples(
      () => services.search.query(bench.ctx, variant.query),
      SEARCH_REPS,
      SEARCH_WARMUP,
    );
    printStats(variant.label, stats);
    worst = Math.max(worst, stats.p95);
  }
  printMeta('GET /search com filtros', worst, 100);
}

function planOf(bench: Bench, query: { toSQL(): { sql: string; params: unknown[] } }): string[] {
  const built = query.toSQL();
  const rows: unknown[] = bench.core.handle.sqlite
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

function benchDiagnostics(bench: Bench, seeded: Seed): void {
  say('Diagnóstico — peças isoladas do caminho (fora das metas)');
  const db = bench.core.db;
  const userId = bench.ctx.userId;
  const from = addDays(seeded.today, -365);

  printStats(
    `SQL: select das ${integer(TASKS)} tarefas`,
    percentiles(
      sampleSync(() => {
        db.select()
          .from(tasksTable)
          .where(and(eq(tasksTable.userId, userId), isNull(tasksTable.deletedAt)))
          .all();
      }),
    ),
  );
  printStats(
    `SQL: select dos ${integer(TRANSACTIONS)} lançamentos`,
    percentiles(
      sampleSync(() => {
        db.select()
          .from(financeTransactionsTable)
          .where(
            and(
              eq(financeTransactionsTable.userId, userId),
              isNull(financeTransactionsTable.deletedAt),
            ),
          )
          .all();
      }),
    ),
  );
  printStats(
    `SQL: select dos ${integer(JOURNAL_DAYS)} dias de diário`,
    percentiles(
      sampleSync(() => {
        db.select()
          .from(journalDaysTable)
          .where(and(eq(journalDaysTable.userId, userId), isNull(journalDaysTable.deletedAt)))
          .all();
      }),
    ),
  );

  const weekStartMs = dayStartMs(seeded.weekStart, TIME_ZONE);
  const weekEndMs = dayStartMs(addDays(seeded.weekStart, 7), TIME_ZONE);
  const nextDay = addDays(seeded.weekStart, 7);
  const dayStart = dayStartMs(seeded.today, TIME_ZONE);
  const dayEnd = dayStartMs(addDays(seeded.today, 1), TIME_ZONE);
  const services = bench.services;
  const ctx = bench.ctx;
  const month = seeded.today.slice(0, 7);

  printStats(
    'peça: completions da semana (range sem índice)',
    percentiles(
      sampleSync(() => {
        db.select({ n: sql<number>`count(distinct ${taskCompletionsTable.taskId})` })
          .from(taskCompletionsTable)
          .where(
            and(
              eq(taskCompletionsTable.userId, userId),
              isNull(taskCompletionsTable.deletedAt),
              gte(taskCompletionsTable.completedAt, weekStartMs),
              lt(taskCompletionsTable.completedAt, weekEndMs),
            ),
          )
          .get();
      }),
    ),
  );
  printStats(
    'peça: tarefas atrasadas (linhas + inArray, caminho anterior)',
    percentiles(
      sampleSync(() => {
        const rows = db
          .select({ id: tasksTable.id })
          .from(tasksTable)
          .where(
            and(
              eq(tasksTable.userId, userId),
              isNull(tasksTable.deletedAt),
              sql`${tasksTable.status} <> 'cancelled'`,
              sql`((${tasksTable.dueDate} is not null and ${tasksTable.dueDate} < ${nextDay}) or (${tasksTable.dueAt} is not null and ${tasksTable.dueAt} < ${weekEndMs}))`,
            ),
          )
          .all();
        if (rows.length > 0) {
          db.select({ taskId: taskCompletionsTable.taskId })
            .from(taskCompletionsTable)
            .where(
              and(
                eq(taskCompletionsTable.userId, userId),
                inArray(
                  taskCompletionsTable.taskId,
                  rows.map((row) => row.id),
                ),
                lt(taskCompletionsTable.completedAt, weekEndMs),
              ),
            )
            .all();
        }
      }),
    ),
  );
  printStats(
    'peça: tarefas atrasadas (count com NOT EXISTS)',
    percentiles(
      sampleSync(() => {
        db.select({ n: sql<number>`count(*)` })
          .from(tasksTable)
          .where(
            and(
              eq(tasksTable.userId, userId),
              isNull(tasksTable.deletedAt),
              sql`${tasksTable.status} <> 'cancelled'`,
              sql`((${tasksTable.dueDate} is not null and ${tasksTable.dueDate} < ${nextDay}) or (${tasksTable.dueAt} is not null and ${tasksTable.dueAt} < ${weekEndMs}))`,
              notExists(
                db
                  .select({ id: taskCompletionsTable.id })
                  .from(taskCompletionsTable)
                  .where(
                    and(
                      eq(taskCompletionsTable.userId, userId),
                      eq(taskCompletionsTable.taskId, tasksTable.id),
                      isNull(taskCompletionsTable.deletedAt),
                      lt(taskCompletionsTable.completedAt, weekEndMs),
                    ),
                  ),
              ),
            ),
          )
          .get();
      }),
    ),
  );
  printStats(
    'peça: completions do dia (range sem índice)',
    percentiles(
      sampleSync(() => {
        db.select({ n: sql<number>`count(*)` })
          .from(taskCompletionsTable)
          .where(
            and(
              eq(taskCompletionsTable.userId, userId),
              isNull(taskCompletionsTable.deletedAt),
              gte(taskCompletionsTable.completedAt, dayStart),
              lt(taskCompletionsTable.completedAt, dayEnd),
            ),
          )
          .get();
      }),
    ),
  );
  printStats(
    'peça: completions do dia com join de tarefas (caminho atual)',
    percentiles(
      sampleSync(() => {
        db.select({
          id: tasksTable.id,
          title: tasksTable.title,
          completedAt: taskCompletionsTable.completedAt,
        })
          .from(taskCompletionsTable)
          .innerJoin(tasksTable, eq(tasksTable.id, taskCompletionsTable.taskId))
          .where(
            and(
              eq(taskCompletionsTable.userId, userId),
              isNull(taskCompletionsTable.deletedAt),
              gte(taskCompletionsTable.completedAt, dayStart),
              lt(taskCompletionsTable.completedAt, dayEnd),
              isNull(tasksTable.deletedAt),
            ),
          )
          .orderBy(taskCompletionsTable.completedAt, tasksTable.id)
          .all();
      }),
    ),
  );
  printStats(
    'peça: eventos do dia (agenda.feed só events)',
    percentiles(
      sampleSync(() => {
        services.agenda.feed(ctx, { from: dayStart, to: dayEnd, sources: ['events'], limit: 100 });
      }),
    ),
  );
  printStats(
    'peça: hábitos marcados no dia (join)',
    percentiles(
      sampleSync(() => {
        db.select({ id: habitsTable.id })
          .from(habitLogsTable)
          .innerJoin(habitsTable, eq(habitsTable.id, habitLogsTable.habitId))
          .where(
            and(
              eq(habitLogsTable.userId, userId),
              isNull(habitLogsTable.deletedAt),
              eq(habitLogsTable.day, seeded.today),
              sql`${habitLogsTable.value} > 0`,
              isNull(habitsTable.deletedAt),
            ),
          )
          .all();
      }),
    ),
  );
  printStats(
    'peça: gastos do dia',
    percentiles(
      sampleSync(() => {
        db.select({ id: financeTransactionsTable.id })
          .from(financeTransactionsTable)
          .where(
            and(
              eq(financeTransactionsTable.userId, userId),
              isNull(financeTransactionsTable.deletedAt),
              eq(financeTransactionsTable.kind, 'expense'),
              eq(financeTransactionsTable.status, 'cleared'),
              eq(financeTransactionsTable.day, seeded.today),
            ),
          )
          .all();
      }),
    ),
  );
  printStats(
    'peça: viagens começando ou terminando no dia',
    percentiles(
      sampleSync(() => {
        db.select({ id: travelTripsTable.id })
          .from(travelTripsTable)
          .where(
            and(
              eq(travelTripsTable.userId, userId),
              isNull(travelTripsTable.deletedAt),
              sql`(${travelTripsTable.startDay} = ${seeded.today} or ${travelTripsTable.endDay} = ${seeded.today})`,
            ),
          )
          .all();
      }),
    ),
  );
  printStats(
    'peça: sonhos realizados no dia',
    percentiles(
      sampleSync(() => {
        db.select({ id: dreamsTable.id })
          .from(dreamsTable)
          .where(
            and(
              eq(dreamsTable.userId, userId),
              isNull(dreamsTable.deletedAt),
              eq(dreamsTable.realizedDay, seeded.today),
            ),
          )
          .all();
      }),
    ),
  );
  printStats(
    'peça: calendários visíveis',
    percentiles(
      sampleSync(() => {
        db.select({ id: calendarsTable.id })
          .from(calendarsTable)
          .where(
            and(
              eq(calendarsTable.userId, userId),
              isNull(calendarsTable.deletedAt),
              eq(calendarsTable.isVisible, true),
            ),
          )
          .all();
      }),
    ),
  );
  printStats(
    'serviço journal.summary do dia',
    percentiles(sampleSync(() => services.journal.summary(ctx, seeded.today))),
  );
  printStats(
    'peça: reports.overview (finanças)',
    percentiles(sampleSync(() => services.financeReports.overview(ctx, {}))),
  );
  printStats(
    'peça: budgets.month (finanças)',
    percentiles(sampleSync(() => services.financeBudgets.month(ctx, month))),
  );
  printStats('serviço home.finance', percentiles(sampleSync(() => services.home.finance(ctx))));
  printStats(
    'peça: goals.list (metas)',
    percentiles(sampleSync(() => services.goals.list(ctx, { archived: true }))),
  );
  printStats('serviço home.goals', percentiles(sampleSync(() => services.home.goals(ctx))));
  printStats(
    'peça: habits.list',
    percentiles(sampleSync(() => services.habits.list(ctx, { archived: true }))),
  );
  printStats(
    'peça: people.list da área',
    percentiles(
      sampleSync(() => {
        services.people.list(ctx, { areaId: seeded.areaId, sort: 'name', limit: 100 });
      }),
    ),
  );
  printStats(
    'peça: trips.list da área',
    percentiles(
      sampleSync(() => {
        services.travelTrips.list(ctx, { areaId: seeded.areaId, sort: 'date', limit: 100 });
      }),
    ),
  );
  printStats(
    'serviço lifeAreaPanel.read',
    percentiles(sampleSync(() => services.lifeAreaPanel.read(ctx, seeded.areaId))),
  );
  printStats(
    'serviço weeklyReviews.summary',
    percentiles(sampleSync(() => services.weeklyReviews.summary(ctx, seeded.weekStart))),
  );

  const tasksByStatus = db
    .select({ id: tasksTable.id })
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.userId, userId),
        eq(tasksTable.status, 'open'),
        isNull(tasksTable.deletedAt),
      ),
    )
    .limit(50);
  const tasksByDue = db
    .select({ id: tasksTable.id })
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.userId, userId),
        isNotNull(tasksTable.dueDate),
        lt(tasksTable.dueDate, seeded.today),
        isNull(tasksTable.deletedAt),
      ),
    )
    .limit(100);
  const transactionsByDay = db
    .select({ id: financeTransactionsTable.id })
    .from(financeTransactionsTable)
    .where(
      and(
        eq(financeTransactionsTable.userId, userId),
        gte(financeTransactionsTable.day, from),
        lte(financeTransactionsTable.day, seeded.today),
        isNull(financeTransactionsTable.deletedAt),
      ),
    )
    .limit(100);
  const journalByDay = db
    .select({ day: journalDaysTable.day })
    .from(journalDaysTable)
    .where(
      and(
        eq(journalDaysTable.userId, userId),
        gte(journalDaysTable.day, from),
        isNull(journalDaysTable.deletedAt),
      ),
    )
    .limit(100);
  const reviewsByYear = db
    .select({ weekStart: sql<string>`week_start` })
    .from(weeklyReviewsTable)
    .where(
      and(
        eq(weeklyReviewsTable.userId, userId),
        gte(weeklyReviewsTable.weekStart, `${String(seeded.year)}-01-01`),
        isNull(weeklyReviewsTable.deletedAt),
      ),
    )
    .limit(100);

  say('');
  say('Planos consultados (EXPLAIN QUERY PLAN):');
  for (const line of planOf(bench, tasksByStatus)) say(`  tarefas abertas: ${line}`);
  for (const line of planOf(bench, tasksByDue)) say(`  tarefas por prazo: ${line}`);
  for (const line of planOf(bench, transactionsByDay)) say(`  lançamentos por dia: ${line}`);
  for (const line of planOf(bench, journalByDay)) say(`  diário por dia: ${line}`);
  for (const line of planOf(bench, reviewsByYear)) say(`  revisões por ano: ${line}`);

  const row = bench.core.handle.sqlite.prepare('select count(*) as n from search_docs').get() as
    { n: number } | undefined;
  say(`  documentos no índice de busca: ${integer(row?.n ?? 0)}`);
}

function sampleSync(run: () => void, reps = 20): number[] {
  for (let index = 0; index < 3; index += 1) run();
  const samples: number[] = [];
  for (let index = 0; index < reps; index += 1) {
    const start = performance.now();
    run();
    samples.push(performance.now() - start);
  }
  return samples;
}

function printHeader(): void {
  say('Cúpula — medições de Início, busca, diário e revisão (fase 10, 9.6, pista M)');
  say('');
  say(`CPU: ${cpus()[0]?.model ?? 'desconhecida'} (${String(cpus().length)} núcleos)`);
  say(`RAM: ${(totalmem() / 1024 ** 3).toFixed(2).replace('.', ',')} GiB`);
  say(`Sistema: ${platform()} ${release()} ${arch()}`);
  say(`Node: ${process.version}`);
  say('Rede: fetch bloqueado durante toda a medição; o clima usa o cliente falso de teste.');
  globalThis.fetch = () => Promise.reject(new Error('A medição da Início não usa rede.'));
  say('');
}

function reportCounts(bench: Bench): void {
  const counts = countsOf(bench);
  printCheck(
    'conjunto semeado',
    (counts['tasks'] ?? 0) >= TASKS &&
      (counts['transactions'] ?? 0) >= TRANSACTIONS &&
      (counts['journalDays'] ?? 0) >= JOURNAL_DAYS &&
      (counts['reviews'] ?? 0) >= REVIEWS &&
      (counts['searchDocs'] ?? 0) >= 50_000,
    `${integer(counts['tasks'] ?? 0)} tarefas, ${integer(counts['transactions'] ?? 0)} ` +
      `lançamentos, ${integer(counts['journalDays'] ?? 0)} dias de diário, ` +
      `${integer(counts['reviews'] ?? 0)} revisões e ` +
      `${integer(counts['searchDocs'] ?? 0)} documentos de busca`,
  );
  say('');
}

async function seedVault(dir: string): Promise<void> {
  const bench = await openBench(dir);
  try {
    bench.core.transaction(() => seed(bench));
    reportCounts(bench);
  } finally {
    bench.close();
  }
}

async function measureVault(dir: string, only: string): Promise<void> {
  const bench = await openBench(dir);
  try {
    const seeded = currentSeed(bench);
    reportCounts(bench);

    if (only === 'todos' || only === 'inicio') {
      await benchInicio(bench, seeded);
      say('');
    }
    if (only === 'todos' || only === 'diario') {
      await benchJournal(bench, seeded);
      say('');
    }
    if (only === 'todos' || only === 'revisao') {
      await benchReview(bench, seeded);
      say('');
    }
    if (only === 'todos' || only === 'ano') {
      await benchYear(bench, seeded);
      say('');
    }
    if (only === 'todos' || only === 'area') {
      await benchAreaPanel(bench, seeded);
      say('');
    }
    if (only === 'todos' || only === 'busca') {
      await benchSearch(bench, seeded);
      say('');
    }
    if (only === 'todos' || only === 'diagnostico') {
      benchDiagnostics(bench, seeded);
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
    bench.close();
  }
}

async function main(): Promise<void> {
  printHeader();
  const only = process.argv[2] ?? 'todos';
  const kept = process.env['CUPULA_BENCH_DIR'];
  if (kept === undefined) {
    const dir = mkdtempSync(path.join(tmpdir(), 'cupula-bench-today-'));
    try {
      await seedVault(dir);
      say('Cofre semeado; medindo em processo novo, como uma abertura do app.');
      say('');
      const child = spawnSync(
        process.execPath,
        [fileURLToPath(import.meta.url), ...process.argv.slice(2)],
        { stdio: 'inherit', env: { ...process.env, CUPULA_BENCH_DIR: dir } },
      );
      if (child.status !== 0) {
        process.exitCode = child.status ?? 1;
      }
    } finally {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    }
    return;
  }
  const bench = await openBench(kept);
  const ready = (countsOf(bench)['tasks'] ?? 0) >= TASKS;
  bench.close();
  if (!ready) {
    await seedVault(kept);
    say('Cofre semeado. Rode o mesmo comando de novo para medir.');
    return;
  }
  await measureVault(kept, only);
}

await main();
