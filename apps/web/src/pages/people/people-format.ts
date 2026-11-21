import type { AreaId } from '@cupula/ui';
import type { CalendarPalette, PersonSummary } from '@cupula/contracts';
import { zonedParts, type Translate } from '@cupula/i18n';
import { API_PREFIX } from '../../api/client.ts';

export const AREA_BY_PALETTE = {
  blue: 'calendar',
  amber: 'notes',
  orange: 'goals',
  green: 'finance',
  violet: 'projects',
  red: 'people',
  teal: 'travel',
  magenta: 'dreams',
} as const satisfies Record<CalendarPalette, AreaId>;

export function personPhotoSrc(photoFileId: string | null): string | undefined {
  if (photoFileId === null) return undefined;
  return `${API_PREFIX}/files/${encodeURIComponent(photoFileId)}`;
}

export function dayKeyOf(instant: number): string {
  const { year, month, day } = zonedParts(instant);
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function todayDayKey(now: number = Date.now()): string {
  return dayKeyOf(now);
}

function dayNoon(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, 12);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((dayNoon(to) - dayNoon(from)) / 86_400_000);
}

export function shiftDay(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + days, 12))
    .toISOString()
    .slice(0, 10);
}

export function formatMonthDay(day: string): string {
  const [month, date] = day.split('-');
  return `${date ?? '--'}/${month ?? '--'}`;
}

export function monthName(month: number): string {
  const name = new Intl.DateTimeFormat('pt-BR', { month: 'long' }).format(
    new Date(Date.UTC(2026, month - 1, 1, 12)),
  );
  return `${name.charAt(0).toLocaleUpperCase('pt-BR')}${name.slice(1)}`;
}

export function monthDay(month: number, day: number): string {
  return `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function occurrenceInYear(year: number, month: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(
    Math.min(day, lastDay),
  ).padStart(2, '0')}`;
}

export function daysUntilMonthDay(day: string, today: string): number {
  const [month, date] = day.split('-').map(Number);
  const year = Number(today.slice(0, 4));
  let occurrence = occurrenceInYear(year, month ?? 1, date ?? 1);
  if (occurrence < today) occurrence = occurrenceInYear(year + 1, month ?? 1, date ?? 1);
  return daysBetween(today, occurrence);
}

export function lastContactLabel(
  day: string | null,
  t: Translate,
  today: string = todayDayKey(),
): string {
  if (day === null) return t('people.toContact.lastContactNever');
  const days = Math.max(0, daysBetween(day, today));
  if (days === 0) return t('people.toContact.lastContactToday');
  return t('people.toContact.lastContact', { count: days });
}

export function cadenceLabel(
  person: Pick<PersonSummary, 'nextDueDay'>,
  t: Translate,
  today: string = todayDayKey(),
): string | null {
  if (person.nextDueDay === null) return null;
  const days = daysBetween(today, person.nextDueDay);
  if (days < 0) return t('people.cadence.overdue', { count: Math.abs(days) });
  if (days === 0) return t('people.cadence.dueToday');
  return t('people.cadence.dueIn', { count: days });
}

export function overdueLabel(
  nextDueDay: string,
  t: Translate,
  today: string = todayDayKey(),
): string {
  const days = daysBetween(nextDueDay, today);
  if (days <= 0) return t('people.cadence.dueToday');
  return t('people.cadence.overdue', { count: days });
}
