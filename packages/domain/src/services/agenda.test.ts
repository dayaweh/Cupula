import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  events as eventsTable,
  newId,
  people as peopleTable,
  personNameKey,
  reminders as remindersTable,
  tasks as tasksTable,
  travelReservations as travelReservationsTable,
  travelTrips as travelTripsTable,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import type {
  AgendaFeed,
  AgendaFeedQuery,
  AgendaOccurrence,
  AgendaSourceId,
  EventCreateInput,
} from '@cupula/contracts';
import { DiskFileStore } from '@cupula/storage';
import { addDays, weekdayOfDay, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ValidationError } from '../errors.ts';
import { createRecurrenceWork } from '../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCalendarsService, calendarOrderUndo } from './calendars.ts';
import type { CalendarsService } from './calendars.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { eventDeleteUndo, eventSeriesUndo } from './events-occurrences.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceRecurrencesService } from './finance-recurrences.ts';
import type { FinanceRecurrencesService } from './finance-recurrences.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createHabitsService } from './habits.ts';
import { createEventsProvider } from '../agenda/providers/events.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createRoutinesService } from './routines.ts';
import type { RoutinesService } from './routines.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';
import {
  createAgendaService,
  createDefaultAgendaRegistry,
  resolveAgendaProviders,
} from './agenda.ts';
import type { AgendaService } from './agenda.ts';
import { AgendaRegistry, AGENDA_ITERATION_BUDGET } from '../agenda/registry.ts';
import type { AgendaProvider } from '../agenda/registry.ts';

const TZ = 'America/Sao_Paulo';
const DAY_MS = 24 * 60 * 60 * 1_000;
const MINUTE_MS = 60_000;

interface LogEntry {
  readonly level: 'info' | 'warn' | 'error';
  readonly message: string;
  readonly provider?: string;
}

const logEntries: LogEntry[] = [];

function recordingLogger(): Logger {
  function push(
    level: LogEntry['level'],
    message: string,
    fields?: Readonly<Record<string, string | number | boolean>>,
  ): void {
    const provider = fields?.['provider'];
    logEntries.push({
      level,
      message,
      ...(typeof provider === 'string' ? { provider } : {}),
    });
  }
  return {
    info: (message, fields) => {
      push('info', message, fields);
    },
    warn: (message, fields) => {
      push('warn', message, fields);
    },
    error: (message, fields) => {
      push('error', message, fields);
    },
  };
}

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let calendars: CalendarsService;
let events: EventsService;
let pages: PagesService;
let reminders: RemindersService;
let routines: RoutinesService;
let tasks: TasksService;
let financeAccounts: FinanceAccountsService;
let financeCategories: FinanceCategoriesService;
let financeRecurrences: FinanceRecurrencesService;
let financeTransactions: FinanceTransactionsService;
let agenda: AgendaService;
let calendarId: string;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  logEntries.length = 0;
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-agenda-teste')),
    filesKey: Buffer.alloc(32, 9),
    dbKey: Buffer.alloc(32, 10),
    logger: recordingLogger(),
    now: env.clock.now,
  });
  core.registry.registerUndoHandler(calendarOrderUndo);
  core.registry.registerUndoHandler(eventSeriesUndo);
  core.registry.registerUndoHandler(eventDeleteUndo);
  calendars = createCalendarsService(core);
  events = createEventsService(core);
  pages = createPagesService(core);
  reminders = createRemindersService(core);
  routines = createRoutinesService(core);
  tasks = createTasksService(core);
  financeAccounts = createFinanceAccountsService(core);
  financeCategories = createFinanceCategoriesService(core);
  financeTransactions = createFinanceTransactionsService(core);
  financeRecurrences = createFinanceRecurrencesService(core);
  agenda = createAgendaService(core);
  calendarId = calendars.ensureDefault(ctx).id;
});

afterEach(() => {
  handle.close();
  cleanup();
});

function at(day: string, time: string): number {
  return zonedDateTimeToInstant(day, time, TZ);
}

function rangeQuery(
  fromDay: string,
  toDay: string,
  extra: Partial<AgendaFeedQuery> = {},
): AgendaFeedQuery {
  return { from: at(fromDay, '00:00'), to: at(toDay, '00:00'), limit: 100, ...extra };
}

function feed(query: AgendaFeedQuery): AgendaFeed {
  return agenda.feed(ctx, query);
}

function createEvent(overrides: Partial<EventCreateInput> = {}) {
  return events.create(ctx, {
    calendarId,
    title: 'Consulta',
    allDay: false,
    startAt: at('2026-11-10', '09:00'),
    endAt: at('2026-11-10', '10:00'),
    timeZone: TZ,
    ...overrides,
  });
}

