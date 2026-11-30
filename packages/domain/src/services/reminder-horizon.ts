import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  sql,
} from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type { Habit } from '@cupula/contracts';
import {
  cupolaMembers,
  dreamLinks,
  dreams,
  eventExceptions,
  events,
  financeAccounts,
  financeRecurrences,
  financeTransactions,
  habitLogs,
  habits,
  goals,
  jobs,
  journalDays,
  pages as pagesTable,
  people,
  personDates,
  projectMilestones,
  projects,
  projectStatuses,
  reminders,
  routineChecks,
  routines,
  scoped,
  settings,
  taskCompletions,
  tasks,
  touch,
  travelPlaces,
  travelReservations,
  travelStops,
  travelTrips,
  weeklyReviews,
} from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import {
  addDays,
  dayStartMs,
  formatDay,
  resolveTimeZone,
  weekdayOfDay,
  zonedDateTimeToInstant,
} from '../calendar-time.ts';
import { personDayWindowFilter } from '../agenda/providers/people.ts';
import { travelVisibleFilter } from '../agenda/providers/travel.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { IntegrityError, ValidationError } from '../errors.ts';
import { statementDates, statementState } from '../finance/card.ts';
import { monthFromIndex, monthIndex, monthOfDay } from '../finance/months.ts';
import { reminderDays } from '../finance/recurrences.ts';
import { archivedDay, isScheduledOn, scheduledDays, weekOf } from '../habits/schedule.ts';
import { isDone } from '../habits/stats.ts';
import { cadenceState } from '../people/cadence.ts';
import { occurrencesInRange } from '../people/dates.ts';
import type { PersonDateInput } from '../people/dates.ts';
import { createRecurrenceWork, defaultRecurrenceLimits, expandSeries } from '../recurrence.ts';
import type { RecurrenceWork, SeriesException, SeriesInput } from '../recurrence.ts';
import { revisitDueDay } from '../dreams/revisit.ts';
import { dreamRoleOf } from '../dreams/access.ts';
import { effectiveRange } from '../travel/dates.ts';
import { statusOf } from '../travel/status.ts';
import type { JobHandler } from '../scheduler.ts';
import { pendingWeek } from '../today/week.ts';
import { listExceptionRowsForEvents } from './events-occurrences.ts';
import { loadLastContactDays } from './last-contact.ts';
import { toHabit } from './habits.ts';
import { createRemindersService } from './reminders.ts';
import type { ReminderItemType } from './reminders.ts';
import { cachedSettings, DREAMS_LAST_VISIT_KEY, userTimeZone } from './settings.ts';

export const REMINDER_HORIZON_DAYS = 30;

export const HABIT_REMINDER_HORIZON_DAYS = 7;

export const MAX_PENDING_OCCURRENCE_REMINDERS = 2_000;

export const AGENDA_HISTORY_RETENTION_MS = 2 * 365 * 24 * 60 * 60_000;

export const DELETED_SERIES_EXCEPTION_RETENTION_MS = 30 * 24 * 60 * 60_000;

export const EVENT_SCAN_LIMIT = 1_000;

export const HORIZON_ITERATION_BUDGET = 2_000;

const DAY_MS = 24 * 60 * 60_000;
const HOUR_MS = 60 * 60_000;
const MINUTE_MS = 60_000;

const ITEM_TYPES: readonly ReminderItemType[] = [
  'event',
  'task',
  'routine',
  'habit',
  'finance',
  'project',
  'project_milestone',
  'person_birthday',
  'person_date',
  'person_cadence',
  'travel_reservation',
  'dream_revisit',
  'dream_realized',
  'journal_daily',
  'weekly_review',
];

const TRAVEL_FLIGHT_REMIND_MINUTES = 24 * 60;
const TRAVEL_DEFAULT_REMIND_MINUTES = 3 * 60;

const FINANCE_STATEMENT_REMIND_DAYS = 2;

const FINANCE_REMIND_DAYS_MAX = 30;

const PROJECT_REMIND_DAYS_BEFORE = 1;
const PROJECT_REMIND_TIME = '09:00';

const PERSON_REMIND_TIME = '09:00';

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

interface DesiredReminder {
  readonly entityType: ReminderItemType;
  readonly entityId: string;
  readonly occurrenceAt: number;
  readonly dueAt: number;
  readonly title: string;
}

function workExhausted(work: RecurrenceWork): boolean {
  return work.exhausted;
}

export interface HorizonCursor {
  readonly startAt: number;
  readonly id: string;
}

export interface ReminderHorizonOptions {
  readonly maxPending?: number;
  readonly iterationBudget?: number;
  readonly after?: HorizonCursor | null;
}

export interface ReminderHorizonResult {
  readonly created: number;
  readonly removed: number;
  readonly pending: number;
  readonly capped: boolean;
  readonly iterations: number;
  readonly nextCursor: HorizonCursor | null;
}

export interface AgendaPruneOptions {
  readonly retentionMs?: number;
}

export interface AgendaPruneResult {
  readonly taskCompletions: number;
  readonly routineChecks: number;
  readonly eventExceptions: number;
}

function keyOf(row: {
  readonly entityType: string | null;
  readonly entityId: string | null;
  readonly occurrenceAt: number | null;
  readonly dueAt: number;
}): string {
  return `${row.entityType ?? ''}:${row.entityId ?? ''}:${row.occurrenceAt ?? ''}:${row.dueAt}`;
}

function collectEventReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  desired: Map<string, DesiredReminder>,
  options: { readonly iterationBudget: number; readonly after: HorizonCursor | null },
): {
  readonly scanned: Set<string>;
  readonly nextCursor: HorizonCursor | null;
  readonly iterations: number;
} {
  const after = options.after;
  const rows = core.db
    .select()
    .from(events)
    .where(
      and(
        scoped(events, ctx.userId),
        isNotNull(events.reminderMinutes),
        ne(events.status, 'cancelled'),
        lt(events.startAt, horizonEnd),
        or(isNotNull(events.rrule), gt(events.endAt, now)),
        after === null
          ? undefined
          : or(
              gt(events.startAt, after.startAt),
              and(eq(events.startAt, after.startAt), gt(events.id, after.id)),
            ),
      ),
    )
    .orderBy(asc(events.startAt), asc(events.id))
    .limit(EVENT_SCAN_LIMIT)
    .all();

  if (rows.length === EVENT_SCAN_LIMIT) {
    core.logger.warn('Horizonte de lembretes limitou as séries lidas nesta rodada.', {
      requestId: ctx.requestId,
      scanned: EVENT_SCAN_LIMIT,
    });
  }
  const exceptionsByEvent = listExceptionRowsForEvents(
    core.db,
    ctx.userId,
    rows.map((row) => row.id),
  );
  const budget = createRecurrenceWork(options.iterationBudget);
  const scanned = new Set<string>();
  let lastCompleted: HorizonCursor | null = after;
  let completed = 0;

  for (const row of rows) {
    if (workExhausted(budget)) {
      break;
    }
    const minutes = row.reminderMinutes === null ? [] : [...row.reminderMinutes];
    if (minutes.length === 0) {
      scanned.add(row.id);
      lastCompleted = { startAt: row.startAt, id: row.id };
      completed += 1;
      continue;
    }
    const exceptions: SeriesException[] = (exceptionsByEvent.get(row.id) ?? []).map(
      (exception) => ({
        recurrenceAt: exception.recurrenceAt,
        kind: exception.kind,
        startAt: exception.startAt,
        endAt: exception.endAt,
        allDay: exception.allDay,
      }),
    );
    const series: SeriesInput = {
      startAt: row.startAt,
      endAt: row.endAt,
      allDay: row.allDay,
      timeZone: row.timeZone,
      rrule: row.rrule,
      exceptions,
    };
    let occurrences;
    try {
      occurrences = expandSeries(
        series,
        { from: now, to: horizonEnd },
        defaultRecurrenceLimits(now),
        budget,
      );
    } catch {
      core.logger.warn('Evento com regra de repetição inválida; lembretes não gerados.', {
        requestId: ctx.requestId,
        eventId: row.id,
      });
      scanned.add(row.id);
      lastCompleted = { startAt: row.startAt, id: row.id };
      completed += 1;
      continue;
    }
    if (workExhausted(budget)) {
      break;
    }
    for (const occurrence of occurrences) {
      if (occurrence.startAt < now) {
        continue;
      }
      for (const offset of minutes) {
        const dueAt = occurrence.startAt - offset * MINUTE_MS;
        const want: DesiredReminder = {
          entityType: 'event',
          entityId: row.id,
          occurrenceAt: occurrence.startAt,
          dueAt,
          title: row.title,
        };
        desired.set(keyOf(want), want);
      }
    }
    scanned.add(row.id);
    lastCompleted = { startAt: row.startAt, id: row.id };
    completed += 1;
  }

  const pageFull = rows.length === EVENT_SCAN_LIMIT;
  const nextCursor = completed < rows.length || pageFull ? lastCompleted : null;
  return {
    scanned,
    nextCursor,
    iterations: Math.max(0, options.iterationBudget - budget.remaining),
  };
}

function collectTaskReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
): void {
  const rows = core.db
    .select()
    .from(tasks)
    .where(
      and(
        scoped(tasks, ctx.userId),
        eq(tasks.status, 'open'),
        isNotNull(tasks.reminderOffsetMinutes),
      ),
    )
    .all();

  for (const row of rows) {
    scanned.add(`task:${row.id}`);
    const offset = row.reminderOffsetMinutes;
    if (offset === null) {
      continue;
    }
    let occurrenceAt: number;
    if (row.dueAt !== null) {
      occurrenceAt = row.dueAt;
    } else if (row.dueDate !== null) {
      try {
        occurrenceAt = dayStartMs(row.dueDate, timeZone);
      } catch {
        core.logger.warn('Tarefa com data inválida; lembretes não gerados.', {
          requestId: ctx.requestId,
          taskId: row.id,
        });
        continue;
      }
    } else {
      continue;
    }
    if (occurrenceAt < now || occurrenceAt >= horizonEnd) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'task',
      entityId: row.id,
      occurrenceAt,
      dueAt: occurrenceAt - offset * MINUTE_MS,
      title: row.title,
    };
    desired.set(keyOf(want), want);
  }
}

function collectRoutineReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
): void {
  const rows = core.db
    .select()
    .from(routines)
    .where(
      and(
        scoped(routines, ctx.userId),
        eq(routines.isActive, true),
        isNotNull(routines.reminderOffsetMinutes),
      ),
    )
    .all();

  const zone = resolveTimeZone(timeZone);
  const lastDay = formatDay(horizonEnd, zone);
  for (const row of rows) {
    scanned.add(`routine:${row.id}`);
    const offset = row.reminderOffsetMinutes;
    if (offset === null) {
      continue;
    }
    const days = new Set(
      row.daysOfWeek
        .split(',')
        .map((part) => Number(part))
        .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6),
    );
    let day = formatDay(now, zone);
    while (day <= lastDay) {
      if (days.has(weekdayOfDay(day))) {
        let startAt: number;
        try {
          startAt = zonedDateTimeToInstant(day, row.startTime, zone);
        } catch {
          core.logger.warn('Rotina com horário inválido; lembretes não gerados.', {
            requestId: ctx.requestId,
            routineId: row.id,
          });
          break;
        }
        if (startAt >= now && startAt < horizonEnd) {
          const want: DesiredReminder = {
            entityType: 'routine',
            entityId: row.id,
            occurrenceAt: startAt,
            dueAt: startAt - offset * MINUTE_MS,
            title: row.title,
          };
          desired.set(keyOf(want), want);
        }
      }
      day = addDays(day, 1);
    }
  }
}

function collectHabitReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  habitHorizonEnd: number,
  timeZone: string,
  weekStartsOn: number,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const rows = core.db
    .select()
    .from(habits)
    .where(and(scoped(habits, ctx.userId), isNotNull(habits.reminderTime)))
    .orderBy(asc(habits.position), asc(habits.id))
    .limit(LIMITS.habits)
    .all();
  if (rows.length === 0) {
    return 0;
  }

  const zone = resolveTimeZone(timeZone);
  const firstDay = formatDay(now, zone);
  const lastDay = formatDay(habitHorizonEnd, zone);
  const week = weekOf(firstDay, weekStartsOn);
  const logsFrom = week.from < firstDay ? week.from : firstDay;

  const values = new Map<string, number>();
  const logs = core.db
    .select({ habitId: habitLogs.habitId, day: habitLogs.day, value: habitLogs.value })
    .from(habitLogs)
    .where(
      and(scoped(habitLogs, ctx.userId), gte(habitLogs.day, logsFrom), lte(habitLogs.day, lastDay)),
    )
    .all();
  for (const log of logs) {
    values.set(`${log.habitId}|${log.day}`, log.value);
  }

  let iterations = 0;
  for (const row of rows) {
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`habit:${row.id}`);
    const time = row.reminderTime;
    if (time === null) {
      continue;
    }
    if (!TIME_PATTERN.test(time)) {
      core.logger.warn('Hábito com horário de lembrete inválido; lembretes não gerados.', {
        requestId: ctx.requestId,
        habitId: row.id,
      });
      continue;
    }
    const habit = toHabit(row);
    const archived = archivedDay(habit, zone);
    const doneWeeks = new Map<string, number>();

    for (const day of scheduledDays(habit, firstDay, lastDay, zone)) {
      if (isDone(habit, values.get(`${habit.id}|${day}`) ?? 0)) {
        continue;
      }
      if (habit.frequency === 'weekly') {
        const weekStart = weekOf(day, weekStartsOn).from;
        let done = doneWeeks.get(weekStart);
        if (done === undefined) {
          done = doneDaysOfWeek(habit, weekStart, archived, values);
          doneWeeks.set(weekStart, done);
        }
        if (done >= (habit.timesPerWeek ?? 7)) {
          continue;
        }
      }
      let at: number;
      try {
        at = zonedDateTimeToInstant(day, time, zone);
      } catch {
        core.logger.warn('Hábito com horário de lembrete inválido; lembretes não gerados.', {
          requestId: ctx.requestId,
          habitId: row.id,
        });
        break;
      }
      if (at < now || at >= habitHorizonEnd) {
        continue;
      }
      const want: DesiredReminder = {
        entityType: 'habit',
        entityId: row.id,
        occurrenceAt: at,
        dueAt: at,
        title: habit.title,
      };
      desired.set(keyOf(want), want);
    }
  }
  return iterations;
}

