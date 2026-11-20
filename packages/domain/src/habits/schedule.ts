import type { Habit } from '@cupula/contracts';
import { addDays, daysBetween, formatDay, weekdayOfDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

export interface DayRange {
  readonly from: string;
  readonly to: string;
}

function assertWeekStartsOn(weekStartsOn: number): void {
  if (!Number.isInteger(weekStartsOn) || weekStartsOn < 0 || weekStartsOn > 6) {
    throw new ValidationError('A semana precisa começar em um dia entre domingo e sábado.');
  }
}

export function archivedDay(habit: Habit, timeZone: string): string | null {
  if (habit.archivedAt === null) {
    return null;
  }
  return formatDay(habit.archivedAt, timeZone);
}

export function weekOf(day: string, weekStartsOn: number): DayRange {
  assertWeekStartsOn(weekStartsOn);
  const offset = (weekdayOfDay(day) - weekStartsOn + 7) % 7;
  const from = addDays(day, -offset);
  return { from, to: addDays(from, 6) };
}

export function isScheduledOn(habit: Habit, day: string, archived: string | null): boolean {
  const weekday = weekdayOfDay(day);
  if (day < habit.startDay) {
    return false;
  }
  if (archived !== null && day > archived) {
    return false;
  }
  switch (habit.frequency) {
    case 'daily':
    case 'weekly':
      return true;
    case 'weekdays':
      return (habit.daysOfWeek ?? []).includes(weekday);
    default:
      return false;
  }
}

export function isScheduled(habit: Habit, day: string, timeZone: string): boolean {
  return isScheduledOn(habit, day, archivedDay(habit, timeZone));
}

export function scheduledDays(habit: Habit, from: string, to: string, timeZone: string): string[] {
  if (daysBetween(from, to) < 0) {
    throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
  }

  const archived = archivedDay(habit, timeZone);
  const windowFrom = from > habit.startDay ? from : habit.startDay;
  const windowTo = archived !== null && archived < to ? archived : to;
  const days: string[] = [];
  for (let day = windowFrom; day <= windowTo; day = addDays(day, 1)) {
    if (isScheduledOn(habit, day, archived)) {
      days.push(day);
    }
  }
  return days;
}