function addPersonRow(input: {
  readonly name: string;
  readonly birthMonth: number;
  readonly birthDay: number;
  readonly birthYear?: number;
}): string {
  const id = newId();
  const now = env.clock.now();
  core.db
    .insert(peopleTable)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      name: input.name,
      nameKey: personNameKey(input.name),
      birthMonth: input.birthMonth,
      birthDay: input.birthDay,
      birthYear: input.birthYear ?? null,
    })
    .run();
  return id;
}

function addTravelRow(input: {
  readonly name: string;
  readonly startDay: string;
  readonly endDay: string;
  readonly reservationAt: number;
}): { tripId: string; reservationId: string } {
  const tripId = newId();
  const reservationId = newId();
  const now = env.clock.now();
  core.db
    .insert(travelTripsTable)
    .values({
      id: tripId,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      name: input.name,
      status: 'planning',
      startDay: input.startDay,
      endDay: input.endDay,
      timeZone: 'Europe/Lisbon',
      revision: 1,
    })
    .run();
  core.db
    .insert(travelReservationsTable)
    .values({
      id: reservationId,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      tripId,
      type: 'flight',
      title: 'Voo TP123',
      startAt: input.reservationAt,
      endAt: input.reservationAt + 2 * 60 * MINUTE_MS,
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      status: 'confirmed',
      paid: false,
      revision: 1,
    })
    .run();
  return { tripId, reservationId };
}

function fakeProvider(id: AgendaSourceId, count: number, start = 0): AgendaProvider {
  return {
    id,
    label: 'Fonte de teste',
    palettes: ['blue'],
    icon: 'alarm-clock',
    expand(_ctx, range) {
      return Array.from({ length: count }, (_, index) => {
        const offset = start + index;
        const startAt = range.from + offset * 1_000;
        return {
          kind: 'reminder',
          id: `00000000-0000-4000-8000-${offset.toString(16).padStart(12, '0')}`,
          occurrenceAt: startAt,
          title: `Item ${String(offset)}`,
          start: startAt,
          end: startAt + MINUTE_MS,
          allDay: false,
          timeZone: TZ,
          palette: 'blue',
          icon: 'alarm-clock',
          sourceId: null,
          navigable: false,
          meta: {},
        } satisfies AgendaOccurrence;
      });
    },
  };
}

describe('janela e fontes', () => {
  it('aceita 62 dias e recusa 63, intervalo invertido e cursor inválido (6.4)', () => {
    const from = at('2026-11-01', '00:00');
    expect(agenda.feed(ctx, { from, to: from + 62 * DAY_MS, limit: 50 }).items).toEqual([]);
    expect(() => agenda.feed(ctx, { from, to: from + 63 * DAY_MS, limit: 50 })).toThrow(
      ValidationError,
    );
    expect(() => agenda.feed(ctx, { from, to: from, limit: 50 })).toThrow(ValidationError);
    expect(() => agenda.feed(ctx, { from, to: from + DAY_MS, limit: 50, cursor: 'lixo' })).toThrow(
      ValidationError,
    );
  });

  it('só consulta as fontes pedidas, sem repetir, e fonte desconhecida é 400 (S12)', () => {
    createEvent();
    tasks.create(ctx, { title: 'Tarefa', dueDate: '2026-11-10' });

    const onlyEvents = feed(rangeQuery('2026-11-10', '2026-11-11', { sources: ['events'] }));
    expect(onlyEvents.items.map((item) => item.kind)).toEqual(['event']);

    const registry = createDefaultAgendaRegistry(core);
    expect(resolveAgendaProviders(registry, ['tasks', 'tasks']).map((item) => item.id)).toEqual([
      'tasks',
    ]);
    expect(() => resolveAgendaProviders(registry, ['habitos'])).toThrow(ValidationError);
  });

  it('GET /agenda/sources devolve a identidade visual das nove fontes (7.4 e decisão 15)', () => {
    const sources = agenda.sources(ctx).items;
    expect(sources.map((source) => source.id)).toEqual([
      'events',
      'tasks',
      'routines',
      'reminders',
      'habits',
      'finance',
      'projects',
      'people',
      'travel',
    ]);
    expect(sources.find((source) => source.id === 'finance')).toEqual({
      id: 'finance',
      label: 'Finanças',
      icon: 'wallet',
      palettes: ['green'],
    });
    expect(sources.find((source) => source.id === 'people')).toEqual({
      id: 'people',
      label: 'Pessoas',
      icon: 'users-round',
      palettes: ['magenta'],
    });
    expect(sources.find((source) => source.id === 'travel')).toEqual({
      id: 'travel',
      label: 'Viagens',
      icon: 'plane',
      palettes: ['teal'],
    });
    expect(sources.find((source) => source.id === 'events')).toMatchObject({
      label: 'Eventos',
      icon: 'calendar-days',
    });
    expect(sources.find((source) => source.id === 'tasks')).toMatchObject({
      label: 'Tarefas',
      icon: 'square-check',
      palettes: ['orange'],
    });
    expect(sources.find((source) => source.id === 'routines')).toMatchObject({
      label: 'Rotinas',
      icon: 'list-checks',
      palettes: ['green'],
    });
    expect(sources.find((source) => source.id === 'reminders')).toMatchObject({
      label: 'Lembretes',
      icon: 'alarm-clock',
      palettes: ['amber'],
    });
    expect(sources.find((source) => source.id === 'habits')).toMatchObject({
      label: 'Hábitos',
      icon: 'list-checks',
      palettes: ['orange'],
    });
  });

  it('a fonte Pessoas vem registrada e o feed devolve o aniversário de dia inteiro (I1)', () => {
    const helena = addPersonRow({
      name: 'Helena Prado',
      birthMonth: 11,
      birthDay: 12,
      birthYear: 1992,
    });

    const result = feed(rangeQuery('2027-11-10', '2027-11-15', { sources: ['people'] }));

    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      kind: 'person',
      id: helena,
      title: 'Helena Prado · 35 anos',
      allDay: true,
      palette: 'magenta',
      icon: 'users-round',
      navigable: true,
      meta: { personId: helena, personName: 'Helena Prado', personItem: 'birthday', age: 35 },
    });
  });

  it('a fonte Viagens vem registrada e o cursor do feed pagina a faixa e a reserva', () => {
    const { tripId, reservationId } = addTravelRow({
      name: 'Lisboa e Porto 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      reservationAt: zonedDateTimeToInstant('2027-03-03', '22:40', 'Europe/Lisbon'),
    });

    const first = feed(rangeQuery('2027-03-01', '2027-03-12', { sources: ['travel'], limit: 1 }));
    expect(first.items.map((item) => [item.kind, item.id])).toEqual([['trip', tripId]]);
    expect(first.items[0]).toMatchObject({
      allDay: true,
      palette: 'teal',
      icon: 'plane',
      meta: { tripId, tripName: 'Lisboa e Porto 2027', tripStatus: 'booked' },
    });
    expect(first.nextCursor).not.toBeNull();

    const second = feed(
      rangeQuery('2027-03-01', '2027-03-12', {
        sources: ['travel'],
        limit: 1,
        cursor: first.nextCursor ?? '',
      }),
    );
    expect(second.items.map((item) => [item.kind, item.id])).toEqual([
      ['trip_reservation', reservationId],
    ]);
    expect(second.nextCursor).toBeNull();
  });
});

