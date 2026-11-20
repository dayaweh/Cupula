import { FORMAT_LOCALE } from '@cupula/i18n';

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function parseDay(day: string): DayParts | null {
  const match = DAY_KEY.exec(day);
  if (match === null) return null;
  const [, year, month, date] = match;
  if (year === undefined || month === undefined || date === undefined) return null;
  const parts = { year: Number(year), month: Number(month), day: Number(date) };
  const instant = Date.UTC(parts.year, parts.month - 1, parts.day);
  if (new Date(instant).toISOString().slice(0, 10) !== day) return null;
  return parts;
}

export function isDayKey(day: string | null | undefined): day is string {
  return typeof day === 'string' && parseDay(day) !== null;
}

const dayKeyFormatters = new Map<string, Intl.DateTimeFormat>();

export function dayKeyOf(instant: number, timeZone: string): string {
  let formatter = dayKeyFormatters.get(timeZone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } catch {
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    }
    dayKeyFormatters.set(timeZone, formatter);
  }
  return formatter.format(new Date(instant));
}

export function todayInZone(timeZone: string): string {
  return dayKeyOf(Date.now(), timeZone);
}

export function addDays(day: string, days: number): string {
  const parts = parseDay(day);
  if (parts === null) return day;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days))
    .toISOString()
    .slice(0, 10);
}

export function weekdayOf(day: string): number {
  const parts = parseDay(day);
  if (parts === null) return 0;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

export function startOfWeek(day: string, weekStartsOn: number): string {
  const start = Number.isFinite(weekStartsOn) ? ((Math.round(weekStartsOn) % 7) + 7) % 7 : 0;
  return addDays(day, -((weekdayOf(day) - start + 7) % 7));
}

export function startOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

export function startOfYear(day: string): string {
  return `${day.slice(0, 4)}-01-01`;
}

export function monthOf(day: string): number {
  const parts = parseDay(day);
  return parts === null ? 0 : parts.month - 1;
}

export function formatDayShort(day: string): string {
  if (parseDay(day) === null) return day;
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

export function formatDayLong(day: string, timeZone: string): string {
  const parts = parseDay(day);
  const instant =
    parts === null ? Number.NaN : Date.UTC(parts.year, parts.month - 1, parts.day, 12);
  if (!Number.isFinite(instant)) return day;
  try {
    return new Intl.DateTimeFormat(FORMAT_LOCALE, { timeZone, dateStyle: 'full' }).format(
      new Date(instant),
    );
  } catch {
    return new Intl.DateTimeFormat(FORMAT_LOCALE, { timeZone: 'UTC', dateStyle: 'full' }).format(
      new Date(instant),
    );
  }
}
