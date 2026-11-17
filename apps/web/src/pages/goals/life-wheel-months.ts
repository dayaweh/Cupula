import { LIMITS } from '@cupula/contracts';
import type { MessageKey, Translate } from '@cupula/i18n';
import { dayKeyOf } from './habit-date.ts';

/*
 * Meses da Roda da Vida (contrato da fase 4, 2.7 e 4.4).
 *
 * O mês é sempre o texto `AAAA-MM`, no fuso **do usuário** (2.2 e REV-4-20): o mesmo formato
 * do contrato, sem `Date` no meio. A comparação lexicográfica de dois `AAAA-MM` já é a ordem
 * cronológica. O fuso chega por parâmetro porque estas funções são puras; a tela lê o dela em
 * `useUserTimeZone`, como as telas de hábito.
 */

const MONTH_KEYS = [
  'goals.wheel.months.jan',
  'goals.wheel.months.feb',
  'goals.wheel.months.mar',
  'goals.wheel.months.apr',
  'goals.wheel.months.may',
  'goals.wheel.months.jun',
  'goals.wheel.months.jul',
  'goals.wheel.months.aug',
  'goals.wheel.months.sep',
  'goals.wheel.months.oct',
  'goals.wheel.months.nov',
  'goals.wheel.months.dec',
] as const satisfies readonly MessageKey[];

const MONTHS_IN_YEAR = 12;

/** Índice absoluto do mês (`AAAA-MM`), para medir distância sem `Date`. */
export function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * MONTHS_IN_YEAR + Number(month.slice(5, 7)) - 1;
}

function monthOfIndex(index: number): string {
  const year = Math.floor(index / MONTHS_IN_YEAR);
  const number = (index % MONTHS_IN_YEAR) + 1;
  return `${String(year).padStart(4, '0')}-${String(number).padStart(2, '0')}`;
}

/** Mês deslocado por `delta`, formatado de volta em `AAAA-MM`. */
export function shiftMonth(month: string, delta: number): string {
  return monthOfIndex(monthIndex(month) + delta);
}

/** O mês corrente no fuso do usuário, como `AAAA-MM` (2.2 e 2.7). */
export function currentMonth(timeZone: string, now: number = Date.now()): string {
  return dayKeyOf(now, timeZone).slice(0, 7);
}

/** Nome do mês por extenso, no idioma da tela. */
export function monthName(month: string, t: Translate): string {
  const index = Number(month.slice(5, 7)) - 1;
  const key = MONTH_KEYS[index] ?? MONTH_KEYS[0];
  return t(key);
}

/** `novembro de 2026`, para o seletor e para os rótulos dos gráficos. */
export function monthLabel(month: string, t: Translate): string {
  return t('goals.wheel.monthOf', { month: monthName(month, t), year: month.slice(0, 4) });
}

/** Marca curta do eixo: `11/26`. */
export function monthTick(month: string): string {
  return `${month.slice(5, 7)}/${month.slice(2, 4)}`;
}

/** Os `count` meses a partir de `from`, inclusive. */
export function monthSpan(from: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => shiftMonth(from, index));
}

/**
 * Opções do seletor: os últimos 24 meses (o teto de leitura do contrato, 6.3) e o mês
 * escolhido, caso ele seja mais antigo. Mês futuro nunca entra na lista.
 */
export function monthOptions(thisMonth: string, selected: string): string[] {
  const options = monthSpan(
    shiftMonth(thisMonth, -(LIMITS.lifeWheelMonths - 1)),
    LIMITS.lifeWheelMonths,
  );
  if (!options.includes(selected)) {
    options.push(selected);
    options.sort((a, b) => a.localeCompare(b));
  }
  return options;
}