describe('ordenação, cursor e orçamento', () => {
  it('o provedor corta depois de ordenar: a sonda é o próximo item da grade', () => {
    createEvent({
      title: 'Diário',
      startAt: at('2026-11-01', '09:00'),
      endAt: at('2026-11-01', '10:00'),
      rrule: 'FREQ=DAILY',
    });
    createEvent({
      title: 'Avulso',
      startAt: at('2026-11-01', '10:00'),
      endAt: at('2026-11-01', '11:00'),
    });

    const provider = createEventsProvider(core);
    const items = provider.expand(
      ctx,
      { from: at('2026-11-01', '00:00'), to: at('2026-11-04', '00:00') },
      {
        limit: 2,
        remaining: 1_000,
        work: createRecurrenceWork(AGENDA_ITERATION_BUDGET),
      },
    );
    expect(items.map((item) => [item.title, item.start])).toEqual([
      ['Diário', at('2026-11-01', '09:00')],
      ['Avulso', at('2026-11-01', '10:00')],
      ['Diário', at('2026-11-02', '09:00')],
    ]);
  });

  it('ordena por (start, id) e pagina por cursor sem repetir nem pular item', () => {
    createEvent({
      title: 'Tarde',
      startAt: at('2026-11-10', '13:00'),
      endAt: at('2026-11-10', '14:00'),
    });
    createEvent({
      title: 'Manhã',
      startAt: at('2026-11-10', '09:00'),
      endAt: at('2026-11-10', '10:00'),
    });
    tasks.create(ctx, { title: 'Meio-dia', dueAt: at('2026-11-10', '11:00') });

    const base = rangeQuery('2026-11-10', '2026-11-11', { sources: ['events', 'tasks'], limit: 2 });
    const first = feed(base);
    expect(first.items.map((item) => [item.kind, item.start])).toEqual([
      ['event', at('2026-11-10', '09:00')],
      ['task', at('2026-11-10', '11:00')],
    ]);
    expect(first.nextCursor).not.toBeNull();

    const cursor = first.nextCursor;
    if (cursor === null) {
      throw new Error('faltou o cursor da primeira página');
    }
    const second = feed({ ...base, cursor });
    expect(second.items.map((item) => item.title)).toEqual(['Tarde']);
    expect(second.nextCursor).toBeNull();

    const ids = [...first.items, ...second.items].map((item) => `${item.kind}:${item.id}`);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('o cursor do feed aceita item de hábito e a página seguinte continua a varredura', () => {
    const habits = createHabitsService(core);
    habits.create(ctx, {
      title: 'Beber água',
      kind: 'quantity',
      target: 3,
      unit: 'L',
      step: 0.25,
      frequency: 'daily',
      startDay: '2026-11-01',
    });

    const base = rangeQuery('2026-11-10', '2026-11-13', { sources: ['habits'], limit: 1 });
    const first = feed(base);
    expect(first.items.map((item) => item.kind)).toEqual(['habit']);
    const cursor = first.nextCursor;
    if (cursor === null) {
      throw new Error('faltou o cursor da primeira página do hábito');
    }

    const second = feed({ ...base, cursor });
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.kind).toBe('habit');
    expect(second.items[0]?.start).toBeGreaterThan(first.items[0]?.start ?? 0);
  });

  it('corta em 400 itens por fonte e marca truncated, com o item extra como sonda', () => {
    const registry = new AgendaRegistry();
    registry.register(fakeProvider('tasks', 500));
    const custom = createAgendaService(core, registry);

    const result = custom.feed(ctx, rangeQuery('2026-11-10', '2026-11-11', { limit: 100 }));
    expect(result.truncated).toBe(true);
    expect(result.items).toHaveLength(100);
    expect(result.nextCursor).not.toBeNull();
  });

  it('corta em 1 000 itens no total, somando as fontes', () => {
    const registry = new AgendaRegistry();
    registry.register(fakeProvider('events', 400, 0));
    registry.register(fakeProvider('tasks', 400, 400));
    registry.register(fakeProvider('routines', 400, 800));
    registry.register(fakeProvider('reminders', 400, 1200));
    const custom = createAgendaService(core, registry);

    const collected: AgendaOccurrence[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const query: AgendaFeedQuery = {
        ...rangeQuery('2026-11-10', '2026-11-11', { limit: 100 }),
        ...(cursor === undefined ? {} : { cursor }),
      };
      const result = custom.feed(ctx, query);
      collected.push(...result.items);
      if (result.nextCursor === null) {
        break;
      }
      cursor = result.nextCursor;
    }
    expect(collected).toHaveLength(1_000);
    expect(new Set(collected.map((item) => item.id)).size).toBe(1_000);
  });

  it('provedor que lança derruba a consulta e o log registra o id da fonte (4.6)', () => {
    const registry = new AgendaRegistry();
    registry.register({
      id: 'tasks',
      label: 'Quebrada',
      palettes: ['blue'],
      icon: 'square-check',
      expand() {
        throw new Error('provedor quebrado');
      },
    });
    const custom = createAgendaService(core, registry);
    expect(() => custom.feed(ctx, rangeQuery('2026-11-10', '2026-11-11'))).toThrow(
      'provedor quebrado',
    );
    expect(logEntries).toContainEqual({
      level: 'error',
      message: 'Provedor da agenda falhou.',
      provider: 'tasks',
    });
  });
});

describe('orçamento agregado de iterações (SEG-2-01)', () => {
  function ancientSeries(index: number, rrule: string, reminderMinutes?: number[]): string {
    const id = newId();
    const now = env.clock.now();
    handle.db
      .insert(eventsTable)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        calendarId,
        title: `Antiga ${String(index)}`,
        allDay: false,
        startAt: 0,
        endAt: 60 * MINUTE_MS,
        timeZone: TZ,
        rrule,
        ...(reminderMinutes === undefined ? {} : { reminderMinutes }),
      })
      .run();
    return id;
  }

  it('400 séries DAILY de 1970 gastam no máximo o orçamento de candidatos, com truncated e páginas sem perda', () => {
    const now = env.clock.now();
    const series = 400;
    for (let index = 0; index < series; index += 1) {
      ancientSeries(index, 'FREQ=DAILY');
    }
    const base: AgendaFeedQuery = {
      from: now,
      to: now + 62 * DAY_MS,
      sources: ['events'],
      limit: series,
    };

    const candidates: number[] = [];
    const counting = createAgendaService(core, createDefaultAgendaRegistry(core), {
      onSeriesWork: (count) => {
        candidates.push(count);
      },
    });

    const startedAt = performance.now();
    const full = counting.feed(ctx, base);
    const elapsed = performance.now() - startedAt;
    expect(elapsed).toBeLessThan(5_000);

    expect(full.truncated).toBe(true);
    expect(full.items.length).toBeGreaterThan(0);

    expect(candidates.length).toBeGreaterThan(0);
    const biggestSeries = Math.max(...candidates);
    expect(biggestSeries).toBeLessThanOrEqual(63);
    expect(candidates.length).toBeLessThan(series);
    const expanded = candidates.reduce((total, count) => total + count, 0);
    expect(expanded).toBeLessThanOrEqual(AGENDA_ITERATION_BUDGET + 1);

    const paged: AgendaOccurrence[] = [];
    let cursor: string | undefined;
    for (let page = 0; ; page += 1) {
      expect(page).toBeLessThan(20);
      const result = counting.feed(ctx, {
        ...base,
        limit: 100,
        ...(cursor === undefined ? {} : { cursor }),
      });
      paged.push(...result.items);
      if (result.nextCursor === null) {
        break;
      }
      cursor = result.nextCursor;
    }
    expect(paged).toEqual(full.items);
    expect(paged.length).toBe(full.items.length);
    const ids = paged.map((item) => `${item.id}:${String(item.occurrenceAt)}`);
    expect(new Set(ids).size).toBe(ids.length);
    for (let index = 1; index < paged.length; index += 1) {
      const previous = paged[index - 1];
      const current = paged[index];
      if (previous === undefined || current === undefined) {
        throw new Error('item faltando na página');
      }
      expect(previous.start).toBeLessThanOrEqual(current.start);
    }
  });
});

