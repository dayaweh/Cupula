import { and, asc, eq, gte, inArray, isNull, lte, max, sql } from 'drizzle-orm';
import { HABIT_HEATMAP_DAYS, LIMITS, MIN_START_DAY } from '@cupula/contracts';
import type {
  Habit,
  HabitCreateInput,
  HabitDetail,
  HabitFrequency,
  HabitKind,
  HabitList,
  HabitListQuery,
  HabitLogResult,
  HabitSeriesPoint,
  HabitStats,
  HabitStatsQuery,
  HabitToday,
  HabitTodayItem,
  HabitUpdateInput,
  HabitWeekProgress,
} from '@cupula/contracts';
import {
  habitLogs,
  habits,
  lifeAreas,
  newId,
  restore as restoreRow,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  Habit as HabitRow,
  HabitLog as HabitLogRow,
  JsonObject,
} from '@cupula/db';
import { addDays, daysBetween, DEFAULT_TIME_ZONE, formatDay, parseDay } from '../calendar-time.ts';
import { archivedDay, isScheduled, weekOf } from '../habits/schedule.ts';
import {
  compare,
  completionRate,
  dayValues,
  heatmap,
  isDone,
  series,
  streaks,
} from '../habits/stats.ts';
import type { HabitDayValues, HabitLogLike } from '../habits/stats.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import type { UndoHandler } from '../registry.ts';
import { findLive } from './pages-tree.ts';
import { createRemindersService } from './reminders.ts';
import { cachedSettings, userTimeZone } from './settings.ts';

const MISSING_MESSAGE = 'Hábito não encontrado.';
const CONFLICT_MESSAGE = 'O hábito mudou em outra aba. Recarregue antes de salvar.';
const TOO_MANY_HABITS_MESSAGE = `Você já tem ${String(LIMITS.habits)} hábitos.`;
const TOO_MANY_ACTIVE_HABITS_MESSAGE = `Você já tem ${String(LIMITS.activeHabits)} hábitos ativos. Arquive um antes de criar outro.`;
const FUTURE_DAY_MESSAGE = 'Não dá para registrar um hábito em dia futuro.';
const FUTURE_READ_DAY_MESSAGE = 'Não dá para consultar os hábitos de um dia futuro.';
const BEFORE_START_MESSAGE = 'O dia é anterior ao início do hábito.';
const AFTER_ARCHIVE_MESSAGE = 'O hábito foi arquivado antes desse dia.';
const START_BEFORE_FLOOR_MESSAGE = `O início do hábito não pode ser anterior a ${MIN_START_DAY}.`;
const CHECK_VALUE_MESSAGE = 'Hábito de caixa só aceita 0 (não feito) ou 1 (feito).';
const TOO_LONG_TITLE_MESSAGE = `O título vai até ${String(LIMITS.habitTitle)} caracteres.`;
const TOO_LONG_UNIT_MESSAGE = `A unidade vai até ${String(LIMITS.unit)} caracteres.`;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const LIFE_AREA_MISSING_MESSAGE = 'Área da vida não encontrada.';

export const HABIT_ORDER_TYPE = 'habit_order';

function parseDaysOfWeek(value: string): number[] {
  const days = new Set<number>();
  for (const token of value.split(',')) {
    if (/^[0-6]$/.test(token)) {
      days.add(Number(token));
    }
  }
  return [...days].sort((left, right) => left - right);
}

function storedDaysOfWeek(row: HabitRow): number[] | null {
  if (row.daysOfWeek === null) {
    return null;
  }
  const days = parseDaysOfWeek(row.daysOfWeek);
  return days.length === 0 ? null : days;
}

