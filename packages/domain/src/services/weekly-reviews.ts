import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import {
  calendars,
  dreams,
  events,
  financeBudgets,
  financeTransactions,
  goalCheckins,
  habitLogs,
  habits,
  journalDays,
  newId,
  pages as pagesTable,
  scoped,
  taskCompletions,
  taskFocus,
  tasks,
  touch,
  travelTrips,
  weeklyReviews,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject } from '@cupula/db';
import type {
  ReviewCompleteInput,
  ReviewPrevious,
  ReviewSummary,
  WeeklyReview,
} from '@cupula/contracts';
import { addDays, dayStartMs, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, DomainError, IntegrityError, NotFoundError } from '../errors.ts';
import { reviewCompleteSnapshot, reviewSkipSnapshot } from '../entities.ts';
import { monthFromIndex, monthIndex, monthOfDay } from '../finance/months.ts';
import { toHabit } from './habits.ts';
import { archivedDay, scheduledDays } from '../habits/schedule.ts';
import { toTaskSummary } from './tasks.ts';
import { pendingWeek, weekRange, weekStartOf } from '../today/week.ts';
import { reviewTitle } from '../today/journal-title.ts';
import { reviewDocument } from '../today/review-doc.ts';
import { createRemindersService } from './reminders.ts';
import { createSpecialPagesService } from './special-pages.ts';
import { cachedSettings, userTimeZone } from './settings.ts';
import { applyFocusWeek, projectRolesOf } from './task-focus.ts';
import type { GoalsService } from './goals.ts';
import type { PagesService } from './pages.ts';

export class ReviewInvalidWeekError extends DomainError {
  readonly code = 'review_invalid_week';
  constructor() {
    super('A revisão começa numa segunda-feira.');
  }
}

export class ReviewFutureWeekError extends DomainError {
  readonly code = 'review_future_week';
  constructor() {
    super('A semana ainda não começou.');
  }
}

interface WeekNumbers {
  tasksDone: number;
  tasksOverdue: number;
  habitMarks: number;
  habitExpected: number;
  events: number;
  moodAverage: number | null;
  mood: (number | null)[];
}

export interface WeeklyReviewsService {
  pending(ctx: Ctx): { weekStart: string } | null;
  list(ctx: Ctx, year: number): { items: WeeklyReview[] };
  get(ctx: Ctx, weekStart: string): WeeklyReview;
  summary(ctx: Ctx, weekStart: string): ReviewSummary;
  complete(ctx: Ctx, weekStart: string, input: ReviewCompleteInput): WeeklyReview;
  skip(ctx: Ctx, weekStart: string): WeeklyReview;
}

export interface WeeklyReviewsDeps {
  readonly pages: PagesService;
  readonly goals: GoalsService;
}

function assertWeekStart(weekStart: string): void {
  parseDay(weekStart);
  try {
    weekRange(weekStart);
  } catch {
    throw new ReviewInvalidWeekError();
  }
}

function assertNotFuture(ctx: Ctx, weekStart: string, db: CupulaDatabase): void {
  if (weekStart > weekStartOf(formatDay(ctx.now(), userTimeZone(db, ctx.userId)))) {
    throw new ReviewFutureWeekError();
  }
}

function expenseTotal(rows: readonly { readonly amountCents: number }[]): number {
  let total = 0;
  for (const row of rows) {
    total += row.amountCents;
  }
  return total;
}

