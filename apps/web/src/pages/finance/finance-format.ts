import { FORMAT_LOCALE, zonedParts } from '@cupula/i18n';

/**
 * Dias e meses de Finanças (contrato da fase 5, 2.1 a 2.4 e 7.3).
 *
 * Dia é `AAAA-MM-DD` no fuso de São Paulo, como hábitos e agenda: o "hoje" da tela é o mesmo
 * do servidor, não o do relógio da máquina. Mês é `AAAA-MM`. Tudo em texto, sem `Date` solto
 * pelas telas, para a conversão de fuso ficar num lugar só.
 */

const pad2 = (value: number): string => String(value).padStart(2, '0');

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

/** Hoje (`AAAA-MM-DD`) em São Paulo. */
export function todayDay(now: number = Date.now()): string {
  const parts = zonedParts(now);
  return `${String(parts.year)}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/** `AAAA-MM-DD` de calendário real, não só no formato (31/02 não passa). */
export function isFinanceDay(value: string): boolean {
  const match = DAY_PATTERN.exec(value);
  if (match === null) return false;
  const [, year, month, day] = match;
  if (year === undefined || month === undefined || day === undefined) return false;
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/**
 * Meio-dia UTC do dia: a formatação em São Paulo (UTC−3) cai no mesmo dia de calendário, então
 * `formatDate` nunca escorrega para a véspera.
 */
export function dayInstant(day: string): number {
  return Date.parse(`${day}T12:00:00Z`);
}

/** Mês (`AAAA-MM`) de um dia. */
export function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** Primeiro dia do mês. */
export function firstDayOfMonth(month: string): string {
  return `${month}-01`;
}

/** Último dia do mês, com fevereiro e bissexto certos. */
export function lastDayOfMonth(month: string): string {
  const match = MONTH_PATTERN.exec(month);
  if (match === null) return `${month}-01`;
  const [, year, index] = match;
  if (year === undefined || index === undefined) return `${month}-01`;
  const last = new Date(Date.UTC(Number(year), Number(index), 0)).getUTCDate();
  return `${month}-${pad2(last)}`;
}

/** Soma meses a `AAAA-MM`, atravessando o ano. */
export function shiftMonth(month: string, delta: number): string {
  const match = MONTH_PATTERN.exec(month);
  if (match === null) return month;
  const [, year, index] = match;
  if (year === undefined || index === undefined) return month;
  const date = new Date(Date.UTC(Number(year), Number(index) - 1 + delta, 1));
  return `${String(date.getUTCFullYear())}-${pad2(date.getUTCMonth() + 1)}`;
}

const MONTH_SHORT = new Intl.DateTimeFormat(FORMAT_LOCALE, { month: 'short', timeZone: 'UTC' });

/** Rótulo curto do mês para o selo de fatura: `nov/2026`. */
export function monthLabel(month: string): string {
  const match = MONTH_PATTERN.exec(month);
  if (match === null) return month;
  const [, year, index] = match;
  if (year === undefined || index === undefined) return month;
  const date = new Date(Date.UTC(Number(year), Number(index) - 1, 1, 12));
  const name = MONTH_SHORT.format(date).replace('.', '');
  return `${name}/${year}`;
}