export function toHabit(row: HabitRow): Habit {
  return {
    id: row.id,
    title: row.title,
    icon: row.icon,
    lifeAreaId: row.lifeAreaId,
    kind: row.kind,
    target: row.target,
    unit: row.unit,
    step: row.step,
    frequency: row.frequency,
    daysOfWeek: storedDaysOfWeek(row),
    timesPerWeek: row.timesPerWeek,
    reminderTime: row.reminderTime,
    startDay: row.startDay,
    archivedAt: row.archivedAt,
    pageId: row.pageId,
    position: row.position,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function findHabit(db: CupulaDatabase, userId: string, id: string): HabitRow {
  const row = db
    .select()
    .from(habits)
    .where(and(scoped(habits, userId), eq(habits.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_MESSAGE);
  }
  return row;
}

function liveHabitsInOrder(db: CupulaDatabase, userId: string): HabitRow[] {
  return db
    .select()
    .from(habits)
    .where(scoped(habits, userId))
    .orderBy(asc(habits.position), asc(habits.id))
    .limit(LIMITS.habits)
    .all();
}

function countLive(db: CupulaDatabase, userId: string, onlyActive: boolean): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(habits)
    .where(and(scoped(habits, userId), onlyActive ? isNull(habits.archivedAt) : undefined))
    .get();
  return row?.n ?? 0;
}

function logRowsOfDay(
  db: CupulaDatabase,
  userId: string,
  habitId: string,
  day: string,
): HabitLogRow[] {
  return db
    .select()
    .from(habitLogs)
    .where(
      and(eq(habitLogs.userId, userId), eq(habitLogs.habitId, habitId), eq(habitLogs.day, day)),
    )
    .orderBy(asc(habitLogs.createdAt), asc(habitLogs.id))
    .all();
}

function liveLogOfDay(rows: readonly HabitLogRow[]): HabitLogRow | undefined {
  return rows.find((row) => row.deletedAt === null);
}

function deletedLogOfDay(rows: readonly HabitLogRow[]): HabitLogRow | undefined {
  return rows.filter((row) => row.deletedAt !== null).at(-1);
}

function logValues(
  db: CupulaDatabase,
  userId: string,
  habitIds: readonly string[],
  from: string,
  to: string,
): Map<string, number> {
  const result = new Map<string, number>();
  if (habitIds.length === 0) {
    return result;
  }
  const rows = db
    .select({ habitId: habitLogs.habitId, day: habitLogs.day, value: habitLogs.value })
    .from(habitLogs)
    .where(
      and(
        scoped(habitLogs, userId),
        inArray(habitLogs.habitId, [...habitIds]),
        gte(habitLogs.day, from),
        lte(habitLogs.day, to),
      ),
    )
    .all();
  for (const row of rows) {
    result.set(`${row.habitId}|${row.day}`, row.value);
  }
  return result;
}

function valueOn(values: ReadonlyMap<string, number>, habitId: string, day: string): number {
  return values.get(`${habitId}|${day}`) ?? 0;
}

function todayOf(db: CupulaDatabase, userId: string, now: number): string {
  return formatDay(now, userTimeZone(db, userId));
}

function weekStartsOnOf(core: Core, userId: string): number {
  return cachedSettings(core, userId).calendar.weekStartsOn;
}

interface UserCalendar {
  readonly timeZone: string;
  readonly weekStartsOn: number;
}

function calendarOf(core: Core, userId: string): UserCalendar {
  const calendar = cachedSettings(core, userId).calendar;
  return {
    timeZone: calendar.timeZone ?? DEFAULT_TIME_ZONE,
    weekStartsOn: calendar.weekStartsOn,
  };
}

function weekProgressOf(
  habit: Habit,
  day: string,
  valueOf: (day: string) => number,
  weekStartsOn: number,
  timeZone: string,
): HabitWeekProgress {
  const week = weekOf(day, weekStartsOn);
  if (habit.frequency === 'weekly') {
    const target = habit.timesPerWeek ?? 7;
    let done = 0;
    for (let cursor = week.from; cursor <= week.to; cursor = addDays(cursor, 1)) {
      if (isScheduled(habit, cursor, timeZone) && isDone(habit, valueOf(cursor))) {
        done += 1;
      }
    }
    return { target, done: Math.min(done, 7) };
  }

  let target = 0;
  let done = 0;
  for (let cursor = week.from; cursor <= week.to; cursor = addDays(cursor, 1)) {
    if (!isScheduled(habit, cursor, timeZone)) {
      continue;
    }
    target += 1;
    if (isDone(habit, valueOf(cursor))) {
      done += 1;
    }
  }
  return { target: Math.max(1, target), done };
}

function assertStartDay(startDay: string): void {
  parseDay(startDay);
  if (startDay < MIN_START_DAY) {
    throw new ValidationError(START_BEFORE_FLOOR_MESSAGE);
  }
}

function assertLoggableDay(habit: Habit, day: string, today: string, timeZone: string): void {
  parseDay(day);
  if (day > today) {
    throw new ValidationError(FUTURE_DAY_MESSAGE);
  }
  if (day < habit.startDay) {
    throw new ValidationError(BEFORE_START_MESSAGE);
  }
  const archived = archivedDay(habit, timeZone);
  if (archived !== null && day > archived) {
    throw new ValidationError(AFTER_ARCHIVE_MESSAGE);
  }
}

function assertRevision(row: HabitRow, baseRevision: number): void {
  if (row.revision !== baseRevision) {
    throw new ConflictError(CONFLICT_MESSAGE, {
      currentRevision: row.revision,
      updatedAt: row.updatedAt,
    });
  }
}

function assertLifeArea(db: CupulaDatabase, userId: string, id: string | null): void {
  if (id === null) {
    return;
  }
  const row = db
    .select({ id: lifeAreas.id })
    .from(lifeAreas)
    .where(and(scoped(lifeAreas, userId), eq(lifeAreas.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(LIFE_AREA_MISSING_MESSAGE);
  }
}

function assertBelowHabitLimits(db: CupulaDatabase, userId: string): void {
  if (countLive(db, userId, false) >= LIMITS.habits) {
    throw new ConflictError(TOO_MANY_HABITS_MESSAGE);
  }
  if (countLive(db, userId, true) >= LIMITS.activeHabits) {
    throw new ConflictError(TOO_MANY_ACTIVE_HABITS_MESSAGE);
  }
}

interface HabitState {
  readonly kind: HabitKind;
  readonly target: number | null;
  readonly unit: string | null;
  readonly step: number | null;
  readonly frequency: HabitFrequency;
  readonly daysOfWeek: readonly number[] | null;
  readonly timesPerWeek: number | null;
}

function assertNumber(value: number, message: string): void {
  if (!Number.isFinite(value)) {
    throw new ValidationError(message);
  }
}

function normalizeDaysOfWeek(days: readonly number[]): number[] {
  const unique = new Set<number>();
  for (const day of days) {
    if (!Number.isInteger(day) || day < 0 || day > 6) {
      throw new ValidationError('Dia da semana inválido.');
    }
    unique.add(day);
  }
  if (unique.size === 0) {
    throw new ValidationError('Escolha ao menos um dia da semana.');
  }
  return [...unique].sort((left, right) => left - right);
}

function normalizeState(state: HabitState): HabitState {
  if (state.kind === 'check') {
    if (state.target !== null || state.unit !== null || state.step !== null) {
      throw new ValidationError('Hábito de caixa não tem meta, unidade nem incremento.');
    }
    if (state.frequency === 'weekdays' && (state.daysOfWeek ?? []).length === 0) {
      throw new ValidationError('Escolha ao menos um dia da semana.');
    }
    return { ...state, target: null, unit: null, step: null };
  }

  const target = state.target;
  if (target === null) {
    throw new ValidationError('Hábito de quantidade exige a meta do dia.');
  }
  assertNumber(target, 'Meta inválida.');
  if (target <= 0 || target > LIMITS.habitValue) {
    throw new ValidationError('A meta precisa ser maior que zero e ter no máximo 1 000 000.');
  }
  const step = state.step ?? target;
  assertNumber(step, 'Incremento inválido.');
  if (step <= 0 || step > target * 10) {
    throw new ValidationError('O incremento precisa ser maior que zero e caber em dez toques.');
  }
  if (state.unit !== null && state.unit.length > LIMITS.unit) {
    throw new ValidationError(TOO_LONG_UNIT_MESSAGE);
  }
  return { ...state, target, step };
}

function stateOf(params: {
  readonly kind: HabitKind;
  readonly target: number | null;
  readonly unit: string | null;
  readonly step: number | null;
  readonly frequency: HabitFrequency;
  readonly daysOfWeek: readonly number[] | null;
  readonly timesPerWeek: number | null;
}): HabitState {
  let daysOfWeek: readonly number[] | null = null;
  let timesPerWeek: number | null = null;
  if (params.frequency === 'weekdays') {
    if (params.daysOfWeek === null) {
      throw new ValidationError('Escolha ao menos um dia da semana.');
    }
    daysOfWeek = normalizeDaysOfWeek(params.daysOfWeek);
  } else if (params.frequency === 'weekly') {
    if (params.timesPerWeek === null || !Number.isInteger(params.timesPerWeek)) {
      throw new ValidationError('Informe quantas vezes por semana.');
    }
    if (params.timesPerWeek < 1 || params.timesPerWeek > 7) {
      throw new ValidationError('Vezes por semana vai de 1 a 7.');
    }
    timesPerWeek = params.timesPerWeek;
  }
  return normalizeState({
    kind: params.kind,
    target: params.target,
    unit: params.unit,
    step: params.step,
    frequency: params.frequency,
    daysOfWeek,
    timesPerWeek,
  });
}

function assertTitle(title: string): void {
  if (title.trim().length === 0) {
    throw new ValidationError('O hábito precisa de um título.');
  }
  if (title.length > LIMITS.habitTitle) {
    throw new ValidationError(TOO_LONG_TITLE_MESSAGE);
  }
}

function assertIcon(icon: string | null): void {
  if (icon !== null && icon.length > LIMITS.iconName) {
    throw new ValidationError('Ícone inválido.');
  }
}

function assertReminderTime(time: string | null): void {
  if (time !== null && !TIME_PATTERN.test(time)) {
    throw new ValidationError('Horário do lembrete inválido.');
  }
}

function liveHabitIdsInOrder(db: CupulaDatabase, userId: string): string[] {
  return liveHabitsInOrder(db, userId).map((row) => row.id);
}

function readIds(snapshot: JsonObject): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem dos hábitos inválido.');
  }
  return ids.filter((id) => typeof id === 'string');
}

function applyOrder(db: CupulaDatabase, userId: string, ids: readonly string[], now: number): void {
  const positions = new Map(liveHabitsInOrder(db, userId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) !== position) {
      db.update(habits)
        .set({ position, ...touch(now) })
        .where(and(scoped(habits, userId), eq(habits.id, id)))
        .run();
    }
  });
}

