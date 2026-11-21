import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventCreateInput, FinanceRecurrenceCreateInput } from '@cupula/contracts';
import {
  eventExceptions,
  eventPeople as eventPeopleTable,
  events,
  financeRecurrences as financeRecurrenceTable,
  habits,
  jobs,
  newId,
  people as peopleTable,
  personDates as personDatesTable,
  personInteractions as personInteractionsTable,
  personNameKey,
  reminders as reminderTable,
  routineChecks,
  taskCompletions,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { dayStartMs, addDays, formatDay, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { userCtx } from '../ctx.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { IntegrityError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import { createCalendarsService } from './calendars.ts';
import { createCupolasService } from './cupolas.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import { createFinanceRecurrencesService } from './finance-recurrences.ts';
import type { FinanceRecurrencesService } from './finance-recurrences.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createNotificationsService } from './notifications.ts';
import { createHabitsService } from './habits.ts';
import type { HabitsService } from './habits.ts';
import { createGoalsService } from './goals.ts';
import { createProjectsService } from './projects.ts';
import { createProjectStatusesService } from './project-statuses.ts';
import { weekOf } from '../habits/schedule.ts';
import {
  AGENDA_HISTORY_RETENTION_MS,
  createReminderHorizonJob,
  HABIT_REMINDER_HORIZON_DAYS,
  pruneAgendaHistory,
  refreshReminderHorizon,
} from './reminder-horizon.ts';
import type { HorizonCursor } from './reminder-horizon.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createRoutinesService } from './routines.ts';
import type { RoutinesService } from './routines.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';

const TZ = 'America/Sao_Paulo';
const DAY_MS = 24 * 60 * 60_000;
const MINUTE_MS = 60_000;

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let eventsService: EventsService;
let tasksService: TasksService;
let routinesService: RoutinesService;
let habitsService: HabitsService;
let financeAccounts: FinanceAccountsService;
let financeRecurrences: FinanceRecurrencesService;
let financeTransactions: FinanceTransactionsService;
let reminders: RemindersService;
let notifications: ReturnType<typeof createNotificationsService>;
let calendarId: string;
let warns: string[];

function recordingLogger(): Logger {
  return {
    info: () => undefined,
    warn: (message) => {
      warns.push(message);
    },
    error: () => undefined,
  };
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  warns = [];
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-horizonte-teste')),
    filesKey: Buffer.alloc(32, 7),
    dbKey: Buffer.alloc(32, 8),
    logger: recordingLogger(),
    now: env.clock.now,
  });
  eventsService = createEventsService(core);
  tasksService = createTasksService(core);
  routinesService = createRoutinesService(core);
  habitsService = createHabitsService(core);
  financeAccounts = createFinanceAccountsService(core);
  financeRecurrences = createFinanceRecurrencesService(core);
  financeTransactions = createFinanceTransactionsService(core);
  reminders = createRemindersService(core);
  notifications = createNotificationsService(core);
  calendarId = createCalendarsService(core).ensureDefault(ctx).id;
});

afterEach(() => {
  handle.close();
  cleanup();
});

function timedEvent(startAt: number, minutes: number[], overrides: Partial<EventCreateInput> = {}) {
  return eventsService.create(ctx, {
    calendarId,
    title: 'Consulta',
    allDay: false,
    startAt,
    endAt: startAt + 60 * MINUTE_MS,
    timeZone: TZ,
    reminderMinutes: minutes,
    ...overrides,
  });
}

function pendingOf(entityType: string, entityId: string) {
  return reminders
    .list(ctx, { limit: 100, entityId, status: 'pending' })
    .items.filter((row) => row.entityType === entityType);
}

/**
 * Conta as instruções SQL preparadas durante `run` cujo texto contém `needle`. O driver não
 * tem cache de preparo: cada consulta passa por `prepare`, então o número é o de consultas.
 */
function countPrepared(needle: string, run: () => void): number {
  const spy = vi.spyOn(handle.sqlite, 'prepare');
  try {
    run();
    return spy.mock.calls.filter(([source]) => source.includes(needle)).length;
  } finally {
    spy.mockRestore();
  }
}