describe('eventos no feed', () => {
  it('expande a série dentro da janela e respeita a ocorrência cancelada', () => {
    const event = createEvent({
      title: 'Semanal',
      startAt: at('2026-11-03', '09:00'),
      endAt: at('2026-11-03', '10:00'),
      rrule: 'FREQ=WEEKLY;BYDAY=TU',
    });

    const month = rangeQuery('2026-11-01', '2026-12-01', { sources: ['events'] });
    const before = feed(month).items.filter((item) => item.id === event.id);
    expect(before.map((item) => item.start)).toEqual([
      at('2026-11-03', '09:00'),
      at('2026-11-10', '09:00'),
      at('2026-11-17', '09:00'),
      at('2026-11-24', '09:00'),
    ]);
    expect(before[0]).toMatchObject({
      kind: 'event',
      sourceId: calendarId,
      palette: 'blue',
      icon: 'calendar-days',
      allDay: false,
      navigable: true,
      meta: { eventId: event.id, calendarId },
    });

    events.delete(ctx, event.id, { scope: 'this', occurrence: at('2026-11-17', '09:00') });
    const after = feed(month).items.filter((item) => item.id === event.id);
    expect(after.map((item) => item.start)).toEqual([
      at('2026-11-03', '09:00'),
      at('2026-11-10', '09:00'),
      at('2026-11-24', '09:00'),
    ]);
  });

  it('tarefa de dia inteiro, tarefa com hora e tarefa concluída entram com o estado certo', () => {
    const allDay = tasks.create(ctx, { title: 'Dia inteiro', dueDate: '2026-11-10' });
    const timed = tasks.create(ctx, {
      title: 'Com hora',
      dueAt: at('2026-11-10', '14:00'),
      estimateMinutes: 45,
    });
    const done = tasks.create(ctx, { title: 'Feita', dueDate: '2026-11-10' });
    tasks.complete(ctx, done.id, { baseRevision: done.revision });

    const items = feed(rangeQuery('2026-11-10', '2026-11-11', { sources: ['tasks'] })).items;
    const byId = new Map(items.map((item) => [item.id, item]));

    const allDayItem = byId.get(allDay.id);
    expect(allDayItem).toMatchObject({
      kind: 'task',
      allDay: true,
      start: at('2026-11-10', '00:00'),
      end: at('2026-11-11', '00:00'),
      palette: 'orange',
      icon: 'square-check',
      meta: { status: 'open', taskId: allDay.id, priority: 'none' },
    });

    const timedItem = byId.get(timed.id);
    expect(timedItem).toMatchObject({
      allDay: false,
      start: at('2026-11-10', '14:00'),
      end: at('2026-11-10', '14:00') + 45 * MINUTE_MS,
    });

    expect(byId.get(done.id)?.meta.status).toBe('done');
  });
});

