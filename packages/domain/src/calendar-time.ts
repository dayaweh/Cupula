import { ValidationError } from './errors.ts';

const DAY_MS = 24 * 60 * 60 * 1_000;
const HOUR_MS = 60 * 60 * 1_000;
const TRANSITION_WINDOW_MS = 36 * HOUR_MS;

export const DEFAULT_TIME_ZONE = 'America/Sao_Paulo';

const TIME_ZONE_PATTERN = /^[A-Za-z][A-Za-z0-9_+\-/]{1,63}$/;

const WEEKDAY_NAMES = [
  'domingo',
  'segunda',
  'terça',
  'quarta',
  'quinta',
  'sexta',
  'sábado',
] as const;

export interface ZonedParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
  readonly second: number;
  readonly weekday: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  const cached = formatters.get(timeZone);
  if (cached !== undefined) {
    return cached;
  }
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  formatters.set(timeZone, formatter);
  return formatter;
}

function readPart(
  parts: readonly Intl.DateTimeFormatPart[],
  type: Intl.DateTimeFormatPartTypes,
): string {
  return parts.find((part) => part.type === type)?.value ?? '0';
}

/**
 * Confere o formato e se o `Intl.DateTimeFormat` do processo **resolve** o nome (6.2).
 *
 * A lista de `Intl.supportedValuesOf('timeZone')` é só a dos canônicos do ICU do Node:
 * nomes IANA válidos e atuais que Firefox, Safari e o Google mandam (`Asia/Kolkata`,
 * `Europe/Kyiv`, `America/Argentina/Buenos_Aires`, `Etc/UTC`) ficavam de fora, e outros
 * (`Asia/Calcutta`, `Europe/Kiev`) passavam. A resolução do próprio `Intl` é a mesma que
 * formata as datas, então aceitar o que ela resolve não amplia nada além do que o processo
 * já sabe usar; o formato (regex) continua sendo a primeira barreira, e lixo, caminho e
 * deslocamento numérico continuam recusados (`SECURITY.md`, "Fuso vindo do cliente").
 */
export function isSupportedTimeZone(name: string): boolean {
  if (!TIME_ZONE_PATTERN.test(name) || name.includes('..') || name.includes('%')) {
    return false;
  }
  try {
    formatterFor(name);
    return true;
  } catch {
    return false;
  }
}

export function assertSupportedTimeZone(name: string): string {
  if (!isSupportedTimeZone(name)) {
    throw new ValidationError('Fuso inválido.');
  }
  return name;
}

export function resolveTimeZone(name: string, fallback: string = DEFAULT_TIME_ZONE): string {
  if (isSupportedTimeZone(name)) {
    return name;
  }
  return isSupportedTimeZone(fallback) ? fallback : 'UTC';
}

function padded(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

function millisecondsOf(instant: number): number {
  return ((instant % 1_000) + 1_000) % 1_000;
}

export function toZonedParts(instant: number, timeZone: string): ZonedParts {
  if (!Number.isFinite(instant)) {
    throw new ValidationError('Instante inválido.');
  }
  const zone = resolveTimeZone(timeZone);
  const parts = formatterFor(zone).formatToParts(new Date(instant));
  const year = Number(readPart(parts, 'year'));
  const month = Number(readPart(parts, 'month'));
  const day = Number(readPart(parts, 'day'));
  const hour = Number(readPart(parts, 'hour'));
  const minute = Number(readPart(parts, 'minute'));
  const second = Number(readPart(parts, 'second'));
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
  return { year, month, day, hour, minute, second, weekday };
}

export function wallClockAt(instant: number, timeZone: string): number {
  const parts = toZonedParts(instant, timeZone);
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) +
    millisecondsOf(instant)
  );
}

export function zoneOffsetMs(instant: number, timeZone: string): number {
  return wallClockAt(instant, timeZone) - instant;
}

