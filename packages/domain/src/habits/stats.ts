import type {
  Habit,
  HabitComparison,
  HabitHeatDay,
  HabitPeriod,
  HabitStatsBucket,
  HabitStreak,
  HabitStreakUnit,
} from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { addDays, daysBetween, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { archivedDay, isScheduledOn, weekOf } from './schedule.ts';

export interface HabitLogLike {
  readonly day: string;
  readonly value: number;
}

export type HabitDayValues = ReadonlyMap<string, number>;

export type HabitValueSource = readonly HabitLogLike[] | HabitDayValues;

export interface HabitSeriesBucket {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly value: number;
}

const DAY_MS = 24 * 60 * 60 * 1_000;

function assertWindow(from: string, to: string): void {
  const span = daysBetween(from, to);
  if (span < 0) {
    throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
  }
  if (span > LIMITS.habitStatsWindowDays) {
    throw new ValidationError(
      `A janela de estatística passa de ${String(LIMITS.habitStatsWindowDays)} dias.`,
    );
  }
}

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

function roundValue(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

function valuesByDay(logs: readonly HabitLogLike[]): HabitDayValues {
  const values = new Map<string, number>();
  for (const log of logs) {
    values.set(log.day, log.value);
  }
  return values;
}

export function dayValues(logs: readonly HabitLogLike[]): HabitDayValues {
  return valuesByDay(logs);
}

function isDayValues(source: HabitValueSource): source is HabitDayValues {
  return !Array.isArray(source);
}

function asDayValues(source: HabitValueSource): HabitDayValues {
  return isDayValues(source) ? source : valuesByDay(source);
}

function valueOf(values: ReadonlyMap<string, number>, day: string): number {
  return values.get(day) ?? 0;
}

function sumRange(values: ReadonlyMap<string, number>, from: string, to: string): number {
  let total = 0;
  for (let day = from; day <= to; day = addDays(day, 1)) {
    total += valueOf(values, day);
  }
  return roundValue(total);
}

export function isDone(habit: Habit, value: number): boolean {
  if (!Number.isFinite(value) || value <= 0) {
    return false;
  }
  if (habit.kind === 'check') {
    return value >= 1;
  }
  return habit.target !== null && value >= habit.target;
}

function heatLevel(habit: Habit, value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  if (isDone(habit, value)) {
    return 4;
  }
  if (habit.kind === 'check') {
    return 0;
  }
  if (habit.target === null || habit.target <= 0) {
    return 0;
  }
  const level = Math.ceil((value / habit.target) * 3);
  return Math.min(3, Math.max(1, level));
}

export function heatmap(
  habit: Habit,
  logs: HabitValueSource,
  from: string,
  to: string,
): HabitHeatDay[] {
  assertWindow(from, to);
  const values = asDayValues(logs);
  const days: HabitHeatDay[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) {
    const value = valueOf(values, day);
    days.push({ day, value, level: heatLevel(habit, value) });
  }
  return days;
}

interface EffectiveWindow {
  readonly from: string;
  readonly to: string;
}

function effectiveWindow(
  habit: Habit,
  from: string,
  to: string,
  today: string,
  archived: string | null,
): EffectiveWindow | null {
  const start = from > habit.startDay ? from : habit.startDay;
  let end = to < today ? to : today;
  if (archived !== null && archived < end) {
    end = archived;
  }
  return start > end ? null : { from: start, to: end };
}

interface RateTally {
  readonly value: number;
  readonly scheduled: number;
  readonly done: number;
  readonly rate: number;
}

export function completionRate(
  habit: Habit,
  logs: HabitValueSource,
  from: string,
  to: string,
  today: string,
  weekStartsOn: number,
  timeZone: string,
): HabitPeriod {
  assertWindow(from, to);
  weekOf(from, weekStartsOn);
  const archived = archivedDay(habit, timeZone);
  const values = asDayValues(logs);
  const window = effectiveWindow(habit, from, to, today, archived);
  if (window === null) {
    return { from, to, value: 0, scheduled: 0, done: 0, rate: 0 };
  }

  let tally: RateTally;
  if (habit.frequency === 'weekly') {
    tally = weeklyTally(habit, values, window, weekStartsOn, archived);
  } else {
    let scheduled = 0;
    let done = 0;
    for (let day = window.from; day <= window.to; day = addDays(day, 1)) {
      if (!isScheduledOn(habit, day, archived)) {
        continue;
      }
      scheduled += 1;
      if (isDone(habit, valueOf(values, day))) {
        done += 1;
      }
    }
    tally = {
      value: sumRange(values, window.from, window.to),
      scheduled,
      done,
      rate: scheduled === 0 ? 0 : done / scheduled,
    };
  }

  return {
    from,
    to,
    value: tally.value,
    scheduled: tally.scheduled,
    done: tally.done,
    rate: tally.rate,
  };
}

function weeklyTally(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  window: EffectiveWindow,
  weekStartsOn: number,
  archived: string | null,
): RateTally {
  const target = habit.timesPerWeek ?? 7;
  let weight = 0;
  let achieved = 0;
  let value = 0;
  let cursor = weekOf(window.from, weekStartsOn).from;
  while (cursor <= window.to) {
    const week = weekOf(cursor, weekStartsOn);
    const weekFrom = week.from > window.from ? week.from : window.from;
    const weekTo = week.to < window.to ? week.to : window.to;
    const covered = daysBetween(weekFrom, weekTo) + 1;
    const proportionalTarget = (target * covered) / 7;
    let doneDays = 0;
    for (let day = weekFrom; day <= weekTo; day = addDays(day, 1)) {
      value += valueOf(values, day);
      if (isScheduledOn(habit, day, archived) && isDone(habit, valueOf(values, day))) {
        doneDays += 1;
      }
    }
    weight += proportionalTarget;
    achieved += Math.min(doneDays, proportionalTarget);
    cursor = addDays(week.from, 7);
  }
  return {
    value: roundValue(value),
    scheduled: Math.round(weight),
    done: Math.round(achieved),
    rate: weight === 0 ? 0 : Math.min(1, achieved / weight),
  };
}

function dailyStreak(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  today: string,
  archived: string | null,
): number {
  let current = 0;
  for (let day = today; day >= habit.startDay; day = addDays(day, -1)) {
    if (!isScheduledOn(habit, day, archived)) {
      continue;
    }
    if (isDone(habit, valueOf(values, day))) {
      current += 1;
      continue;
    }
    if (day === today) {
      continue;
    }
    break;
  }
  return current;
}

function dailyBest(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  today: string,
  archived: string | null,
): number {
  let run = 0;
  let best = 0;
  for (let day = habit.startDay; day <= today; day = addDays(day, 1)) {
    if (!isScheduledOn(habit, day, archived)) {
      continue;
    }
    if (isDone(habit, valueOf(values, day))) {
      run += 1;
      if (run > best) {
        best = run;
      }
    } else {
      run = 0;
    }
  }
  return best;
}

function doneDaysInWeek(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  weekStart: string,
  today: string,
  archived: string | null,
): number {
  const weekEnd = addDays(weekStart, 6);
  const upTo = weekEnd < today ? weekEnd : today;
  let done = 0;
  for (let day = weekStart; day <= upTo; day = addDays(day, 1)) {
    if (isScheduledOn(habit, day, archived) && isDone(habit, valueOf(values, day))) {
      done += 1;
    }
  }
  return done;
}

function weeklyStreak(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  today: string,
  weekStartsOn: number,
  archived: string | null,
): number {
  const target = habit.timesPerWeek ?? 7;
  const startWeek = weekOf(habit.startDay, weekStartsOn).from;
  const currentWeek = weekOf(today, weekStartsOn).from;
  let current = 0;
  for (let week = currentWeek; week >= startWeek; week = addDays(week, -7)) {
    if (doneDaysInWeek(habit, values, week, today, archived) >= target) {
      current += 1;
      continue;
    }
    if (week === currentWeek) {
      continue;
    }
    break;
  }
  return current;
}

function weeklyBest(
  habit: Habit,
  values: ReadonlyMap<string, number>,
  today: string,
  weekStartsOn: number,
  archived: string | null,
): number {
  const target = habit.timesPerWeek ?? 7;
  const startWeek = weekOf(habit.startDay, weekStartsOn).from;
  const currentWeek = weekOf(today, weekStartsOn).from;
  let run = 0;
  let best = 0;
  for (let week = startWeek; week <= currentWeek; week = addDays(week, 7)) {
    if (doneDaysInWeek(habit, values, week, today, archived) >= target) {
      run += 1;
      if (run > best) {
        best = run;
      }
    } else {
      run = 0;
    }
  }
  return best;
}

export function streaks(
  habit: Habit,
  logs: HabitValueSource,
  today: string,
  weekStartsOn: number,
  timeZone: string,
): HabitStreak {
  const unit: HabitStreakUnit = habit.frequency === 'weekly' ? 'week' : 'day';
  weekOf(today, weekStartsOn);
  const archived = archivedDay(habit, timeZone);
  const values = asDayValues(logs);
  if (habit.frequency === 'weekly') {
    return {
      unit,
      current: weeklyStreak(habit, values, today, weekStartsOn, archived),
      best: weeklyBest(habit, values, today, weekStartsOn, archived),
    };
  }
  if (today < habit.startDay) {
    return { unit, current: 0, best: 0 };
  }
  return {
    unit,
    current: dailyStreak(habit, values, today, archived),
    best: dailyBest(habit, values, today, archived),
  };
}

function monthKey(year: number, month: number): string {
  return `${pad(year, 4)}-${pad(month)}`;
}

function monthStart(year: number, month: number): string {
  return `${monthKey(year, month)}-01`;
}

function nextMonth(year: number, month: number): { readonly year: number; readonly month: number } {
  return month === 12 ? { year: year + 1, month: 1 } : { year, month: month + 1 };
}

function isoWeekKey(weekStart: string): string {
  const anchor = addDays(weekStart, 3);
  const parsed = parseDay(anchor);
  const thursday = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.date));
  const weekday = (thursday.getUTCDay() + 6) % 7;
  thursday.setUTCDate(thursday.getUTCDate() - weekday + 3);
  const isoYear = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  const firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);
  const week = 1 + Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * DAY_MS));
  return `${pad(isoYear, 4)}-W${pad(week)}`;
}

