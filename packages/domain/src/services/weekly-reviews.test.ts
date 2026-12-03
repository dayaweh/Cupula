import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { silentLogger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createAgendaService } from './agenda.ts';
import { createCalendarsService } from './calendars.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createEventsService } from './events.ts';
import type { EventsService } from './events.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceBudgetsService } from './finance-budgets.ts';
import type { FinanceBudgetsService } from './finance-budgets.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceReportsService } from './finance-reports.ts';
import type { FinanceReportsService } from './finance-reports.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createHabitsService } from './habits.ts';
import type { HabitsService } from './habits.ts';
import { createJournalService } from './journal.ts';
import type { JournalService } from './journal.ts';
import { createPagesService } from './pages.ts';
import { createSettingsService } from './settings.ts';
import type { PagesService } from './pages.ts';
import { createTaskFocusService } from './task-focus.ts';
import { FocusLimitError } from './task-focus.ts';
import type { TaskFocusService } from './task-focus.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';
import { createWeeklyReviewsService } from './weekly-reviews.ts';
import type { WeeklyReviewsService } from './weekly-reviews.ts';

const TZ = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pages: PagesService;
let weekly: WeeklyReviewsService;
let focus: TaskFocusService;
let tasks: TasksService;
let activity: ActivityService;
let habits: HabitsService;
let events: EventsService;
let journal: JournalService;
let goals: GoalsService;
let accounts: FinanceAccountsService;
let categories: FinanceCategoriesService;
let transactions: FinanceTransactionsService;
let budgets: FinanceBudgetsService;
let reports: FinanceReportsService;
let dreams: DreamsService;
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
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-revisao-teste')),
    filesKey: Buffer.alloc(32, 11),
    dbKey: Buffer.alloc(32, 12),
    logger: silentLogger,
    now: env.clock.now,
  });
  handle.db.update(users).set({ timezone: TZ }).where(eq(users.id, ctx.userId)).run();
  pages = createPagesService(core);
  goals = createGoalsService(core);
  accounts = createFinanceAccountsService(core);
  categories = createFinanceCategoriesService(core);
  transactions = createFinanceTransactionsService(core);
  budgets = createFinanceBudgetsService(core);
  reports = createFinanceReportsService(core);
  dreams = createDreamsService(core);
  trips = createTravelTripsService(core);
  weekly = createWeeklyReviewsService(core, { pages, goals });
  focus = createTaskFocusService(core);
  tasks = createTasksService(core);
  activity = createActivityService(core);
  habits = createHabitsService(core);
  events = createEventsService(core);
  journal = createJournalService(core, { pages, agenda: createAgendaService(core) });
  calendarId = createCalendarsService(core).ensureDefault(ctx).id;
});

afterEach(() => {
  handle.close();
  cleanup();
});

function at(day: string, time = '10:00'): void {
  const target = zonedDateTimeToInstant(day, time, TZ);
  env.clock.advance(target - env.clock.now());
}

function account(): string {
  return accounts.create(ctx, {
    name: 'Conta',
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: '2027-01-01',
    color: '#7f94a8',
  }).id;
}

function category(kind: 'expense' | 'income', name: string): string {
  return categories.create(ctx, { name, kind }).id;
}

function card(closingDay = 5, dueDay = 12, name = 'Cartão'): string {
  return accounts.create(ctx, {
    name,
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: '2026-01-01',
    closingDay,
    dueDay,
  }).id;
}

function checking(name = 'Conta'): string {
  return accounts.create(ctx, {
    name,
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: '2026-01-01',
  }).id;
}

function spend(
  accountId: string,
  categoryId: string,
  day: string,
  amountCents: number,
  status: 'cleared' | 'planned' = 'cleared',
): string {
  return transactions.create(ctx, {
    kind: 'expense',
    day,
    amountCents,
    accountId,
    categoryId,
    description: 'Compra',
    status,
  }).id;
}