describe('rotinas no feed (decisão 11 do dono)', () => {
  it('rotina ocupa bloco com horário e traz os passos marcados do dia', () => {
    const day = '2026-11-10';
    const routine = routines.create(ctx, {
      title: 'Rotina da manhã',
      startTime: '07:00',
      durationMinutes: 60,
      daysOfWeek: [weekdayOfDay(day)],
    });
    const withSteps = routines.replaceSteps(ctx, routine.id, {
      baseRevision: routine.revision,
      steps: [{ title: 'Beber água' }, { title: 'Alongar' }],
    });
    const firstStep = withSteps.steps[0];
    if (firstStep === undefined) {
      throw new Error('a rotina deveria ter passos');
    }
    routines.check(ctx, routine.id, { stepId: firstStep.id, day, checked: true });

    const items = feed(rangeQuery(day, addDays(day, 1), { sources: ['routines'] })).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: 'routine',
      id: routine.id,
      start: at(day, '07:00'),
      end: at(day, '08:00'),
      allDay: false,
      timeZone: TZ,
      palette: 'green',
      icon: 'list-checks',
      navigable: true,
      meta: { routineId: routine.id, checkedSteps: 1, totalSteps: 2 },
    });

    expect(feed(rangeQuery('2026-11-11', '2026-11-12', { sources: ['routines'] })).items).toEqual(
      [],
    );
  });
});

