import type { FinanceStatementState } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { dayOfMonth, monthFromIndex, monthIndex, monthOfDay } from './months.ts';

const MIN_STATEMENT_DAY = 1;
const MAX_STATEMENT_DAY = 28;
const MIN_INSTALLMENTS = 1;

function padDay(day: number): string {
  return String(day).padStart(2, '0');
}

function assertStatementDay(name: string, value: number): void {
  if (!Number.isInteger(value) || value < MIN_STATEMENT_DAY || value > MAX_STATEMENT_DAY) {
    throw new ValidationError(`O dia de ${name} do cartão precisa ficar entre 1 e 28.`);
  }
}

function assertCardDays(closingDay: number, dueDay: number): void {
  assertStatementDay('fechamento', closingDay);
  assertStatementDay('vencimento', dueDay);
}

export function statementFor(day: string, closingDay: number, dueDay: number): string {
  assertCardDays(closingDay, dueDay);
  const closingIndex = monthIndex(monthOfDay(day)) + (dayOfMonth(day) > closingDay ? 1 : 0);
  const dueIndex = dueDay > closingDay ? closingIndex : closingIndex + 1;
  return monthFromIndex(dueIndex);
}

export function statementDates(
  month: string,
  closingDay: number,
  dueDay: number,
): { readonly closingDate: string; readonly dueDate: string } {
  assertCardDays(closingDay, dueDay);
  const dueIndex = monthIndex(month);
  const closingIndex = dueDay > closingDay ? dueIndex : dueIndex - 1;
  return {
    closingDate: `${monthFromIndex(closingIndex)}-${padDay(closingDay)}`,
    dueDate: `${month}-${padDay(dueDay)}`,
  };
}

export interface StatementStateInput {
  readonly totalCents: number;
  readonly paidCents: number;
  readonly closingDate: string;
  readonly dueDate: string;
  readonly today: string;
}

function assertCents(value: number, message: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(message);
  }
}

export function statementState(input: StatementStateInput): FinanceStatementState {
  assertCents(input.totalCents, 'Total da fatura inválido.');
  assertCents(input.paidCents, 'Pagamento da fatura inválido.');
  parseDay(input.closingDate);
  parseDay(input.dueDate);
  parseDay(input.today);
  if (input.dueDate < input.closingDate) {
    throw new ValidationError('O vencimento da fatura precisa ser no fechamento ou depois.');
  }

  if (input.totalCents > 0 && input.paidCents >= input.totalCents) {
    return 'paid';
  }
  if (input.today > input.dueDate && input.paidCents < input.totalCents) {
    return 'overdue';
  }
  if (input.paidCents > 0 && input.paidCents < input.totalCents) {
    return 'partial';
  }
  if (input.today > input.closingDate) {
    return 'closed';
  }
  return 'open';
}

export function installmentMonths(firstMonth: string, count: number): string[] {
  const start = monthIndex(firstMonth);
  if (!Number.isInteger(count) || count < MIN_INSTALLMENTS || count > LIMITS.financeInstallments) {
    throw new ValidationError('Quantidade de parcelas inválida.');
  }
  const months: string[] = [];
  for (let index = 0; index < count; index += 1) {
    months.push(monthFromIndex(start + index));
  }
  return months;
}