export function series(
  logs: HabitValueSource,
  from: string,
  to: string,
  bucket: HabitStatsBucket,
  weekStartsOn = 0,
): HabitSeriesBucket[] {
  assertWindow(from, to);
  const values = asDayValues(logs);
  const buckets: HabitSeriesBucket[] = [];

  if (bucket === 'day') {
    for (let day = from; day <= to; day = addDays(day, 1)) {
      buckets.push({ key: day, from: day, to: day, value: valueOf(values, day) });
    }
    return buckets;
  }

  if (bucket === 'week') {
    let cursor = weekOf(from, weekStartsOn).from;
    while (cursor <= to) {
      const week = weekOf(cursor, weekStartsOn);
      const bucketFrom = week.from < from ? from : week.from;
      const bucketTo = week.to > to ? to : week.to;
      buckets.push({
        key: isoWeekKey(week.from),
        from: bucketFrom,
        to: bucketTo,
        value: sumRange(values, bucketFrom, bucketTo),
      });
      cursor = addDays(week.from, 7);
    }
    return buckets;
  }

  const first = parseDay(from);
  let year = first.year;
  let month = first.month;
  let start = monthStart(year, month);
  while (start <= to) {
    const following = nextMonth(year, month);
    const monthEnd = addDays(monthStart(following.year, following.month), -1);
    const bucketFrom = start < from ? from : start;
    const bucketTo = monthEnd > to ? to : monthEnd;
    buckets.push({
      key: monthKey(year, month),
      from: bucketFrom,
      to: bucketTo,
      value: sumRange(values, bucketFrom, bucketTo),
    });
    year = following.year;
    month = following.month;
    start = monthStart(year, month);
  }
  return buckets;
}

export function compare(current: HabitPeriod, previous: HabitPeriod): HabitComparison {
  return {
    current,
    previous,
    rateDelta: current.rate - previous.rate,
    valueDelta: roundValue(current.value - previous.value),
  };
}