describe('finanças no feed (fase 5, I1)', () => {
  function financeFixture() {
    const account = financeAccounts.create(ctx, {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 500_000,
      openingDay: '2027-01-01',
      color: '#7f94a8',
    });
    const card = financeAccounts.create(ctx, {
      name: 'Visa',
      kind: 'credit_card',
      openingBalanceCents: 0,
      openingDay: '2027-01-01',
      color: '#a88f9e',
      closingDay: 3,
      dueDay: 10,
    });
    const category = financeCategories
      .list(ctx)
      .items.flatMap((item) => [item, ...item.children])
      .find((item) => item.kind === 'expense' && item.name === 'Mercado');
    if (category === undefined) {
      throw new Error('faltou a categoria Mercado');
    }
    return { account, card, categoryId: category.id };
  }

  it('mostra a ocorrência virtual e, depois de materializada, o previsto — nunca os dois', () => {
    const { account, categoryId } = financeFixture();
    const recurrence = financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 150_000,
      accountId: account.id,
      categoryId,
      description: 'Aluguel',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-02-05',
      remindDaysBefore: 2,
    });
    const range = rangeQuery('2027-02-01', '2027-03-01', { sources: ['finance'] });

    const virtual = feed(range).items;
    expect(virtual).toHaveLength(1);
    expect(virtual[0]).toMatchObject({
      kind: 'bill',
      id: recurrence.id,
      title: 'Aluguel',
      allDay: true,
      palette: 'green',
      icon: 'wallet',
      start: at('2027-02-05', '00:00'),
      end: at('2027-02-06', '00:00'),
      meta: {
        billOrigin: 'recurrence',
        recurrenceId: recurrence.id,
        accountId: account.id,
        amountCents: 150_000,
        kind: 'expense',
      },
    });

    financeRecurrences.materializeDue(ctx, '2027-02-05');
    const materialized = feed(range).items;
    expect(materialized).toHaveLength(1);
    expect(materialized[0]?.meta).toMatchObject({
      billOrigin: 'planned',
      accountId: account.id,
      amountCents: 150_000,
      kind: 'expense',
    });
    expect(materialized[0]?.meta.transactionId).toEqual(expect.any(String));
  });

  it('traz o vencimento da fatura com valor a pagar e o tira quando está paga', () => {
    const { account, card, categoryId } = financeFixture();
    financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-15',
      amountCents: 4_500,
      accountId: card.id,
      categoryId,
      description: 'Mercado',
    });
    const range = rangeQuery('2027-02-01', '2027-02-28', { sources: ['finance'] });
    const bill = feed(range).items;
    expect(bill).toHaveLength(1);
    expect(bill[0]).toMatchObject({
      kind: 'bill',
      id: card.id,
      title: 'Fatura · Visa',
      allDay: true,
      start: at('2027-02-10', '00:00'),
      meta: {
        billOrigin: 'statement',
        accountId: card.id,
        amountCents: 4_500,
        kind: 'expense',
      },
    });

    financeTransactions.payStatement(ctx, card.id, '2027-02', account.id, 4_500, '2027-01-15');
    expect(feed(range).items).toEqual([]);
  });

  it('respeita a janela do feed: nada de vencimento fora dela', () => {
    const { account, categoryId } = financeFixture();
    financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 150_000,
      accountId: account.id,
      categoryId,
      description: 'Aluguel',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-02-05',
      remindDaysBefore: 2,
    });
    expect(feed(rangeQuery('2027-01-20', '2027-01-31', { sources: ['finance'] })).items).toEqual(
      [],
    );
    expect(
      feed(rangeQuery('2027-02-01', '2027-02-28', { sources: ['finance'] })).items,
    ).toHaveLength(1);
  });

  it('o cursor do feed aceita um vencimento e a página seguinte continua', () => {
    const { account, categoryId } = financeFixture();
    const rent = financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 150_000,
      accountId: account.id,
      categoryId,
      description: 'Aluguel',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-02-05',
      remindDaysBefore: 2,
    });
    const internet = financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 9_900,
      accountId: account.id,
      categoryId,
      description: 'Internet',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=6',
      startDay: '2027-02-06',
      remindDaysBefore: 2,
    });

    const base = rangeQuery('2027-02-01', '2027-03-01', { sources: ['finance'], limit: 1 });
    const first = feed(base);
    expect(first.items.map((item) => item.id)).toEqual([rent.id]);
    const cursor = first.nextCursor;
    if (cursor === null) {
      throw new Error('faltou o cursor da primeira página do vencimento');
    }
    const second = feed({ ...base, cursor });
    expect(second.items.map((item) => item.id)).toEqual([internet.id]);
    expect(second.items[0]?.kind).toBe('bill');
  });
});

