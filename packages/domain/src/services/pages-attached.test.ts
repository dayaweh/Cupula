import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, tasks as tasksTable, travelTrips as travelTripsTable, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createCalendarsService } from './calendars.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceRecurrencesService } from './finance-recurrences.ts';
import type { FinanceRecurrencesService } from './finance-recurrences.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createHabitsService } from './habits.ts';
import type { HabitsService } from './habits.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createRoutinesService } from './routines.ts';
import type { RoutinesService } from './routines.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

const TZ = 'America/Sao_Paulo';
const MINUTE_MS = 60_000;

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pages: PagesService;
let tasks: TasksService;
let events: EventsService;
let routines: RoutinesService;
let reminders: RemindersService;
let habits: HabitsService;
let goals: GoalsService;
let financeAccounts: FinanceAccountsService;
let financeCategories: FinanceCategoriesService;
let financeTransactions: FinanceTransactionsService;
let financeRecurrences: FinanceRecurrencesService;
let trips: TravelTripsService;
let calendarId: string;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-pagina-itens-teste')),
    filesKey: Buffer.alloc(32, 9),
    dbKey: Buffer.alloc(32, 10),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    now: env.clock.now,
  });
  pages = createPagesService(core);
  tasks = createTasksService(core);
  events = createEventsService(core);
  routines = createRoutinesService(core);
  reminders = createRemindersService(core);
  habits = createHabitsService(core);
  goals = createGoalsService(core);
  financeAccounts = createFinanceAccountsService(core);
  financeCategories = createFinanceCategoriesService(core);
  financeTransactions = createFinanceTransactionsService(core);
  financeRecurrences = createFinanceRecurrencesService(core);
  trips = createTravelTripsService(core);
  calendarId = createCalendarsService(core).ensureDefault(ctx).id;
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('itens da nota (I5 e S11)', () => {
  it('attached lista tarefas, eventos e lembretes da nota', () => {
    const now = env.clock.now();
    const page = pages.create(ctx, { title: 'Planejamento' });
    const task = tasks.create(ctx, { title: 'Ligar para o cartório', pageId: page.id });
    const startAt = zonedDateTimeToInstant('2026-11-20', '09:00', TZ);
    const event = events.create(ctx, {
      calendarId,
      title: 'Reunião do condomínio',
      allDay: false,
      startAt,
      endAt: startAt + 60 * MINUTE_MS,
      timeZone: TZ,
      pageId: page.id,
    });
    routines.create(ctx, {
      title: 'Rotina da noite',
      startTime: '22:00',
      daysOfWeek: [1, 2, 3],
      pageId: page.id,
    });
    const reminder = reminders.create(ctx, {
      title: 'Rever o planejamento',
      dueAt: now + 60 * MINUTE_MS,
      entityType: 'page',
      entityId: page.id,
    });
    const habit = habits.create(ctx, {
      title: 'Beber água',
      kind: 'check',
      frequency: 'daily',
      pageId: page.id,
    });
    const archivedHabit = habits.create(ctx, {
      title: 'Alongar',
      kind: 'check',
      frequency: 'daily',
      pageId: page.id,
    });
    habits.archive(ctx, archivedHabit.id);
    const goal = goals.create(ctx, {
      title: 'Ler 600 páginas',
      kind: 'boolean',
      pageId: page.id,
    });
    const archivedGoal = goals.create(ctx, {
      title: 'Organizar a casa',
      kind: 'boolean',
      pageId: page.id,
    });
    goals.archive(ctx, archivedGoal.id);
    const removedGoal = goals.create(ctx, {
      title: 'Meta removida',
      kind: 'boolean',
      pageId: page.id,
    });
    goals.remove(ctx, removedGoal.id);

    const financeAccount = financeAccounts.create(ctx, {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
      pageId: page.id,
    });
    const financeCategory = financeCategories.create(ctx, {
      name: 'Mercado',
      kind: 'expense',
    });
    const financeTransaction = financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2026-01-02',
      amountCents: 4_590,
      accountId: financeAccount.id,
      categoryId: financeCategory.id,
      description: 'Mercado do mês',
      pageId: page.id,
    });
    const financeRecurrence = financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 150_000,
      accountId: financeAccount.id,
      categoryId: financeCategory.id,
      description: 'Aluguel',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2026-01-01',
      pageId: page.id,
    });

    const attached = pages.attached(ctx, page.id);
    expect(attached.tasks.map((item) => item.id)).toEqual([task.id]);
    expect(attached.tasks[0]?.pageId).toBe(page.id);
    expect(attached.events.map((item) => item.id)).toEqual([event.id]);
    expect(attached.events[0]?.pageId).toBe(page.id);
    expect(attached.reminders.map((item) => item.id)).toEqual([reminder.id]);
    expect(attached.habits).toEqual([
      { id: habit.id, title: 'Beber água', pageId: page.id, archived: false },
      { id: archivedHabit.id, title: 'Alongar', pageId: page.id, archived: true },
    ]);
    expect(attached.goals).toEqual([
      { id: goal.id, title: 'Ler 600 páginas', pageId: page.id, archived: false },
      { id: archivedGoal.id, title: 'Organizar a casa', pageId: page.id, archived: true },
    ]);
    expect(attached.financeAccounts).toEqual([
      { id: financeAccount.id, title: 'Nubank', pageId: page.id, archived: false },
    ]);
    expect(attached.financeTransactions).toEqual([
      { id: financeTransaction.id, title: 'Mercado do mês', pageId: page.id, archived: false },
    ]);
    expect(attached.financeRecurrences).toEqual([
      { id: financeRecurrence.id, title: 'Aluguel', pageId: page.id, archived: false },
    ]);

    expect(attached.tasks[0]).toEqual(
      tasks.list(ctx, { view: 'all', limit: 50 }).items.find((item) => item.id === task.id),
    );
    expect(attached.reminders[0]).toEqual(
      reminders.list(ctx, { limit: 50 }).items.find((item) => item.id === reminder.id),
    );

    const other = pages.create(ctx, { title: 'Outra nota' });
    expect(pages.attached(ctx, other.id)).toEqual({
      tasks: [],
      events: [],
      reminders: [],
      habits: [],
      goals: [],
      financeAccounts: [],
      financeTransactions: [],
      financeRecurrences: [],
      project: null,
      person: null,
    });
  });

  it('attached lista a viagem do diário e esconde viagem apagada ou sem acesso', () => {
    const page = pages.create(ctx, { title: 'Diário de Lisboa e Porto' });
    const trip = trips.create(ctx, { name: 'Lisboa e Porto 2027' });
    trips.update(ctx, trip.id, trip.revision, { pageId: page.id });

    expect(pages.attached(ctx, page.id).travelTrip).toEqual({
      id: trip.id,
      name: 'Lisboa e Porto 2027',
    });

    const otherUserId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherUserId, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();
    const otherCtx = userCtx(otherUserId, 'req-outra-viagem', env.clock.now);
    const foreign = trips.create(otherCtx, { name: 'Viagem alheia' });
    const otherPage = pages.create(ctx, { title: 'Nota sem viagem acessível' });
    handle.db
      .update(travelTripsTable)
      .set({ pageId: otherPage.id })
      .where(eq(travelTripsTable.id, foreign.id))
      .run();
    expect(pages.attached(ctx, otherPage.id).travelTrip).toBeUndefined();

    trips.remove(ctx, trip.id);
    expect(pages.attached(ctx, page.id).travelTrip).toBeUndefined();
  });

  it('S11: purgar a nota desliga page_id e não apaga tarefa, evento nem rotina', async () => {
    const page = pages.create(ctx, { title: 'Nota que vai sair' });
    const task = tasks.create(ctx, { title: 'Tarefa viva', pageId: page.id });
    const startAt = zonedDateTimeToInstant('2026-11-21', '10:00', TZ);
    const event = events.create(ctx, {
      calendarId,
      title: 'Compromisso vivo',
      allDay: false,
      startAt,
      endAt: startAt + 60 * MINUTE_MS,
      timeZone: TZ,
      pageId: page.id,
    });
    const routine = routines.create(ctx, {
      title: 'Rotina viva',
      startTime: '07:00',
      daysOfWeek: [1],
      pageId: page.id,
    });
    const habit = habits.create(ctx, {
      title: 'Hábito vivo',
      kind: 'check',
      frequency: 'daily',
      pageId: page.id,
    });
    const goal = goals.create(ctx, {
      title: 'Meta viva',
      kind: 'boolean',
      pageId: page.id,
    });
    const financeAccount = financeAccounts.create(ctx, {
      name: 'Conta viva',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
      pageId: page.id,
    });
    const financeCategory = financeCategories.create(ctx, { name: 'Mercado', kind: 'expense' });
    const financeTransaction = financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2026-01-02',
      amountCents: 100,
      accountId: financeAccount.id,
      categoryId: financeCategory.id,
      description: 'Lançamento vivo',
      pageId: page.id,
    });
    const financeRecurrence = financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 100,
      accountId: financeAccount.id,
      categoryId: financeCategory.id,
      description: 'Recorrência viva',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2026-01-01',
      pageId: page.id,
    });

    pages.trash(ctx, page.id);
    const result = await pages.purge(ctx, page.id);
    expect(result.pages).toBe(1);

    expect(tasks.get(ctx, task.id)).toMatchObject({ id: task.id, pageId: null });
    expect(events.get(ctx, event.id)).toMatchObject({ id: event.id, pageId: null });
    expect(routines.get(ctx, routine.id)).toMatchObject({ id: routine.id, pageId: null });
    expect(habits.get(ctx, habit.id)).toMatchObject({ id: habit.id, pageId: null });
    expect(goals.get(ctx, goal.id)).toMatchObject({ id: goal.id, pageId: null });
    expect(financeAccounts.get(ctx, financeAccount.id)).toMatchObject({ pageId: null });
    expect(financeTransactions.get(ctx, financeTransaction.id)).toMatchObject({ pageId: null });
    expect(financeRecurrences.get(ctx, financeRecurrence.id)).toMatchObject({ pageId: null });
    expect(tasks.get(ctx, task.id).revision).toBe(task.revision + 1);
    expect(events.get(ctx, event.id).revision).toBe(event.revision + 1);
    expect(routines.get(ctx, routine.id).revision).toBe(routine.revision + 1);
    expect(habits.get(ctx, habit.id).revision).toBe(habit.revision + 1);
    expect(goals.get(ctx, goal.id).revision).toBe(goal.revision + 1);
    expect(financeAccounts.get(ctx, financeAccount.id).revision).toBe(financeAccount.revision + 1);
    expect(financeTransactions.get(ctx, financeTransaction.id).revision).toBe(
      financeTransaction.revision + 1,
    );
    expect(financeRecurrences.get(ctx, financeRecurrence.id).revision).toBe(
      financeRecurrence.revision + 1,
    );
    expect(() => pages.attached(ctx, page.id)).toThrow();
  });

  it('falha no meio da purga não desliga page_id: o desligamento é da mesma transação (REV-2-10)', async () => {
    const page = pages.create(ctx, { title: 'Nota com itens' });
    const task = tasks.create(ctx, { title: 'Tarefa viva', pageId: page.id });
    pages.trash(ctx, page.id);

    const otherUserId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: otherUserId, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
      .run();
    handle.db
      .insert(tasksTable)
      .values({
        id: newId(),
        userId: otherUserId,
        createdAt: now,
        updatedAt: now,
        title: 'Alheia',
        pageId: page.id,
      })
      .run();

    await expect(pages.purge(ctx, page.id)).rejects.toThrow();
    expect(tasks.get(ctx, task.id)).toMatchObject({ pageId: page.id, revision: task.revision });

    handle.sqlite.prepare('DELETE FROM tasks WHERE user_id = ?').run(otherUserId);
    await pages.purge(ctx, page.id);
    expect(tasks.get(ctx, task.id)).toMatchObject({ pageId: null });
    const entry = env.vault.services.activity
      .list(ctx, { limit: 100, entityType: 'task' })
      .items.find(
        (item) => item.entityId === task.id && item.summary === 'Item desligado da nota excluída',
      );
    expect(entry).toMatchObject({ action: 'update', undoable: false });
  });
});