export const habitOrderUndo: UndoHandler = {
  type: HABIT_ORDER_TYPE,
  snapshot(db, userId) {
    return { ids: liveHabitIdsInOrder(db, userId) };
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyOrder(db, userId, readIds(snapshot), now);
  },
};

export interface HabitsService {
  list(ctx: Ctx, query?: HabitListQuery): HabitList;
  get(ctx: Ctx, id: string): HabitDetail;
  create(ctx: Ctx, input: HabitCreateInput): HabitDetail;
  update(ctx: Ctx, id: string, input: HabitUpdateInput): HabitDetail;
  archive(ctx: Ctx, id: string): HabitDetail;
  unarchive(ctx: Ctx, id: string): HabitDetail;
  remove(ctx: Ctx, id: string): void;
  reorder(ctx: Ctx, ids: readonly string[]): HabitList;
  today(ctx: Ctx, day?: string): HabitToday;
  setLog(ctx: Ctx, id: string, day: string, value: number): HabitLogResult;
  incrementLog(ctx: Ctx, id: string, day: string, delta: number): HabitLogResult;
  clearLog(ctx: Ctx, id: string, day: string): HabitLogResult;
  stats(ctx: Ctx, id: string, query: HabitStatsQuery): HabitStats;
}

export function createHabitsService(core: Core): HabitsService {
  const { db } = core;
  const reminders = createRemindersService(core);

  function detailOf(userId: string, id: string): HabitDetail {
    return toHabit(findHabit(db, userId, id));
  }

  function cancelDayReminder(ctx: Ctx, habitId: string, day: string, timeZone: string): void {
    const now = ctx.now();
    const pending = reminders.list(ctx, {
      limit: LIMITS.habits,
      entityType: 'habit',
      entityId: habitId,
      status: 'pending',
      source: 'habit',
    }).items;
    for (const item of pending) {
      const at = item.occurrenceAt;
      if (at === null || at === undefined || at <= now) {
        continue;
      }
      if (formatDay(at, timeZone) !== day) {
        continue;
      }
      reminders.discardPending(ctx, item.id);
    }
  }

  function logResult(ctx: Ctx, habitRow: HabitRow, day: string, value: number): HabitLogResult {
    const timeZone = userTimeZone(db, ctx.userId);
    const weekStartsOn = weekStartsOnOf(core, ctx.userId);
    const habit = toHabit(habitRow);
    const week = weekOf(day, weekStartsOn);
    const values = logValues(db, ctx.userId, [habit.id], week.from, week.to);
    return {
      habitId: habit.id,
      day,
      value,
      target: habit.target,
      done: isDone(habit, value),
      week: weekProgressOf(
        habit,
        day,
        (cursor) => valueOn(values, habit.id, cursor),
        weekStartsOn,
        timeZone,
      ),
    };
  }

  function writeAbsolute(ctx: Ctx, habit: HabitRow, day: string, value: number): void {
    const rows = logRowsOfDay(db, ctx.userId, habit.id, day);
    const live = liveLogOfDay(rows);
    if (value === 0) {
      if (live === undefined) {
        return;
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'habit_log',
          entityId: live.id,
          summary: 'Registro do hábito apagado',
        },
        () => {
          db.update(habitLogs)
            .set(softDelete(ctx.now()))
            .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
            .run();
        },
      );
      return;
    }

    if (live !== undefined) {
      if (live.value === value) {
        return;
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'habit_log',
          entityId: live.id,
          summary: 'Registro do hábito alterado',
        },
        () => {
          db.update(habitLogs)
            .set({ value, ...touch(ctx.now()) })
            .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
            .run();
        },
      );
      return;
    }

    const deleted = deletedLogOfDay(rows);
    if (deleted !== undefined) {
      core.mutate(
        ctx,
        {
          action: 'restore',
          entityType: 'habit_log',
          entityId: deleted.id,
          summary: 'Registro do hábito definido',
        },
        () => {
          db.update(habitLogs)
            .set({ value, ...restoreRow(ctx.now()) })
            .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, deleted.id)))
            .run();
        },
      );
      return;
    }

    const logId = newId();
    const now = ctx.now();
    core.mutate(
      ctx,
      {
        action: 'create',
        entityType: 'habit_log',
        entityId: logId,
        summary: 'Registro do hábito criado',
      },
      () => {
        db.insert(habitLogs)
          .values({
            id: logId,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            habitId: habit.id,
            day,
            value,
          })
          .run();
      },
    );
  }

  function addToDay(ctx: Ctx, habit: HabitRow, day: string, delta: number): number {
    const rows = logRowsOfDay(db, ctx.userId, habit.id, day);
    const live = liveLogOfDay(rows);
    const switchValue = habit.kind === 'check' ? (delta > 0 ? 1 : delta < 0 ? 0 : null) : null;
    if (live === undefined) {
      const value = switchValue ?? clampValue(delta);
      if (value === 0) {
        return 0;
      }
      const deleted = deletedLogOfDay(rows);
      if (deleted !== undefined) {
        core.mutate(
          ctx,
          {
            action: 'restore',
            entityType: 'habit_log',
            entityId: deleted.id,
            summary: 'Registro do hábito restaurado',
          },
          () => {
            db.update(habitLogs)
              .set({ value, ...restoreRow(ctx.now()) })
              .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, deleted.id)))
              .run();
          },
        );
        return value;
      }
      const logId = newId();
      const now = ctx.now();
      core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'habit_log',
          entityId: logId,
          summary: 'Registro do hábito criado',
        },
        () => {
          db.insert(habitLogs)
            .values({
              id: logId,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              habitId: habit.id,
              day,
              value,
            })
            .run();
        },
      );
      return value;
    }

    if (switchValue === null && habit.kind === 'check') {
      return live.value;
    }

    let result = 0;
    core.mutate(
      ctx,
      {
        action: 'update',
        entityType: 'habit_log',
        entityId: live.id,
        summary: 'Registro do hábito incrementado',
      },
      () => {
        const value =
          switchValue === null
            ? sql<number>`round(min(${LIMITS.habitValue}, max(0, ${habitLogs.value} + ${delta})), 3)`
            : switchValue;
        db.update(habitLogs)
          .set({ value, ...touch(ctx.now()) })
          .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
          .run();
        const after = db
          .select({ value: habitLogs.value })
          .from(habitLogs)
          .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
          .get();
        result = after?.value ?? 0;
        if (result === 0) {
          db.update(habitLogs)
            .set(softDelete(ctx.now()))
            .where(and(eq(habitLogs.userId, ctx.userId), eq(habitLogs.id, live.id)))
            .run();
        }
      },
    );
    return result;
  }

  return {
    list(ctx, query) {
      const includeArchived = query?.archived ?? false;
      const rows = liveHabitsInOrder(db, ctx.userId).filter(
        (row) => includeArchived || row.archivedAt === null,
      );
      return { items: rows.map(toHabit) };
    },

    get(ctx, id) {
      return detailOf(ctx.userId, id);
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'habit', entityId: id, summary: 'Hábito criado' },
        () => {
          assertBelowHabitLimits(db, ctx.userId);
          assertTitle(input.title);
          assertIcon(input.icon ?? null);
          assertReminderTime(input.reminderTime ?? null);
          assertLifeArea(db, ctx.userId, input.lifeAreaId ?? null);
          if (input.pageId !== undefined && input.pageId !== null) {
            findLive(db, ctx.userId, input.pageId);
          }

          const today = todayOf(db, ctx.userId, ctx.now());
          const startDay = input.startDay ?? today;
          assertStartDay(startDay);
          if (startDay > today) {
            throw new ValidationError('O início do hábito não pode ser no futuro.');
          }

          const state = stateOf({
            kind: input.kind,
            target: input.target ?? null,
            unit: input.unit ?? null,
            step: input.step ?? null,
            frequency: input.frequency,
            daysOfWeek: input.daysOfWeek ?? null,
            timesPerWeek: input.timesPerWeek ?? null,
          });

          const last = db
            .select({ value: max(habits.position) })
            .from(habits)
            .where(scoped(habits, ctx.userId))
            .get();
          const position = input.position ?? (last?.value ?? -1) + 1;
          const now = ctx.now();

          db.insert(habits)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              title: input.title,
              icon: input.icon ?? null,
              lifeAreaId: input.lifeAreaId ?? null,
              kind: state.kind,
              target: state.target,
              unit: state.unit,
              step: state.step,
              frequency: state.frequency,
              daysOfWeek: state.daysOfWeek === null ? null : state.daysOfWeek.join(','),
              timesPerWeek: state.timesPerWeek,
              reminderTime: input.reminderTime ?? null,
              startDay,
              pageId: input.pageId ?? null,
              position,
              revision: 1,
            })
            .run();
          return detailOf(ctx.userId, id);
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'habit', entityId: id, summary: 'Hábito alterado' },
        () => {
          const row = findHabit(db, ctx.userId, id);
          assertRevision(row, input.baseRevision);
          if (input.title !== undefined) {
            assertTitle(input.title);
          }
          if (input.icon !== undefined) {
            assertIcon(input.icon);
          }
          if (input.reminderTime !== undefined) {
            assertReminderTime(input.reminderTime);
          }
          if (input.lifeAreaId !== undefined) {
            assertLifeArea(db, ctx.userId, input.lifeAreaId);
          }
          if (input.pageId !== undefined && input.pageId !== null) {
            findLive(db, ctx.userId, input.pageId);
          }

          const today = todayOf(db, ctx.userId, ctx.now());
          const startDay = input.startDay ?? row.startDay;
          assertStartDay(startDay);
          if (startDay > today) {
            throw new ValidationError('O início do hábito não pode ser no futuro.');
          }

          const kind = input.kind ?? row.kind;
          const frequency = input.frequency ?? row.frequency;
          const daysSource =
            input.daysOfWeek !== undefined
              ? input.daysOfWeek
              : input.frequency !== undefined
                ? null
                : storedDaysOfWeek(row);
          const timesSource =
            input.timesPerWeek !== undefined
              ? input.timesPerWeek
              : input.frequency !== undefined
                ? null
                : row.timesPerWeek;
          const state = stateOf({
            kind,
            target:
              kind === 'check' ? null : input.target === undefined ? row.target : input.target,
            unit: kind === 'check' ? null : input.unit !== undefined ? input.unit : row.unit,
            step: kind === 'check' ? null : input.step !== undefined ? input.step : row.step,
            frequency,
            daysOfWeek: daysSource,
            timesPerWeek: timesSource,
          });

          db.update(habits)
            .set({
              ...(input.title === undefined ? {} : { title: input.title }),
              ...(input.icon === undefined ? {} : { icon: input.icon }),
              ...(input.lifeAreaId === undefined ? {} : { lifeAreaId: input.lifeAreaId }),
              kind: state.kind,
              target: state.target,
              unit: state.unit,
              step: state.step,
              frequency: state.frequency,
              daysOfWeek: state.daysOfWeek === null ? null : state.daysOfWeek.join(','),
              timesPerWeek: state.timesPerWeek,
              ...(input.reminderTime === undefined ? {} : { reminderTime: input.reminderTime }),
              startDay,
              ...(input.pageId === undefined ? {} : { pageId: input.pageId }),
              ...(input.position === undefined ? {} : { position: input.position }),
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(and(eq(habits.userId, ctx.userId), eq(habits.id, id)))
            .run();
          return detailOf(ctx.userId, id);
        },
      );
    },

    archive(ctx, id) {
      const row = findHabit(db, ctx.userId, id);
      if (row.archivedAt !== null) {
        return toHabit(row);
      }
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'habit', entityId: id, summary: 'Hábito arquivado' },
        () => {
          const now = ctx.now();
          db.update(habits)
            .set({ archivedAt: now, revision: row.revision + 1, ...touch(now) })
            .where(and(eq(habits.userId, ctx.userId), eq(habits.id, id)))
            .run();
          return detailOf(ctx.userId, id);
        },
      );
    },

    unarchive(ctx, id) {
      const row = findHabit(db, ctx.userId, id);
      if (row.archivedAt === null) {
        return toHabit(row);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'habit',
          entityId: id,
          summary: 'Hábito desarquivado',
        },
        () => {
          if (countLive(db, ctx.userId, true) >= LIMITS.activeHabits) {
            throw new ConflictError(TOO_MANY_ACTIVE_HABITS_MESSAGE);
          }
          const now = ctx.now();
          db.update(habits)
            .set({ archivedAt: null, revision: row.revision + 1, ...touch(now) })
            .where(and(eq(habits.userId, ctx.userId), eq(habits.id, id)))
            .run();
          return detailOf(ctx.userId, id);
        },
      );
    },

    remove(ctx, id) {
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'habit', entityId: id, summary: 'Hábito excluído' },
        () => {
          findHabit(db, ctx.userId, id);
          db.update(habits)
            .set(softDelete(ctx.now()))
            .where(and(eq(habits.userId, ctx.userId), eq(habits.id, id)))
            .run();
          reminders.clearPendingForItem(ctx, 'habit', id);
        },
      );
    },

    reorder(ctx, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: HABIT_ORDER_TYPE,
          entityId: ctx.userId,
          summary: 'Hábitos reordenados',
          snapshot: () => habitOrderUndo.snapshot(db, ctx.userId, ctx.userId),
        },
        () => {
          const live = liveHabitIdsInOrder(db, ctx.userId);
          const liveSet = new Set(live);
          const given = new Set(input);
          if (given.size !== input.length) {
            throw new ValidationError('A lista tem hábitos repetidos.');
          }
          for (const id of input) {
            if (!liveSet.has(id)) {
              throw new NotFoundError(MISSING_MESSAGE);
            }
          }
          const ordered = [...input, ...live.filter((id) => !given.has(id))];
          applyOrder(db, ctx.userId, ordered, ctx.now());
          return { items: liveHabitsInOrder(db, ctx.userId).map(toHabit) };
        },
      );
    },

    today(ctx, day) {
      const calendar = calendarOf(core, ctx.userId);
      const timeZone = calendar.timeZone;
      const today = formatDay(ctx.now(), timeZone);
      const target = day ?? today;
      parseDay(target);
      if (target > today) {
        throw new ValidationError(FUTURE_READ_DAY_MESSAGE);
      }
      const weekStartsOn = calendar.weekStartsOn;

      const rows = liveHabitsInOrder(db, ctx.userId);
      const scheduled = rows.filter((row) => isScheduled(toHabit(row), target, timeZone));
      if (scheduled.length === 0) {
        return { day: target, items: [] };
      }
      const ids = scheduled.map((row) => row.id);
      const week = weekOf(target, weekStartsOn);
      const dayValues = logValues(db, ctx.userId, ids, target, target);
      const weekValues = logValues(db, ctx.userId, ids, week.from, week.to);

      const items: HabitTodayItem[] = scheduled.map((row) => {
        const habit = toHabit(row);
        const value = valueOn(dayValues, habit.id, target);
        return {
          habitId: habit.id,
          title: habit.title,
          icon: habit.icon,
          lifeAreaId: habit.lifeAreaId,
          kind: habit.kind,
          unit: habit.unit,
          step: habit.step,
          frequency: habit.frequency,
          day: target,
          value,
          target: habit.target,
          done: isDone(habit, value),
          week: weekProgressOf(
            habit,
            target,
            (cursor) => valueOn(weekValues, habit.id, cursor),
            weekStartsOn,
            timeZone,
          ),
          position: habit.position,
          revision: habit.revision,
        };
      });
      return { day: target, items };
    },

    setLog(ctx, id, day, value) {
      const row = findHabit(db, ctx.userId, id);
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      assertLoggableDay(toHabit(row), day, today, timeZone);
      assertNumber(value, 'Valor inválido.');
      if (value < 0 || value > LIMITS.habitValue) {
        throw new ValidationError('O valor do dia vai de 0 a 1 000 000.');
      }
      if (row.kind === 'check' && value !== 0 && value !== 1) {
        throw new ValidationError(CHECK_VALUE_MESSAGE);
      }

      writeAbsolute(ctx, row, day, value);
      const habit = toHabit(row);
      if (isDone(habit, value)) {
        cancelDayReminder(ctx, row.id, day, timeZone);
      }
      return logResult(ctx, findHabit(db, ctx.userId, id), day, value);
    },

    incrementLog(ctx, id, day, delta) {
      const row = findHabit(db, ctx.userId, id);
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      assertLoggableDay(toHabit(row), day, today, timeZone);
      assertNumber(delta, 'Incremento inválido.');
      if (Math.abs(delta) > LIMITS.habitValue) {
        throw new ValidationError('O incremento passa do limite do valor do dia.');
      }

      const value = addToDay(ctx, row, day, delta);
      const habit = toHabit(row);
      if (isDone(habit, value)) {
        cancelDayReminder(ctx, row.id, day, timeZone);
      }
      return logResult(ctx, findHabit(db, ctx.userId, id), day, value);
    },

    clearLog(ctx, id, day) {
      const row = findHabit(db, ctx.userId, id);
      const timeZone = userTimeZone(db, ctx.userId);
      const today = formatDay(ctx.now(), timeZone);
      assertLoggableDay(toHabit(row), day, today, timeZone);
      writeAbsolute(ctx, row, day, 0);
      return logResult(ctx, findHabit(db, ctx.userId, id), day, 0);
    },

    stats(ctx, id, query) {
      const row = findHabit(db, ctx.userId, id);
      const habit = toHabit(row);
      const calendar = calendarOf(core, ctx.userId);
      const timeZone = calendar.timeZone;
      const weekStartsOn = calendar.weekStartsOn;
      const today = formatDay(ctx.now(), timeZone);

      const span = daysBetween(query.from, query.to);
      if (span < 0) {
        throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
      }
      if (span > LIMITS.habitStatsWindowDays) {
        throw new ValidationError(
          `A janela de estatística passa de ${String(LIMITS.habitStatsWindowDays)} dias.`,
        );
      }

      const windowTo = query.to < today ? query.to : today;
      const heatFrom = addDays(windowTo, -(HABIT_HEATMAP_DAYS - 1));
      const rateTo = windowTo;
      const rateWeekStart = weekOf(rateTo, weekStartsOn).from;
      const rateMonthStart = `${rateTo.slice(0, 7)}-01`;
      const rateYearStart = `${rateTo.slice(0, 4)}-01-01`;
      const previousTo = addDays(query.from, -1);
      const previousFrom = addDays(previousTo, -span);
      const comparable = previousFrom >= habit.startDay;
      let first = query.from;
      for (const candidate of comparable ? [heatFrom, previousFrom] : [heatFrom]) {
        if (candidate < first) {
          first = candidate;
        }
      }
      const queryFrom = first > habit.startDay ? first : habit.startDay;

      const logs: HabitLogLike[] = db
        .select({ day: habitLogs.day, value: habitLogs.value })
        .from(habitLogs)
        .where(
          and(
            scoped(habitLogs, ctx.userId),
            eq(habitLogs.habitId, habit.id),
            gte(habitLogs.day, queryFrom),
            lte(habitLogs.day, windowTo),
          ),
        )
        .orderBy(asc(habitLogs.day))
        .all();
      const values: HabitDayValues = dayValues(logs);

      const coversHistory = queryFrom <= habit.startDay && windowTo >= today;
      const doneFrom = habit.kind === 'check' ? 1 : habit.target;
      let streakValues: HabitDayValues;
      if (coversHistory) {
        streakValues = values;
      } else if (doneFrom === null) {
        streakValues = dayValues([]);
      } else {
        streakValues = dayValues(
          db
            .select({ day: habitLogs.day, value: habitLogs.value })
            .from(habitLogs)
            .where(
              and(
                scoped(habitLogs, ctx.userId),
                eq(habitLogs.habitId, habit.id),
                gte(habitLogs.day, habit.startDay),
                lte(habitLogs.day, today),
                gte(habitLogs.value, doneFrom),
              ),
            )
            .orderBy(asc(habitLogs.day))
            .all(),
        );
      }

      const period = completionRate(
        habit,
        values,
        query.from,
        query.to,
        today,
        weekStartsOn,
        timeZone,
      );
      const points: HabitSeriesPoint[] = series(
        values,
        query.from,
        query.to,
        query.bucket,
        weekStartsOn,
      ).map((bucket) => {
        const rate = completionRate(
          habit,
          values,
          bucket.from,
          bucket.to,
          today,
          weekStartsOn,
          timeZone,
        );
        return {
          key: bucket.key,
          from: bucket.from,
          to: bucket.to,
          value: bucket.value,
          scheduled: rate.scheduled,
          done: rate.done,
          rate: rate.rate,
        };
      });

      const previous = comparable
        ? completionRate(habit, values, previousFrom, previousTo, today, weekStartsOn, timeZone)
        : null;

      const rates = {
        week: completionRate(habit, values, rateWeekStart, rateTo, today, weekStartsOn, timeZone),
        month: completionRate(habit, values, rateMonthStart, rateTo, today, weekStartsOn, timeZone),
        year: completionRate(habit, values, rateYearStart, rateTo, today, weekStartsOn, timeZone),
      };

      return {
        habitId: habit.id,
        from: query.from,
        to: query.to,
        bucket: query.bucket,
        heatmap: heatmap(habit, values, heatFrom, windowTo),
        streak: streaks(habit, streakValues, today, weekStartsOn, timeZone),
        period,
        rates,
        series: points,
        comparison: previous === null ? null : compare(period, previous),
      };
    },
  };
}

function clampValue(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  const capped = Math.min(value, LIMITS.habitValue);
  return Math.round(capped * 1_000) / 1_000;
}