describe('horizonte de lembretes (2.11)', () => {
  it('cria uma linha por ocorrência, é idempotente e respeita o horizonte de 30 dias', () => {
    const now = env.clock.now();
    const startAt = now + 3 * 60 * MINUTE_MS;
    const event = timedEvent(startAt, [10, 60]);

    const first = refreshReminderHorizon(core, ctx);
    expect(first).toMatchObject({ created: 2, removed: 0, pending: 2, capped: false });
    const rows = pendingOf('event', event.id);
    expect(rows.map((row) => row.dueAt).sort((a, b) => a - b)).toEqual([
      startAt - 60 * MINUTE_MS,
      startAt - 10 * MINUTE_MS,
    ]);
    expect(rows.map((row) => row.occurrenceAt)).toEqual([startAt, startAt]);

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({
      created: 0,
      removed: 0,
      pending: 2,
      capped: false,
    });
    expect(pendingOf('event', event.id)).toHaveLength(2);

    const series = timedEvent(now + 60 * MINUTE_MS, [0], {
      title: 'Diário',
      endAt: now + 120 * MINUTE_MS,
      rrule: 'FREQ=DAILY',
    });
    refreshReminderHorizon(core, ctx);
    const seriesRows = pendingOf('event', series.id);
    expect(seriesRows).toHaveLength(30);
    expect(Math.max(...seriesRows.map((row) => row.occurrenceAt ?? 0))).toBeLessThan(
      now + 30 * DAY_MS + 60 * MINUTE_MS,
    );
  });

  it('lê as exceções de todas as séries numa consulta só (REV-2-09)', () => {
    const now = env.clock.now();
    const series = [0, 1, 2, 3].map((index) => {
      const startAt = now + (index + 1) * DAY_MS + 60 * MINUTE_MS;
      const event = timedEvent(startAt, [10], {
        title: `Série ${String(index)}`,
        rrule: 'FREQ=WEEKLY;COUNT=3',
      });
      eventsService.update(ctx, event.id, {
        baseRevision: 1,
        scope: 'this',
        occurrence: startAt,
        title: `Série ${String(index)} editada`,
      });
      return event;
    });

    expect(
      countPrepared('from "event_exceptions"', () => {
        refreshReminderHorizon(core, ctx);
      }),
    ).toBe(1);

    for (const event of series) {
      expect(pendingOf('event', event.id).length).toBeGreaterThan(0);
    }
  });

  it('apaga as pendentes ao editar o horário e ao apagar o evento, e recria as válidas', () => {
    const startAt = env.clock.now() + 3 * 60 * MINUTE_MS;
    const event = timedEvent(startAt, [10]);
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('event', event.id)).toHaveLength(1);

    const moved = startAt + 2 * 60 * MINUTE_MS;
    eventsService.update(ctx, event.id, {
      baseRevision: event.revision,
      startAt: moved,
      endAt: moved + 60 * MINUTE_MS,
    });
    expect(pendingOf('event', event.id)).toEqual([]);
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({
      created: 1,
      removed: 0,
      pending: 1,
    });
    expect(pendingOf('event', event.id).map((row) => row.dueAt)).toEqual([moved - 10 * MINUTE_MS]);

    eventsService.delete(ctx, event.id, { scope: 'all' });
    expect(pendingOf('event', event.id)).toEqual([]);
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({
      created: 0,
      removed: 0,
      pending: 0,
    });
    expect(pendingOf('event', event.id)).toHaveLength(0);
  });

  it('não apaga pendente vencida e ainda não disparada; o disparo continua no `fire`', () => {
    const now = env.clock.now();
    const event = timedEvent(now + 60 * MINUTE_MS, []);
    const reminder = reminders.createForOccurrence(ctx, {
      title: 'Consulta',
      dueAt: now - 10 * MINUTE_MS,
      occurrenceAt: now - 5 * MINUTE_MS,
      entityType: 'event',
      entityId: event.id,
    });
    if (reminder === null) {
      throw new Error('Esperava a linha de lembrete da ocorrência.');
    }

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ removed: 0, pending: 1 });
    expect(pendingOf('event', event.id)).toHaveLength(1);

    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items[0]).toMatchObject({
      reminderId: reminder.id,
    });
  });

  it('cobre rotina pelos dias da semana e pelo deslocamento próprio', () => {
    const today = formatDay(env.clock.now(), TZ);
    const routine = routinesService.create(ctx, {
      title: 'Rotina da manhã',
      startTime: '23:00',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      reminderOffsetMinutes: 15,
    });

    refreshReminderHorizon(core, ctx);
    const rows = pendingOf('routine', routine.id);
    expect(rows.length).toBeGreaterThanOrEqual(29);
    expect(rows[0]?.dueAt).toBe((rows[0]?.occurrenceAt ?? 0) - 15 * MINUTE_MS);
    expect(rows.every((row) => formatDay(row.occurrenceAt ?? 0, TZ) >= today)).toBe(true);
    expect(rows.every((row) => row.title === 'Rotina da manhã')).toBe(true);
    routinesService.update(ctx, routine.id, {
      baseRevision: routine.revision,
      isActive: false,
    });
    expect(pendingOf('routine', routine.id)).toEqual([]);
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({
      created: 0,
      removed: 0,
    });
  });

  it('cobre tarefa com data pelo offset próprio e limpa as pendentes ao editar e concluir', () => {
    const now = env.clock.now();
    const dueAt = now + 3 * 60 * MINUTE_MS;
    const task = tasksService.create(ctx, {
      title: 'Pagar conta',
      dueAt,
      reminderOffsetMinutes: 10,
    });
    const tomorrow = formatDay(now + DAY_MS, TZ);
    const dayTask = tasksService.create(ctx, {
      title: 'Regar plantas',
      dueDate: tomorrow,
      reminderOffsetMinutes: 30,
    });
    const withoutReminder = tasksService.create(ctx, { title: 'Sem aviso', dueAt });
    const undated = tasksService.create(ctx, { title: 'Sem data', reminderOffsetMinutes: 5 });

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 2, capped: false });
    expect(pendingOf('task', task.id)).toMatchObject([
      { occurrenceAt: dueAt, dueAt: dueAt - 10 * MINUTE_MS, title: 'Pagar conta' },
    ]);
    expect(pendingOf('task', dayTask.id)).toMatchObject([
      { occurrenceAt: dayStartMs(tomorrow, TZ), dueAt: dayStartMs(tomorrow, TZ) - 30 * MINUTE_MS },
    ]);
    expect(pendingOf('task', withoutReminder.id)).toEqual([]);
    expect(pendingOf('task', undated.id)).toEqual([]);

    const moved = dueAt + 2 * 60 * MINUTE_MS;
    const updated = tasksService.update(ctx, task.id, {
      baseRevision: task.revision,
      dueAt: moved,
    });
    expect(pendingOf('task', task.id)).toEqual([]);
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1, removed: 0 });
    expect(pendingOf('task', task.id).map((row) => row.dueAt)).toEqual([moved - 10 * MINUTE_MS]);

    tasksService.complete(ctx, task.id, { baseRevision: updated.revision });
    expect(pendingOf('task', task.id)).toEqual([]);
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0, removed: 0 });
    expect(pendingOf('task', task.id)).toEqual([]);
  });

  it('para de criar no teto e o job grava a contagem sem dado do item', async () => {
    const startAt = env.clock.now() + 5 * 60 * MINUTE_MS;
    timedEvent(startAt, [10, 60, 120]);

    const result = refreshReminderHorizon(core, ctx, { maxPending: 2 });
    expect(result).toMatchObject({ created: 2, pending: 2, capped: true });

    const job = createReminderHorizonJob(core, { maxPending: 2 });
    const run = {
      id: 'job-1',
      kind: 'agenda.reminder_horizon',
      userId: ctx.userId,
      payload: null,
      attempts: 1,
    };
    try {
      await job(run, ctx);
      throw new Error('o job deveria falhar no teto');
    } catch (error) {
      expect(error).toBeInstanceOf(IntegrityError);
      expect((error as Error).message).toContain('2 pendentes');
      expect((error as Error).message).not.toContain('Consulta');
    }
  });
});

describe('soneca por ocorrência (2.11)', () => {
  it('adiar uma ocorrência não arma nem adia as outras', () => {
    const now = env.clock.now();
    const event = timedEvent(now + 60 * MINUTE_MS, []);
    const first = reminders.createForOccurrence(ctx, {
      title: 'Consulta',
      dueAt: now - 10 * MINUTE_MS,
      occurrenceAt: now - 5 * MINUTE_MS,
      entityType: 'event',
      entityId: event.id,
    });
    const second = reminders.createForOccurrence(ctx, {
      title: 'Consulta',
      dueAt: now - 10 * MINUTE_MS,
      occurrenceAt: now - 4 * MINUTE_MS,
      entityType: 'event',
      entityId: event.id,
    });
    if (first === null || second === null) {
      throw new Error('Esperava as duas linhas de ocorrência.');
    }

    reminders.update(ctx, first.id, { snoozedUntil: now + 60 * MINUTE_MS });
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(
      notifications
        .list(ctx, { limit: 10, unreadOnly: false })
        .items.map((item) => item.reminderId),
    ).toEqual([second.id]);

    env.clock.advance(61 * MINUTE_MS);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(
      notifications
        .list(ctx, { limit: 10, unreadOnly: false })
        .items.map((item) => item.reminderId),
    ).toContain(first.id);
  });
  it('não avisa lembrete de item apagado: a pendente vencida é descartada', () => {
    const now = env.clock.now();
    const occurrenceAt = now + 60 * MINUTE_MS;
    const event = timedEvent(occurrenceAt, []);
    reminders.createForOccurrence(ctx, {
      entityType: 'event',
      entityId: event.id,
      title: 'Consulta',
      occurrenceAt,
      dueAt: now - 1,
    });
    eventsService.delete(ctx, event.id, { scope: 'all' });

    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingOf('event', event.id)).toEqual([]);
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items).toEqual([]);
  });

  it('a soneca vale por ocorrência: adiar uma não adia a outra', () => {
    const now = env.clock.now();
    const occurrenceAt = now + 60 * MINUTE_MS;
    const event = timedEvent(occurrenceAt, []);
    for (const offset of [0, 60 * MINUTE_MS]) {
      reminders.createForOccurrence(ctx, {
        entityType: 'event',
        entityId: event.id,
        title: 'Consulta',
        occurrenceAt: occurrenceAt + offset,
        dueAt: now - 1,
      });
    }
    const [first, second] = pendingOf('event', event.id);
    if (first === undefined || second === undefined) {
      throw new Error('faltaram os lembretes da ocorrência');
    }

    reminders.update(ctx, first.id, { snoozedUntil: now + 30 * MINUTE_MS });
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(reminders.list(ctx, { limit: 10, status: 'fired' }).items.map((row) => row.id)).toEqual([
      second.id,
    ]);

    env.clock.advance(30 * MINUTE_MS);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(
      reminders
        .list(ctx, { limit: 10, status: 'fired' })
        .items.map((row) => row.id)
        .sort(),
    ).toEqual([first.id, second.id].sort());
  });
});

