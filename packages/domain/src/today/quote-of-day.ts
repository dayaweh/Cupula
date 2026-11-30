import { createHash } from 'node:crypto';
import { daySchema } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

const DAY_MS = 24 * 60 * 60 * 1_000;

function dayOrdinal(day: string): number {
  return Math.floor(Date.parse(`${day}T00:00:00.000Z`) / DAY_MS);
}

function userBase(userId: string, length: number): number {
  return createHash('sha256').update(userId, 'utf8').digest().readUInt32BE(0) % length;
}

export function pick<T extends { readonly id: string }>(
  userId: string,
  day: string,
  quotes: readonly T[],
): T | null {
  if (quotes.length === 0) {
    return null;
  }
  if (!daySchema.safeParse(day).success) {
    throw new ValidationError('Data inválida.');
  }
  const index = (userBase(userId, quotes.length) + dayOrdinal(day)) % quotes.length;
  return quotes[index] ?? null;
}