function doneDaysOfWeek(
  habit: Habit,
  weekStart: string,
  archived: string | null,
  values: ReadonlyMap<string, number>,
): number {
  let done = 0;
  for (let day = weekStart; day <= addDays(weekStart, 6); day = addDays(day, 1)) {
    if (!isScheduledOn(habit, day, archived)) {
      continue;
    }
    if (isDone(habit, values.get(`${habit.id}|${day}`) ?? 0)) {
      done += 1;
    }
  }
  return done;
}

function collectFinanceReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const { db } = core;
  const firstDay = formatDay(now, timeZone);
  const lastDay = formatDay(horizonEnd, timeZone);
  let iterations = 0;

  const recurrences = db
    .select()
    .from(financeRecurrences)
    .where(scoped(financeRecurrences, ctx.userId))
    .orderBy(asc(financeRecurrences.createdAt), asc(financeRecurrences.id))
    .limit(LIMITS.financeRecurrences)
    .all();

  if (recurrences.length > 0) {
    const cleared = new Set<string>();
    const clearedRows = db
      .select({
        recurrenceId: financeTransactions.recurrenceId,
        occurrenceDay: financeTransactions.occurrenceDay,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.status, 'cleared'),
          isNotNull(financeTransactions.recurrenceId),
          isNotNull(financeTransactions.occurrenceDay),
          gte(financeTransactions.occurrenceDay, firstDay),
          lte(financeTransactions.occurrenceDay, addDays(lastDay, FINANCE_REMIND_DAYS_MAX)),
        ),
      )
      .all();
    for (const row of clearedRows) {
      if (row.recurrenceId !== null && row.occurrenceDay !== null) {
        cleared.add(`${row.recurrenceId}|${row.occurrenceDay}`);
      }
    }

    for (const row of recurrences) {
      if (iterations >= iterationBudget) {
        break;
      }
      iterations += 1;
      scanned.add(`finance:${row.id}`);
      if (row.kind !== 'income' && row.kind !== 'expense') {
        continue;
      }
      let pairs;
      try {
        pairs = reminderDays(
          {
            rrule: row.rrule,
            startDay: row.startDay,
            endDay: row.endDay,
            exceptions: row.exceptions ?? [],
            pausedFrom: row.pausedAt === null ? null : formatDay(row.pausedAt, timeZone),
            timeZone,
          },
          firstDay,
          lastDay,
          row.remindDaysBefore,
        );
      } catch (error) {
        if (!(error instanceof ValidationError)) {
          throw error;
        }
        core.logger.warn('Recorrência com aviso inválido; lembretes não gerados.', {
          requestId: ctx.requestId,
          recurrenceId: row.id,
        });
        continue;
      }
      for (const pair of pairs) {
        if (cleared.has(`${row.id}|${pair.occurrenceDay}`)) {
          continue;
        }
        const occurrenceAt = dayStartMs(pair.occurrenceDay, timeZone);
        if (occurrenceAt < now) {
          continue;
        }
        const want: DesiredReminder = {
          entityType: 'finance',
          entityId: row.id,
          occurrenceAt,
          dueAt: dayStartMs(pair.remindDay, timeZone),
          title: row.description,
        };
        desired.set(keyOf(want), want);
      }
    }
  }

  const cards = db
    .select()
    .from(financeAccounts)
    .where(
      and(
        scoped(financeAccounts, ctx.userId),
        eq(financeAccounts.kind, 'credit_card'),
        isNull(financeAccounts.archivedAt),
      ),
    )
    .orderBy(asc(financeAccounts.position), asc(financeAccounts.id))
    .limit(LIMITS.financeAccounts)
    .all();
  if (cards.length === 0 || iterations >= iterationBudget) {
    return iterations;
  }

  const months: string[] = [];
  for (
    let index = monthIndex(monthOfDay(firstDay));
    index <= monthIndex(monthOfDay(lastDay));
    index += 1
  ) {
    months.push(monthFromIndex(index));
  }
  const cardIds = cards.map((card) => card.id);
  const totals = new Map<string, number>();
  const paidTotals = new Map<string, number>();
  if (months.length > 0) {
    const movements = db
      .select({
        accountId: financeTransactions.accountId,
        month: financeTransactions.statementMonth,
        total: sql<number>`coalesce(sum(case when ${financeTransactions.kind} = 'expense' then ${financeTransactions.amountCents} else -${financeTransactions.amountCents} end), 0)`,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          inArray(financeTransactions.kind, ['expense', 'income']),
          inArray(financeTransactions.accountId, cardIds),
          inArray(financeTransactions.statementMonth, months),
        ),
      )
      .groupBy(financeTransactions.accountId, financeTransactions.statementMonth)
      .all();
    for (const row of movements) {
      totals.set(`${row.accountId}|${row.month}`, Math.max(0, row.total));
    }
    const payments = db
      .select({
        accountId: financeTransactions.transferAccountId,
        month: financeTransactions.statementMonth,
        total: sql<number>`coalesce(sum(${financeTransactions.amountCents}), 0)`,
      })
      .from(financeTransactions)
      .where(
        and(
          scoped(financeTransactions, ctx.userId),
          eq(financeTransactions.kind, 'transfer'),
          eq(financeTransactions.status, 'cleared'),
          inArray(financeTransactions.transferAccountId, cardIds),
          inArray(financeTransactions.statementMonth, months),
        ),
      )
      .groupBy(financeTransactions.transferAccountId, financeTransactions.statementMonth)
      .all();
    for (const row of payments) {
      if (row.accountId !== null && row.month !== null) {
        paidTotals.set(`${row.accountId}|${row.month}`, row.total);
      }
    }
  }

  const today = firstDay;
  for (const card of cards) {
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`finance:${card.id}`);
    if (card.closingDay === null || card.dueDay === null) {
      continue;
    }
    for (const month of months) {
      const key = `${card.id}|${month}`;
      const total = totals.get(key) ?? 0;
      if (total <= 0) {
        continue;
      }
      const paid = paidTotals.get(key) ?? 0;
      if (paid >= total) {
        continue;
      }
      const dates = statementDates(month, card.closingDay, card.dueDay);
      if (dates.dueDate < firstDay || dates.dueDate > lastDay) {
        continue;
      }
      const state = statementState({
        totalCents: total,
        paidCents: paid,
        closingDate: dates.closingDate,
        dueDate: dates.dueDate,
        today,
      });
      if (state === 'paid') {
        continue;
      }
      const remindDay = addDays(dates.dueDate, -FINANCE_STATEMENT_REMIND_DAYS);
      if (remindDay < firstDay) {
        continue;
      }
      const occurrenceAt = dayStartMs(dates.dueDate, timeZone);
      if (occurrenceAt < now) {
        continue;
      }
      const want: DesiredReminder = {
        entityType: 'finance',
        entityId: card.id,
        occurrenceAt,
        dueAt: dayStartMs(remindDay, timeZone),
        title: `Fatura · ${card.name}`,
      };
      desired.set(keyOf(want), want);
    }
  }
  return iterations;
}

function collectProjectReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const { db } = core;
  const firstDay = formatDay(now, timeZone);
  const lastDay = formatDay(horizonEnd, timeZone);
  let iterations = 0;

  const projectRows = db
    .select({
      id: projects.id,
      name: projects.name,
      dueDay: projects.dueDay,
      remindEnabled: projects.remindEnabled,
      closedAt: projects.closedAt,
      statusKind: projectStatuses.kind,
    })
    .from(projects)
    .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
    .innerJoin(
      cupolaMembers,
      and(
        eq(cupolaMembers.cupolaId, projects.cupolaId),
        eq(cupolaMembers.userId, ctx.userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .where(isNull(projects.deletedAt))
    .orderBy(asc(projects.id))
    .limit(LIMITS.projects)
    .all();

  const remindable = (row: (typeof projectRows)[number]): boolean =>
    row.remindEnabled &&
    row.closedAt === null &&
    row.statusKind !== 'done' &&
    row.statusKind !== 'cancelled';

  for (const row of projectRows) {
    if (iterations >= iterationBudget) {
      return iterations;
    }
    iterations += 1;
    scanned.add(`project:${row.id}`);
    if (!remindable(row) || row.dueDay === null) {
      continue;
    }
    if (row.dueDay < firstDay || row.dueDay > lastDay) {
      continue;
    }
    let dueAt: number;
    try {
      dueAt = zonedDateTimeToInstant(
        addDays(row.dueDay, -PROJECT_REMIND_DAYS_BEFORE),
        PROJECT_REMIND_TIME,
        timeZone,
      );
    } catch {
      core.logger.warn('Projeto com prazo inválido; lembretes não gerados.', {
        requestId: ctx.requestId,
        projectId: row.id,
      });
      continue;
    }
    if (dueAt < now || dueAt >= horizonEnd) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'project',
      entityId: row.id,
      occurrenceAt: dayStartMs(row.dueDay, timeZone),
      dueAt,
      title: row.name,
    };
    desired.set(keyOf(want), want);
  }

  if (iterations >= iterationBudget) {
    return iterations;
  }

  const milestones = db
    .select({
      id: projectMilestones.id,
      title: projectMilestones.title,
      day: projectMilestones.day,
      projectId: projects.id,
      projectName: projects.name,
      remindEnabled: projects.remindEnabled,
      closedAt: projects.closedAt,
      statusKind: projectStatuses.kind,
    })
    .from(projectMilestones)
    .innerJoin(projects, eq(projects.id, projectMilestones.projectId))
    .innerJoin(projectStatuses, eq(projectStatuses.id, projects.statusId))
    .innerJoin(
      cupolaMembers,
      and(
        eq(cupolaMembers.cupolaId, projects.cupolaId),
        eq(cupolaMembers.userId, ctx.userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .where(
      and(
        isNull(projectMilestones.deletedAt),
        isNull(projects.deletedAt),
        gte(projectMilestones.day, firstDay),
        lte(projectMilestones.day, lastDay),
      ),
    )
    .orderBy(asc(projectMilestones.day), asc(projectMilestones.id))
    .limit(Math.max(1, iterationBudget - iterations))
    .all();

  for (const row of milestones) {
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`project_milestone:${row.id}`);
    if (
      !row.remindEnabled ||
      row.closedAt !== null ||
      row.statusKind === 'done' ||
      row.statusKind === 'cancelled'
    ) {
      continue;
    }
    let dueAt: number;
    try {
      dueAt = zonedDateTimeToInstant(
        addDays(row.day, -PROJECT_REMIND_DAYS_BEFORE),
        PROJECT_REMIND_TIME,
        timeZone,
      );
    } catch {
      core.logger.warn('Marco com data inválida; lembretes não gerados.', {
        requestId: ctx.requestId,
        milestoneId: row.id,
      });
      continue;
    }
    if (dueAt < now || dueAt >= horizonEnd) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'project_milestone',
      entityId: row.id,
      occurrenceAt: dayStartMs(row.day, timeZone),
      dueAt,
      title: `${row.projectName} · ${row.title}`,
    };
    desired.set(keyOf(want), want);
  }
  return iterations;
}

function collectPersonReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const { db } = core;
  const firstDay = formatDay(now, timeZone);
  const lastDay = formatDay(horizonEnd, timeZone);
  let iterations = 0;

  const reminderWindowForDay = (
    day: string,
    daysBefore: number,
  ): { readonly occurrenceAt: number; readonly dueAt: number } | null => {
    const dueAt = zonedDateTimeToInstant(addDays(day, -daysBefore), PERSON_REMIND_TIME, timeZone);
    if (dueAt < now || dueAt >= horizonEnd) {
      return null;
    }
    return { occurrenceAt: dayStartMs(day, timeZone), dueAt };
  };

  const push = (
    entityType: ReminderItemType,
    entityId: string,
    title: string,
    day: string,
    daysBefore: number,
  ): void => {
    const window = reminderWindowForDay(day, daysBefore);
    if (window === null) {
      return;
    }
    desired.set(keyOf({ entityType, entityId, ...window }), {
      entityType,
      entityId,
      ...window,
      title,
    });
  };

  if (iterations >= iterationBudget) {
    return iterations;
  }

  const birthdays = db
    .select({
      id: people.id,
      name: people.name,
      month: people.birthMonth,
      day: people.birthDay,
      year: people.birthYear,
      remindDaysBefore: people.remindDaysBefore,
    })
    .from(people)
    .where(
      and(
        scoped(people, ctx.userId),
        isNotNull(people.birthMonth),
        isNotNull(people.birthDay),
        personDayWindowFilter(people.birthMonth, people.birthDay, firstDay, lastDay),
      ),
    )
    .orderBy(asc(people.birthMonth), asc(people.birthDay), asc(people.id))
    .limit(Math.max(1, iterationBudget - iterations))
    .all();

  for (const row of birthdays) {
    if (iterations >= iterationBudget) {
      return iterations;
    }
    iterations += 1;
    scanned.add(`person_birthday:${row.id}`);
    if (row.month === null || row.day === null) {
      continue;
    }
    for (const occurrence of occurrencesInRange(
      { birthday: { month: row.month, day: row.day, year: row.year }, dates: [] },
      firstDay,
      lastDay,
    )) {
      push(
        'person_birthday',
        row.id,
        `Aniversário · ${row.name}`,
        occurrence.day,
        row.remindDaysBefore,
      );
    }
  }

  if (iterations >= iterationBudget) {
    return iterations;
  }

  const dates = db
    .select({
      id: personDates.id,
      personName: people.name,
      label: personDates.label,
      month: personDates.month,
      day: personDates.day,
      year: personDates.year,
      yearly: personDates.yearly,
      remindDaysBefore: people.remindDaysBefore,
    })
    .from(personDates)
    .innerJoin(people, eq(people.id, personDates.personId))
    .where(
      and(
        scoped(personDates, ctx.userId),
        scoped(people, ctx.userId),
        personDayWindowFilter(personDates.month, personDates.day, firstDay, lastDay),
      ),
    )
    .orderBy(asc(personDates.month), asc(personDates.day), asc(personDates.id))
    .limit(Math.max(1, iterationBudget - iterations))
    .all();

  for (const row of dates) {
    if (iterations >= iterationBudget) {
      return iterations;
    }
    iterations += 1;
    scanned.add(`person_date:${row.id}`);
    const date: PersonDateInput = {
      id: row.id,
      label: row.label,
      month: row.month,
      day: row.day,
      year: row.year,
      yearly: row.yearly,
    };
    for (const occurrence of occurrencesInRange(
      { birthday: null, dates: [date] },
      firstDay,
      lastDay,
    )) {
      push(
        'person_date',
        row.id,
        `${row.label} · ${row.personName}`,
        occurrence.day,
        row.remindDaysBefore,
      );
    }
  }

  if (iterations >= iterationBudget) {
    return iterations;
  }

  const cadences = db
    .select({
      id: people.id,
      name: people.name,
      everyDays: people.contactEveryDays,
      startedDay: people.cadenceStartedDay,
      snoozedUntil: people.contactSnoozedUntil,
    })
    .from(people)
    .where(and(scoped(people, ctx.userId), isNotNull(people.contactEveryDays)))
    .orderBy(asc(people.id))
    .limit(Math.max(1, iterationBudget - iterations))
    .all();
  const lastContacts = loadLastContactDays(
    db,
    ctx.userId,
    cadences.map((row) => row.id),
    now,
    timeZone,
  );

  for (const row of cadences) {
    if (iterations >= iterationBudget) {
      return iterations;
    }
    iterations += 1;
    scanned.add(`person_cadence:${row.id}`);
    if (row.everyDays === null) {
      continue;
    }
    const state = cadenceState(
      {
        everyDays: row.everyDays,
        lastContactDay: lastContacts.get(row.id) ?? null,
        startedDay: row.startedDay,
        snoozedUntil: row.snoozedUntil,
      },
      firstDay,
    );
    if (state.nextDueDay === null) {
      continue;
    }
    push('person_cadence', row.id, `Falar com ${row.name}`, state.nextDueDay, 0);
  }

  return iterations;
}

function collectTravelReservationReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  if (iterationBudget <= 0) {
    return 0;
  }
  const rows = core.db
    .select({
      id: travelReservations.id,
      type: travelReservations.type,
      title: travelReservations.title,
      place: travelReservations.place,
      startAt: travelReservations.startAt,
      remindMinutes: travelReservations.remindMinutes,
    })
    .from(travelReservations)
    .innerJoin(travelTrips, eq(travelTrips.id, travelReservations.tripId))
    .where(
      and(
        isNull(travelReservations.deletedAt),
        ne(travelReservations.status, 'cancelled'),
        gt(travelReservations.startAt, now),
        lt(travelReservations.startAt, horizonEnd),
        isNull(travelTrips.deletedAt),
        ne(travelTrips.status, 'cancelled'),
        ne(travelTrips.status, 'dream'),
        eq(travelTrips.remindEnabled, true),
        travelVisibleFilter(core.db, ctx.userId),
      ),
    )
    .orderBy(asc(travelReservations.startAt), asc(travelReservations.id))
    .limit(Math.max(1, iterationBudget))
    .all();

  let iterations = 0;
  for (const row of rows) {
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`travel_reservation:${row.id}`);
    if (row.remindMinutes === 0) {
      continue;
    }
    const minutes =
      row.remindMinutes ??
      (row.type === 'flight' ? TRAVEL_FLIGHT_REMIND_MINUTES : TRAVEL_DEFAULT_REMIND_MINUTES);
    const want: DesiredReminder = {
      entityType: 'travel_reservation',
      entityId: row.id,
      occurrenceAt: row.startAt,
      dueAt: row.startAt - minutes * MINUTE_MS,
      title: row.place === null ? row.title : `${row.title} · ${row.place}`,
    };
    desired.set(keyOf(want), want);
  }
  return iterations;
}

