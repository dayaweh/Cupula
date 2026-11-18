import { LIMITS, MONEY_MAX_CENTS, parseRruleGrammar } from '@cupula/contracts';
import { addDays, dayStartMs, formatDay, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { divideCents } from './money.ts';
import { dayOfMonth } from './months.ts';
import { defaultRecurrenceLimits, expandSeries, nextAfter } from '../recurrence.ts';
import type { RecurrenceLimits, SeriesException, SeriesInput } from '../recurrence.ts';

/**
 * Recorrências financeiras e assinaturas (contrato da fase 5, seção 2.5).
 *
 * Módulo **puro**: nada de banco nem relógio. A regra é a gramática da fase 2, restrita a
 * `WEEKLY`, `MONTHLY` e `YEARLY`, e a expansão é a de `recurrence.ts` (`expandSeries` e
 * `nextAfter`), usada sem alteração. Aqui ficam só a tradução do modelo de Finanças para a
 * série de dia inteiro e as regras que o contrato acrescenta:
 *
 * - a ocorrência é um **dia local**, não um instante: a série nasce de meia-noite local do
 *   `startDay` (dia inteiro, como os hábitos);
 * - `BYMONTHDAY=31` cai no **último dia do mês** (fevereiro, abril…). O `rrule` puro pula os
 *   meses sem o dia 31; por isso `31` vira `-1` (último dia) antes de expandir, e uma regra
 *   `MONTHLY` sem `BYMONTHDAY` que começa no dia 31 recebe `BYMONTHDAY=-1`. Nada além do dia
 *   31 muda de comportamento;
 * - exceções são os **dias pulados** (2.5): viram ocorrências canceladas para o expansor;
 * - pausa: `pausedFrom` é o dia local em que a recorrência foi pausada (o serviço resolve o
 *   instante de `paused_at` no fuso). Ocorrência **depois** desse dia não aparece; a do
 *   próprio dia fica, porque pode já ter sido materializada;
 * - fim: `endDay` recorta a série além do que a regra diz.
 *
 * Custos de assinatura (2.5): anual = semanal × 52 ÷ intervalo, mensal × 12 ÷ intervalo,
 * anual ÷ intervalo; mensal equivalente = semanal × 52 ÷ (12 × intervalo), mensal ÷
 * intervalo, anual ÷ (12 × intervalo). Cada um é arredondado meio para cima uma vez só, no
 * último passo, por `divideCents`.
 */

/** Modelo da recorrência como o módulo puro precisa vê-la (2.5). */
export interface FinanceRecurrenceSeries {
  /** Regra da fase 2, restrita a `WEEKLY`, `MONTHLY` e `YEARLY`. */
  readonly rrule: string;
  /** Primeiro dia da série (`AAAA-MM-DD`). */
  readonly startDay: string;
  /** Último dia da série, ou nulo enquanto não tiver fim. */
  readonly endDay: string | null;
  /** Dias pulados (exceções), no máximo 500 (3.1). */
  readonly exceptions?: readonly string[];
  /** Dia local da pausa, ou nulo quando ativa. */
  readonly pausedFrom?: string | null;
  /** Fuso do usuário; a série é de dia inteiro e não muda de dia com o fuso. */
  readonly timeZone: string;
}

/** Custo equivalente de uma assinatura, em centavos (2.5). */
export interface RecurrenceCost {
  readonly monthlyCents: number;
  readonly annualCents: number;
}

/** Aviso de vencimento: o dia do aviso e o dia da ocorrência (2.5). */
export interface ReminderDay {
  readonly remindDay: string;
  readonly occurrenceDay: string;
}

const BYMONTHDAY_PREFIX = 'BYMONTHDAY=';
const LAST_DAY_OF_MONTH = 31;
const LAST_DAY_TOKEN = '-1';
const MAX_EXCEPTIONS = 500;
const MAX_REMIND_DAYS = 30;
const NEXT_ATTEMPTS = 64;

function invalidSeries(): ValidationError {
  return new ValidationError('Recorrência inválida.');
}

/** Regra interpretada pela gramática compartilhada; só as três frequências de Finanças. */
function ruleParts(rrule: string): { readonly freq: string; readonly interval: number } {
  const parsed = parseRruleGrammar(rrule, {
    maxLength: LIMITS.rrule,
    maxCount: LIMITS.rruleCount,
    now: 0,
    enforceUntilWindow: false,
  });
  if (!parsed.ok) {
    throw invalidSeries();
  }
  const { freq, interval } = parsed.parts;
  if (freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') {
    throw new ValidationError('A recorrência financeira só aceita regra semanal, mensal ou anual.');
  }
  return { freq, interval };
}

/**
 * Troca o dia 31 pelo último dia do mês na parte `BYMONTHDAY`, juntando valores repetidos.
 * Sem `BYMONTHDAY` numa regra mensal que começa no dia 31, acrescenta `BYMONTHDAY=-1`.
 */
function normalizeRule(rrule: string, startDay: string, parts: { freq: string }): string {
  const segments = rrule.split(';');
  const hasMonthDay = segments.some((segment) => segment.startsWith(BYMONTHDAY_PREFIX));
  const normalized = segments.map((segment) => {
    if (!segment.startsWith(BYMONTHDAY_PREFIX)) {
      return segment;
    }
    const items = segment.slice(BYMONTHDAY_PREFIX.length).split(',');
    const mapped = items.map((item) =>
      item === String(LAST_DAY_OF_MONTH) ? LAST_DAY_TOKEN : item,
    );
    const numbers = [...new Set(mapped.map(Number))].sort((left, right) => left - right);
    return `${BYMONTHDAY_PREFIX}${numbers.join(',')}`;
  });
  if (!hasMonthDay && parts.freq === 'MONTHLY' && dayOfMonth(startDay) === LAST_DAY_OF_MONTH) {
    normalized.push(`${BYMONTHDAY_PREFIX}${LAST_DAY_TOKEN}`);
  }
  return normalized.join(';');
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

function seriesInput(series: FinanceRecurrenceSeries): SeriesInput {
  const parts = ruleParts(series.rrule);
  const exceptions: SeriesException[] = (series.exceptions ?? []).map((day) => ({
    recurrenceAt: dayStartMs(day, series.timeZone),
    kind: 'cancelled',
  }));
  return {
    startAt: dayStartMs(series.startDay, series.timeZone),
    endAt: dayStartMs(addDays(series.startDay, 1), series.timeZone),
    allDay: true,
    timeZone: series.timeZone,
    rrule: normalizeRule(series.rrule, series.startDay, parts),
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

/**
 * Ocorrências da recorrência no intervalo fechado `[from, to]`, em ordem crescente e já sem
 * exceções, pausa nem dias depois de `endDay` (2.5). O teto de 400 ocorrências por série é o
 * do motor da fase 2; quem precisa de mais divide a janela.
 */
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
  const input = seriesInput(series);
  const found = expandSeries(
    input,
    {
      from: dayStartMs(start, series.timeZone),
      to: dayStartMs(addDays(to, 1), series.timeZone),
    },
    limitsAt(start, series, maxOccurrences),
  );
  const days: string[] = [];
  for (const occurrence of found) {
    const day = formatDay(occurrence.startAt, series.timeZone);
    if (day >= start && day <= to && isVisible(day, series)) {
      days.push(day);
    }
  }
  return days;
}

/**
 * Próxima ocorrência **depois** de `afterDay`, ou nula quando a série terminou, está pausada
 * ou não há próxima dentro do horizonte do motor (2.5). As exceções já são aplicadas por
 * `nextAfter`; a pausa e o fim são recortados aqui.
 */
export function nextOccurrence(series: FinanceRecurrenceSeries, afterDay: string): string | null {
  assertSeries(series);
  parseDay(afterDay);
  const pausedFrom = series.pausedFrom ?? null;
  if (pausedFrom !== null && afterDay >= pausedFrom) {
    return null;
  }
  const input = seriesInput(series);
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
    // `nextAfter` já aplica as exceções; a conferência fica como defesa para o dia vir de
    // uma sobreposição de série, que Finanças não usa.
    if (!(series.exceptions ?? []).includes(day)) {
      return day;
    }
    cursor = next.startAt;
  }
  return null;
}

/**
 * Custo mensal equivalente e anual da recorrência (2.5), com uma única divisão arredondada
 * por valor. A regra precisa ser semanal, mensal ou anual; o intervalo multiplica o divisor.
 */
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

/**
 * Dias de aviso da janela `[from, to]` (2.5): para cada ocorrência cujo aviso
 * (`occurrenceDay − remindDaysBefore`) cai na janela, devolve o par. `remindDaysBefore` vai
 * de 0 a 30, o mesmo limite do contrato.
 */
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
  // O aviso de uma ocorrência em `day` cai em `day − N`; para caber em `[from, to]`, a
  // ocorrência precisa estar em `[from + N, to + N]`.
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