describe('expansão de rrule do lembrete avulso (2.12 e S10)', () => {
  it('dispara e move due_at para a próxima ocorrência depois de agora', () => {
    const now = env.clock.now();
    const reminder = reminders.create(ctx, {
      title: 'Revisão semanal',
      dueAt: now,
      rrule: 'FREQ=WEEKLY',
    });
    expect(reminder.occurrenceAt).toBe(now);

    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(reminders.list(ctx, { limit: 10 }).items[0]).toMatchObject({
      id: reminder.id,
      status: 'pending',
      dueAt: now + 7 * DAY_MS,
    });

    env.clock.advance(7 * DAY_MS);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(reminders.list(ctx, { limit: 10 }).items[0]).toMatchObject({
      status: 'pending',
      dueAt: now + 14 * DAY_MS,
    });
  });

  it('quando COUNT acaba, o lembrete vira fired', () => {
    const now = env.clock.now();
    const reminder = reminders.create(ctx, {
      title: 'Duas vezes',
      dueAt: now - 1,
      rrule: 'FREQ=DAILY;COUNT=2',
    });
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(reminders.list(ctx, { limit: 10 }).items[0]).toMatchObject({ status: 'pending' });

    env.clock.advance(DAY_MS);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(reminders.list(ctx, { limit: 10 }).items[0]).toMatchObject({
      id: reminder.id,
      status: 'fired',
    });
  });

  it('grava a regra do lembrete avulso em forma canônica (6.1)', () => {
    const now = env.clock.now();
    const created = reminders.create(ctx, {
      title: 'Revisão',
      dueAt: now + MINUTE_MS,
      rrule: 'FREQ=WEEKLY;BYDAY=MO,WE;INTERVAL=1',
    });
    expect(created.rrule).toBe('FREQ=WEEKLY;BYDAY=MO,WE');

    const updated = reminders.update(ctx, created.id, {
      dueAt: now + 2 * MINUTE_MS,
      rrule: 'FREQ=DAILY;INTERVAL=2',
    });
    expect(updated.rrule).toBe('FREQ=DAILY;INTERVAL=2');
    expect(updated.occurrenceAt).toBe(now + 2 * MINUTE_MS);
  });

  it('S10: regra antiga inválida não derruba o laço, marca fired e não vaza a regra no log', () => {
    const now = env.clock.now();
    const invalidId = newId();
    handle.db
      .insert(reminderTable)
      .values({
        id: invalidId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Regra quebrada',
        dueAt: now - 2,
        occurrenceAt: now - 2,
        rrule: 'FREQ=MINUTELY',
        status: 'pending',
      })
      .run();
    const healthy = reminders.create(ctx, { title: 'Saudável', dueAt: now - 1 });

    expect(reminders.fireDue(ctx)).toEqual({ fired: 2 });
    const fired = reminders.list(ctx, { limit: 10, status: 'fired' }).items;
    expect(fired.map((row) => row.id).sort()).toEqual([invalidId, healthy.id].sort());

    expect(warns).toHaveLength(1);
    expect(warns[0]).not.toContain('MINUTELY');
    expect(warns[0]).not.toContain('Regra quebrada');
    expect(
      notifications
        .list(ctx, { limit: 10, unreadOnly: false })
        .items.map((item) => item.title)
        .sort(),
    ).toEqual(['Regra quebrada', 'Saudável']);
  });
});

describe('link da notificação (2.14 e S13)', () => {
  it('monta o destino de evento, tarefa e rotina no servidor, sem texto do usuário', () => {
    const now = env.clock.now();
    const occurrenceAt = now + 60 * MINUTE_MS;
    const day = formatDay(occurrenceAt, TZ);
    const event = timedEvent(occurrenceAt, []);
    const task = tasksService.create(ctx, { title: 'Comprar café' });
    const routine = routinesService.create(ctx, {
      title: 'Alongar',
      startTime: '07:00',
      daysOfWeek: [1],
    });
    const standalone = reminders.create(ctx, { title: 'Regar as plantas', dueAt: now - 1 });

    for (const [entityType, entityId, title] of [
      ['event', event.id, 'Consulta'],
      ['task', task.id, 'Comprar café'],
      ['routine', routine.id, 'Alongar'],
    ] as const) {
      reminders.createForOccurrence(ctx, {
        entityType,
        entityId,
        title,
        occurrenceAt,
        dueAt: now - 1,
      });
    }
    expect(reminders.fireDue(ctx)).toEqual({ fired: 4 });

    const links = new Map(
      notifications
        .list(ctx, { limit: 10, unreadOnly: false })
        .items.map((item) => [item.title, item.link]),
    );
    expect(links.get('Consulta')).toBe(`/calendario?evento=${event.id}&data=${day}`);
    expect(links.get('Comprar café')).toBe(`/calendario/tarefas?tarefa=${task.id}`);
    expect(links.get('Alongar')).toBe(`/calendario/rotinas?rotina=${routine.id}&dia=${day}`);
    expect(links.get('Regar as plantas')).toBe(`/?lembrete=${standalone.id}`);
    for (const link of links.values()) {
      expect(link).not.toContain(' ');
      expect(link).not.toContain('Comprar');
    }
  });
});

