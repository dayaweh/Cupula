import { travelCurrencyInfo } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;
const PAIR = /^([A-Z]{3})-BRL$/u;
const DECIMAL = /^(\d{1,9})(?:\.(\d{1,8}))?$/u;
const SCALE = 100_000_000n;

export function isRealDay(value: string): boolean {
  const match = DAY.exec(value);
  if (match === null) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

export function assertDay(day: string): string {
  if (!isRealDay(day)) {
    throw new ValidationError('Data inválida.');
  }
  return day;
}

export function assertPair(pair: string): { base: string } {
  const match = PAIR.exec(pair);
  if (match === null) {
    throw new ValidationError('Par de moedas inválido.');
  }
  const base = match[1] ?? '';
  if (base === 'BRL' || travelCurrencyInfo(base) === undefined) {
    throw new ValidationError('Par de moedas inválido.');
  }
  return { base };
}

export function assertWindowDays(days: number, max: number): number {
  if (!Number.isInteger(days) || days < 1 || days > max) {
    throw new ValidationError('Janela de cotação inválida.');
  }
  return days;
}

export function scaledFromDecimal(value: unknown): number | null {
  if (typeof value !== 'string' && typeof value !== 'number') {
    return null;
  }
  const match = DECIMAL.exec(String(value).trim());
  if (match === null) {
    return null;
  }
  const whole = BigInt(match[1] ?? '0');
  const fraction = (match[2] ?? '').padEnd(8, '0');
  const scaled = whole * SCALE + BigInt(fraction);
  if (scaled <= 0n || scaled > BigInt(Number.MAX_SAFE_INTEGER)) {
    return null;
  }
  return Number(scaled);
}

export function addDays(day: string, delta: number): string {
  const [year, month, date] = day.split('-').map(Number);
  const shifted = new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (date ?? 1) + delta));
  return shifted.toISOString().slice(0, 10);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const CONTROL_AND_HTML = /[\u0000-\u001f\u007f-\u009f<>]/u;

export function cleanPlaceTerm(term: string): string {
  const trimmed = term.trim();
  if (trimmed.length === 0) {
    throw new ValidationError('Digite o que procurar.');
  }
  if (trimmed.length > 120) {
    throw new ValidationError('Use no máximo 120 caracteres.');
  }
  if (CONTROL_AND_HTML.test(trimmed)) {
    throw new ValidationError('Digite o que procurar.');
  }
  return trimmed;
}