describe('pendência da revisão (2.6)', () => {
  it('de segunda a sábado, a semana pendente é a anterior', () => {
    at('2027-01-15', '10:00');

    expect(weekly.pending(ctx)).toEqual({ weekStart: '2027-01-04' });
  });

  it('no domingo, a semana pendente é a corrente', () => {
    at('2027-01-17', '10:00');

    expect(weekly.pending(ctx)).toEqual({ weekStart: '2027-01-11' });
  });

  it('na virada de sábado para domingo, a pendência muda no fuso do usuário', () => {
    at('2027-01-16', '23:30');
    expect(weekly.pending(ctx)).toEqual({ weekStart: '2027-01-04' });

    at('2027-01-17', '00:30');
    expect(weekly.pending(ctx)).toEqual({ weekStart: '2027-01-11' });
  });
});

describe('resumo da semana (2.6)', () => {
  it('conta tarefas, atrasos, hábitos, eventos e humor do passo 1', () => {
    at('2027-01-15', '10:00');
    const done = tasks.create(ctx, {
      title: 'Enviar proposta',
      dueDate: '2027-01-15',
    });
    tasks.complete(ctx, done.id, { baseRevision: done.revision });
    const alsoDone = tasks.create(ctx, {
      title: 'Ligar para o banco',
      dueDate: '2027-01-15',
    });
    tasks.complete(ctx, alsoDone.id, { baseRevision: alsoDone.revision });
    tasks.create(ctx, { title: 'Pagar aluguel', dueDate: '2027-01-13' });

    const habit = habits.create(ctx, {
      title: 'Ler',
      kind: 'check',
      frequency: 'daily',
      startDay: '2027-01-11',
    });
    habits.setLog(ctx, habit.id, '2027-01-15', 1);
    at('2027-01-16', '10:00');
    habits.setLog(ctx, habit.id, '2027-01-16', 1);

    const startAt = zonedDateTimeToInstant('2027-01-16', '15:00', TZ);
    events.create(ctx, {
      calendarId,
      title: 'Dentista',
      allDay: false,
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: TZ,
    });

    journal.update(ctx, '2027-01-15', { mood: 4 });
    journal.update(ctx, '2027-01-16', { mood: 2 });

    at('2027-01-17', '20:00');
    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.weekStart).toBe('2027-01-11');
    expect(summary.weekEnd).toBe('2027-01-17');
    expect(summary.numbers).toEqual({
      tasksDone: 2,
      tasksOverdue: 1,
      habitMarks: 2,
      habitExpected: 7,
      events: 1,
      moodAverage: 3,
    });
    expect(summary.mood).toEqual([null, null, null, null, 4, 2, null]);
    expect(summary.previous).toBeNull();
    expect(summary.money).toEqual({
      weekSpentCents: 0,
      monthSpentCents: 0,
      monthBudgetCents: null,
      topExpenses: [],
    });
    expect(summary.goals).toEqual([]);
    expect(summary.dreams).toEqual([]);
    expect(summary.trips).toEqual([]);
    expect(summary.focusLeft).toEqual([]);
  });

  it('conta marcações só de hábitos vivos, o mesmo conjunto do denominador', () => {
    at('2027-01-15', '10:00');
    const live = habits.create(ctx, {
      title: 'Ler',
      kind: 'check',
      frequency: 'daily',
      startDay: '2027-01-11',
    });
    const dead = habits.create(ctx, {
      title: 'Correr',
      kind: 'check',
      frequency: 'daily',
      startDay: '2027-01-11',
    });
    habits.setLog(ctx, live.id, '2027-01-15', 1);
    habits.setLog(ctx, dead.id, '2027-01-12', 1);
    habits.setLog(ctx, dead.id, '2027-01-13', 1);
    habits.setLog(ctx, dead.id, '2027-01-14', 1);
    habits.remove(ctx, dead.id);

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.numbers.habitMarks).toBe(1);
    expect(summary.numbers.habitExpected).toBe(7);
  });

  it('conta como atrasada a tarefa aberta no fim da semana mesmo concluída depois', () => {
    at('2027-01-12', '10:00');
    const late = tasks.create(ctx, { title: 'Pagar aluguel', dueDate: '2027-01-13' });
    const inTime = tasks.create(ctx, { title: 'Ligar para o banco', dueDate: '2027-01-13' });
    at('2027-01-15', '10:00');
    tasks.complete(ctx, inTime.id, { baseRevision: inTime.revision });
    at('2027-01-20', '10:00');
    tasks.complete(ctx, late.id, { baseRevision: late.revision });

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.numbers.tasksOverdue).toBe(1);
  });

  it('não conta evento de calendário invisível nem de fonte escondida', () => {
    at('2027-01-15', '10:00');
    const startAt = zonedDateTimeToInstant('2027-01-16', '15:00', TZ);
    const hiddenCalendar = createCalendarsService(core).create(ctx, {
      name: 'Particular',
      palette: 'violet',
    });
    createCalendarsService(core).update(ctx, hiddenCalendar.id, { isVisible: false });
    events.create(ctx, {
      calendarId,
      title: 'Dentista',
      allDay: false,
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: TZ,
    });
    events.create(ctx, {
      calendarId: hiddenCalendar.id,
      title: 'Segredo',
      allDay: false,
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: TZ,
    });

    expect(weekly.summary(ctx, '2027-01-11').numbers.events).toBe(1);

    createSettingsService(core).patch(ctx, { calendar: { hiddenSources: ['events'] } });
    expect(weekly.summary(ctx, '2027-01-11').numbers.events).toBe(0);
  });

  it('soma o gasto da semana e do mês, o orçamento e as maiores despesas', () => {
    at('2027-01-15', '10:00');
    const accountId = account();
    const expenseId = category('expense', 'Casa');
    const incomeId = category('income', 'Salário');
    const add = (
      day: string,
      amountCents: number,
      description: string,
      extra: {
        readonly kind?: 'expense' | 'income';
        readonly status?: 'planned' | 'cleared';
      } = {},
    ) =>
      transactions.create(ctx, {
        kind: extra.kind ?? 'expense',
        day,
        amountCents,
        accountId,
        categoryId: (extra.kind ?? 'expense') === 'expense' ? expenseId : incomeId,
        description,
        ...(extra.status === undefined ? {} : { status: extra.status }),
      });

    add('2027-01-13', 10_000, 'Mercado', { status: 'cleared' });
    add('2027-01-16', 5_000, 'Farmácia', { status: 'cleared' });
    add('2027-01-02', 2_000, 'Padaria', { status: 'cleared' });
    add('2026-12-30', 9_000, 'Dezembro');
    add('2027-01-14', 7_000, 'Previsto', { status: 'planned' });
    add('2027-01-14', 99_000, 'Salário', { kind: 'income' });
    budgets.setDefault(ctx, expenseId, 50_000, '2027-01');

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.money).toEqual({
      weekSpentCents: 15_000,
      monthSpentCents: 17_000,
      monthBudgetCents: 50_000,
      topExpenses: [
        {
          transactionId: expect.any(String) as string,
          day: '2027-01-13',
          description: 'Mercado',
          amountCents: 10_000,
          categoryId: expenseId,
          accountId,
        },
        {
          transactionId: expect.any(String) as string,
          day: '2027-01-16',
          description: 'Farmácia',
          amountCents: 5_000,
          categoryId: expenseId,
          accountId,
        },
      ],
    });
  });

  it('lista as metas com check-in na semana e o percentual', () => {
    at('2027-01-15', '10:00');
    const goal = goals.create(ctx, {
      title: 'Ler dez livros',
      kind: 'numeric',
      startValue: 0,
      targetValue: 10,
      startDay: '2027-01-01',
    });
    goals.addCheckin(ctx, goal.id, { day: '2027-01-13', value: 4 });
    const other = goals.create(ctx, {
      title: 'Aprender violão',
      kind: 'numeric',
      startValue: 0,
      targetValue: 5,
      startDay: '2026-12-01',
    });
    goals.addCheckin(ctx, other.id, { day: '2026-12-20', value: 1 });

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.goals).toEqual([{ id: goal.id, title: 'Ler dez livros', percent: 40 }]);
  });

  it('depois de apagar uma meta com check-in, o resumo e a conclusão continuam funcionando', () => {
    at('2027-01-15', '10:00');
    const kept = goals.create(ctx, {
      title: 'Ler dez livros',
      kind: 'numeric',
      startValue: 0,
      targetValue: 10,
      startDay: '2027-01-01',
    });
    const removed = goals.create(ctx, {
      title: 'Correr dez quilômetros',
      kind: 'numeric',
      startValue: 0,
      targetValue: 10,
      startDay: '2027-01-01',
    });
    goals.addCheckin(ctx, kept.id, { day: '2027-01-13', value: 4 });
    goals.addCheckin(ctx, removed.id, { day: '2027-01-14', value: 6 });
    goals.remove(ctx, removed.id);
    at('2027-01-17', '20:00');

    const summary = weekly.summary(ctx, '2027-01-11');
    expect(summary.goals).toEqual([{ id: kept.id, title: 'Ler dez livros', percent: 40 }]);

    const review = weekly.complete(ctx, '2027-01-11', {
      answers: {},
      keepFocus: [],
      newFocus: [],
    });
    expect(review.status).toBe('done');
  });

  it('lista os sonhos realizados na semana', () => {
    at('2027-01-15', '10:00');
    const dream = dreams.create(ctx, { title: 'Ver o mar' });
    dreams.realize(ctx, dream.id, { day: '2027-01-14' });
    const before = dreams.create(ctx, { title: 'Pular de paraquedas' });
    dreams.realize(ctx, before.id, { day: '2027-01-04' });
    dreams.create(ctx, { title: 'Aprender a nadar' });

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.dreams).toEqual([{ id: dream.id, title: 'Ver o mar', status: 'realized' }]);
  });

  it('lista as viagens que começaram, terminaram ou estão a menos de 30 dias', () => {
    at('2027-01-15', '10:00');
    trips.create(ctx, { name: 'Lisboa', startDay: '2027-01-13', endDay: '2027-01-20' });
    trips.create(ctx, { name: 'Porto', startDay: '2027-01-09', endDay: '2027-01-14' });
    trips.create(ctx, { name: 'Roma', startDay: '2027-01-25', endDay: '2027-01-30' });
    trips.create(ctx, { name: 'Longe', startDay: '2027-03-01', endDay: '2027-03-10' });
    trips.create(ctx, {
      name: 'Cancelada',
      status: 'cancelled',
      startDay: '2027-01-13',
      endDay: '2027-01-20',
    });

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.trips.map((trip) => [trip.name, trip.moment])).toEqual([
      ['Lisboa', 'started'],
      ['Porto', 'ended'],
      ['Roma', 'soon'],
    ]);
  });

  it('traz os números da semana anterior quando ela tem dado', () => {
    at('2027-01-15', '10:00');
    const accountId = account();
    const expenseId = category('expense', 'Casa');
    transactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-06',
      amountCents: 3_500,
      accountId,
      categoryId: expenseId,
      description: 'Feira',
      status: 'cleared',
    });
    const habit = habits.create(ctx, {
      title: 'Ler',
      kind: 'check',
      frequency: 'daily',
      startDay: '2026-12-01',
    });
    habits.setLog(ctx, habit.id, '2027-01-05', 1);
    habits.setLog(ctx, habit.id, '2027-01-06', 1);
    tasks.create(ctx, { title: 'Entregar relatório', dueDate: '2027-01-05' });

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.previous).toEqual({
      tasksDone: 0,
      tasksOverdue: 1,
      habitMarks: 2,
      events: 0,
      weekSpentCents: 3_500,
    });
  });

  it('recusa semana que não começa numa segunda', () => {
    expect(() => weekly.summary(ctx, '2027-01-12')).toThrow(
      expect.objectContaining({ code: 'review_invalid_week' }),
    );
  });

  it('recusa o resumo de uma semana futura', () => {
    at('2027-01-15', '10:00');

    expect(() => weekly.summary(ctx, '2027-01-18')).toThrow(
      expect.objectContaining({ code: 'review_future_week' }),
    );
  });

  it('o passo 5 recebe o foco aberto que sobrou da semana', () => {
    at('2027-01-15', '10:00');
    const open = tasks.create(ctx, { title: 'Manter' });
    focus.mark(ctx, open.id, '2027-01-11');
    const done = tasks.create(ctx, { title: 'Feita' });
    focus.mark(ctx, done.id, '2027-01-11');
    tasks.complete(ctx, done.id, { baseRevision: done.revision });

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.focusLeft.map((item) => item.id)).toEqual([open.id]);
  });
});