describe('avisos de finanças (fase 5, I2)', () => {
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
    const category = createFinanceCategoriesService(core)
      .list(ctx)
      .items.flatMap((item) => [item, ...item.children])
      .find((item) => item.kind === 'expense' && item.name === 'Mercado');
    if (category === undefined) {
      throw new Error('faltou a categoria Mercado');
    }
    return { account, card, categoryId: category.id };
  }

  function createBill(
    accountId: string,
    categoryId: string,
    overrides: Partial<FinanceRecurrenceCreateInput> = {},
  ) {
    return financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 150_000,
      accountId,
      categoryId,
      description: 'Aluguel',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=20',
      startDay: '2027-01-20',
      remindDaysBefore: 2,
      ...overrides,
    });
  }

  it('gera o aviso 2 dias antes e a notificação aponta para a recorrência', () => {
    const { account, categoryId } = financeFixture();
    const bill = createBill(account.id, categoryId);
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1, capped: false });
    const pending = pendingOf('finance', bill.id);
    expect(pending).toMatchObject([
      {
        title: 'Aluguel',
        occurrenceAt: dayStartMs('2027-01-20', TZ),
        dueAt: dayStartMs('2027-01-18', TZ),
      },
    ]);

    env.clock.advance(3 * DAY_MS);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items[0]).toMatchObject({
      reminderId: pending[0]?.id,
      link: `/financas/recorrencias?recorrencia=${bill.id}`,
    });
  });

  it('efetivar antes cancela o aviso daquele dia (I2)', () => {
    const { account, categoryId } = financeFixture();
    const bill = createBill(account.id, categoryId);
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('finance', bill.id)).toHaveLength(1);

    financeRecurrences.materializeDue(ctx, '2027-01-20');
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('finance', bill.id)).toHaveLength(1);

    const transaction = financeTransactions.list(ctx, {
      from: '2027-01-20',
      to: '2027-01-20',
      limit: 10,
    }).items[0];
    if (transaction === undefined) {
      throw new Error('faltou o lançamento da ocorrência');
    }
    financeTransactions.clear(ctx, transaction.id, {});
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('finance', bill.id)).toEqual([]);
  });

  it('avisa a fatura aberta 2 dias antes e some quando ela é paga', () => {
    const { account, card, categoryId } = financeFixture();
    financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-15',
      amountCents: 4_500,
      accountId: card.id,
      categoryId,
      description: 'Mercado',
    });
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1 });
    expect(pendingOf('finance', card.id)).toMatchObject([
      {
        title: 'Fatura · Visa',
        occurrenceAt: dayStartMs('2027-02-10', TZ),
        dueAt: dayStartMs('2027-02-08', TZ),
      },
    ]);

    financeTransactions.payStatement(ctx, card.id, '2027-02', account.id, 4_500, '2027-01-15');
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('finance', card.id)).toEqual([]);
  });

  it('não avisa fatura cujo estorno passou das compras (piso zero, REV-5-22)', () => {
    const { card, categoryId } = financeFixture();
    const income = createFinanceCategoriesService(core)
      .list(ctx)
      .items.flatMap((item) => [item, ...item.children])
      .find((item) => item.kind === 'income' && item.name === 'Salário');
    if (income === undefined) {
      throw new Error('faltou a categoria Salário');
    }
    financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-15',
      amountCents: 10_000,
      accountId: card.id,
      categoryId,
      description: 'Loja',
    });
    financeTransactions.create(ctx, {
      kind: 'income',
      day: '2027-01-16',
      amountCents: 15_000,
      accountId: card.id,
      categoryId: income.id,
      description: 'Devolução maior',
    });

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0 });
    expect(pendingOf('finance', card.id)).toEqual([]);
  });

  it('abate o estorno do total da fatura: pagar o líquido dispensa o aviso', () => {
    const { account, card, categoryId } = financeFixture();
    const income = createFinanceCategoriesService(core)
      .list(ctx)
      .items.flatMap((item) => [item, ...item.children])
      .find((item) => item.kind === 'income' && item.name === 'Salário');
    if (income === undefined) {
      throw new Error('faltou a categoria Salário');
    }
    financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-15',
      amountCents: 10_000,
      accountId: card.id,
      categoryId,
      description: 'Loja',
    });
    financeTransactions.create(ctx, {
      kind: 'income',
      day: '2027-01-16',
      amountCents: 3_000,
      accountId: card.id,
      categoryId: income.id,
      description: 'Devolução',
    });
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1 });

    financeTransactions.payStatement(ctx, card.id, '2027-02', account.id, 7_000, '2027-01-15');
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('finance', card.id)).toEqual([]);
  });

  it('não avisa recorrência apagada: a pendente é descartada no disparo', () => {
    const { account, categoryId } = financeFixture();
    const bill = createBill(account.id, categoryId, {
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=16',
      startDay: '2027-01-16',
      remindDaysBefore: 0,
    });
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('finance', bill.id)).toHaveLength(1);

    handle.db
      .update(financeRecurrenceTable)
      .set({ deletedAt: env.clock.now() })
      .where(eq(financeRecurrenceTable.id, bill.id))
      .run();
    env.clock.advance(DAY_MS);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(pendingOf('finance', bill.id)).toEqual([]);
  });
});

describe('avisos de projeto (fase 6, 2.9 e I5)', () => {
  function dayOffset(days: number): string {
    return addDays(formatDay(env.clock.now(), TZ), days);
  }

  function projectFixture(
    options: { dueDay?: string | null; milestoneDay?: string; remindEnabled?: boolean } = {},
  ): { readonly projectId: string; readonly milestoneId: string } {
    const cupola = createCupolasService(core).create(ctx, { name: 'Casa' });
    const project = createProjectsService(core).create(ctx, {
      cupolaId: cupola.id,
      name: 'Reforma da cozinha',
      palette: 'amber',
      dueDay: options.dueDay === undefined ? dayOffset(5) : options.dueDay,
      remindEnabled: options.remindEnabled ?? true,
    });
    const milestone = createProjectsService(core).addMilestone(ctx, project.id, {
      title: 'Demolição',
      day: options.milestoneDay ?? dayOffset(3),
    });
    return { projectId: project.id, milestoneId: milestone.id };
  }

  it('avisa 1 dia antes do prazo e de cada marco, às 09:00 locais', () => {
    const { projectId, milestoneId } = projectFixture();
    const dueDay = dayOffset(5);
    const milestoneDay = dayOffset(3);

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 2, capped: false });

    expect(pendingOf('project', projectId)).toMatchObject([
      {
        title: 'Reforma da cozinha',
        occurrenceAt: dayStartMs(dueDay, TZ),
        dueAt: zonedDateTimeToInstant(addDays(dueDay, -1), '09:00', TZ),
      },
    ]);
    expect(pendingOf('project_milestone', milestoneId)).toMatchObject([
      {
        title: 'Reforma da cozinha · Demolição',
        occurrenceAt: dayStartMs(milestoneDay, TZ),
        dueAt: zonedDateTimeToInstant(addDays(milestoneDay, -1), '09:00', TZ),
      },
    ]);
  });

  it('desliga por projeto e some ao concluir ou cancelar', () => {
    const { projectId, milestoneId } = projectFixture();
    const projects = createProjectsService(core);
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 2 });

    projects.update(ctx, projectId, projects.get(ctx, projectId).revision, {
      remindEnabled: false,
    });
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0, removed: 0 });
    expect(pendingOf('project', projectId)).toEqual([]);
    expect(pendingOf('project_milestone', milestoneId)).toEqual([]);

    projects.update(ctx, projectId, projects.get(ctx, projectId).revision, {
      remindEnabled: true,
    });
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 2 });

    const statuses = createProjectStatusesService(core);
    const cupolaId = projects.get(ctx, projectId).cupolaId;
    const done = statuses.list(ctx, cupolaId).items.find((status) => status.kind === 'done');
    if (done === undefined) throw new Error('faltou o status concluído');
    projects.update(ctx, projectId, projects.get(ctx, projectId).revision, {
      statusId: done.id,
    });
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0, removed: 0 });
    expect(pendingOf('project', projectId)).toEqual([]);
    expect(pendingOf('project_milestone', milestoneId)).toEqual([]);
  });

  it('projeto já cancelado não gera aviso', () => {
    const { projectId, milestoneId } = projectFixture();
    const projects = createProjectsService(core);
    const cupolaId = projects.get(ctx, projectId).cupolaId;
    const cancelled = createProjectStatusesService(core)
      .list(ctx, cupolaId)
      .items.find((status) => status.kind === 'cancelled');
    if (cancelled === undefined) throw new Error('faltou o status cancelado');
    projects.update(ctx, projectId, projects.get(ctx, projectId).revision, {
      statusId: cancelled.id,
    });

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0 });
    expect(pendingOf('project', projectId)).toEqual([]);
    expect(pendingOf('project_milestone', milestoneId)).toEqual([]);
  });
});

