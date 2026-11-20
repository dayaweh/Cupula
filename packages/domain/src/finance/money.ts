import { LIMITS, MONEY_MAX_CENTS, parseBrl as parseBrlResult } from '@cupula/contracts';
import { ConflictError, ValidationError } from '../errors.ts';

function invalid(message = 'Valor inválido.'): ValidationError {
  return new ValidationError(message);
}

export const SUM_OVERFLOW_MESSAGE =
  'A soma dos valores passou do limite seguro de centavos. Reduza o valor ou o período.';

function assertSafeInteger(value: number, message: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(message);
  }
}

export function parseBrl(text: string): number {
  const result = parseBrlResult(text, { allowNegative: true });
  if (!result.ok) {
    throw invalid(result.message);
  }
  return result.cents;
}

export function addCents(left: number, right: number): number {
  assertSafeInteger(left, 'Valor em centavos inválido.');
  assertSafeInteger(right, 'Valor em centavos inválido.');
  const total = left + right;
  if (!Number.isSafeInteger(total)) {
    throw new ConflictError(SUM_OVERFLOW_MESSAGE);
  }
  return total;
}

export function sumCents(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) {
    total = addCents(total, value);
  }
  return total;
}

export function divideCents(valueCents: number, divisor: number): number {
  assertSafeInteger(valueCents, 'Valor em centavos inválido.');
  if (!Number.isInteger(divisor) || divisor < 1) {
    throw new ValidationError('Divisor inválido.');
  }
  const magnitude = Math.abs(valueCents);
  const quotient = Math.floor(magnitude / divisor);
  const remainder = magnitude - quotient * divisor;
  const rounded = remainder * 2 >= divisor ? quotient + 1 : quotient;
  if (rounded === 0) {
    return 0;
  }
  return valueCents < 0 ? -rounded : rounded;
}

export function averageCents(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  return divideCents(sumCents(values), values.length);
}

export function percentOf(partCents: number, wholeCents: number): number {
  assertSafeInteger(partCents, 'Valor em centavos inválido.');
  assertSafeInteger(wholeCents, 'Valor em centavos inválido.');
  if (wholeCents <= 0) {
    return 0;
  }
  return Math.round((partCents / wholeCents) * 10_000) / 100;
}

export function splitInstallments(totalCents: number, count: number): number[] {
  assertSafeInteger(totalCents, 'Total da compra inválido.');
  if (totalCents <= 0 || totalCents > MONEY_MAX_CENTS) {
    throw new ValidationError('O total da compra precisa estar entre um centavo e o teto.');
  }
  if (!Number.isInteger(count) || count < 1 || count > LIMITS.financeInstallments) {
    throw new ValidationError(`Use de 1 a ${String(LIMITS.financeInstallments)} parcelas.`);
  }
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  const parts: number[] = [];
  for (let index = 0; index < count; index += 1) {
    parts.push(index === 0 ? base + remainder : base);
  }
  return parts;
}