function liveTravelReservationIds(core: Core, ctx: Ctx, ids: readonly string[]): Set<string> {
  if (ids.length === 0) {
    return new Set();
  }
  return new Set(
    core.db
      .select({ id: travelReservations.id })
      .from(travelReservations)
      .innerJoin(travelTrips, eq(travelTrips.id, travelReservations.tripId))
      .where(
        and(
          inArray(travelReservations.id, ids),
          isNull(travelReservations.deletedAt),
          ne(travelReservations.status, 'cancelled'),
          isNull(travelTrips.deletedAt),
          ne(travelTrips.status, 'cancelled'),
          ne(travelTrips.status, 'dream'),
          eq(travelTrips.remindEnabled, true),
          travelVisibleFilter(core.db, ctx.userId),
        ),
      )
      .all()
      .map((row) => row.id),
  );
}

const DREAM_REVISIT_TIME = '09:00';
const DREAM_REVISIT_MONTHLY_TITLE = 'Faz um mês que você não visita seu Quadro dos Sonhos';
const DREAM_REVISIT_QUARTERLY_TITLE = 'Faz três meses que você não visita seu Quadro dos Sonhos';

function liveDreamRealizedIds(core: Core, userId: string, ids: readonly string[]): Set<string> {
  if (ids.length === 0) {
    return new Set();
  }
  const rows = core.db
    .select({
      id: dreamLinks.id,
      dreamUserId: dreams.userId,
      cupolaId: dreams.cupolaId,
    })
    .from(dreamLinks)
    .innerJoin(dreams, eq(dreams.id, dreamLinks.dreamId))
    .where(
      and(
        inArray(dreamLinks.id, ids),
        isNull(dreamLinks.deletedAt),
        isNull(dreams.deletedAt),
        ne(dreams.status, 'realized'),
      ),
    )
    .all();
  return new Set(
    rows
      .filter(
        (row) =>
          dreamRoleOf(core.db, userId, {
            cupolaId: row.cupolaId,
            userId: row.dreamUserId,
          }) !== null,
      )
      .map((row) => row.id),
  );
}

function dreamRevisitInterval(value: unknown): 'off' | 'monthly' | 'quarterly' {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return 'off';
  }
  const revisit = (value as JsonObject)['revisit'];
  return revisit === 'monthly' || revisit === 'quarterly' ? revisit : 'off';
}

function collectDreamRevisitReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  if (iterationBudget <= 0) {
    return 0;
  }
  scanned.add(`dream_revisit:${ctx.userId}`);
  const config = core.db
    .select({ value: settings.valueJson, updatedAt: settings.updatedAt })
    .from(settings)
    .where(
      and(eq(settings.userId, ctx.userId), eq(settings.key, 'dreams'), isNull(settings.deletedAt)),
    )
    .get();
  if (config === undefined) {
    return 0;
  }
  const interval = dreamRevisitInterval(config.value);
  if (interval === 'off') {
    return 0;
  }
  const visited = core.db
    .select({ value: settings.valueJson })
    .from(settings)
    .where(
      and(
        eq(settings.userId, ctx.userId),
        eq(settings.key, DREAMS_LAST_VISIT_KEY),
        isNull(settings.deletedAt),
      ),
    )
    .get();
  const lastVisitAt = typeof visited?.value === 'number' ? visited.value : null;
  const dueDay = revisitDueDay(lastVisitAt ?? config.updatedAt, interval, timeZone);
  if (dueDay === null) {
    return 1;
  }
  const dueAt = zonedDateTimeToInstant(dueDay, DREAM_REVISIT_TIME, timeZone);
  if (dueDay > formatDay(now, timeZone)) {
    return 1;
  }
  const want: DesiredReminder = {
    entityType: 'dream_revisit',
    entityId: ctx.userId,
    occurrenceAt: dayStartMs(dueDay, timeZone),
    dueAt,
    title: interval === 'monthly' ? DREAM_REVISIT_MONTHLY_TITLE : DREAM_REVISIT_QUARTERLY_TITLE,
  };
  desired.set(keyOf(want), want);
  return 1;
}

interface DreamTargetReading {
  readonly title: string;
  readonly fulfilledDay: string | null;
}

function dreamRealizedTitle(targetType: string, title: string, dreamTitle: string): string {
  switch (targetType) {
    case 'goal':
      return `Você concluiu a meta '${title}'. Marcar '${dreamTitle}' como realizado?`;
    case 'project':
      return `Você fechou o projeto '${title}'. Marcar '${dreamTitle}' como realizado?`;
    case 'travel_trip':
      return `Você concluiu a viagem '${title}'. Marcar '${dreamTitle}' como realizado?`;
    default:
      return `Você visitou '${title}'. Marcar '${dreamTitle}' como realizado?`;
  }
}

function collectDreamRealizedReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  if (iterationBudget <= 0) {
    return 0;
  }
  const { db } = core;
  const memberCupolas = db
    .select({ cupolaId: cupolaMembers.cupolaId })
    .from(cupolaMembers)
    .where(and(eq(cupolaMembers.userId, ctx.userId), isNull(cupolaMembers.deletedAt)))
    .all()
    .map((row) => row.cupolaId);
  const dreamRows = db
    .select()
    .from(dreams)
    .where(
      and(
        isNull(dreams.deletedAt),
        ne(dreams.status, 'realized'),
        memberCupolas.length === 0
          ? and(isNull(dreams.cupolaId), eq(dreams.userId, ctx.userId))
          : or(
              and(isNull(dreams.cupolaId), eq(dreams.userId, ctx.userId)),
              and(isNotNull(dreams.cupolaId), inArray(dreams.cupolaId, memberCupolas)),
            ),
      ),
    )
    .orderBy(asc(dreams.id))
    .limit(LIMITS.dreams)
    .all();
  if (dreamRows.length === 0 || iterationBudget <= 0) {
    return 0;
  }
  const dreamById = new Map(dreamRows.map((row) => [row.id, row]));
  const linkRows = db
    .select()
    .from(dreamLinks)
    .where(
      and(
        inArray(
          dreamLinks.dreamId,
          dreamRows.map((row) => row.id),
        ),
        isNull(dreamLinks.deletedAt),
        or(
          eq(dreamLinks.userId, ctx.userId),
          inArray(dreamLinks.targetType, ['project', 'travel_trip']),
        ),
      ),
    )
    .orderBy(asc(dreamLinks.createdAt), asc(dreamLinks.id))
    .all();
  if (linkRows.length === 0) {
    return 0;
  }

  const idsByType = new Map<string, string[]>();
  for (const link of linkRows) {
    const bucket = idsByType.get(link.targetType);
    if (bucket === undefined) {
      idsByType.set(link.targetType, [link.targetId]);
    } else if (!bucket.includes(link.targetId)) {
      bucket.push(link.targetId);
    }
  }

  const readings = new Map<string, DreamTargetReading>();
  const goalIds = idsByType.get('goal') ?? [];
  if (goalIds.length > 0) {
    for (const row of db
      .select({ id: goals.id, title: goals.title, completedAt: goals.completedAt })
      .from(goals)
      .where(and(inArray(goals.id, goalIds), isNull(goals.deletedAt)))
      .all()) {
      readings.set(`goal:${row.id}`, {
        title: row.title,
        fulfilledDay: row.completedAt === null ? null : formatDay(row.completedAt, timeZone),
      });
    }
  }

  const projectIds = idsByType.get('project') ?? [];
  if (projectIds.length > 0) {
    for (const row of db
      .select({ id: projects.id, name: projects.name, closedAt: projects.closedAt })
      .from(projects)
      .where(and(inArray(projects.id, projectIds), isNull(projects.deletedAt)))
      .all()) {
      readings.set(`project:${row.id}`, {
        title: row.name,
        fulfilledDay: row.closedAt === null ? null : formatDay(row.closedAt, timeZone),
      });
    }
  }

  const tripIds = idsByType.get('travel_trip') ?? [];
  if (tripIds.length > 0) {
    const today = formatDay(now, timeZone);
    const tripRows = db
      .select()
      .from(travelTrips)
      .where(and(inArray(travelTrips.id, tripIds), isNull(travelTrips.deletedAt)))
      .all();
    const stopRows = db
      .select({
        tripId: travelStops.tripId,
        startDay: travelStops.startDay,
        endDay: travelStops.endDay,
      })
      .from(travelStops)
      .where(and(inArray(travelStops.tripId, tripIds), isNull(travelStops.deletedAt)))
      .orderBy(asc(travelStops.position), asc(travelStops.id))
      .all();
    for (const trip of tripRows) {
      const range = effectiveRange(
        trip,
        stopRows.filter((stop) => stop.tripId === trip.id),
      );
      const status = statusOf({
        stored: trip.status,
        range,
        hasConfirmedReservation: false,
        today,
      });
      readings.set(`travel_trip:${trip.id}`, {
        title: trip.name,
        fulfilledDay: status === 'done' && range !== null ? range.endDay : null,
      });
    }
  }

  const placeIds = idsByType.get('travel_place') ?? [];
  if (placeIds.length > 0) {
    for (const row of db
      .select({
        id: travelPlaces.id,
        name: travelPlaces.name,
        kind: travelPlaces.kind,
        visitedDay: travelPlaces.visitedDay,
      })
      .from(travelPlaces)
      .where(and(inArray(travelPlaces.id, placeIds), isNull(travelPlaces.deletedAt)))
      .all()) {
      readings.set(`travel_place:${row.id}`, {
        title: row.name,
        fulfilledDay: row.kind === 'visited' ? row.visitedDay : null,
      });
    }
  }

  let iterations = 0;
  for (const link of linkRows) {
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`dream_realized:${link.id}`);
    if (link.suggestionDismissedAt !== null) {
      continue;
    }
    const dream = dreamById.get(link.dreamId);
    const reading = readings.get(`${link.targetType}:${link.targetId}`);
    if (dream === undefined || reading === undefined || reading.fulfilledDay === null) {
      continue;
    }
    const dueDay = addDays(reading.fulfilledDay, 1);
    const dueAt = zonedDateTimeToInstant(dueDay, DREAM_REVISIT_TIME, timeZone);
    if (dueAt < now || dueAt >= horizonEnd) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'dream_realized',
      entityId: link.id,
      occurrenceAt: dayStartMs(dueDay, timeZone),
      dueAt,
      title: dreamRealizedTitle(link.targetType, reading.title, dream.title),
    };
    desired.set(keyOf(want), want);
  }
  return iterations;
}