describe('concluir a revisão (2.6)', () => {
  it('grava a linha, as respostas e o destaque, e registra a atividade', () => {
    at('2027-01-17', '19:00');

    const review = weekly.complete(ctx, '2027-01-11', {
      answers: { good: 'Semana boa', highlight: 'A viagem de trem.' },
      keepFocus: [],
      newFocus: [],
    });

    expect(review).toMatchObject({
      weekStart: '2027-01-11',
      status: 'done',
      answers: { good: 'Semana boa', highlight: 'A viagem de trem.' },
      highlight: 'A viagem de trem.',
    });
    expect(review.completedAt).not.toBeNull();
    expect(weekly.get(ctx, '2027-01-11')).toMatchObject({ status: 'done' });
    expect(weekly.pending(ctx)).toBeNull();
    const entry = activity
      .list(ctx, { limit: 50 })
      .items.find((item) => item.entityType === 'review_complete');
    expect(entry).toMatchObject({ entityId: '2027-01-11', undoable: true });
  });

  it('recusa semana futura', () => {
    at('2027-01-12', '10:00');

    expect(() =>
      weekly.complete(ctx, '2027-01-18', { answers: {}, keepFocus: [], newFocus: [] }),
    ).toThrow(expect.objectContaining({ code: 'review_future_week' }));
  });

  it('aplica o foco escolhido na semana seguinte', () => {
    at('2027-01-17', '19:00');
    const kept = tasks.create(ctx, { title: 'Manter' });
    focus.mark(ctx, kept.id, '2027-01-11');
    const dropped = tasks.create(ctx, { title: 'Soltar' });
    focus.mark(ctx, dropped.id, '2027-01-11');
    const fresh = tasks.create(ctx, { title: 'Nova' });

    weekly.complete(ctx, '2027-01-11', {
      answers: {},
      keepFocus: [kept.id],
      newFocus: [fresh.id],
    });

    expect(
      focus
        .list(ctx, '2027-01-18')
        .items.map((item) => item.title)
        .sort(),
    ).toEqual(['Manter', 'Nova']);
    expect(focus.list(ctx, '2027-01-11').count).toBe(2);
  });

  it('concluir a revisão preserva o foco que já existia na semana seguinte', () => {
    at('2027-01-17', '19:00');
    const early = tasks.create(ctx, { title: 'Já marcada' });
    focus.mark(ctx, early.id, '2027-01-18');
    const kept = tasks.create(ctx, { title: 'Manter' });
    focus.mark(ctx, kept.id, '2027-01-11');
    const fresh = tasks.create(ctx, { title: 'Nova' });

    weekly.complete(ctx, '2027-01-11', {
      answers: {},
      keepFocus: [kept.id],
      newFocus: [fresh.id],
    });

    expect(
      focus
        .list(ctx, '2027-01-18')
        .items.map((item) => item.title)
        .sort(),
    ).toEqual(['Já marcada', 'Manter', 'Nova']);
  });

  it('a união do foco com a semana seguinte respeita o teto de 50', () => {
    at('2027-01-17', '19:00');
    for (let index = 0; index < 50; index += 1) {
      const existing = tasks.create(ctx, { title: `Já ${String(index)}` });
      focus.mark(ctx, existing.id, '2027-01-18');
    }
    const fresh = tasks.create(ctx, { title: 'Nova' });

    expect(() =>
      weekly.complete(ctx, '2027-01-11', {
        answers: {},
        keepFocus: [],
        newFocus: [fresh.id],
      }),
    ).toThrow(FocusLimitError);
    expect(focus.list(ctx, '2027-01-18').count).toBe(50);
  });

  it('desfazer a revisão reverte o foco aplicado', () => {
    at('2027-01-17', '19:00');
    const task = tasks.create(ctx, { title: 'Manter' });
    focus.mark(ctx, task.id, '2027-01-11');
    weekly.complete(ctx, '2027-01-11', {
      answers: {},
      keepFocus: [task.id],
      newFocus: [],
    });
    expect(focus.list(ctx, '2027-01-18').count).toBe(1);
    const entry = activity
      .list(ctx, { limit: 50 })
      .items.find((item) => item.entityType === 'review_complete');
    if (entry === undefined) {
      throw new Error('faltou a atividade da revisão');
    }

    activity.undo(ctx, entry.id);

    expect(focus.list(ctx, '2027-01-18').count).toBe(0);
  });
});