describe('poda do histórico (4.8 e 6.4)', () => {
  it('apaga conclusões e marcações com mais de 2 anos e mantém as recentes', () => {
    const now = env.clock.now();
    const task = tasksService.create(ctx, { title: 'Tarefa' });
    const routine = routinesService.create(ctx, {
      title: 'Rotina',
      startTime: '07:00',
      daysOfWeek: [1],
    });
    const withSteps = routinesService.replaceSteps(ctx, routine.id, {
      baseRevision: routine.revision,
      steps: [{ title: 'Beber água' }],
    });
    const stepId = withSteps.steps[0]?.id;
    if (stepId === undefined) {
      throw new Error('faltou o passo');
    }

    const old = now - AGENDA_HISTORY_RETENTION_MS - DAY_MS;
    for (const completedAt of [old, now]) {
      handle.db
        .insert(taskCompletions)
        .values({
          userId: ctx.userId,
          createdAt: completedAt,
          updatedAt: completedAt,
          taskId: task.id,
          occurrenceAt: completedAt,
          completedAt,
        })
        .run();
      handle.db
        .insert(routineChecks)
        .values({
          userId: ctx.userId,
          createdAt: completedAt,
          updatedAt: completedAt,
          routineId: routine.id,
          stepId,
          day: formatDay(completedAt, TZ),
          checkedAt: completedAt,
        })
        .run();
    }

    expect(pruneAgendaHistory(core, ctx)).toEqual({
      taskCompletions: 1,
      routineChecks: 1,
      eventExceptions: 0,
    });
    expect(handle.db.select().from(taskCompletions).all()).toHaveLength(1);
    expect(handle.db.select().from(routineChecks).all()).toHaveLength(1);
  });

  it('preserva conclusões enquanto há meta de projeto viva (2.8)', () => {
    const now = env.clock.now();
    const old = now - AGENDA_HISTORY_RETENTION_MS - DAY_MS;
    const cupola = createCupolasService(core).create(ctx, { name: 'Casa' });
    const project = createProjectsService(core).create(ctx, {
      cupolaId: cupola.id,
      name: 'Reforma da cozinha',
      palette: 'amber',
    });
    const projectTask = tasksService.create(ctx, {
      title: 'Comprar tinta',
      projectId: project.id,
    });
    const looseTask = tasksService.create(ctx, { title: 'Avulsa' });
    for (const taskId of [projectTask.id, looseTask.id]) {
      handle.db
        .insert(taskCompletions)
        .values({
          userId: ctx.userId,
          createdAt: old,
          updatedAt: old,
          taskId,
          occurrenceAt: old,
          completedAt: old,
        })
        .run();
    }

    const goals = createGoalsService(core);
    const goal = goals.create(ctx, {
      title: 'Concluir 10 tarefas da Reforma',
      kind: 'numeric',
      source: 'project',
      projectId: project.id,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: formatDay(old, TZ),
    });

    expect(pruneAgendaHistory(core, ctx)).toMatchObject({ taskCompletions: 1 });
    expect(
      handle.db
        .select()
        .from(taskCompletions)
        .all()
        .map((row) => row.taskId),
    ).toEqual([projectTask.id]);

    goals.remove(ctx, goal.id);
    expect(pruneAgendaHistory(core, ctx)).toMatchObject({ taskCompletions: 1 });
    expect(handle.db.select().from(taskCompletions).all()).toEqual([]);
  });

  it('a meta de projeto de outro membro também preserva as conclusões (2.8)', () => {
    const now = env.clock.now();
    const old = now - AGENDA_HISTORY_RETENTION_MS - DAY_MS;
    const cupolas = createCupolasService(core);
    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const goalOwner = newId();
    handle.db
      .insert(users)
      .values({ id: goalOwner, displayName: 'Marta', createdAt: now, updatedAt: now })
      .run();
    const goalOwnerCtx = userCtx(goalOwner, 'req-marta', env.clock.now);
    cupolas.addMember(ctx, cupola.id, goalOwner, 'viewer');
    const project = createProjectsService(core).create(ctx, {
      cupolaId: cupola.id,
      name: 'Reforma da cozinha',
      palette: 'amber',
    });
    const projectTask = tasksService.create(ctx, {
      title: 'Comprar tinta',
      projectId: project.id,
    });
    handle.db
      .insert(taskCompletions)
      .values({
        userId: ctx.userId,
        createdAt: old,
        updatedAt: old,
        taskId: projectTask.id,
        occurrenceAt: old,
        completedAt: old,
      })
      .run();
    createGoalsService(core).create(goalOwnerCtx, {
      title: 'Concluir 10 tarefas da Reforma',
      kind: 'numeric',
      source: 'project',
      projectId: project.id,
      unit: 'tarefas',
      startValue: 0,
      targetValue: 10,
      startDay: formatDay(old, TZ),
    });

    expect(pruneAgendaHistory(core, ctx)).toMatchObject({ taskCompletions: 0 });
    expect(
      handle.db
        .select()
        .from(taskCompletions)
        .all()
        .map((row) => row.taskId),
    ).toEqual([projectTask.id]);
  });

  it('apaga exceções de séries excluídas há mais de 30 dias', () => {
    const now = env.clock.now();
    const startAt = now + 60 * MINUTE_MS;
    const event = timedEvent(startAt, [], { rrule: 'FREQ=WEEKLY' });
    eventsService.delete(ctx, event.id, { scope: 'all' });
    handle.db
      .update(events)
      .set({ deletedAt: now - 40 * DAY_MS })
      .where(eq(events.id, event.id))
      .run();
    handle.db
      .insert(eventExceptions)
      .values({
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        eventId: event.id,
        recurrenceAt: startAt,
        kind: 'cancelled',
      })
      .run();

    expect(pruneAgendaHistory(core, ctx)).toMatchObject({ eventExceptions: 1 });
    expect(handle.db.select().from(eventExceptions).all()).toEqual([]);
  });
});

