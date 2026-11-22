import { travelCurrencyInfo } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

export interface RateRow {
  readonly day: string;
  readonly rateScaled: number;
}

export function rateDayFor(day: string, today: string): string {
  return day > today ? today : day;
}

export function pairOf(currency: string): string | null {
  if (travelCurrencyInfo(currency) === undefined) {
    throw new ValidationError('Moeda fora da lista.');
  }
  if (currency === 'BRL') {
    return null;
  }
  return `${currency}-BRL`;
}

export function pickRate<T extends RateRow>(rows: readonly T[], day: string): T | null {
  const exact = rows.find((row) => row.day === day);
  if (exact !== undefined) {
    return exact;
  }
  let best: T | null = null;
  for (const row of rows) {
    if (row.day < day && (best === null || row.day > best.day)) {
      best = row;
    }
  }
  if (best !== null) {
    return best;
  }
  for (const row of rows) {
    if (row.day > day && (best === null || row.day < best.day)) {
      best = row;
    }
  }
  return best;
}
