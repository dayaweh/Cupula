import { LIMITS, MONEY_MAX_CENTS, parseRruleGrammar } from '@cupula/contracts';
import type { RruleParts } from '@cupula/contracts';
import { addDays, dayStartMs, formatDay, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { divideCents } from './money.ts';
import { daysInMonth, dayOfMonth, endOfMonth, monthOfDay } from './months.ts';
import { defaultRecurrenceLimits, expandSeries, nextAfter } from '../recurrence.ts';
import type { RecurrenceLimits, SeriesException, SeriesInput } from '../recurrence.ts';

export interface FinanceRecurrenceSeries {
  readonly rrule: string;
  readonly startDay: string;
  readonly endDay: string | null;
  readonly exceptions?: readonly string[];
  readonly pausedFrom?: string | null;
  readonly timeZone: string;
}

export interface RecurrenceCost {
  readonly monthlyCents: number;
  readonly annualCents: number;
}

export interface ReminderDay {
  readonly remindDay: string;
  readonly occurrenceDay: string;
}

const BYMONTHDAY_PREFIX = 'BYMONTHDAY=';
const BYMONTH_PREFIX = 'BYMONTH=';
const LAST_DAY_TOKEN = -1;
const MAX_BYMONTHDAY_ITEMS = 31;
const MAX_EXCEPTIONS = 500;
const MAX_REMIND_DAYS = 30;
const NEXT_ATTEMPTS = 64;

interface MonthDayRule {
  readonly days: readonly number[];
  readonly fromEnd: readonly number[];
}

interface NormalizedRule {
  readonly rrule: string;
  readonly monthDays: MonthDayRule | null;
}

function invalidSeries(): ValidationError {
  return new ValidationError('Recorrência inválida.');
}

function ruleParts(rrule: string): RruleParts {
  const parsed = parseRruleGrammar(rrule, {
    maxLength: LIMITS.rrule,
    maxCount: LIMITS.rruleCount,
    now: 0,
    enforceUntilWindow: false,
  });
  if (!parsed.ok) {
    throw invalidSeries();
  }
  const { freq } = parsed.parts;
  if (freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') {
    throw new ValidationError('A recorrência financeira só aceita regra semanal, mensal ou anual.');
  }
  return parsed.parts;
}

/**
 * Traduz o dia pedido pela regra no contrato (2.5): o dia que não existe no mês cai no
 * **último dia do mês**. No `rrule` puro, `BYMONTHDAY=30` pula fevereiro e `BYMONTHDAY=31`
 * pula fevereiro, abril, junho, setembro e novembro — a ocorrência sumia do fluxo de caixa,
 * dos lembretes e da materialização. O contrato só cita o dia 31; a mesma regra vale para
 * 29 e 30 (e para 29 de fevereiro no anual), que é a intenção declarada dele.
 *
 * O caminho é: manter os dias pedidos, acrescentar o token de último dia (`-1`) e, na
 * expansão, aceitar o último dia apenas nos meses em que o dia pedido não existe
 * (`keepsMonthDay`). Nada de motor novo e nada além disso muda de comportamento; a regra
 * semanal não tem "dia 31" e sai intacta.
 *
 * Regra com `COUNT`: a contagem do RFC é sobre **candidatos**, então o token extra a
 * antecipa (uma regra de 12 vezes no dia 30 pode render menos ocorrências aceitas). A tela
 * de Finanças não cria `COUNT` — `financeRrule` monta só `FREQ`/`INTERVAL`/`BYDAY`/
 * `BYMONTHDAY`/`BYMONTH` e a 2.5 restringe a regra a intervalo, início e fim —, mas a
 * gramática da API aceita; o dia que não existe nunca fica de fora.
 */
function normalizeRule(parts: RruleParts, rrule: string, startDay: string): NormalizedRule {
  const monthly = parts.freq === 'MONTHLY';
  const yearly = parts.freq === 'YEARLY';
  if (!monthly && !yearly) {
    return { rrule, monthDays: null };
  }
  const segments = rrule.split(';');
  const hasMonthDay = segments.some((segment) => segment.startsWith(BYMONTHDAY_PREFIX));
  const hasMonth = segments.some((segment) => segment.startsWith(BYMONTH_PREFIX));
  // Sem `BYMONTHDAY`, o `rrule` usa o dia do início; o mensal no dia 31 vira último dia.
  const requested = hasMonthDay ? [...parts.byMonthDay] : [dayOfMonth(startDay)];
  const days = requested.filter((day) => day > 0);
  const fromEnd = requested.filter((day) => day < 0);
  if (!days.some((day) => day > 28) || requested.length >= MAX_BYMONTHDAY_ITEMS) {
    return { rrule, monthDays: null };
  }

  const withLastDay = [...new Set([...requested, LAST_DAY_TOKEN])].sort(
    (left, right) => left - right,
  );
  const normalized = segments.filter((segment) => !segment.startsWith(BYMONTHDAY_PREFIX));
  normalized.push(`${BYMONTHDAY_PREFIX}${withLastDay.join(',')}`);
  // `BYMONTHDAY` sem `BYMONTH` no anual faz o `rrule` expandir em todos os meses: o mês
  // implícito do início precisa virar explícito quando o dia é derivado dele.
  if (yearly && !hasMonthDay && !hasMonth) {
    normalized.push(`${BYMONTH_PREFIX}${monthOfDay(startDay).slice(5)}`);
  }
  return { rrule: normalized.join(';'), monthDays: { days, fromEnd } };
}

function keepsMonthDay(day: string, rule: MonthDayRule | null): boolean {
  if (rule === null) {
    return true;
  }
  const date = parseDay(day).date;
  const lastDay = daysInMonth(monthOfDay(day));
  if (rule.days.includes(date)) {
    return true;
  }
  if (rule.fromEnd.some((offset) => date === lastDay + offset + 1)) {
    return true;
  }
  return date === lastDay && rule.days.some((requested) => requested > lastDay);
}

function assertSeries(series: FinanceRecurrenceSeries): void {
  parseDay(series.startDay);
  if (series.endDay !== null) {
    parseDay(series.endDay);
    if (series.endDay < series.startDay) {
      throw new ValidationError('O fim da recorrência precisa ser no dia inicial ou depois.');
    }
  }
  const exceptions = series.exceptions ?? [];
  if (exceptions.length > MAX_EXCEPTIONS) {
    throw new ValidationError(`A recorrência aceita no máximo ${String(MAX_EXCEPTIONS)} exceções.`);
  }
  for (const day of exceptions) {
    parseDay(day);
  }
  if (series.pausedFrom !== undefined && series.pausedFrom !== null) {
    parseDay(series.pausedFrom);
  }
  ruleParts(series.rrule);
}

function seriesInput(series: FinanceRecurrenceSeries, normalized: NormalizedRule): SeriesInput {
  const exceptions: SeriesException[] = (series.exceptions ?? []).map((day) => ({
    recurrenceAt: dayStartMs(day, series.timeZone),
    kind: 'cancelled',
  }));
  return {
    startAt: dayStartMs(series.startDay, series.timeZone),
    endAt: dayStartMs(addDays(series.startDay, 1), series.timeZone),
    allDay: true,
    timeZone: series.timeZone,
    rrule: normalized.rrule,
    exceptions,
  };
}

function limitsAt(
  day: string,
  series: FinanceRecurrenceSeries,
  maxOccurrences?: number,
): RecurrenceLimits {
  const base = defaultRecurrenceLimits(dayStartMs(day, series.timeZone));
  if (maxOccurrences === undefined) {
    return base;
  }
  if (!Number.isInteger(maxOccurrences) || maxOccurrences < 1) {
    throw new ValidationError('Teto de ocorrências inválido.');
  }
  return { ...base, maxOccurrences: Math.min(maxOccurrences, LIMITS.occurrencesPerSeries) };
}

function isVisible(day: string, series: FinanceRecurrenceSeries): boolean {
  if (series.endDay !== null && day > series.endDay) {
    return false;
  }
  const pausedFrom = series.pausedFrom ?? null;
  return pausedFrom === null || day <= pausedFrom;
}

function earliest(left: string, right: string): string {
  return left <= right ? left : right;
}

function lastVisibleDay(series: FinanceRecurrenceSeries, to: string): string {
  let last = to;
  if (series.endDay !== null) {
    last = earliest(last, series.endDay);
  }
  const pausedFrom = series.pausedFrom ?? null;
  if (pausedFrom !== null) {
    last = earliest(last, pausedFrom);
  }
  return last;
}

export function occurrences(
  series: FinanceRecurrenceSeries,
  from: string,
  to: string,
  maxOccurrences?: number,
): string[] {
  assertSeries(series);
  parseDay(from);
  parseDay(to);
  if (to < from) {
    throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
  }
  if (to < series.startDay) {
    return [];
  }
  const start = from > series.startDay ? from : series.startDay;
  const last = lastVisibleDay(series, to);
  if (last < start) {
    return [];
  }
  const normalized = normalizeRule(ruleParts(series.rrule), series.rrule, series.startDay);
  const input = seriesInput(series, normalized);
  const cap = limitsAt(start, series, maxOccurrences).maxOccurrences;
  const days: string[] = [];
  const seen = new Set<string>();

  const expand = (chunkFrom: string, chunkTo: string): void => {
    const found = expandSeries(
      input,
      {
        from: dayStartMs(chunkFrom, series.timeZone),
        to: dayStartMs(addDays(chunkTo, 1), series.timeZone),
      },
      limitsAt(chunkFrom, series, cap),
    );
    for (const occurrence of found) {
      const day = formatDay(occurrence.startAt, series.timeZone);
      if (day < chunkFrom || day > chunkTo || seen.has(day) || !isVisible(day, series)) {
        continue;
      }
      if (!keepsMonthDay(day, normalized.monthDays)) {
        continue;
      }
      seen.add(day);
      days.push(day);
    }
  };

  if (normalized.monthDays === null) {
    expand(start, last);
    return days;
  }
  let cursor = start;
  while (cursor <= last && days.length < cap) {
    const chunkEnd = earliest(endOfMonth(monthOfDay(cursor)), last);
    expand(cursor, chunkEnd);
    cursor = addDays(chunkEnd, 1);
  }
  return days.slice(0, cap);
}

export function nextOccurrence(series: FinanceRecurrenceSeries, afterDay: string): string | null {
  assertSeries(series);
  parseDay(afterDay);
  const pausedFrom = series.pausedFrom ?? null;
  if (pausedFrom !== null && afterDay >= pausedFrom) {
    return null;
  }
  const normalized = normalizeRule(ruleParts(series.rrule), series.rrule, series.startDay);
  const input = seriesInput(series, normalized);
  const limits = limitsAt(afterDay, series);
  let cursor = dayStartMs(afterDay, series.timeZone);
  for (let attempt = 0; attempt < NEXT_ATTEMPTS; attempt += 1) {
    const next = nextAfter(input, cursor, limits);
    if (next === null) {
      return null;
    }
    const day = formatDay(next.startAt, series.timeZone);
    if (!isVisible(day, series)) {
      return null;
    }
    if (!(series.exceptions ?? []).includes(day) && keepsMonthDay(day, normalized.monthDays)) {
      return day;
    }
    cursor = next.startAt;
  }
  return null;
}

export function recurrenceCost(amountCents: number, rrule: string): RecurrenceCost {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0 || amountCents > MONEY_MAX_CENTS) {
    throw new ValidationError('Valor da recorrência inválido.');
  }
  const { freq, interval } = ruleParts(rrule);
  if (freq === 'WEEKLY') {
    return {
      monthlyCents: divideCents(amountCents * 52, 12 * interval),
      annualCents: divideCents(amountCents * 52, interval),
    };
  }
  if (freq === 'MONTHLY') {
    return {
      monthlyCents: divideCents(amountCents, interval),
      annualCents: divideCents(amountCents * 12, interval),
    };
  }
  return {
    monthlyCents: divideCents(amountCents, 12 * interval),
    annualCents: divideCents(amountCents, interval),
  };
}

export function reminderDays(
  series: FinanceRecurrenceSeries,
  from: string,
  to: string,
  remindDaysBefore: number,
): ReminderDay[] {
  if (
    !Number.isInteger(remindDaysBefore) ||
    remindDaysBefore < 0 ||
    remindDaysBefore > MAX_REMIND_DAYS
  ) {
    throw new ValidationError(
      `O aviso antecede o vencimento em 0 a ${String(MAX_REMIND_DAYS)} dias.`,
    );
  }
  parseDay(from);
  parseDay(to);
  if (to < from) {
    throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
  }
  const occurrenceFrom = addDays(from, remindDaysBefore);
  const occurrenceTo = addDays(to, remindDaysBefore);
  const reminders: ReminderDay[] = [];
  for (const occurrenceDay of occurrences(series, occurrenceFrom, occurrenceTo)) {
    reminders.push({
      remindDay: addDays(occurrenceDay, -remindDaysBefore),
      occurrenceDay,
    });
  }
  return reminders;
}
