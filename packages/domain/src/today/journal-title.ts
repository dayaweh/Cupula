import { parseDay } from '../calendar-time.ts';
import { weekNumber, weekRange } from './week.ts';

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

const SHORT_MONTHS = [
  'jan.',
  'fev.',
  'mar.',
  'abr.',
  'mai.',
  'jun.',
  'jul.',
  'ago.',
  'set.',
  'out.',
  'nov.',
  'dez.',
] as const;

function longMonth(month: number): string {
  return MONTHS[month - 1] ?? '';
}

function shortMonth(month: number): string {
  return SHORT_MONTHS[month - 1] ?? '';
}

export function journalTitle(day: string): string {
  const { year, month, date } = parseDay(day);
  return `Diário: ${String(date)} de ${longMonth(month)} de ${String(year)}`;
}

export function reviewTitle(weekStart: string): string {
  const { start, end } = weekRange(weekStart);
  const first = parseDay(start);
  const last = parseDay(end);
  const range =
    first.year === last.year && first.month === last.month
      ? `${String(first.date)} a ${String(last.date)} de ${shortMonth(first.month)} de ${String(first.year)}`
      : first.year === last.year
        ? `${String(first.date)} de ${shortMonth(first.month)} a ${String(last.date)} de ${shortMonth(last.month)} de ${String(first.year)}`
        : `${String(first.date)} de ${shortMonth(first.month)} de ${String(first.year)} a ${String(last.date)} de ${shortMonth(last.month)} de ${String(last.year)}`;
  return `Revisão: semana ${String(weekNumber(weekStart))} (${range})`;
}