function findTransition(wallSeconds: number, timeZone: string): number | null {
  let low = wallSeconds - TRANSITION_WINDOW_MS;
  let high = wallSeconds + TRANSITION_WINDOW_MS;
  const before = zoneOffsetMs(low, timeZone);
  if (zoneOffsetMs(high, timeZone) === before) {
    return null;
  }
  while (high - low > 1_000) {
    const middle = low + Math.floor((high - low) / 2_000) * 1_000;
    if (zoneOffsetMs(middle, timeZone) === before) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return high;
}

export function instantAtWallClock(wallClock: number, timeZone: string): number {
  if (!Number.isFinite(wallClock)) {
    throw new ValidationError('Data e hora inválidas.');
  }
  const zone = resolveTimeZone(timeZone);
  const whole = Math.trunc(wallClock);
  const fraction = wallClock - whole;
  const seconds = Math.floor(whole / 1_000) * 1_000;

  const offsets = new Set<number>();
  for (const probe of [seconds - TRANSITION_WINDOW_MS, seconds, seconds + TRANSITION_WINDOW_MS]) {
    offsets.add(zoneOffsetMs(probe, zone));
  }
  const candidates: number[] = [];
  for (const offset of offsets) {
    const candidate = seconds - offset;
    if (wallClockAt(candidate, zone) === seconds) {
      candidates.push(candidate);
    }
  }
  if (candidates.length > 0) {
    return Math.min(...candidates) + fraction;
  }

  const transition = findTransition(seconds, zone);
  if (transition !== null) {
    return transition + fraction;
  }
  const after = zoneOffsetMs(seconds + TRANSITION_WINDOW_MS, zone);
  return seconds - after + fraction;
}

export function formatDay(instant: number, timeZone: string): string {
  const parts = toZonedParts(instant, timeZone);
  return `${padded(parts.year, 4)}-${padded(parts.month)}-${padded(parts.day)}`;
}

export function wallClockDay(wallClock: number): string {
  const date = new Date(wallClock);
  return `${padded(date.getUTCFullYear(), 4)}-${padded(date.getUTCMonth() + 1)}-${padded(
    date.getUTCDate(),
  )}`;
}

export function parseDay(day: string): {
  readonly year: number;
  readonly month: number;
  readonly date: number;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) {
    throw new ValidationError('Data inválida.');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  if (month < 1 || month > 12 || date < 1 || date > 31) {
    throw new ValidationError('Data inválida.');
  }
  const check = new Date(Date.UTC(year, month - 1, date));
  if (check.getUTCFullYear() !== year || check.getUTCDate() !== date) {
    throw new ValidationError('Data inválida.');
  }
  return { year, month, date };
}

export function addDays(day: string, days: number): string {
  const parsed = parseDay(day);
  if (!Number.isInteger(days)) {
    throw new ValidationError('Quantidade de dias inválida.');
  }
  const shifted = new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.date + days));
  return `${padded(shifted.getUTCFullYear(), 4)}-${padded(shifted.getUTCMonth() + 1)}-${padded(
    shifted.getUTCDate(),
  )}`;
}

export function daysBetween(startDay: string, endDay: string): number {
  const start = parseDay(startDay);
  const end = parseDay(endDay);
  const diff =
    Date.UTC(end.year, end.month - 1, end.date) - Date.UTC(start.year, start.month - 1, start.date);
  return Math.round(diff / DAY_MS);
}

export function weekdayOfDay(day: string): number {
  const parsed = parseDay(day);
  return new Date(Date.UTC(parsed.year, parsed.month - 1, parsed.date)).getUTCDay();
}

export function dayStartMs(day: string, timeZone: string): number {
  const parsed = parseDay(day);
  return instantAtWallClock(Date.UTC(parsed.year, parsed.month - 1, parsed.date), timeZone);
}

export function dayTimeToWallClock(day: string, time: string): number {
  const parsed = parseDay(day);
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time);
  if (match === null) {
    throw new ValidationError('Horário inválido.');
  }
  return Date.UTC(parsed.year, parsed.month - 1, parsed.date, Number(match[1]), Number(match[2]));
}

export function zonedDateTimeToInstant(day: string, time: string, timeZone: string): number {
  return instantAtWallClock(dayTimeToWallClock(day, time), timeZone);
}

export function allDayRange(
  startDate: string,
  endDate: string,
  timeZone: string,
): { readonly startAt: number; readonly endAt: number } {
  if (daysBetween(startDate, endDate) < 0) {
    throw new ValidationError('Datas do evento inválidas.');
  }
  return {
    startAt: dayStartMs(startDate, timeZone),
    endAt: dayStartMs(addDays(endDate, 1), timeZone),
  };
}

export function weekdayName(weekday: number): string {
  return WEEKDAY_NAMES[((weekday % 7) + 7) % 7] ?? WEEKDAY_NAMES[0];
}