describe('orçamento por rodada do horizonte (SEG-2-01)', () => {
  const BUDGET = 500;

  function ancientYearlySeries(count: number, month: number, dayOfMonth: number): void {
    const now = env.clock.now();
    const rrule = `FREQ=YEARLY;BYMONTH=${String(month)};BYMONTHDAY=${String(dayOfMonth)}`;
    const rows = Array.from({ length: count }, (_, index) => ({
      id: newId(),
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
      reminderMinutes: [10],
    }));
    for (let start = 0; start < rows.length; start += 100) {
      handle.db
        .insert(events)
        .values(rows.slice(start, start + 100))
        .run();
    }
  }

  function pendingCount(): number {
    return handle.db
      .select({ id: reminderTable.id })
      .from(reminderTable)
      .where(eq(reminderTable.status, 'pending'))
      .all().length;
  }

  it(
    '1 000 séries antigas respeitam o orçamento e completam nas rodadas seguintes',
    { timeout: 90_000 },
    () => {
      const now = env.clock.now();
      const day = formatDay(now + 5 * DAY_MS, TZ);
      const month = Number(day.slice(5, 7));
      const dayOfMonth = Number(day.slice(8, 10));
      ancientYearlySeries(1_000, month, dayOfMonth);

      let cursor: HorizonCursor | null = null;
      let rounds = 0;
      let created = 0;
      let iterations = 0;
      for (;;) {
        const result = refreshReminderHorizon(core, ctx, {
          iterationBudget: BUDGET,
          after: cursor,
        });
        rounds += 1;
        expect(rounds).toBeLessThan(100);
        expect(result.capped).toBe(false);
        expect(result.iterations).toBeLessThanOrEqual(BUDGET);
        created += result.created;
        iterations += result.iterations;
        cursor = result.nextCursor;
        if (cursor === null) {
          break;
        }
      }

      expect(rounds).toBeGreaterThan(1);
      expect(iterations).toBeLessThanOrEqual(rounds * BUDGET);
      expect(iterations).toBe(1_000);
      expect(created).toBe(1_000);
      expect(pendingCount()).toBe(1_000);
    },
  );

  it('o job grava o ponto de retomada e continua na rodada seguinte', async () => {
    const now = env.clock.now();
    const day = formatDay(now + 5 * DAY_MS, TZ);
    const month = Number(day.slice(5, 7));
    const dayOfMonth = Number(day.slice(8, 10));
    ancientYearlySeries(300, month, dayOfMonth);

    const jobId = newId();
    handle.db
      .insert(jobs)
      .values({
        id: jobId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        kind: 'agenda.reminder_horizon',
        runAt: now,
      })
      .run();
    const job = createReminderHorizonJob(core, { iterationBudget: 100 });

    function storedPayload() {
      return handle.db.select().from(jobs).where(eq(jobs.id, jobId)).get()?.payloadJson ?? null;
    }
    async function runRound(): Promise<void> {
      const outcome = await job(
        {
          id: jobId,
          kind: 'agenda.reminder_horizon',
          userId: ctx.userId,
          payload: storedPayload(),
          attempts: 1,
        },
        ctx,
      );
      expect(outcome?.nextRunAt).toBe(now + 60 * MINUTE_MS);
    }

    await runRound();
    expect(storedPayload()).not.toBeNull();
    expect(pendingCount()).toBe(100);
    expect(pendingCount()).toBeLessThan(300);

    let rounds = 1;
    while (storedPayload() !== null) {
      rounds += 1;
      expect(rounds).toBeLessThan(10);
      await runRound();
    }
    expect(rounds).toBeGreaterThan(1);
    expect(pendingCount()).toBe(300);
  });
});