const JOURNAL_DAILY_TITLE = 'Como foi o dia?';
const WEEKLY_REVIEW_TITLE = 'Revisão da semana';

function journalDayIsDone(core: Core, userId: string, day: string): boolean {
  const row = core.db
    .select({ mood: journalDays.mood, pageId: journalDays.pageId })
    .from(journalDays)
    .where(and(scoped(journalDays, userId), eq(journalDays.day, day)))
    .get();
  if (row === undefined) {
    return false;
  }
  if (row.mood !== null) {
    return true;
  }
  if (row.pageId === null) {
    return false;
  }
  const page = core.db
    .select({ deletedAt: pagesTable.deletedAt })
    .from(pagesTable)
    .where(eq(pagesTable.id, row.pageId))
    .get();
  return page !== undefined && page.deletedAt === null;
}

function collectJournalReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const config = cachedSettings(core, ctx.userId).journal.reminder;
  const firstDay = formatDay(now, timeZone);
  const lastDay = formatDay(horizonEnd, timeZone);
  let iterations = 0;
  for (let day = firstDay; day <= lastDay; day = addDays(day, 1)) {
    if (!config.enabled) {
      scanned.add(`journal_daily:${day}`);
      continue;
    }
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`journal_daily:${day}`);
    let at: number;
    try {
      at = zonedDateTimeToInstant(day, config.time, timeZone);
    } catch {
      core.logger.warn('Lembrete do diário com horário inválido; não gerado.', {
        requestId: ctx.requestId,
      });
      continue;
    }
    if (at < now || at >= horizonEnd) {
      continue;
    }
    if (journalDayIsDone(core, ctx.userId, day)) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'journal_daily',
      entityId: day,
      occurrenceAt: at,
      dueAt: at,
      title: JOURNAL_DAILY_TITLE,
    };
    desired.set(keyOf(want), want);
  }
  return iterations;
}

function collectWeeklyReviewReminders(
  core: Core,
  ctx: Ctx,
  now: number,
  horizonEnd: number,
  timeZone: string,
  desired: Map<string, DesiredReminder>,
  scanned: Set<string>,
  iterationBudget: number,
): number {
  const config = cachedSettings(core, ctx.userId).review.reminder;
  const lastDay = formatDay(horizonEnd, timeZone);
  let iterations = 0;
  for (let day = formatDay(now, timeZone); day <= lastDay; day = addDays(day, 1)) {
    if (weekdayOfDay(day) !== config.weekday) {
      continue;
    }
    const weekStart = pendingWeek(day);
    if (!config.enabled) {
      scanned.add(`weekly_review:${weekStart}`);
      continue;
    }
    if (iterations >= iterationBudget) {
      break;
    }
    iterations += 1;
    scanned.add(`weekly_review:${weekStart}`);
    let at: number;
    try {
      at = zonedDateTimeToInstant(day, config.time, timeZone);
    } catch {
      core.logger.warn('Lembrete da revisão com horário inválido; não gerado.', {
        requestId: ctx.requestId,
      });
      continue;
    }
    if (at < now || at >= horizonEnd) {
      continue;
    }
    const existing = core.db
      .select({ id: weeklyReviews.id })
      .from(weeklyReviews)
      .where(and(scoped(weeklyReviews, ctx.userId), eq(weeklyReviews.weekStart, weekStart)))
      .get();
    if (existing !== undefined) {
      continue;
    }
    const want: DesiredReminder = {
      entityType: 'weekly_review',
      entityId: weekStart,
      occurrenceAt: dayStartMs(day, timeZone),
      dueAt: at,
      title: WEEKLY_REVIEW_TITLE,
    };
    desired.set(keyOf(want), want);
  }
  return iterations;
}

