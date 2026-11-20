import type { FinanceAccountKind, FinanceTransactionKind } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { addCents } from './money.ts';
import { endOfMonth, monthIndex, monthsBetween } from './months.ts';

export type MovementSide = 'single' | 'origin' | 'destination';

export interface AccountBalanceInput {
  readonly accountId: string;
  readonly kind: FinanceAccountKind;
  readonly openingBalanceCents: number;
  readonly openingDay: string;
  readonly archivedDay: string | null;
  readonly creditLimitCents: number | null;
}

export interface MovementSignInput {
  readonly kind: FinanceTransactionKind;
  readonly side: MovementSide;
  readonly totalCents: number;
}

export interface MovementTotal extends MovementSignInput {
  readonly accountId: string;
  readonly day: string;
}

export interface AccountMovementTotal extends MovementSignInput {
  readonly accountId: string;
}

export interface AccountBalance {
  readonly accountId: string;
  readonly balanceCents: number;
}

export interface CardDebt {
  readonly debtCents: number;
  readonly limitCents: number | null;
  readonly availableCents: number | null;
}

export interface NetWorthPoint {
  readonly month: string;
  readonly balanceCents: number;
}

export interface NetWorthSeriesInput {
  readonly accounts: readonly AccountBalanceInput[];
  readonly movements: readonly MovementTotal[];
  readonly fromMonth: string;
  readonly toMonth: string;
}

function assertCents(value: number, message: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(message);
  }
}

function assertAccount(account: AccountBalanceInput): void {
  parseDay(account.openingDay);
  if (account.archivedDay !== null) {
    parseDay(account.archivedDay);
  }
  assertCents(account.openingBalanceCents, 'Saldo inicial inválido.');
  if (account.kind === 'credit_card') {
    if (account.creditLimitCents !== null) {
      assertCents(account.creditLimitCents, 'Limite do cartão inválido.');
      if (account.creditLimitCents < 0) {
        throw new ValidationError('O limite do cartão não pode ser negativo.');
      }
    }
  } else if (account.creditLimitCents !== null) {
    throw new ValidationError('Só cartão de crédito tem limite.');
  }
}

export function signedMovementCents(movement: MovementSignInput): number {
  assertCents(movement.totalCents, 'Total do movimento inválido.');
  if (movement.kind === 'adjustment') {
    if (movement.side !== 'single') {
      throw new ValidationError('Ajuste não tem lado de transferência.');
    }
    return movement.totalCents;
  }
  if (movement.totalCents < 0) {
    throw new ValidationError('Receita, despesa e transferência têm valor positivo.');
  }
  if (movement.kind === 'income') {
    if (movement.side !== 'single') {
      throw new ValidationError('Receita não tem lado de transferência.');
    }
    return movement.totalCents;
  }
  if (movement.kind === 'expense') {
    if (movement.side !== 'single') {
      throw new ValidationError('Despesa não tem lado de transferência.');
    }
    return -movement.totalCents;
  }
  if (movement.side === 'origin') {
    return -movement.totalCents;
  }
  if (movement.side === 'destination') {
    return movement.totalCents;
  }
  throw new ValidationError('Transferência precisa da origem ou do destino.');
}

function movementApplies(
  movement: MovementTotal,
  account: AccountBalanceInput,
  day: string,
): boolean {
  return (
    movement.accountId === account.accountId &&
    isActiveAt(account, day) &&
    movement.day >= account.openingDay &&
    movement.day <= day
  );
}

function isActiveAt(account: AccountBalanceInput, day: string): boolean {
  return account.openingDay <= day && (account.archivedDay === null || account.archivedDay >= day);
}

function sumAccount(
  account: AccountBalanceInput,
  movements: readonly MovementTotal[],
  day: string,
): number {
  let total = account.openingBalanceCents;
  for (const movement of movements) {
    if (movementApplies(movement, account, day)) {
      total = addCents(total, signedMovementCents(movement));
    }
  }
  return total;
}