describe('linha corrompida não derruba o feed (SEG-2-02)', () => {
  function rawEvent(title: string, rrule: string): string {
    const id = newId();
    const now = env.clock.now();
    handle.db
      .insert(eventsTable)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        calendarId,
        title,
        allDay: false,
        startAt: at('2026-11-10', '11:00'),
        endAt: at('2026-11-10', '12:00'),
        timeZone: TZ,
        rrule,
      })
      .run();
    return id;
  }

  it('pula regra inválida e série com UNTIL envelhecido, avisa sem o texto e serve o resto', () => {
    const good = createEvent({ rrule: 'FREQ=WEEKLY' });
    const corrupt = rawEvent('Corrompida', 'FREQ=HOURLY;BYSECOND=0');
    const expired = rawEvent('Antiga', 'FREQ=DAILY;UNTIL=20150101T000000Z');

    const items = feed(rangeQuery('2026-11-10', '2026-11-11')).items.filter(
      (item) => item.kind === 'event',
    );
    expect(items.map((item) => item.id)).toContain(good.id);
    expect(items.map((item) => item.id)).not.toContain(corrupt);
    expect(items.map((item) => item.id)).not.toContain(expired);

    const warns = logEntries.filter(
      (entry) => entry.level === 'warn' && entry.provider === 'events',
    );
    expect(warns).toHaveLength(1);
    const serialized = JSON.stringify(logEntries);
    expect(serialized).not.toContain('HOURLY');
    expect(serialized).not.toContain('Antiga');
  });

  it('para a varredura quando a página enche, sem perder ocorrência anterior (SEG-2-01)', () => {
    const base = at('2026-11-10', '09:00');
    for (let index = 0; index < 10; index += 1) {
      handle.db
        .insert(eventsTable)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: env.clock.now(),
          updatedAt: env.clock.now(),
          calendarId,
          title: `Série ${String(index)}`,
          allDay: false,
          startAt: base + index * MINUTE_MS,
          endAt: base + index * MINUTE_MS + 30 * MINUTE_MS,
          timeZone: TZ,
          rrule: 'FREQ=DAILY',
        })
        .run();
    }

    const range = {
      from: at('2026-11-10', '00:00'),
      to: at('2026-11-12', '00:00'),
    };
    const provider = createEventsProvider(core);
    const small = provider.expand(ctx, range, {
      limit: 5,
      remaining: 5,
      work: createRecurrenceWork(AGENDA_ITERATION_BUDGET),
    });
    const full = provider.expand(ctx, range, {
      limit: 1_000,
      remaining: 1_000,
      work: createRecurrenceWork(AGENDA_ITERATION_BUDGET),
    });
    expect(small).toHaveLength(6);
    expect(small).toEqual(full.slice(0, small.length));
  });

  it('pula tarefa com due_date inexistente e serve as válidas', () => {
    const good = tasks.create(ctx, { title: 'Boa', dueDate: '2026-02-10' });
    const now = env.clock.now();
    handle.db
      .insert(tasksTable)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Corrompida',
        dueDate: '2026-02-30',
      })
      .run();

    const items = feed(rangeQuery('2026-02-01', '2026-04-01')).items.filter(
      (item) => item.kind === 'task',
    );
    expect(items.map((item) => item.id)).toEqual([good.id]);
    expect(logEntries.some((entry) => entry.level === 'warn' && entry.provider === 'tasks')).toBe(
      true,
    );
  });
});

