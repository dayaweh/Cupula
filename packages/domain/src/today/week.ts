import { addDays, daysBetween, parseDay, weekdayOfDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

const MONDAY = 1;
const SUNDAY = 0;

export interface WeekRange {
  readonly start: string;
  readonly end: string;
}

export function isMonday(day: string): boolean {
  return weekdayOfDay(day) === MONDAY;
}

export function weekStartOf(day: string): string {
  const weekday = weekdayOfDay(day);
  return addDays(day, -((weekday + 6) % 7));
}

export function weekRange(weekStart: string): WeekRange {
  parseDay(weekStart);
  if (!isMonday(weekStart)) {
    throw new ValidationError('A semana começa numa segunda-feira.');
  }
  return { start: weekStart, end: addDays(weekStart, 6) };
}

export function pendingWeek(today: string): string {
  const current = weekStartOf(today);
  return weekdayOfDay(today) === SUNDAY ? current : addDays(current, -7);
}

export function weekNumber(day: string): number {
  const weekday = weekdayOfDay(day);
  const thursday = addDays(day, weekday === SUNDAY ? -3 : 4 - weekday);
  const { year } = parseDay(thursday);
  return Math.floor(daysBetween(`${String(year).padStart(4, '0')}-01-01`, thursday) / 7) + 1;
}
