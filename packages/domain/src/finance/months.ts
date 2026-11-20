import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;
const MIN_YEAR = 1000;
const MAX_YEAR = 9999;
const MONTHS_PER_YEAR = 12;

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

function invalidMonth(): ValidationError {
  return new ValidationError('Mês inválido.');
}

export function monthIndex(month: string): number {
  const match = MONTH_PATTERN.exec(month);
  if (match === null) {
    throw invalidMonth();
  }
  const yearText = match[1];
  const monthText = match[2];
  if (yearText === undefined || monthText === undefined) {
    throw invalidMonth();
  }
  const year = Number(yearText);
  const number = Number(monthText);
  if (year < MIN_YEAR || year > MAX_YEAR || number < 1 || number > MONTHS_PER_YEAR) {
    throw invalidMonth();
  }
  return year * MONTHS_PER_YEAR + (number - 1);
}

export function monthFromIndex(index: number): string {
  if (!Number.isInteger(index)) {
    throw invalidMonth();
  }
  const year = Math.floor(index / MONTHS_PER_YEAR);
  const number = index - year * MONTHS_PER_YEAR + 1;
  if (year < MIN_YEAR || year > MAX_YEAR) {
    throw invalidMonth();
  }
  return `${pad(year, 4)}-${pad(number)}`;
}

export function monthOfDay(day: string): string {
  const parsed = parseDay(day);
  return `${pad(parsed.year, 4)}-${pad(parsed.month)}`;
}

export function dayOfMonth(day: string): number {
  return parseDay(day).date;
}

export function addMonths(month: string, months: number): string {
  if (!Number.isInteger(months)) {
    throw invalidMonth();
  }
  return monthFromIndex(monthIndex(month) + months);
}

export function daysInMonth(month: string): number {
  const index = monthIndex(month);
  const year = Math.floor(index / MONTHS_PER_YEAR);
  const number = index - year * MONTHS_PER_YEAR + 1;
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

export function endOfMonth(month: string): string {
  return `${month}-${pad(daysInMonth(month))}`;
}

export function monthsBetween(from: string, to: string): string[] {
  const start = monthIndex(from);
  const end = monthIndex(to);
  if (end < start) {
    throw new ValidationError('O mês final precisa ser o inicial ou depois.');
  }
  const months: string[] = [];
  for (let index = start; index <= end; index += 1) {
    months.push(monthFromIndex(index));
  }
  return months;
}
