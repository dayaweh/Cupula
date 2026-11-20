import { TIME_ZONE, formatDate, type MessageKey, type Translate } from '@cupula/i18n';
import { useState } from 'react';
import { useSettings } from '../../api/hooks.ts';

const pad2 = (value: number): string => String(value).padStart(2, '0');

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

const MONTHS_IN_YEAR = 12;

const MONTH_KEYS = [
  'finance.overview.months.jan',
  'finance.overview.months.feb',
  'finance.overview.months.mar',
  'finance.overview.months.apr',
  'finance.overview.months.may',
  'finance.overview.months.jun',
  'finance.overview.months.jul',
  'finance.overview.months.aug',
  'finance.overview.months.sep',
  'finance.overview.months.oct',
  'finance.overview.months.nov',
  'finance.overview.months.dec',
] as const satisfies readonly MessageKey[];

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = zoneFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  zoneFormatters.set(timeZone, formatter);
  return formatter;
}

function partsInZone(
  instant: number,
  timeZone: string,
): { year: string; month: string; day: string } {
  const parts = { year: '1970', month: '01', day: '01' };
  for (const part of zoneFormatter(timeZone).formatToParts(new Date(instant))) {
    if (part.type === 'year' || part.type === 'month' || part.type === 'day') {
      parts[part.type] = part.value;
    }
  }
  return parts;
}

export function dayInZone(instant: number, timeZone: string): string {
  const { year, month, day } = partsInZone(instant, timeZone);
  return `${year}-${month}-${day}`;
}

export function monthInZone(instant: number, timeZone: string): string {
  const { year, month } = partsInZone(instant, timeZone);
  return `${year}-${month}`;
}

export function todayDay(timeZone: string, now: number = Date.now()): string {
  return dayInZone(now, timeZone);
}

export function isFinanceDay(value: string): boolean {
  const match = DAY_PATTERN.exec(value);
  if (match === null) return false;
  const [, year, month, day] = match;
  if (year === undefined || month === undefined || day === undefined) return false;
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function dayInstant(day: string): number {
  return Date.parse(`${day}T12:00:00Z`);
}

export function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function firstDayOfMonth(month: string): string {
  return `${month}-01`;
}

export function lastDayOfMonth(month: string): string {
  const match = MONTH_PATTERN.exec(month);
  if (match === null) return `${month}-01`;
  const [, year, index] = match;
  if (year === undefined || index === undefined) return `${month}-01`;
  const last = new Date(Date.UTC(Number(year), Number(index), 0)).getUTCDate();
  return `${month}-${pad2(last)}`;
}

export function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * MONTHS_IN_YEAR + Number(month.slice(5, 7)) - 1;
}

function monthFromIndex(index: number): string {
  const year = Math.floor(index / MONTHS_IN_YEAR);
  const number = (index % MONTHS_IN_YEAR) + 1;
  return `${String(year).padStart(4, '0')}-${pad2(number)}`;
}

export function shiftMonth(month: string, delta: number): string {
  if (MONTH_PATTERN.exec(month) === null) return month;
  return monthFromIndex(monthIndex(month) + delta);
}

export function monthSpan(from: string, count: number): string[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) => shiftMonth(from, index));
}

export function shiftDay(day: string, delta: number): string {
  const base = Date.parse(`${day}T00:00:00.000Z`);
  if (Number.isNaN(base)) return day;
  return new Date(base + delta * 86_400_000).toISOString().slice(0, 10);
}

const MONTH_SHORT = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });

export function monthShortLabel(month: string): string {
  const match = MONTH_PATTERN.exec(month);
  if (match === null) return month;
  const [, year, index] = match;
  if (year === undefined || index === undefined) return month;
  const date = new Date(Date.UTC(Number(year), Number(index) - 1, 1, 12));
  const name = MONTH_SHORT.format(date).replace('.', '');
  return `${name}/${year}`;
}

export function monthName(month: string, t: Translate): string {
  const index = Number(month.slice(5, 7)) - 1;
  return t(MONTH_KEYS[index] ?? MONTH_KEYS[0]);
}

export function monthLabel(month: string, t: Translate): string {
  return t('finance.overview.monthOf', { month: monthName(month, t), year: month.slice(0, 4) });
}

export function monthTick(month: string): string {
  return `${month.slice(5, 7)}/${month.slice(2, 4)}`;
}

export function dayText(day: string): string {
  const instant = dayInstant(day);
  return Number.isNaN(instant) ? day : formatDate(instant);
}

export function dayTick(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

export function useFinanceTimeZone(): string {
  const settings = useSettings();
  return settings.data?.calendar.timeZone ?? TIME_ZONE;
}

export function useCurrentMonth(): string {
  const timeZone = useFinanceTimeZone();
  const [openedAt] = useState(() => Date.now());
  return monthInZone(openedAt, timeZone);
}

export function useTodayKey(): string {
  const timeZone = useFinanceTimeZone();
  const [openedAt] = useState(() => Date.now());
  return dayInZone(openedAt, timeZone);
}