function indexAccounts(
  accounts: readonly AccountBalanceInput[],
): ReadonlyMap<string, AccountBalanceInput> {
  const byId = new Map<string, AccountBalanceInput>();
  for (const account of accounts) {
    assertAccount(account);
    if (byId.has(account.accountId)) {
      throw new ValidationError('Conta repetida na lista.');
    }
    byId.set(account.accountId, account);
  }
  return byId;
}

export function accountBalance(
  account: AccountBalanceInput,
  movements: readonly MovementTotal[],
  day: string,
): number {
  assertAccount(account);
  parseDay(day);
  if (!isActiveAt(account, day)) {
    return 0;
  }
  return sumAccount(account, movements, day);
}

export function accountBalances(
  accounts: readonly AccountBalanceInput[],
  movements: readonly MovementTotal[],
  day: string,
): AccountBalance[] {
  parseDay(day);
  const byId = indexAccounts(accounts);
  const totals = new Map<string, number>();
  for (const account of accounts) {
    if (isActiveAt(account, day)) {
      totals.set(account.accountId, account.openingBalanceCents);
    }
  }
  for (const movement of movements) {
    const account = byId.get(movement.accountId);
    if (account === undefined || !movementApplies(movement, account, day)) {
      continue;
    }
    const current = totals.get(account.accountId) ?? 0;
    totals.set(account.accountId, addCents(current, signedMovementCents(movement)));
  }
  return accounts.map((account) => ({
    accountId: account.accountId,
    balanceCents: totals.get(account.accountId) ?? 0,
  }));
}

export function cardDebt(
  account: AccountBalanceInput,
  movements: readonly MovementTotal[],
  day: string,
): CardDebt {
  if (account.kind !== 'credit_card') {
    throw new ValidationError('Só cartão de crédito tem dívida de fatura.');
  }
  return cardDebtFromBalance(account, accountBalance(account, movements, day));
}

export function cardDebtFromBalance(account: AccountBalanceInput, balanceCents: number): CardDebt {
  if (account.kind !== 'credit_card') {
    throw new ValidationError('Só cartão de crédito tem dívida de fatura.');
  }
  assertCents(balanceCents, 'Saldo da conta inválido.');
  const debtCents = balanceCents < 0 ? -balanceCents : 0;
  const limitCents = account.creditLimitCents;
  return {
    debtCents,
    limitCents,
    availableCents: limitCents === null ? null : limitCents - debtCents,
  };
}

export function nonCardBalance(
  accounts: readonly AccountBalanceInput[],
  movements: readonly MovementTotal[],
  day: string,
): number {
  parseDay(day);
  const byId = indexAccounts(accounts);
  const totals = new Map<string, number>();
  for (const account of accounts) {
    if (account.kind !== 'credit_card' && isActiveAt(account, day)) {
      totals.set(account.accountId, account.openingBalanceCents);
    }
  }
  for (const movement of movements) {
    const account = byId.get(movement.accountId);
    if (account === undefined || account.kind === 'credit_card') {
      continue;
    }
    if (!movementApplies(movement, account, day)) {
      continue;
    }
    const current = totals.get(account.accountId) ?? 0;
    totals.set(account.accountId, addCents(current, signedMovementCents(movement)));
  }
  let total = 0;
  for (const value of totals.values()) {
    total = addCents(total, value);
  }
  return total;
}

export function netWorth(
  accounts: readonly AccountBalanceInput[],
  movements: readonly MovementTotal[],
  day: string,
): number {
  parseDay(day);
  const byId = indexAccounts(accounts);
  const totals = new Map<string, number>();
  for (const account of accounts) {
    if (isActiveAt(account, day)) {
      totals.set(account.accountId, account.openingBalanceCents);
    }
  }
  for (const movement of movements) {
    const account = byId.get(movement.accountId);
    if (account === undefined || !movementApplies(movement, account, day)) {
      continue;
    }
    const current = totals.get(account.accountId) ?? 0;
    totals.set(account.accountId, addCents(current, signedMovementCents(movement)));
  }
  let total = 0;
  for (const account of accounts) {
    if (totals.has(account.accountId)) {
      total = addCents(total, totals.get(account.accountId) ?? 0);
    }
  }
  return total;
}