describe('desfazer a revisão (2.6)', () => {
  it('apaga a linha e manda a nota para a lixeira', () => {
    at('2027-01-17', '19:00');
    const review = weekly.complete(ctx, '2027-01-11', {
      answers: { good: 'Rendeu.' },
      keepFocus: [],
      newFocus: [],
    });
    const pageId = review.pageId ?? '';
    const entry = activity
      .list(ctx, { limit: 50 })
      .items.find((item) => item.entityType === 'review_complete');
    if (entry === undefined) {
      throw new Error('faltou a atividade da revisão');
    }

    activity.undo(ctx, entry.id);

    expect(() => weekly.get(ctx, '2027-01-11')).toThrow();
    expect(weekly.pending(ctx)).toEqual({ weekStart: '2027-01-11' });
    expect(pages.listTrash(ctx, { limit: 10 }).items.map((item) => item.id)).toContain(pageId);
  });

  it('desfaz a conclusão original depois de desfazer a reabertura', () => {
    at('2027-01-17', '19:00');
    weekly.complete(ctx, '2027-01-11', {
      answers: { good: 'Primeira.' },
      keepFocus: [],
      newFocus: [],
    });
    at('2027-01-17', '19:05');
    weekly.complete(ctx, '2027-01-11', {
      answers: { good: 'Segunda.' },
      keepFocus: [],
      newFocus: [],
    });
    const completions = activity
      .list(ctx, { limit: 50 })
      .items.filter(
        (item) =>
          item.entityType === 'review_complete' && item.undoOfId === null && item.undoneAt === null,
      );
    expect(completions).toHaveLength(2);

    activity.undo(ctx, completions[0]?.id ?? '');
    expect(weekly.get(ctx, '2027-01-11')).toMatchObject({
      status: 'done',
      answers: { good: 'Primeira.' },
    });

    activity.undo(ctx, completions[1]?.id ?? '');
    expect(() => weekly.get(ctx, '2027-01-11')).toThrow();
    expect(weekly.pending(ctx)).toEqual({ weekStart: '2027-01-11' });
  });
});