describe('lembretes de hábito (I3)', () => {
  const REMINDER_TIME = '22:00';

  function createHabit(overrides: Partial<Parameters<HabitsService['create']>[1]> = {}) {
    return habitsService.create(ctx, {
      title: 'Beber água',
      kind: 'check',
      frequency: 'daily',
      reminderTime: REMINDER_TIME,
      ...overrides,
    });
  }

  function dayOf(row: { readonly occurrenceAt?: number | null | undefined }): string {
    return formatDay(row.occurrenceAt ?? 0, TZ);
  }

  function daysOf(habitId: string): string[] {
    return pendingOf('habit', habitId).map(dayOf);
  }

  it('gera um lembrete por dia agendado no horizonte curto de 7 dias (2.9 e SEG-4-06)', () => {
    const habit = createHabit();
    const result = refreshReminderHorizon(core, ctx);

    expect(result).toMatchObject({
      created: HABIT_REMINDER_HORIZON_DAYS,
      capped: false,
      iterations: 1,
    });
    const rows = pendingOf('habit', habit.id);
    const today = formatDay(env.clock.now(), TZ);
    expect(rows.map(dayOf)).toEqual(
      Array.from({ length: HABIT_REMINDER_HORIZON_DAYS }, (_, index) => addDays(today, index)),
    );
    expect(rows.every((row) => row.dueAt === row.occurrenceAt)).toBe(true);
    expect(rows.every((row) => row.title === 'Beber água')).toBe(true);
    expect(rows.every((row) => row.entityType === 'habit')).toBe(true);

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({
      created: 0,
      removed: 0,
      pending: HABIT_REMINDER_HORIZON_DAYS,
    });
  });

  it('em weekly, para de criar na semana que atingiu a meta (2.9)', () => {
    const habit = createHabit({ frequency: 'weekly', timesPerWeek: 1 });
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('habit', habit.id)).toHaveLength(HABIT_REMINDER_HORIZON_DAYS);

    const today = formatDay(env.clock.now(), TZ);
    const week = weekOf(today, 0);
    habitsService.setLog(ctx, habit.id, today, 1);
    expect(daysOf(habit.id)).not.toContain(today);

    refreshReminderHorizon(core, ctx);
    const after = daysOf(habit.id);
    const expected = Array.from({ length: HABIT_REMINDER_HORIZON_DAYS }, (_, index) =>
      addDays(today, index),
    ).filter((day) => day > week.to);
    expect([...after].sort()).toEqual(expected);
  });

  it('cumprir antes do horário cancela o do dia; desfazer não o recria na hora (I3)', () => {
    const habit = createHabit();
    const activity = createActivityService(core);
    refreshReminderHorizon(core, ctx);

    const today = formatDay(env.clock.now(), TZ);
    expect(daysOf(habit.id)).toContain(today);

    habitsService.setLog(ctx, habit.id, today, 1);
    const cancelled = pendingOf('habit', habit.id);
    expect(cancelled.map(dayOf)).not.toContain(today);
    expect(cancelled).toHaveLength(HABIT_REMINDER_HORIZON_DAYS - 1);

    const entry = activity
      .list(ctx, { limit: 10 })
      .items.find((item) => item.entityType === 'habit_log' && item.action === 'create');
    if (entry === undefined) {
      throw new Error('faltou a entrada do registro do hábito');
    }
    activity.undo(ctx, entry.id);
    expect(pendingOf('habit', habit.id)).toHaveLength(HABIT_REMINDER_HORIZON_DAYS - 1);

    refreshReminderHorizon(core, ctx);
    expect(daysOf(habit.id)).toContain(today);
    expect(pendingOf('habit', habit.id)).toHaveLength(HABIT_REMINDER_HORIZON_DAYS);
  });

  it('um dia já cumprido não vira pendência na rodada seguinte (REV-4-01)', () => {
    const habit = createHabit();
    refreshReminderHorizon(core, ctx);
    const today = formatDay(env.clock.now(), TZ);
    expect(daysOf(habit.id)).toContain(today);

    habitsService.setLog(ctx, habit.id, today, 1);
    expect(daysOf(habit.id)).not.toContain(today);

    const result = refreshReminderHorizon(core, ctx);
    expect(result.created).toBe(0);
    expect(daysOf(habit.id)).not.toContain(today);
    expect(pendingOf('habit', habit.id)).toHaveLength(HABIT_REMINDER_HORIZON_DAYS - 1);
  });

  it('arquivar remove as pendentes futuras e o aviso daquele dia não dispara', () => {
    const habit = createHabit();
    refreshReminderHorizon(core, ctx);
    expect(pendingOf('habit', habit.id)).toHaveLength(HABIT_REMINDER_HORIZON_DAYS);

    habitsService.archive(ctx, habit.id);
    const result = refreshReminderHorizon(core, ctx);
    expect(result.removed).toBe(HABIT_REMINDER_HORIZON_DAYS - 1);
    expect(daysOf(habit.id)).toEqual([formatDay(env.clock.now(), TZ)]);

    env.clock.advance(DAY_MS);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 0 });
    expect(notifications.list(ctx, { limit: 10, unreadOnly: false }).items).toEqual([]);
    expect(pendingOf('habit', habit.id)).toEqual([]);
  });

  it('o aviso do hábito abre a tela do hábito e hábito excluído não avisa', () => {
    const habit = createHabit();
    const gone = createHabit({ title: 'Sumiu' });
    refreshReminderHorizon(core, ctx);

    env.clock.advance(DAY_MS);
    habitsService.remove(ctx, gone.id);
    expect(reminders.fireDue(ctx)).toEqual({ fired: 1 });
    const items = notifications.list(ctx, { limit: 10, unreadOnly: false }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'Beber água',
      link: `/metas/habitos/${habit.id}`,
    });
    expect(pendingOf('habit', gone.id)).toEqual([]);
  });

  it('o orçamento agregado cobre hábitos e eventos na mesma rodada (SEG-2-01)', () => {
    const first = createHabit();
    createHabit({ title: 'Ler', reminderTime: '07:00' });

    const result = refreshReminderHorizon(core, ctx, { iterationBudget: 1 });
    expect(result.iterations).toBe(1);
    expect(pendingOf('habit', first.id).length).toBeGreaterThan(0);
  });

  it('com o teto apertado cria o aviso mais próximo primeiro, de qualquer fonte (SEG-2-01)', () => {
    const now = env.clock.now();
    const today = formatDay(now, TZ);
    const event = timedEvent(zonedDateTimeToInstant(addDays(today, 1), '09:00', TZ), [0]);

    const habitId = newId();
    handle.db
      .insert(habits)
      .values({
        id: habitId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Beber água',
        kind: 'check',
        frequency: 'daily',
        startDay: addDays(today, 3),
        reminderTime: REMINDER_TIME,
        position: 0,
        revision: 1,
      })
      .run();

    const first = refreshReminderHorizon(core, ctx, { maxPending: 1 });
    expect(first).toMatchObject({ created: 1, capped: true, pending: 1 });
    expect(pendingOf('event', event.id)).toHaveLength(1);
    expect(pendingOf('habit', habitId)).toEqual([]);

    const second = refreshReminderHorizon(core, ctx, { maxPending: 2 });
    expect(second).toMatchObject({ created: 1, capped: true, pending: 2 });
    expect(pendingOf('habit', habitId).map(dayOf)).toEqual([addDays(today, 3)]);
  });
});