export function createWeeklyReviewsService(
  core: Core,
  deps: WeeklyReviewsDeps,
): WeeklyReviewsService {
  const { db } = core;
  const specialPages = createSpecialPagesService(core, { pages: deps.pages });
  const reminders = createRemindersService(core);

  function liveRow(userId: string, weekStart: string) {
    return db
      .select()
      .from(weeklyReviews)
      .where(and(scoped(weeklyReviews, userId), eq(weeklyReviews.weekStart, weekStart)))
      .get();
  }

  function today(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function overdueCounts(
    ctx: Ctx,
    weekStart: string,
    timeZone: string,
  ): { readonly current: number; readonly previous: number } {
    const { end } = weekRange(weekStart);
    const currentEndMs = dayStartMs(addDays(end, 1), timeZone);
    const currentNextDay = addDays(end, 1);
    const previousEnd = addDays(end, -7);
    const previousEndMs = dayStartMs(addDays(previousEnd, 1), timeZone);
    const previousNextDay = addDays(previousEnd, 1);
    const dueCurrent = sql`((${tasks.dueDate} is not null and ${tasks.dueDate} < ${currentNextDay}) or (${tasks.dueAt} is not null and ${tasks.dueAt} < ${currentEndMs}))`;
    const duePrevious = sql`((${tasks.dueDate} is not null and ${tasks.dueDate} < ${previousNextDay}) or (${tasks.dueAt} is not null and ${tasks.dueAt} < ${previousEndMs}))`;
    const unfinishedCurrent = sql`not exists (select 1 from task_completions c where c.user_id = ${ctx.userId} and c.task_id = ${tasks.id} and c.deleted_at is null and c.completed_at < ${currentEndMs})`;
    const unfinishedPrevious = sql`not exists (select 1 from task_completions c where c.user_id = ${ctx.userId} and c.task_id = ${tasks.id} and c.deleted_at is null and c.completed_at < ${previousEndMs})`;
    const row = db
      .select({
        current: sql<number>`coalesce(sum(case when ${dueCurrent} and ${unfinishedCurrent} then 1 else 0 end), 0)`,
        previous: sql<number>`coalesce(sum(case when ${duePrevious} and ${unfinishedPrevious} then 1 else 0 end), 0)`,
      })
      .from(tasks)
      .where(and(scoped(tasks, ctx.userId), ne(tasks.status, 'cancelled'), sql`(${dueCurrent})`))
      .get();
    return { current: row?.current ?? 0, previous: row?.previous ?? 0 };
  }

  function weekNumbers(ctx: Ctx, weekStart: string, overdue?: number): WeekNumbers {
    const timeZone = userTimeZone(db, ctx.userId);
    const { start, end } = weekRange(weekStart);
    const startMs = dayStartMs(start, timeZone);
    const endMs = dayStartMs(addDays(end, 1), timeZone);
    const nextDay = addDays(end, 1);

    const doneRow = db
      .select({ n: sql<number>`count(distinct ${taskCompletions.taskId})` })
      .from(taskCompletions)
      .where(
        and(
          scoped(taskCompletions, ctx.userId),
          gte(taskCompletions.completedAt, startMs),
          lt(taskCompletions.completedAt, endMs),
        ),
      )
      .get();
    const tasksDone = doneRow?.n ?? 0;

    let tasksOverdue = overdue;
    if (tasksOverdue === undefined) {
      const overdueRow = db
        .select({ n: sql<number>`count(*)` })
        .from(tasks)
        .where(
          and(
            scoped(tasks, ctx.userId),
            ne(tasks.status, 'cancelled'),
            or(
              and(isNotNull(tasks.dueDate), lt(tasks.dueDate, nextDay)),
              and(isNotNull(tasks.dueAt), lt(tasks.dueAt, endMs)),
            ),
            notExists(
              db
                .select({ id: taskCompletions.id })
                .from(taskCompletions)
                .where(
                  and(
                    eq(taskCompletions.userId, ctx.userId),
                    eq(taskCompletions.taskId, tasks.id),
                    isNull(taskCompletions.deletedAt),
                    lt(taskCompletions.completedAt, endMs),
                  ),
                ),
            ),
          ),
        )
        .get();
      tasksOverdue = overdueRow?.n ?? 0;
    }

    const logRows = db
      .select({ id: habitLogs.id })
      .from(habitLogs)
      .innerJoin(habits, eq(habits.id, habitLogs.habitId))
      .where(
        and(
          scoped(habitLogs, ctx.userId),
          scoped(habits, ctx.userId),
          gte(habitLogs.day, start),
          lte(habitLogs.day, end),
          gt(habitLogs.value, 0),
          or(isNull(habits.archivedAt), gte(habits.archivedAt, startMs)),
        ),
      )
      .all();
    const habitMarks = logRows.length;

    const habitRows = db.select().from(habits).where(scoped(habits, ctx.userId)).all();
    let habitExpected = 0;
    for (const row of habitRows) {
      const habit = toHabit(row);
      if (archivedDay(habit, timeZone) !== null && (archivedDay(habit, timeZone) ?? '') < start) {
        continue;
      }
      habitExpected += scheduledDays(habit, start, end, timeZone).length;
    }

    const hiddenSources = cachedSettings(core, ctx.userId).calendar.hiddenSources;
    let eventsCount = 0;
    if (!hiddenSources.includes('events')) {
      const eventRows = db
        .select({ id: events.id })
        .from(events)
        .innerJoin(calendars, eq(calendars.id, events.calendarId))
        .where(
          and(
            scoped(events, ctx.userId),
            scoped(calendars, ctx.userId),
            eq(calendars.isVisible, true),
            ne(events.status, 'cancelled'),
            lt(events.startAt, endMs),
            gt(events.endAt, startMs),
          ),
        )
        .all();
      eventsCount = eventRows.length;
    }

    const dayRows = db
      .select({ day: journalDays.day, mood: journalDays.mood })
      .from(journalDays)
      .where(
        and(
          scoped(journalDays, ctx.userId),
          gte(journalDays.day, start),
          lte(journalDays.day, end),
          isNotNull(journalDays.mood),
        ),
      )
      .all();
    const moodByDay = new Map<string, number>();
    for (const row of dayRows) {
      if (row.mood !== null) {
        moodByDay.set(row.day, row.mood);
      }
    }
    const mood: (number | null)[] = [];
    for (let index = 0; index < 7; index += 1) {
      mood.push(moodByDay.get(addDays(start, index)) ?? null);
    }
    let moodSum = 0;
    let moodCount = 0;
    for (const value of mood) {
      if (value !== null) {
        moodSum += value;
        moodCount += 1;
      }
    }

    return {
      tasksDone,
      tasksOverdue,
      habitMarks,
      habitExpected,
      events: eventsCount,
      moodAverage: moodCount === 0 ? null : moodSum / moodCount,
      mood,
    };
  }

  function weekExpenseRows(ctx: Ctx, weekStart: string) {
    const { start, end } = weekRange(weekStart);
    return db
      .select({
        id: financeTransactions.id,
        day: financeTransactions.day,
        description: financeTransactions.description,
        amountCents: financeTransactions.amountCents,
        categoryId: financeTransactions.categoryId,
        accountId: financeTransactions.accountId,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.kind, 'expense'),
          eq(financeTransactions.status, 'cleared'),
          gte(financeTransactions.day, start),
          lte(financeTransactions.day, end),
        ),
      )
      .orderBy(desc(financeTransactions.amountCents), asc(financeTransactions.id))
      .all();
  }

  function monthBudget(userId: string, month: string): number | null {
    const rows = db
      .select({
        categoryId: financeBudgets.categoryId,
        month: financeBudgets.month,
        amountCents: financeBudgets.amountCents,
      })
      .from(financeBudgets)
      .where(scoped(financeBudgets, userId))
      .all();
    if (rows.length === 0) {
      return null;
    }
    const overrides = new Map<string, number>();
    const defaults = new Map<string, number>();
    for (const row of rows) {
      if (row.month === month) {
        overrides.set(row.categoryId, row.amountCents);
      } else if (row.month === null) {
        defaults.set(row.categoryId, row.amountCents);
      }
    }
    let total = 0;
    for (const [categoryId, amount] of overrides) {
      total += amount;
      defaults.delete(categoryId);
    }
    for (const amount of defaults.values()) {
      total += amount;
    }
    return total;
  }

  function previousNumbers(ctx: Ctx, weekStart: string, tasksOverdue: number): ReviewPrevious {
    const previousStart = addDays(weekStart, -7);
    const numbers = weekNumbers(ctx, previousStart, tasksOverdue);
    const weekSpentCents = expenseTotal(weekExpenseRows(ctx, previousStart));
    const empty =
      numbers.tasksDone === 0 &&
      numbers.tasksOverdue === 0 &&
      numbers.habitMarks === 0 &&
      numbers.events === 0 &&
      weekSpentCents === 0;
    if (empty) {
      return null;
    }
    return {
      tasksDone: numbers.tasksDone,
      tasksOverdue: numbers.tasksOverdue,
      habitMarks: numbers.habitMarks,
      events: numbers.events,
      weekSpentCents,
    };
  }

  function goalsOfWeek(ctx: Ctx, weekStart: string): ReviewSummary['goals'] {
    const { start, end } = weekRange(weekStart);
    const ids = db
      .select({ goalId: goalCheckins.goalId })
      .from(goalCheckins)
      .where(
        and(
          scoped(goalCheckins, ctx.userId),
          gte(goalCheckins.day, start),
          lte(goalCheckins.day, end),
        ),
      )
      .orderBy(asc(goalCheckins.day), asc(goalCheckins.id))
      .all();
    const unique = [...new Set(ids.map((row) => row.goalId))];
    const readings = deps.goals.readMany(ctx, unique);
    const items: ReviewSummary['goals'] = [];
    for (const id of unique) {
      const goal = readings.get(id);
      if (goal !== undefined) {
        items.push({ id: goal.id, title: goal.title, percent: goal.percent });
      }
    }
    return items;
  }

  function dreamsOfWeek(ctx: Ctx, weekStart: string): ReviewSummary['dreams'] {
    const { start, end } = weekRange(weekStart);
    return db
      .select({ id: dreams.id, title: dreams.title, status: dreams.status })
      .from(dreams)
      .where(
        and(
          scoped(dreams, ctx.userId),

          eq(dreams.status, 'realized'),
          isNotNull(dreams.realizedDay),
          gte(dreams.realizedDay, start),
          lte(dreams.realizedDay, end),
        ),
      )
      .orderBy(asc(dreams.realizedDay), asc(dreams.id))
      .all()
      .map((row) => ({ id: row.id, title: row.title, status: row.status }));
  }

  function tripsOfWeek(ctx: Ctx, weekStart: string): ReviewSummary['trips'] {
    const { start, end } = weekRange(weekStart);
    const soonUntil = addDays(today(ctx), 30);
    return db
      .select({
        id: travelTrips.id,
        name: travelTrips.name,
        startDay: travelTrips.startDay,
        endDay: travelTrips.endDay,
      })
      .from(travelTrips)
      .where(
        and(
          scoped(travelTrips, ctx.userId),
          ne(travelTrips.status, 'cancelled'),
          or(
            and(
              isNotNull(travelTrips.startDay),
              gte(travelTrips.startDay, start),
              lte(travelTrips.startDay, end),
            ),
            and(
              isNotNull(travelTrips.endDay),
              gte(travelTrips.endDay, start),
              lte(travelTrips.endDay, end),
            ),
            and(
              isNotNull(travelTrips.startDay),
              gt(travelTrips.startDay, end),
              lte(travelTrips.startDay, soonUntil),
            ),
          ),
        ),
      )
      .orderBy(asc(travelTrips.name), asc(travelTrips.id))
      .all()
      .flatMap((row) => {
        const moment =
          row.startDay !== null && row.startDay >= start && row.startDay <= end
            ? ('started' as const)
            : row.endDay !== null && row.endDay >= start && row.endDay <= end
              ? ('ended' as const)
              : ('soon' as const);
        return [{ id: row.id, name: row.name, moment }];
      });
  }

  function focusLeftOf(ctx: Ctx, weekStart: string): ReviewSummary['focusLeft'] {
    const rows = db
      .select({ task: tasks, weekStart: taskFocus.weekStart })
      .from(taskFocus)
      .innerJoin(tasks, eq(tasks.id, taskFocus.taskId))
      .where(
        and(
          scoped(taskFocus, ctx.userId),
          eq(taskFocus.weekStart, weekStart),
          isNull(tasks.deletedAt),
          eq(tasks.status, 'open'),
        ),
      )
      .orderBy(asc(taskFocus.createdAt), asc(taskFocus.id))
      .all();
    const roles = projectRolesOf(
      db,
      ctx.userId,
      rows.map((row) => row.task.projectId),
    );
    return rows.map((row) => ({
      ...toTaskSummary(row.task),
      weekStart: row.weekStart,
      myRole: row.task.projectId === null ? null : (roles.get(row.task.projectId) ?? null),
    }));
  }

  function toReview(row: typeof weeklyReviews.$inferSelect): WeeklyReview {
    const answers: Record<string, string> = {};
    for (const [key, value] of Object.entries(row.answersJson ?? {})) {
      if (typeof value === 'string') {
        answers[key] = value;
      }
    }
    return {
      weekStart: row.weekStart,
      status: row.status,
      pageId: row.pageId,
      answers,
      highlight: row.highlight,
      completedAt: row.completedAt,
      revision: row.revision,
    };
  }

  function buildSummary(ctx: Ctx, weekStart: string): ReviewSummary {
    assertWeekStart(weekStart);
    const { end } = weekRange(weekStart);
    const overdue = overdueCounts(ctx, weekStart, userTimeZone(db, ctx.userId));
    const numbers = weekNumbers(ctx, weekStart, overdue.current);
    const expenses = weekExpenseRows(ctx, weekStart);
    const month = monthOfDay(end);
    const monthFirst = monthFromIndex(monthIndex(month));
    const monthRows = db
      .select({ id: financeTransactions.id, amountCents: financeTransactions.amountCents })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.kind, 'expense'),
          eq(financeTransactions.status, 'cleared'),
          gte(financeTransactions.day, `${monthFirst}-01`),
          lte(financeTransactions.day, end),
        ),
      )
      .all();

    return {
      weekStart,
      weekEnd: end,
      numbers: {
        tasksDone: numbers.tasksDone,
        tasksOverdue: numbers.tasksOverdue,
        habitMarks: numbers.habitMarks,
        habitExpected: numbers.habitExpected,
        events: numbers.events,
        moodAverage: numbers.moodAverage,
      },
      previous: previousNumbers(ctx, weekStart, overdue.previous),
      mood: numbers.mood,
      money: {
        weekSpentCents: expenseTotal(expenses),
        monthSpentCents: expenseTotal(monthRows),
        monthBudgetCents: monthBudget(ctx.userId, month),
        topExpenses: expenses.slice(0, 3).map((row) => ({
          transactionId: row.id,
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          categoryId: row.categoryId,
          accountId: row.accountId,
        })),
      },
      goals: goalsOfWeek(ctx, weekStart),
      dreams: dreamsOfWeek(ctx, weekStart),
      trips: tripsOfWeek(ctx, weekStart),
      focusLeft: focusLeftOf(ctx, weekStart),
    };
  }

  function alivePage(userId: string, pageId: string): boolean {
    const row = db
      .select({ userId: pagesTable.userId, deletedAt: pagesTable.deletedAt })
      .from(pagesTable)
      .where(eq(pagesTable.id, pageId))
      .get();
    return row !== undefined && row.userId === userId && row.deletedAt === null;
  }

  function applyReviewNote(
    ctx: Ctx,
    weekStart: string,
    pageId: string | null,
    answers: Readonly<Record<string, string>>,
    summary: ReviewSummary,
  ): string {
    const doc = reviewDocument({
      weekStart,
      questions: cachedSettings(core, ctx.userId).review.questions,
      answers,
      summary,
    });
    if (pageId !== null && alivePage(ctx.userId, pageId)) {
      const detail = deps.pages.get(ctx, pageId);
      deps.pages.saveContent(ctx, pageId, { baseRevision: detail.revision, doc });
      return pageId;
    }
    const mother = specialPages.ensure(ctx, 'reviews');
    const page = deps.pages.create(ctx, {
      title: reviewTitle(weekStart),
      parentId: mother.pageId,
      doc,
    });
    return page.id;
  }

  return {
    pending(ctx) {
      const weekStart = pendingWeek(today(ctx));
      return liveRow(ctx.userId, weekStart) === undefined ? { weekStart } : null;
    },

    list(ctx, year) {
      const rows = db
        .select()
        .from(weeklyReviews)
        .where(
          and(
            scoped(weeklyReviews, ctx.userId),
            like(weeklyReviews.weekStart, `${String(year)}-%`),
          ),
        )
        .orderBy(asc(weeklyReviews.weekStart))
        .all();
      return { items: rows.map(toReview) };
    },

    get(ctx, weekStart) {
      assertWeekStart(weekStart);
      assertNotFuture(ctx, weekStart, db);
      const row = liveRow(ctx.userId, weekStart);
      if (row === undefined) {
        throw new NotFoundError('Revisão não encontrada.');
      }
      return toReview(row);
    },

    summary(ctx, weekStart) {
      assertWeekStart(weekStart);
      assertNotFuture(ctx, weekStart, db);
      return buildSummary(ctx, weekStart);
    },

    complete(ctx, weekStart, input) {
      assertWeekStart(weekStart);
      if (weekStart > weekStartOf(today(ctx))) {
        throw new ReviewFutureWeekError();
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'review_complete',
          entityId: weekStart,
          summary: 'Revisão da semana concluída',
          snapshot: () => reviewCompleteSnapshot(db, ctx.userId, weekStart),
        },
        () => {
          const existing = liveRow(ctx.userId, weekStart);
          const summary = buildSummary(ctx, weekStart);
          applyFocusWeek(core, ctx, {
            weekStart: addDays(weekStart, 7),
            taskIds: [...input.keepFocus, ...input.newFocus],
            requireOpen: true,
          });
          const answers: JsonObject = { ...input.answers };
          const highlight = (input.answers['highlight']?.trim() ?? '') || null;
          const pageId = applyReviewNote(
            ctx,
            weekStart,
            existing?.pageId ?? null,
            input.answers,
            summary,
          );
          const now = ctx.now();
          if (existing === undefined) {
            db.insert(weeklyReviews)
              .values({
                id: newId(),
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                weekStart,
                status: 'done',
                pageId,
                answersJson: answers,
                highlight,
                completedAt: now,
                revision: 1,
              })
              .run();
          } else {
            db.update(weeklyReviews)
              .set({
                status: 'done',
                pageId,
                answersJson: answers,
                highlight,
                completedAt: now,
                revision: existing.revision + 1,
                ...touch(now),
              })
              .where(and(eq(weeklyReviews.userId, ctx.userId), eq(weeklyReviews.id, existing.id)))
              .run();
          }
          reminders.clearPendingForItem(ctx, 'weekly_review', weekStart);
          const row = liveRow(ctx.userId, weekStart);
          if (row === undefined) {
            throw new IntegrityError('A revisão não foi gravada.');
          }
          return toReview(row);
        },
      );
    },

    skip(ctx, weekStart) {
      assertWeekStart(weekStart);
      if (weekStart > weekStartOf(today(ctx))) {
        throw new ReviewFutureWeekError();
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'review_skip',
          entityId: weekStart,
          summary: 'Revisão da semana pulada',
          snapshot: () => reviewSkipSnapshot(db, ctx.userId, weekStart),
        },
        () => {
          const existing = liveRow(ctx.userId, weekStart);
          if (existing !== undefined && existing.status === 'done') {
            throw new ConflictError('Esta revisão já foi concluída.');
          }
          const now = ctx.now();
          if (existing === undefined) {
            db.insert(weeklyReviews)
              .values({
                id: newId(),
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                weekStart,
                status: 'skipped',
                pageId: null,
                answersJson: null,
                highlight: null,
                completedAt: null,
                revision: 1,
              })
              .run();
          } else {
            db.update(weeklyReviews)
              .set({
                status: 'skipped',
                pageId: null,
                answersJson: null,
                highlight: null,
                completedAt: null,
                revision: existing.revision + 1,
                ...touch(now),
              })
              .where(and(eq(weeklyReviews.userId, ctx.userId), eq(weeklyReviews.id, existing.id)))
              .run();
          }
          reminders.clearPendingForItem(ctx, 'weekly_review', weekStart);
          const row = liveRow(ctx.userId, weekStart);
          if (row === undefined) {
            throw new IntegrityError('O pulo da revisão não foi gravado.');
          }
          return toReview(row);
        },
      );
    },
  };
}