describe('lembretes no feed (2.6, 2.12, I1–I4 e S12)', () => {
  it('I1: lembrete avulso criado pela API da fase 0 sai no feed do dia dele', () => {
    const reminder = reminders.create(ctx, {
      title: 'Beber água',
      dueAt: at('2026-11-10', '15:00'),
    });

    const feedOfDay = feed(rangeQuery('2026-11-10', '2026-11-11', { sources: ['reminders'] }));
    expect(feedOfDay.items).toHaveLength(1);
    expect(feedOfDay.items[0]).toMatchObject({
      kind: 'reminder',
      id: reminder.id,
      start: at('2026-11-10', '15:00'),
      allDay: false,
      palette: 'amber',
      icon: 'alarm-clock',
      navigable: true,
      meta: { link: `/?lembrete=${reminder.id}` },
    });

    expect(feed(rangeQuery('2026-11-11', '2026-11-12', { sources: ['reminders'] })).items).toEqual(
      [],
    );
  });

  it('I2: lembrete de bloco de nota sai com o link /anotacoes/<pageId>#b-<blockId>', () => {
    const page = pages.create(ctx, { title: 'Diário' });
    const blockId = newId();
    const reminder = reminders.create(ctx, {
      title: 'Revisar o dia',
      dueAt: at('2026-11-10', '20:00'),
      entityType: 'page',
      entityId: page.id,
      blockId,
    });

    const item = feed(rangeQuery('2026-11-10', '2026-11-11', { sources: ['reminders'] })).items[0];
    expect(item).toMatchObject({
      kind: 'reminder',
      id: reminder.id,
      navigable: true,
      meta: {
        pageId: page.id,
        blockId,
        link: `/anotacoes/${page.id}#b-${blockId}`,
      },
    });
  });

  it('I3: lembrete avulso com rrule semanal aparece 4 vezes no mês', () => {
    const reminder = reminders.create(ctx, {
      title: 'Revisão semanal',
      dueAt: at('2026-12-07', '09:00'),
      rrule: 'FREQ=WEEKLY',
    });

    const items = feed(
      rangeQuery('2026-12-01', '2027-01-01', { sources: ['reminders'] }),
    ).items.filter((item) => item.id === reminder.id);
    expect(items.map((item) => item.start)).toEqual([
      at('2026-12-07', '09:00'),
      at('2026-12-14', '09:00'),
      at('2026-12-21', '09:00'),
      at('2026-12-28', '09:00'),
    ]);
    expect(new Set(items.map((item) => item.occurrenceAt)).size).toBe(4);
  });

  it('S12 e I4: lembrete de evento, tarefa e rotina não vira item; avulso e de nota viram', () => {
    const day = '2026-11-10';
    const event = createEvent();
    const task = tasks.create(ctx, { title: 'Tarefa', dueDate: day });
    const routine = routines.create(ctx, {
      title: 'Rotina',
      startTime: '07:00',
      daysOfWeek: [weekdayOfDay(day)],
    });
    reminders.create(ctx, {
      title: 'Aviso do evento',
      dueAt: at(day, '08:50'),
      entityType: 'event',
      entityId: event.id,
    });
    reminders.create(ctx, {
      title: 'Aviso da tarefa',
      dueAt: at(day, '09:50'),
      entityType: 'task',
      entityId: task.id,
    });
    reminders.create(ctx, {
      title: 'Aviso da rotina',
      dueAt: at(day, '06:50'),
      entityType: 'routine',
      entityId: routine.id,
    });
    const standalone = reminders.create(ctx, {
      title: 'Avulso',
      dueAt: at(day, '12:00'),
    });

    const items = feed(
      rangeQuery(day, addDays(day, 1), {
        sources: ['events', 'tasks', 'routines', 'reminders'],
      }),
    ).items;
    expect(items.map((item) => item.kind).sort()).toEqual(['event', 'reminder', 'routine', 'task']);
    expect(items.filter((item) => item.kind === 'reminder').map((item) => item.id)).toEqual([
      standalone.id,
    ]);
  });

  it('regra antiga e inválida no banco não derruba o feed (2.12)', () => {
    const reminder = reminders.create(ctx, {
      title: 'Regra velha',
      dueAt: at('2026-11-10', '15:00'),
      rrule: 'FREQ=WEEKLY',
    });
    core.db
      .update(remindersTable)
      .set({ rrule: 'FREQ=SECONDLY' })
      .where(eq(remindersTable.id, reminder.id))
      .run();

    const result = feed(rangeQuery('2026-11-10', '2026-11-11', { sources: ['reminders'] }));
    expect(result.items).toEqual([]);
    expect(logEntries).toContainEqual({
      level: 'warn',
      message: 'Regra de lembrete inválida ignorada no feed da agenda.',
      provider: 'reminders',
    });
  });
});

describe('provedor novo (I11)', () => {
  it('registra uma fonte que o serviço não conhece e ela aparece no feed sem mudar a rota', () => {
    const registry = new AgendaRegistry();
    registry.register(fakeProvider('tasks', 2, 500));
    const custom = createAgendaService(core, registry);

    const result = custom.feed(ctx, rangeQuery('2026-11-10', '2026-11-11'));
    expect(result.items).toHaveLength(2);
    expect(result.items.map((item) => item.title)).toEqual(['Item 500', 'Item 501']);
    expect(custom.sources(ctx).items).toEqual([
      { id: 'tasks', label: 'Fonte de teste', icon: 'alarm-clock', palettes: ['blue'] },
    ]);
  });
});

describe('cursor da fonte de pessoa (2.5)', () => {
  it('pagina o marcador de pessoa pelo cursor', () => {
    const helena = addPersonRow({ name: 'Helena Prado', birthMonth: 11, birthDay: 12 });
    const tomas = addPersonRow({ name: 'Tomás Reis', birthMonth: 11, birthDay: 13 });
    const query = rangeQuery('2027-11-01', '2027-12-01', { sources: ['people'], limit: 1 });

    const first = feed(query);
    expect(first.items.map((item) => item.id)).toEqual([helena]);
    expect(first.nextCursor).not.toBeNull();

    const second = feed({ ...query, cursor: first.nextCursor ?? undefined });
    expect(second.items.map((item) => item.id)).toEqual([tomas]);
    expect(second.nextCursor).toBeNull();
  });
});