describe('pular a revisão (2.6)', () => {
  it('grava skipped sem nota e sem pendência', () => {
    at('2027-01-17', '19:00');

    const review = weekly.skip(ctx, '2027-01-11');

    expect(review).toMatchObject({
      weekStart: '2027-01-11',
      status: 'skipped',
      pageId: null,
      completedAt: null,
    });
    expect(weekly.pending(ctx)).toBeNull();
    expect(pages.list(ctx, { limit: 100 }).items.map((item) => item.title)).not.toContain(
      'Revisões',
    );
    const entry = activity
      .list(ctx, { limit: 50 })
      .items.find((item) => item.entityType === 'review_skip');
    expect(entry).toMatchObject({ entityId: '2027-01-11', undoable: true });
  });

  it('desfazer o pulo apaga a linha e devolve a pendência', () => {
    at('2027-01-17', '19:00');
    weekly.skip(ctx, '2027-01-11');
    const entry = activity
      .list(ctx, { limit: 50 })
      .items.find((item) => item.entityType === 'review_skip');
    if (entry === undefined) {
      throw new Error('faltou a atividade do pulo');
    }

    activity.undo(ctx, entry.id);

    expect(() => weekly.get(ctx, '2027-01-11')).toThrow();
    expect(weekly.pending(ctx)).toEqual({ weekStart: '2027-01-11' });
  });

  it('recusa pular uma semana já concluída e a nota continua a mesma', () => {
    at('2027-01-17', '19:00');
    const done = weekly.complete(ctx, '2027-01-11', {
      answers: { highlight: 'A viagem de trem.' },
      keepFocus: [],
      newFocus: [],
    });

    expect(() => weekly.skip(ctx, '2027-01-11')).toThrow(
      expect.objectContaining({ code: 'conflict' }),
    );
    expect(weekly.get(ctx, '2027-01-11')).toMatchObject({
      status: 'done',
      pageId: done.pageId,
    });
    expect(pages.listTrash(ctx, { limit: 10 }).items.map((item) => item.id)).not.toContain(
      done.pageId,
    );
  });

  it('semana pulada pode ser feita depois e vira done', () => {
    at('2027-01-17', '19:00');
    weekly.skip(ctx, '2027-01-11');

    const review = weekly.complete(ctx, '2027-01-11', {
      answers: { good: 'Feita depois.' },
      keepFocus: [],
      newFocus: [],
    });

    expect(review).toMatchObject({ status: 'done', answers: { good: 'Feita depois.' } });
    expect(review.pageId).not.toBeNull();
    expect(weekly.get(ctx, '2027-01-11')).toMatchObject({ status: 'done' });
  });

  it('lista as revisões do ano em ordem de semana', () => {
    at('2027-01-17', '19:00');
    weekly.skip(ctx, '2027-01-11');
    weekly.complete(ctx, '2027-01-04', {
      answers: {},
      keepFocus: [],
      newFocus: [],
    });
    weekly.skip(ctx, '2026-12-28');

    const items = weekly.list(ctx, 2027).items;

    expect(items.map((item) => [item.weekStart, item.status])).toEqual([
      ['2027-01-04', 'done'],
      ['2027-01-11', 'skipped'],
    ]);
  });
});