function totalsByAccount(
  accounts: readonly AccountBalanceInput[],
  totals: readonly AccountMovementTotal[],
  day: string,
): ReadonlyMap<string, number> {
  const byId = indexAccounts(accounts);
  const sums = new Map<string, number>();
  for (const total of totals) {
    const account = byId.get(total.accountId);
    if (account === undefined || !isActiveAt(account, day)) {
      continue;
    }
    const current = sums.get(account.accountId) ?? 0;
    sums.set(account.accountId, addCents(current, signedMovementCents(total)));
  }
  return sums;
}

function balanceFromTotals(
  account: AccountBalanceInput,
  sums: ReadonlyMap<string, number>,
  day: string,
): number {
  if (!isActiveAt(account, day)) {
    return 0;
  }
  return addCents(account.openingBalanceCents, sums.get(account.accountId) ?? 0);
}

export function accountBalancesFromTotals(
  accounts: readonly AccountBalanceInput[],
  totals: readonly AccountMovementTotal[],
  day: string,
): AccountBalance[] {
  parseDay(day);
  const sums = totalsByAccount(accounts, totals, day);
  return accounts.map((account) => ({
    accountId: account.accountId,
    balanceCents: balanceFromTotals(account, sums, day),
  }));
}

export function netWorthFromTotals(
  accounts: readonly AccountBalanceInput[],
  totals: readonly AccountMovementTotal[],
  day: string,
): number {
  parseDay(day);
  const sums = totalsByAccount(accounts, totals, day);
  let total = 0;
  for (const account of accounts) {
    if (isActiveAt(account, day)) {
      total = addCents(total, balanceFromTotals(account, sums, day));
    }
  }
  return total;
}

export function nonCardBalanceFromTotals(
  accounts: readonly AccountBalanceInput[],
  totals: readonly AccountMovementTotal[],
  day: string,
): number {
  parseDay(day);
  const sums = totalsByAccount(accounts, totals, day);
  let total = 0;
  for (const account of accounts) {
    if (account.kind === 'credit_card' || !isActiveAt(account, day)) {
      continue;
    }
    total = addCents(total, balanceFromTotals(account, sums, day));
  }
  return total;
}

export function netWorthSeries(input: NetWorthSeriesInput): NetWorthPoint[] {
  const span = monthIndex(input.toMonth) - monthIndex(input.fromMonth);
  if (span < 0) {
    throw new ValidationError('O mês final precisa ser o inicial ou depois.');
  }
  if (span + 1 > LIMITS.financeReportMonths) {
    throw new ValidationError(
      `A série de patrimônio cobre no máximo ${String(LIMITS.financeReportMonths)} meses.`,
    );
  }
  const months = monthsBetween(input.fromMonth, input.toMonth);
  const byId = indexAccounts(input.accounts);
  const sorted = [...input.movements].sort((left, right) =>
    left.day < right.day ? -1 : left.day > right.day ? 1 : 0,
  );
  const running = new Map<string, number>();
  const points: NetWorthPoint[] = [];
  let cursor = 0;

  for (const month of months) {
    const monthEnd = endOfMonth(month);
    while (cursor < sorted.length) {
      const movement = sorted[cursor];
      if (movement === undefined || movement.day > monthEnd) {
        break;
      }
      cursor += 1;
      const account = byId.get(movement.accountId);
      if (account === undefined || movement.day < account.openingDay) {
        continue;
      }
      if (account.archivedDay !== null && movement.day > account.archivedDay) {
        continue;
      }
      const current = running.get(movement.accountId) ?? 0;
      running.set(movement.accountId, addCents(current, signedMovementCents(movement)));
    }

    let balance = 0;
    for (const account of input.accounts) {
      if (!isActiveAt(account, monthEnd)) {
        continue;
      }
      const opening = account.openingBalanceCents;
      const moved = running.get(account.accountId) ?? 0;
      balance = addCents(balance, addCents(opening, moved));
    }
    points.push({ month, balanceCents: balance });
  }
  return points;
}
