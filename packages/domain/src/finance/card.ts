import type { FinanceStatementState } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { dayOfMonth, monthFromIndex, monthIndex, monthOfDay } from './months.ts';

/**
 * Fatura de cartão de crédito (contrato da fase 5, seção 2.4).
 *
 * Módulo **puro**: a compra, o fechamento e o vencimento são dias locais `AAAA-MM-DD`; a
 * fatura é o mês do vencimento (`statement_month`, `AAAA-MM`). Nada de banco nem relógio —
 * `today` entra por parâmetro.
 *
 * A regra aprovada, escrita uma vez só:
 *
 * - compra até o dia do fechamento (inclusive) cai na fatura que **fecha naquele mês**;
 *   depois dele, na fatura seguinte;
 * - o vencimento é o próximo `dueDay` **depois** do fechamento. Se `dueDay ≤ closingDay`, o
 *   vencimento cai no mês seguinte ao do fechamento (fechou dia 20, vence dia 10 do mês
 *   que vem);
 * - fechamento e vencimento ficam entre 1 e 28 (pergunta 3), então toda data existe em
 *   todo mês — fevereiro incluso.
 *
 * O `statement_month` do cartão é calculado e gravado na escrita (2.4); este módulo é a
 * fonte desse cálculo, e `statementDates` é o caminho inverso para a tela da fatura.
 */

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

/** Par validado de fechamento e vencimento. */
function assertCardDays(closingDay: number, dueDay: number): void {
  assertStatementDay('fechamento', closingDay);
  assertStatementDay('vencimento', dueDay);
}

/**
 * Mês da fatura (`AAAA-MM`, o do vencimento) em que a compra do dia entra (2.4).
 *
 * `day` é a data local da compra. Uma compra no dia exato do fechamento entra na fatura
 * que fecha naquele mês; no dia seguinte, na próxima.
 */
export function statementFor(day: string, closingDay: number, dueDay: number): string {
  assertCardDays(closingDay, dueDay);
  const closingIndex = monthIndex(monthOfDay(day)) + (dayOfMonth(day) > closingDay ? 1 : 0);
  // Vencimento depois do fechamento no mesmo mês; com `dueDay ≤ closingDay`, no mês seguinte.
  const dueIndex = dueDay > closingDay ? closingIndex : closingIndex + 1;
  return monthFromIndex(dueIndex);
}

/** Datas de fechamento e vencimento da fatura do mês informado (2.4). */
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
  /** Total das compras da fatura, em centavos (nunca negativo). */
  readonly totalCents: number;
  /** Pagamentos já lançados para essa fatura, em centavos. */
  readonly paidCents: number;
  /** Data do fechamento (`AAAA-MM-DD`), de `statementDates`. */
  readonly closingDate: string;
  /** Data do vencimento (`AAAA-MM-DD`), de `statementDates`. */
  readonly dueDate: string;
  /** Dia local de hoje, por parâmetro (o módulo não lê relógio). */
  readonly today: string;
}

function assertCents(value: number, message: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new ValidationError(message);
  }
}

/**
 * Estado da fatura na leitura (2.4), na ordem de prioridade do contrato:
 *
 * 1. `paid`: os pagamentos cobrem o total (fatura com total zero nunca fica `paid`);
 * 2. `overdue`: o vencimento passou e ainda falta pagar;
 * 3. `partial`: houve pagamento, mas menor que o total;
 * 4. `closed`: o fechamento passou sem pagamento;
 * 5. `open`: ainda antes ou no dia do fechamento.
 *
 * O dia do vencimento e o do fechamento ainda pertencem ao estado anterior: só o dia
 * seguinte vira `overdue`/`closed`.
 */
export function statementState(input: StatementStateInput): FinanceStatementState {
  assertCents(input.totalCents, 'Total da fatura inválido.');
  assertCents(input.paidCents, 'Pagamento da fatura inválido.');
  // As três datas são validadas aqui: data inexistente é 400, nunca número estranho depois.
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

/**
 * Meses das parcelas de uma compra (2.4): `n` faturas seguidas a partir da primeira, até 48.
 * Cada mês é o `statement_month` da parcela; a divisão em centavos é de `splitInstallments`.
 */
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