describe('avisos de pessoa (fase 7, 2.4, 2.5 e I2)', () => {
  function addPerson(input: {
    readonly name: string;
    readonly birthMonth?: number;
    readonly birthDay?: number;
    readonly birthYear?: number;
    readonly remindDaysBefore?: number;
    readonly contactEveryDays?: number;
    readonly cadenceStartedDay?: string;
    readonly contactSnoozedUntil?: string;
  }): string {
    const id = newId();
    const now = env.clock.now();
    handle.db
      .insert(peopleTable)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: input.name,
        nameKey: personNameKey(input.name),
        birthMonth: input.birthMonth ?? null,
        birthDay: input.birthDay ?? null,
        birthYear: input.birthYear ?? null,
        remindDaysBefore: input.remindDaysBefore ?? 3,
        contactEveryDays: input.contactEveryDays ?? null,
        cadenceStartedDay: input.cadenceStartedDay ?? null,
        contactSnoozedUntil: input.contactSnoozedUntil ?? null,
      })
      .run();
    return id;
  }

  function addDate(input: {
    readonly personId: string;
    readonly label: string;
    readonly month: number;
    readonly day: number;
    readonly year?: number | null;
    readonly yearly: boolean;
  }): string {
    const id = newId();
    const now = env.clock.now();
    handle.db
      .insert(personDatesTable)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        personId: input.personId,
        label: input.label,
        month: input.month,
        day: input.day,
        year: input.year ?? null,
        yearly: input.yearly,
      })
      .run();
    return id;
  }

  it('avisa o aniversário 3 dias antes, às 09:00 locais, uma vez por ocorrência', () => {
    const helena = addPerson({
      name: 'Helena Prado',
      birthMonth: 1,
      birthDay: 20,
      birthYear: 1992,
    });

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1, capped: false });

    expect(pendingOf('person_birthday', helena)).toMatchObject([
      {
        title: 'Aniversário · Helena Prado',
        occurrenceAt: dayStartMs('2027-01-20', TZ),
        dueAt: zonedDateTimeToInstant('2027-01-17', '09:00', TZ),
        status: 'pending',
        entityType: 'person_birthday',
        entityId: helena,
      },
    ]);

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0, removed: 0 });
    expect(pendingOf('person_birthday', helena)).toHaveLength(1);
  });

  it('avisa cada data anual e a única no dia dela, e a edição recria o pendente', () => {
    const helena = addPerson({ name: 'Helena Prado' });
    const casamento = addDate({
      personId: helena,
      label: 'Casamento',
      month: 1,
      day: 30,
      year: 2018,
      yearly: true,
    });
    const formatura = addDate({
      personId: helena,
      label: 'Formatura',
      month: 2,
      day: 10,
      year: 2027,
      yearly: false,
    });
    const viagem = addDate({
      personId: helena,
      label: 'Viagem',
      month: 2,
      day: 10,
      year: 2026,
      yearly: false,
    });

    refreshReminderHorizon(core, ctx);

    expect(pendingOf('person_date', casamento)).toMatchObject([
      {
        title: 'Casamento · Helena Prado',
        occurrenceAt: dayStartMs('2027-01-30', TZ),
        dueAt: zonedDateTimeToInstant('2027-01-27', '09:00', TZ),
      },
    ]);
    expect(pendingOf('person_date', formatura)).toMatchObject([
      {
        title: 'Formatura · Helena Prado',
        occurrenceAt: dayStartMs('2027-02-10', TZ),
        dueAt: zonedDateTimeToInstant('2027-02-07', '09:00', TZ),
      },
    ]);
    expect(pendingOf('person_date', viagem)).toEqual([]);

    handle.db
      .update(personDatesTable)
      .set({ day: 31 })
      .where(eq(personDatesTable.id, casamento))
      .run();

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1, removed: 1 });
    expect(pendingOf('person_date', casamento)).toMatchObject([
      {
        occurrenceAt: dayStartMs('2027-01-31', TZ),
        dueAt: zonedDateTimeToInstant('2027-01-28', '09:00', TZ),
      },
    ]);
  });

  it('avisa a cadência às 09:00 do dia do prazo, uma vez, e a interação adia o prazo', () => {
    const helena = addPerson({
      name: 'Helena Prado',
      contactEveryDays: 20,
      cadenceStartedDay: '2027-01-01',
    });

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1 });

    expect(pendingOf('person_cadence', helena)).toMatchObject([
      {
        title: 'Falar com Helena Prado',
        occurrenceAt: dayStartMs('2027-01-21', TZ),
        dueAt: zonedDateTimeToInstant('2027-01-21', '09:00', TZ),
        status: 'pending',
      },
    ]);

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0, removed: 0 });
    expect(pendingOf('person_cadence', helena)).toHaveLength(1);

    handle.db
      .insert(personInteractionsTable)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: env.clock.now(),
        updatedAt: env.clock.now(),
        personId: helena,
        kind: 'message',
        occurredOn: '2027-01-15',
        summary: 'Contei as novidades',
      })
      .run();

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1, removed: 1 });
    expect(pendingOf('person_cadence', helena)).toMatchObject([
      {
        occurrenceAt: dayStartMs('2027-02-04', TZ),
        dueAt: zonedDateTimeToInstant('2027-02-04', '09:00', TZ),
      },
    ]);
  });

  it('o encontro derivado do evento local passado ancora a cadência e o do Google não', () => {
    const helena = addPerson({
      name: 'Helena Prado',
      contactEveryDays: 20,
      cadenceStartedDay: '2027-01-01',
    });
    const local = eventsService.create(ctx, {
      calendarId,
      title: 'Almoço',
      allDay: false,
      startAt: zonedDateTimeToInstant('2027-01-14', '12:00', TZ),
      endAt: zonedDateTimeToInstant('2027-01-14', '13:00', TZ),
      timeZone: TZ,
    });
    const googleId = newId();
    handle.db
      .insert(events)
      .values({
        id: googleId,
        userId: ctx.userId,
        calendarId,
        title: 'Reunião',
        allDay: false,
        startAt: zonedDateTimeToInstant('2027-01-15', '03:00', TZ),
        endAt: zonedDateTimeToInstant('2027-01-15', '04:00', TZ),
        timeZone: TZ,
        origin: 'google',
        status: 'confirmed',
        rrule: null,
        revision: 1,
        createdAt: env.clock.now(),
        updatedAt: env.clock.now(),
      })
      .run();
    for (const eventId of [local.id, googleId]) {
      handle.db
        .insert(eventPeopleTable)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: env.clock.now(),
          updatedAt: env.clock.now(),
          eventId,
          personId: helena,
        })
        .run();
    }

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1 });
    expect(pendingOf('person_cadence', helena)).toMatchObject([
      {
        occurrenceAt: dayStartMs('2027-02-03', TZ),
        dueAt: zonedDateTimeToInstant('2027-02-03', '09:00', TZ),
      },
    ]);
  });

  it('lê o último contato de todas as pessoas numa consulta só e respeita o orçamento', () => {
    const names = ['Helena Prado', 'Tomás Reis', 'Bia Nunes'];
    for (const name of names) {
      addPerson({ name, contactEveryDays: 20, cadenceStartedDay: '2027-01-15' });
    }

    expect(countPrepared('person_interactions', () => refreshReminderHorizon(core, ctx))).toBe(1);

    const capped = refreshReminderHorizon(core, ctx, { iterationBudget: 2 });
    expect(capped.iterations).toBe(2);
  });

  it('editar o aniversário remove o aviso antigo e cria o novo', () => {
    const helena = addPerson({
      name: 'Helena Prado',
      birthMonth: 1,
      birthDay: 20,
      birthYear: 1992,
    });
    refreshReminderHorizon(core, ctx);

    handle.db.update(peopleTable).set({ birthDay: 22 }).where(eq(peopleTable.id, helena)).run();

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1, removed: 1 });
    expect(pendingOf('person_birthday', helena)).toMatchObject([
      {
        occurrenceAt: dayStartMs('2027-01-22', TZ),
        dueAt: zonedDateTimeToInstant('2027-01-19', '09:00', TZ),
      },
    ]);
  });

  it('o N dias antes é o da pessoa e vale para a data também', () => {
    const helena = addPerson({ name: 'Helena Prado', remindDaysBefore: 0 });
    const casamento = addDate({
      personId: helena,
      label: 'Casamento',
      month: 1,
      day: 18,
      year: 2018,
      yearly: true,
    });

    refreshReminderHorizon(core, ctx);

    expect(pendingOf('person_date', casamento)).toMatchObject([
      {
        title: 'Casamento · Helena Prado',
        occurrenceAt: dayStartMs('2027-01-18', TZ),
        dueAt: zonedDateTimeToInstant('2027-01-18', '09:00', TZ),
      },
    ]);
  });

  it('dispensar o aviso não recria a mesma ocorrência', () => {
    const helena = addPerson({
      name: 'Helena Prado',
      birthMonth: 1,
      birthDay: 20,
      birthYear: 1992,
    });
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1 });
    const [pending] = pendingOf('person_birthday', helena);
    if (pending === undefined) throw new Error('faltou o aviso do aniversário');
    reminders.update(ctx, pending.id, { status: 'dismissed' });

    const after = refreshReminderHorizon(core, ctx);
    expect(after).toMatchObject({ created: 0 });
    expect(pendingOf('person_birthday', helena)).toEqual([]);
  });
});