describe('nota da revisão (2.6)', () => {
  it('cria a nota na coleção Revisões com o título e o conteúdo', () => {
    at('2027-01-17', '19:00');

    const review = weekly.complete(ctx, '2027-01-11', {
      answers: { good: 'Rendeu o livro.', highlight: 'A viagem de trem.' },
      keepFocus: [],
      newFocus: [],
    });

    expect(review.pageId).not.toBeNull();
    const page = pages.get(ctx, review.pageId ?? '');
    expect(page.title).toBe('Revisão: semana 2 (11 a 17 de jan. de 2027)');
    const mother = pages.list(ctx, { limit: 100 }).items.find((item) => item.title === 'Revisões');
    expect(mother).toBeDefined();
    expect(page.parentId).toBe(mother?.id);
    const content = JSON.stringify(page.doc);
    expect(content).toContain('Rendeu o livro.');
    expect(content).toContain('A viagem de trem.');
    expect(content).toContain('Tarefas concluídas');
  });

  it('concluir de novo atualiza a mesma nota', () => {
    at('2027-01-17', '19:00');
    const first = weekly.complete(ctx, '2027-01-11', {
      answers: { good: 'Primeira versão.' },
      keepFocus: [],
      newFocus: [],
    });

    const second = weekly.complete(ctx, '2027-01-11', {
      answers: { good: 'Segunda versão.' },
      keepFocus: [],
      newFocus: [],
    });

    expect(second.pageId).toBe(first.pageId);
    expect(second.revision).toBe(first.revision + 1);
    const content = JSON.stringify(pages.get(ctx, second.pageId ?? '').doc);
    expect(content).toContain('Segunda versão.');
    expect(content).not.toContain('Primeira versão.');
    const mother = pages.list(ctx, { limit: 100 }).items.find((item) => item.title === 'Revisões');
    expect(pages.list(ctx, { limit: 100, parentId: mother?.id ?? '' }).items).toHaveLength(1);
  });
});

