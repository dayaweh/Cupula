import { parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

/**
 * Meses e dias do calendário local (contrato da fase 5, seções 2.4, 2.6, 2.8 e 4.1).
 *
 * Módulo **puro**: nada de banco, relógio ou ambiente. O mês circula como o texto
 * `AAAA-MM` do contrato (`monthSchema`) e o dia como o texto local `AAAA-MM-DD`, o mesmo
 * caminho dos hábitos (fase 4). Aqui ficam as contas de calendário que os módulos de
 * Finanças compartilham — índice de mês, último dia, soma de meses — para a regra existir
 * num lugar só e a virada de ano ser testada uma vez.
 *
 * Somar meses **não** estoura o fim do mês: `addMonths('2026-01', 1)` é `2026-02`; quem
 * precisa de um dia dentro do mês chama `endOfMonth`, que devolve o último dia real
 * (fevereiro bissexto incluso). A faixa aceita de ano é a mesma do calendário do produto
 * (`1000` a `9999`), o que mantém `Date.UTC` longe do estouro.
 */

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

/** Índice absoluto do mês: `AAAA-MM` vira `ano × 12 + (mês − 1)`. */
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

/** Caminho inverso de `monthIndex`, com a faixa de ano conferida. */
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

/** Mês (`AAAA-MM`) do dia local `AAAA-MM-DD`. */
export function monthOfDay(day: string): string {
  const parsed = parseDay(day);
  return `${pad(parsed.year, 4)}-${pad(parsed.month)}`;
}

/** Dia do mês (1 a 31) de um dia local válido. */
export function dayOfMonth(day: string): number {
  return parseDay(day).date;
}

/** Soma (ou subtrai) meses inteiros, sem tocar no dia. */
export function addMonths(month: string, months: number): string {
  if (!Number.isInteger(months)) {
    throw invalidMonth();
  }
  return monthFromIndex(monthIndex(month) + months);
}

/** Quantidade de dias do mês, contando fevereiro bissexto. */
export function daysInMonth(month: string): number {
  const index = monthIndex(month);
  const year = Math.floor(index / MONTHS_PER_YEAR);
  const number = index - year * MONTHS_PER_YEAR + 1;
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}

/** Último dia do mês (`AAAA-MM-DD`). */
export function endOfMonth(month: string): string {
  return `${month}-${pad(daysInMonth(month))}`;
}

/**
 * Meses de `from` a `to`, inclusive e em ordem crescente. A janela é validada (mês real e
 * fim não antes do início); o teto de 60 meses é de quem chama (6.4), porque só ele sabe
 * qual painel está sendo montado.
 */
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
