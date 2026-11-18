import { TIME_ZONE, formatDate, type MessageKey, type Translate } from '@cupula/i18n';
import { useState } from 'react';
import { useSettings } from '../../api/hooks.ts';

/**
 * Dias, meses e rótulos de Finanças (contrato da fase 5, seções 2.1 a 2.4, 2.8 e 7.3).
 *
 * É o **único** módulo de data/mês do front de Finanças (REV-5-11): antes havia um aqui,
 * com o fuso de São Paulo fixo, e outro em `overview-shared`, com o fuso do usuário — a
 * visão geral e a lista de lançamentos podiam abrir em meses diferentes na virada do mês.
 * Dia é `AAAA-MM-DD` e mês é `AAAA-MM`; o "hoje" sai do fuso do produto (o das
 * Configurações), como hábitos, agenda e metas, porque é o mesmo fuso em que o servidor
 * decide o dia e o status. Tudo em texto, sem `Date` solto pelas telas.
 */

const pad2 = (value: number): string => String(value).padStart(2, '0');

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(\d{2})$/;

const MONTHS_IN_YEAR = 12;

const MONTH_KEYS = [
  'finance.overview.months.jan',
  'finance.overview.months.feb',
  'finance.overview.months.mar',
  'finance.overview.months.apr',
  'finance.overview.months.may',
  'finance.overview.months.jun',
  'finance.overview.months.jul',
  'finance.overview.months.aug',
  'finance.overview.months.sep',
  'finance.overview.months.oct',
  'finance.overview.months.nov',
  'finance.overview.months.dec',
] as const satisfies readonly MessageKey[];

/** Formatadores por fuso, para não reabrir o `Intl` a cada leitura. */
const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = zoneFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  zoneFormatters.set(timeZone, formatter);
  return formatter;
}

function partsInZone(
  instant: number,
  timeZone: string,
): { year: string; month: string; day: string } {
  const parts = { year: '1970', month: '01', day: '01' };
  for (const part of zoneFormatter(timeZone).formatToParts(new Date(instant))) {
    if (part.type === 'year' || part.type === 'month' || part.type === 'day') {
      parts[part.type] = part.value;
    }
  }
  return parts;
}

/** Dia (`AAAA-MM-DD`) de um instante no fuso pedido. */
export function dayInZone(instant: number, timeZone: string): string {
  const { year, month, day } = partsInZone(instant, timeZone);
  return `${year}-${month}-${day}`;
}

/** Mês (`AAAA-MM`) de um instante no fuso pedido. */
export function monthInZone(instant: number, timeZone: string): string {
  const { year, month } = partsInZone(instant, timeZone);
  return `${year}-${month}`;
}

/**
 * Hoje (`AAAA-MM-DD`) no fuso pedido. O fuso é obrigatório: nenhuma tela cai no fuso da
 * máquina por esquecimento, e as telas passam o do produto por `useTodayKey`.
 */
export function todayDay(timeZone: string, now: number = Date.now()): string {
  return dayInZone(now, timeZone);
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
 * Meio-dia UTC do dia: a formatação no fuso do produto (UTC−3) cai no mesmo dia de
 * calendário, então `formatDate` nunca escorrega para a véspera.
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

/** Índice absoluto do mês (`AAAA-MM`), para medir distância sem `Date`. */
export function monthIndex(month: string): number {
  return Number(month.slice(0, 4)) * MONTHS_IN_YEAR + Number(month.slice(5, 7)) - 1;
}

function monthFromIndex(index: number): string {
  const year = Math.floor(index / MONTHS_IN_YEAR);
  const number = (index % MONTHS_IN_YEAR) + 1;
  return `${String(year).padStart(4, '0')}-${pad2(number)}`;
}

/** Soma meses a `AAAA-MM`, atravessando o ano. A comparação de dois textos já é a ordem. */
export function shiftMonth(month: string, delta: number): string {
  if (MONTH_PATTERN.exec(month) === null) return month;
  return monthFromIndex(monthIndex(month) + delta);
}

/** Os `count` meses a partir de `from`, inclusive. */
export function monthSpan(from: string, count: number): string[] {
  return Array.from({ length: Math.max(0, count) }, (_, index) => shiftMonth(from, index));
}

/** Dia deslocado por `delta`, em `AAAA-MM-DD` (aritmética em UTC, sem horário). */
export function shiftDay(day: string, delta: number): string {
  const base = Date.parse(`${day}T00:00:00.000Z`);
  if (Number.isNaN(base)) return day;
  return new Date(base + delta * 86_400_000).toISOString().slice(0, 10);
}

const MONTH_SHORT = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });

/** Rótulo curto do mês para o selo de fatura: `nov/2026`. */
export function monthShortLabel(month: string): string {
  const match = MONTH_PATTERN.exec(month);
  if (match === null) return month;
  const [, year, index] = match;
  if (year === undefined || index === undefined) return month;
  const date = new Date(Date.UTC(Number(year), Number(index) - 1, 1, 12));
  const name = MONTH_SHORT.format(date).replace('.', '');
  return `${name}/${year}`;
}

/** Nome do mês por extenso, no idioma da tela. */
export function monthName(month: string, t: Translate): string {
  const index = Number(month.slice(5, 7)) - 1;
  return t(MONTH_KEYS[index] ?? MONTH_KEYS[0]);
}

/** `novembro de 2026`, para títulos, seletores e tabelas. */
export function monthLabel(month: string, t: Translate): string {
  return t('finance.overview.monthOf', { month: monthName(month, t), year: month.slice(0, 4) });
}

/** Marca curta do eixo: `11/26`. */
export function monthTick(month: string): string {
  return `${month.slice(5, 7)}/${month.slice(2, 4)}`;
}

/** Dia em `AAAA-MM-DD` como data curta (`05/11/2026`), no fuso do produto. */
export function dayText(day: string): string {
  const instant = dayInstant(day);
  return Number.isNaN(instant) ? day : formatDate(instant);
}

/** Dia como marca curta de gráfico: `05/11`. */
export function dayTick(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/* ------------------------------------------------------------------------------------------------
 * Fuso do produto (2.2 e 7.3), com o `hoje` fixado na abertura da tela
 * ---------------------------------------------------------------------------------------------- */

/** Fuso do produto (o das Configurações); sem preferência gravada, o padrão do servidor. */
export function useFinanceTimeZone(): string {
  const settings = useSettings();
  return settings.data?.calendar.timeZone ?? TIME_ZONE;
}

/** O mês corrente no fuso do produto, como `AAAA-MM`. */
export function useCurrentMonth(): string {
  const timeZone = useFinanceTimeZone();
  // Fixado na abertura da tela: ler o relógio no render quebraria a pureza do componente.
  const [openedAt] = useState(() => Date.now());
  return monthInZone(openedAt, timeZone);
}

/** O dia corrente no fuso do produto, como `AAAA-MM-DD`. */
export function useTodayKey(): string {
  const timeZone = useFinanceTimeZone();
  const [openedAt] = useState(() => Date.now());
  return dayInZone(openedAt, timeZone);
}