describe('gasto do mês da revisão pelo mês da fatura (10.5)', () => {
  it('compra no cartão depois do fechamento não conta no mês da revisão', () => {
    at('2027-01-17', '20:00');
    const cartao = card();
    const expenseId = category('expense', 'Casa');
    spend(cartao, expenseId, '2027-01-03', 10_000);
    spend(cartao, expenseId, '2027-01-10', 20_000);

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.money.monthSpentCents).toBe(10_000);
    expect(summary.money.weekSpentCents).toBe(0);
  });

  it('compra do mês anterior com fatura no mês atual conta no mês', () => {
    at('2027-01-17', '20:00');
    const cartao = card();
    const expenseId = category('expense', 'Casa');
    spend(cartao, expenseId, '2026-12-20', 15_000);

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.money.monthSpentCents).toBe(15_000);
    expect(summary.money.weekSpentCents).toBe(0);
  });

  it('compra do mês com dia depois de domingo não conta no mês da revisão', () => {
    at('2027-01-24', '20:00');
    const cartao = card(25, 28);
    const expenseId = category('expense', 'Casa');
    spend(cartao, expenseId, '2027-01-15', 10_000);
    spend(cartao, expenseId, '2027-01-20', 20_000);

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.money.monthSpentCents).toBe(10_000);
  });

  it('compra em conta corrente conta pelo dia', () => {
    at('2027-01-17', '20:00');
    const conta = checking();
    const expenseId = category('expense', 'Casa');
    spend(conta, expenseId, '2026-12-30', 9_000);
    spend(conta, expenseId, '2027-01-02', 2_000);
    spend(conta, expenseId, '2027-01-13', 10_000);
    spend(conta, expenseId, '2027-01-16', 5_000);

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.money.monthSpentCents).toBe(17_000);
    expect(summary.money.weekSpentCents).toBe(15_000);
  });

  it('despesa prevista não conta no mês da revisão', () => {
    at('2027-01-17', '20:00');
    const conta = checking();
    const expenseId = category('expense', 'Casa');
    spend(conta, expenseId, '2027-01-13', 10_000);
    spend(conta, expenseId, '2027-01-14', 7_000, 'planned');

    const summary = weekly.summary(ctx, '2027-01-11');

    expect(summary.money.monthSpentCents).toBe(10_000);
    expect(summary.money.weekSpentCents).toBe(10_000);
  });

  it('semana que atravessa a virada do mês soma pela fatura e corta no domingo', () => {
    at('2027-04-04', '20:00');
    const cartao = card();
    const expenseId = category('expense', 'Casa');
    spend(cartao, expenseId, '2027-03-20', 12_000);
    spend(cartao, expenseId, '2027-04-02', 20_000);
    spend(cartao, expenseId, '2027-04-10', 40_000);
    const conta = checking('Corrente');
    spend(conta, expenseId, '2027-03-31', 3_000);
    spend(conta, expenseId, '2027-04-01', 4_000);

    const summary = weekly.summary(ctx, '2027-03-29');

    expect(summary.weekEnd).toBe('2027-04-04');
    expect(summary.money.monthSpentCents).toBe(36_000);
    expect(summary.money.weekSpentCents).toBe(27_000);
  });

  it('na última semana do mês com domingo no último dia, o mês é igual ao relatório', () => {
    at('2027-01-31', '20:00');
    const cartao = card();
    const expenseId = category('expense', 'Casa');
    spend(cartao, expenseId, '2027-01-03', 10_000);
    spend(cartao, expenseId, '2027-01-10', 20_000);
    const conta = checking('Corrente');
    spend(conta, expenseId, '2027-01-05', 7_000);
    spend(conta, expenseId, '2027-01-20', 9_000);
    spend(conta, expenseId, '2027-01-25', 5_000, 'planned');

    const summary = weekly.summary(ctx, '2027-01-25');
    const doRelatorio = reports.overview(ctx, { month: '2027-01' }).expenseCents;

    expect(summary.weekEnd).toBe('2027-01-31');
    expect(summary.money.monthSpentCents).toBe(26_000);
    expect(doRelatorio).toBe(26_000);
    expect(summary.money.monthSpentCents).toBe(doRelatorio);
  });
});