export function refreshReminderHorizon(
  core: Core,
  ctx: Ctx,
  options: ReminderHorizonOptions = {},
): ReminderHorizonResult {
  const now = ctx.now();
  const horizonEnd = now + REMINDER_HORIZON_DAYS * DAY_MS;
  const habitHorizonEnd = now + HABIT_REMINDER_HORIZON_DAYS * DAY_MS;
  const maxPending = options.maxPending ?? MAX_PENDING_OCCURRENCE_REMINDERS;
  const iterationBudget = options.iterationBudget ?? HORIZON_ITERATION_BUDGET;
  const timeZone = userTimeZone(core.db, ctx.userId);
  const desired = new Map<string, DesiredReminder>();
  const scanned = new Set<string>();

  const habitIterations = collectHabitReminders(
    core,
    ctx,
    now,
    habitHorizonEnd,
    timeZone,
    cachedSettings(core, ctx.userId).calendar.weekStartsOn,
    desired,
    scanned,
    iterationBudget,
  );
  const projectIterations = collectProjectReminders(
    core,
    ctx,
    now,
    horizonEnd,
    timeZone,
    desired,
    scanned,
    Math.max(0, iterationBudget - habitIterations),
  );
  const financeIterations = collectFinanceReminders(
    core,
    ctx,
    now,
    horizonEnd,
    timeZone,
    desired,
    scanned,
    Math.max(0, iterationBudget - habitIterations - projectIterations),
  );
  const personIterations = collectPersonReminders(
    core,
    ctx,
    now,
    horizonEnd,
    timeZone,
    desired,
    scanned,
    Math.max(0, iterationBudget - habitIterations - projectIterations - financeIterations),
  );
  const travelIterations = collectTravelReservationReminders(
    core,
    ctx,
    now,
    horizonEnd,
    desired,
    scanned,
    Math.max(
      0,
      iterationBudget - habitIterations - projectIterations - financeIterations - personIterations,
    ),
  );
  const dreamRevisitIterations = collectDreamRevisitReminders(
    core,
    ctx,
    now,
    timeZone,
    desired,
    scanned,
    Math.max(
      0,
      iterationBudget -
        habitIterations -
        projectIterations -
        financeIterations -
        personIterations -
        travelIterations,
    ),
  );
  const dreamRealizedIterations = collectDreamRealizedReminders(
    core,
    ctx,
    now,
    horizonEnd,
    timeZone,
    desired,
    scanned,
    Math.max(
      0,
      iterationBudget -
        habitIterations -
        projectIterations -
        financeIterations -
        personIterations -
        travelIterations -
        dreamRevisitIterations,
    ),
  );
  const baseIterations =
    habitIterations +
    projectIterations +
    financeIterations +
    personIterations +
    travelIterations +
    dreamRevisitIterations +
    dreamRealizedIterations;
  const journalIterations = collectJournalReminders(
    core,
    ctx,
    now,
    horizonEnd,
    timeZone,
    desired,
    scanned,
    Math.max(0, iterationBudget - baseIterations),
  );
  const weeklyReviewIterations = collectWeeklyReviewReminders(
    core,
    ctx,
    now,
    horizonEnd,
    timeZone,
    desired,
    scanned,
    Math.max(0, iterationBudget - baseIterations - journalIterations),
  );
  const eventScan = collectEventReminders(core, ctx, now, horizonEnd, desired, {
    iterationBudget: Math.max(
      0,
      iterationBudget - baseIterations - journalIterations - weeklyReviewIterations,
    ),
    after: options.after ?? null,
  });
  for (const id of eventScan.scanned) {
    scanned.add(`event:${id}`);
  }
  collectTaskReminders(core, ctx, now, horizonEnd, timeZone, desired, scanned);
  collectRoutineReminders(core, ctx, now, horizonEnd, timeZone, desired, scanned);

  const existing = core.db
    .select()
    .from(reminders)
    .where(
      and(
        scoped(reminders, ctx.userId),
        eq(reminders.status, 'pending'),
        isNotNull(reminders.occurrenceAt),
        inArray(reminders.entityType, [...ITEM_TYPES]),
      ),
    )
    .all();

  const remindersService = createRemindersService(core);
  const liveTravel = liveTravelReservationIds(
    core,
    ctx,
    existing
      .filter((row) => row.entityType === 'travel_reservation' && row.entityId !== null)
      .map((row) => row.entityId as string),
  );
  const liveRealized = liveDreamRealizedIds(
    core,
    ctx.userId,
    existing
      .filter((row) => row.entityType === 'dream_realized' && row.entityId !== null)
      .map((row) => row.entityId as string),
  );
  let removed = 0;
  const kept = new Set<string>();
  for (const row of existing) {
    const key = keyOf(row);
    if (desired.has(key)) {
      kept.add(key);
      continue;
    }
    if (
      row.entityType === 'travel_reservation' &&
      row.entityId !== null &&
      !liveTravel.has(row.entityId)
    ) {
      remindersService.discardPending(ctx, row.id);
      removed += 1;
      continue;
    }
    if (
      row.entityType === 'dream_realized' &&
      row.entityId !== null &&
      !liveRealized.has(row.entityId)
    ) {
      remindersService.discardPending(ctx, row.id);
      removed += 1;
      continue;
    }
    if (row.occurrenceAt === null || row.occurrenceAt <= now) {
      continue;
    }
    if (
      row.entityType === null ||
      row.entityId === null ||
      !scanned.has(`${row.entityType}:${row.entityId}`)
    ) {
      continue;
    }
    remindersService.discardPending(ctx, row.id);
    removed += 1;
  }

  let pending = existing.length - removed;
  let created = 0;
  let capped = false;
  const missing = [...desired.entries()]
    .filter(([key]) => !kept.has(key))
    .sort(
      ([leftKey, left], [rightKey, right]) =>
        left.occurrenceAt - right.occurrenceAt ||
        left.dueAt - right.dueAt ||
        (leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0),
    );
  for (const [, want] of missing) {
    if (pending >= maxPending) {
      capped = true;
      break;
    }
    const createdReminder = remindersService.createForOccurrence(ctx, want);
    if (createdReminder === null) {
      continue;
    }
    pending += 1;
    created += 1;
  }

  return {
    created,
    removed,
    pending,
    capped,
    iterations: baseIterations + journalIterations + weeklyReviewIterations + eventScan.iterations,
    nextCursor: eventScan.nextCursor,
  };
}

export function pruneAgendaHistory(
  core: Core,
  ctx: Ctx,
  options: AgendaPruneOptions = {},
): AgendaPruneResult {
  const now = ctx.now();
  const historyCutoff = now - (options.retentionMs ?? AGENDA_HISTORY_RETENTION_MS);
  const seriesCutoff = now - DELETED_SERIES_EXCEPTION_RETENTION_MS;
  return core.mutate(
    ctx,
    {
      action: 'delete',
      entityType: 'agenda_prune',
      entityId: ctx.userId,
      summary: 'Histórico da agenda podado',
      snapshot: () => null,
      undoable: false,
    },
    () => {
      const taskCompletionsDeleted = core.db
        .delete(taskCompletions)
        .where(
          and(
            eq(taskCompletions.userId, ctx.userId),
            lt(taskCompletions.completedAt, historyCutoff),
            notExists(
              core.db
                .select({ one: sql`1` })
                .from(tasks)
                .innerJoin(
                  goals,
                  and(
                    eq(goals.projectId, tasks.projectId),
                    eq(goals.source, 'project'),
                    isNull(goals.deletedAt),
                  ),
                )
                .where(eq(tasks.id, taskCompletions.taskId)),
            ),
          ),
        )
        .run().changes;
      const routineChecksDeleted = core.db
        .delete(routineChecks)
        .where(
          and(eq(routineChecks.userId, ctx.userId), lt(routineChecks.checkedAt, historyCutoff)),
        )
        .run().changes;
      const deadSeries = core.db
        .select({ id: events.id })
        .from(events)
        .where(
          and(
            eq(events.userId, ctx.userId),
            isNotNull(events.deletedAt),
            lt(events.deletedAt, seriesCutoff),
          ),
        )
        .all()
        .map((row) => row.id);
      const eventExceptionsDeleted =
        deadSeries.length === 0
          ? 0
          : core.db
              .delete(eventExceptions)
              .where(
                and(
                  eq(eventExceptions.userId, ctx.userId),
                  inArray(eventExceptions.eventId, deadSeries),
                ),
              )
              .run().changes;
      return {
        taskCompletions: taskCompletionsDeleted,
        routineChecks: routineChecksDeleted,
        eventExceptions: eventExceptionsDeleted,
      };
    },
  );
}

function readHorizonCursor(payload: JsonObject | null): HorizonCursor | null {
  if (payload === null) {
    return null;
  }
  const startAt = payload['horizonStartAt'];
  const id = payload['horizonEventId'];
  if (typeof startAt !== 'number' || !Number.isSafeInteger(startAt) || typeof id !== 'string') {
    return null;
  }
  return { startAt, id };
}

function saveHorizonCursor(core: Core, jobId: string, cursor: HorizonCursor | null): void {
  const now = core.now();
  core.db
    .update(jobs)
    .set({
      payloadJson:
        cursor === null ? null : { horizonStartAt: cursor.startAt, horizonEventId: cursor.id },
      ...touch(now),
    })
    .where(eq(jobs.id, jobId))
    .run();
}

export function createReminderHorizonJob(
  core: Core,
  options: ReminderHorizonOptions = {},
): JobHandler {
  return (job, ctx) => {
    const result = refreshReminderHorizon(core, ctx, {
      ...options,
      after: options.after ?? readHorizonCursor(job.payload),
    });
    if (result.capped) {
      throw new IntegrityError(
        `Horizonte de lembretes atingiu ${result.pending} pendentes; criação interrompida.`,
      );
    }
    saveHorizonCursor(core, job.id, result.nextCursor);
    return { nextRunAt: ctx.now() + HOUR_MS };
  };
}

export function createAgendaPruneJob(core: Core): JobHandler {
  return (_job, ctx) => {
    pruneAgendaHistory(core, ctx);
    return { nextRunAt: ctx.now() + DAY_MS };
  };
}
