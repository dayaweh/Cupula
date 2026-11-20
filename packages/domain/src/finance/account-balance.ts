import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import type { AccountBalanceInput } from './balances.ts';
import { addCents } from './money.ts';

export interface AccountSignedTotal {
  readonly accountId: string;
  readonly totalCents: number;
}

function assertCents(value: number, message: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(message);
  }
}

export function accountActiveAt(account: AccountBalanceInput, day: string): boolean {
  return account.openingDay <= day && (account.archivedDay === null || account.archivedDay >= day);
}

export function accountBalanceFromTotal(
  account: AccountBalanceInput,
  totalCents: number,
  day: string,
): number {
  parseDay(day);
  parseDay(account.openingDay);
  if (account.archivedDay !== null) {
    parseDay(account.archivedDay);
  }
  assertCents(account.openingBalanceCents, 'Saldo inicial inválido.');
  assertCents(totalCents, 'Total do movimento inválido.');
  if (!accountActiveAt(account, day)) {
    return 0;
  }
  return addCents(account.openingBalanceCents, totalCents);
}
