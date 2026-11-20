import rrule from 'rrule';
import type { Frequency, Options, RRule as RRuleInstance } from 'rrule';
import { LIMITS, parseRruleGrammar } from '@cupula/contracts';
import type { RruleParts, RruleWeekday } from '@cupula/contracts';
import {
  addDays,
  dayStartMs,
  daysBetween,
  formatDay,
  instantAtWallClock,
  resolveTimeZone,
  wallClockAt,
  wallClockDay,
} from './calendar-time.ts';
import { ValidationError } from './errors.ts';

/**
 * `rrule` é um bundle CJS/UMD sem exports nomeados detectáveis pelo Node (QA-2-01): o
 * `import { RRule, Weekday } from 'rrule'` derrubava `node apps/server/src/main.ts` com
 * `SyntaxError` e o Vitest escondia isso porque transforma o módulo. O import padrão recebe
 * o `module.exports` nos dois mundos; as classes saem dele uma vez só.
 */
const { RRule, Weekday } = rrule;

const DAY_MS = 24 * 60 * 60 * 1_000;

const MAX_DATE_MS = 8_640_000_000_000_000;

const NEXT_HORIZON_MS = 50 * 365 * DAY_MS;

const RULE_PREFIX = 'RRULE:';

type WeekdayName = RruleWeekday;

const WEEKDAY_INDEX: Record<WeekdayName, number> = {
  MO: 0,
  TU: 1,
  WE: 2,
  TH: 3,
  FR: 4,
  SA: 5,
  SU: 6,
};

type RuleFrequency = RruleParts['freq'];

const FREQUENCY_VALUE: Record<RuleFrequency, Frequency> = {
  DAILY: RRule.DAILY,
  WEEKLY: RRule.WEEKLY,
  MONTHLY: RRule.MONTHLY,
  YEARLY: RRule.YEARLY,
};

const MAX_DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const ALL_MONTHS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export interface Occurrence {
  readonly startAt: number;
  readonly endAt: number;
  readonly recurrenceAt: number;
  readonly allDay: boolean;
}

export interface RecurrenceRange {
  readonly from: number;
  readonly to: number;
}

export interface SeriesException {
  readonly recurrenceAt: number;
  readonly kind: 'cancelled' | 'override';
  readonly startAt?: number | null;
  readonly endAt?: number | null;
  readonly allDay?: boolean | null;
}

export interface SeriesInput {
  readonly startAt: number;
  readonly endAt: number;
  readonly allDay: boolean;
  readonly timeZone: string;
  readonly rrule: string | null;
  readonly exceptions?: readonly SeriesException[];
}

export interface NextSeriesInput {
  readonly startAt: number;
  readonly endAt?: number | null;
  readonly allDay: boolean;
  readonly timeZone: string;
  readonly rrule: string | null;
  readonly exceptions?: readonly SeriesException[];
}

export interface RecurrenceWork {
  remaining: number;
  exhausted: boolean;
  readonly onSeries?: ((candidates: number) => void) | undefined;
}

export function createRecurrenceWork(
  limit: number,
  onSeries?: (candidates: number) => void,
): RecurrenceWork {
  return {
    remaining: Math.max(0, Math.floor(limit)),
    exhausted: false,
    ...(onSeries === undefined ? {} : { onSeries }),
  };
}

export interface RecurrenceLimits {
  readonly maxOccurrences: number;
  readonly maxIterations: number;
  readonly maxCount: number;
  readonly maxRuleLength: number;
  readonly now: number;
}

export function defaultRecurrenceLimits(now: number): RecurrenceLimits {
  return {
    maxOccurrences: LIMITS.occurrencesPerSeries,
    maxIterations: LIMITS.recurrenceIterations,
    maxCount: LIMITS.rruleCount,
    maxRuleLength: LIMITS.rrule,
    now,
  };
}

type RuleParts = RruleParts;

interface SeriesGeometry {
  readonly timeZone: string;
  readonly allDay: boolean;
  readonly durationMs: number;
  readonly allDayDays: number;
}

function invalidRule(): ValidationError {
  return new ValidationError('Regra de recorrência inválida.');
}

function parseRule(
  input: string,
  limits: RecurrenceLimits,
  enforceUntilWindow: boolean,
): RuleParts {
  const parsed = parseRruleGrammar(input, {
    maxLength: limits.maxRuleLength,
    maxCount: limits.maxCount,
    now: limits.now,
    enforceUntilWindow,
  });
  if (!parsed.ok) {
    throw invalidRule();
  }
  return parsed.parts;
}

function ruleFromParts(
  parts: RuleParts,
  startWall: number | null,
  untilWall: number | null,
): RRuleInstance {
  const options: Partial<Options> = { freq: FREQUENCY_VALUE[parts.freq] };
  if (parts.interval !== 1) {
    options.interval = parts.interval;
  }
  if (parts.count !== null) {
    options.count = parts.count;
  }
  if (untilWall !== null) {
    options.until = new Date(untilWall);
  }
  if (parts.byDay.length > 0) {
    options.byweekday = parts.byDay.map((part) =>
      part.ordinal === null
        ? new Weekday(WEEKDAY_INDEX[part.weekday])
        : new Weekday(WEEKDAY_INDEX[part.weekday], part.ordinal),
    );
  }
  if (parts.byMonthDay.length > 0) {
    options.bymonthday = [...parts.byMonthDay];
  }
  if (parts.byMonth.length > 0) {
    options.bymonth = [...parts.byMonth];
  }
  if (parts.bySetPos.length > 0) {
    options.bysetpos = [...parts.bySetPos];
  }
  if (parts.weekStart !== null) {
    options.wkst = new Weekday(WEEKDAY_INDEX[parts.weekStart]);
  }
  if (startWall !== null) {
    options.dtstart = new Date(startWall);
  }
  return new RRule(options);
}

function canonicalText(parts: RuleParts): string {
  const text = ruleFromParts(parts, null, parts.until).toString();
  const withoutPrefix = text.startsWith(RULE_PREFIX) ? text.slice(RULE_PREFIX.length) : text;
  // `rrule` escreve ordinal positivo como `+1FR`; o alfabeto de 6.1 não tem `+`.
  return withoutPrefix.replaceAll('+', '');
}

export function parseAndCanonicalize(input: string, limits: RecurrenceLimits): string {
  return canonicalText(parseRule(input, limits, true));
}

/**
 * Avança o início de parede da regra por **períodos inteiros** até a janela de leitura,
 * preservando a fase (SEG-2-01). Sem isso o `rrule` varre desde `dtstart`: uma diária de
 * 1970 gasta ~20 000 dias de iteração para entregar 62 ocorrências (~100 ms por série).
 *
 * Só vale para regra **sem `COUNT`**: com `COUNT`, o teto de 500 ocorrências já limita a
 * varredura, e deslocar `dtstart` mudaria a contagem. `UNTIL` é absoluto e não muda.
 */
function fastForwardWallStart(parts: RuleParts, startWall: number, targetWall: number): number {
  if (targetWall <= startWall || parts.count !== null) {
    return startWall;
  }
  const interval = Math.max(1, parts.interval);
  if (parts.freq === 'DAILY' || parts.freq === 'WEEKLY') {
    const stepMs = (parts.freq === 'DAILY' ? 1 : 7) * interval * DAY_MS;
    const steps = Math.floor((targetWall - startWall) / stepMs) - 1;
    return steps > 0 ? startWall + steps * stepMs : startWall;
  }
  const stepMonths = (parts.freq === 'MONTHLY' ? 1 : 12) * interval;
  const start = new Date(startWall);
  const target = new Date(targetWall);
  const monthsBetween =
    (target.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (target.getUTCMonth() - start.getUTCMonth());
  let steps = Math.floor(monthsBetween / stepMonths) - 1;
  while (steps > 0) {
    const shifted = shiftWallMonths(startWall, steps * stepMonths);
    if (shifted !== null) {
      return shifted;
    }
    // Mês que não tem o dia do início (31 em fevereiro) não existe para a regra: recua um passo.
    steps -= 1;
  }
  return startWall;
}

function shiftWallMonths(wall: number, months: number): number | null {
  const base = new Date(wall);
  const day = base.getUTCDate();
  const year = base.getUTCFullYear();
  const month = base.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  if (lastDay < day) {
    return null;
  }
  const shifted = new Date(
    Date.UTC(year, month, day, base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds()),
  );
  return shifted.getTime();
}

function maxCandidatesPerPeriod(parts: RuleParts): number {
  const weekdayCount = parts.byDay.length;
  const monthCount = parts.byMonth.length > 0 ? parts.byMonth.length : 12;
  switch (parts.freq) {
    case 'DAILY':
      return 1;
    case 'WEEKLY':
      return weekdayCount > 0 ? weekdayCount : 1;
    case 'MONTHLY':
      return weekdayCount > 0
        ? 5 * weekdayCount
        : parts.byMonthDay.length > 0
          ? parts.byMonthDay.length
          : 1;
    case 'YEARLY':
      if (weekdayCount > 0) {
        return 5 * weekdayCount * monthCount;
      }
      if (parts.byMonthDay.length > 0) {
        return parts.byMonthDay.length * monthCount;
      }
      return parts.byMonth.length > 0 ? parts.byMonth.length : 1;
  }
}

/**
 * Regra válida que nunca casa. A checagem vem antes do expansor porque o `rrule`
 * percorre períodos até o ano 9999 procurando um candidato — num `FREQ=DAILY`
 * isso são milhões de iterações e segundos de CPU (6.1 e R1). As famílias
 * reconhecidas são:
 *
 * - `BYMONTH` com `BYMONTHDAY` que não existe em nenhum ano (30 de fevereiro);
 * - `BYDAY` com ordinal de mês impossível (`5MO` é o máximo de um mês);
 * - `BYSETPOS` maior que o número de candidatos que o período comporta.
 *
 * Uma regra que passe por aqui pode ainda não casar em casos raros (combinação de
 * ordinal com `BYMONTHDAY`); aí o teto de iterações do serviço é a rede de baixo.
 */
function ruleCannotMatch(parts: RuleParts): boolean {
  if (parts.byMonthDay.length > 0) {
    const months = parts.byMonth.length > 0 ? parts.byMonth : ALL_MONTHS;
    let feasible = false;
    for (const month of months) {
      const maxDay = MAX_DAYS_IN_MONTH[month - 1] ?? 0;
      if (parts.byMonthDay.some((day) => Math.abs(day) <= maxDay)) {
        feasible = true;
        break;
      }
    }
    if (!feasible) {
      return true;
    }
  }
  // Em MONTHLY o ordinal de `BYDAY` é do mês; em YEARLY é do ano, onde `53MO` existe.
  if (parts.freq === 'MONTHLY' && parts.byDay.length > 0) {
    const feasibleWeekday = parts.byDay.some(
      (part) => part.ordinal === null || Math.abs(part.ordinal) <= 5,
    );
    if (!feasibleWeekday) {
      return true;
    }
  }
  if (parts.bySetPos.length > 0) {
    const bound = maxCandidatesPerPeriod(parts);
    if (!parts.bySetPos.some((position) => Math.abs(position) <= bound)) {
      return true;
    }
  }
  return false;
}

function geometryOf(
  series: { readonly startAt: number; readonly endAt: number; readonly allDay: boolean },
  timeZone: string,
): SeriesGeometry {
  const startDay = formatDay(series.startAt, timeZone);
  const endDay = formatDay(series.endAt, timeZone);
  const span = daysBetween(startDay, endDay);
  return {
    timeZone,
    allDay: series.allDay,
    durationMs: series.endAt - series.startAt,
    allDayDays: span > 0 ? span : 1,
  };
}

function occurrenceFromWall(wall: number, geometry: SeriesGeometry): Occurrence {
  const startAt = instantAtWallClock(wall, geometry.timeZone);
  if (geometry.allDay) {
    const day = wallClockDay(wall);
    return {
      startAt,
      endAt: dayStartMs(addDays(day, geometry.allDayDays), geometry.timeZone),
      recurrenceAt: startAt,
      allDay: true,
    };
  }
  return {
    startAt,
    endAt: instantAtWallClock(wall + geometry.durationMs, geometry.timeZone),
    recurrenceAt: startAt,
    allDay: false,
  };
}

function defaultEndFromStart(startAt: number, allDay: boolean, geometry: SeriesGeometry): number {
  if (allDay) {
    const day = formatDay(startAt, geometry.timeZone);
    return dayStartMs(addDays(day, geometry.allDayDays), geometry.timeZone);
  }
  return startAt + geometry.durationMs;
}

function applyException(
  base: Occurrence,
  exception: SeriesException,
  geometry: SeriesGeometry,
): Occurrence | null {
  if (exception.kind === 'cancelled') {
    return null;
  }
  const allDay = exception.allDay ?? base.allDay;
  const startAt = exception.startAt ?? base.startAt;
  const endAt = exception.endAt ?? defaultEndFromStart(startAt, allDay, geometry);
  return { startAt, endAt, recurrenceAt: base.recurrenceAt, allDay };
}

function intersects(occurrence: Occurrence, range: RecurrenceRange): boolean {
  return occurrence.startAt < range.to && occurrence.endAt > range.from;
}

function validateSeries(series: SeriesInput): void {
  if (!Number.isFinite(series.startAt) || !Number.isFinite(series.endAt)) {
    throw new ValidationError('Intervalo do evento inválido.');
  }
  if (series.endAt <= series.startAt) {
    throw new ValidationError('Intervalo do evento inválido.');
  }
}

function toWall(date: Date): number {
  return date.getTime();
}

function validateNextSeries(series: NextSeriesInput): number {
  if (!Number.isFinite(series.startAt)) {
    throw new ValidationError('Intervalo do evento inválido.');
  }
  if (series.endAt === undefined || series.endAt === null) {
    return series.startAt;
  }
  if (!Number.isFinite(series.endAt) || series.endAt <= series.startAt) {
    throw new ValidationError('Intervalo do evento inválido.');
  }
  return series.endAt;
}

export function expandSeries(
  series: SeriesInput,
  range: RecurrenceRange,
  limits: RecurrenceLimits,
  work?: RecurrenceWork,
): Occurrence[] {
  validateSeries(series);
  if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || range.from > range.to) {
    throw new ValidationError('Intervalo da consulta inválido.');
  }
  const timeZone = resolveTimeZone(series.timeZone);
  const geometry = geometryOf(series, timeZone);
  const exceptions = new Map<number, SeriesException>(
    (series.exceptions ?? []).map((exception) => [exception.recurrenceAt, exception]),
  );

  if (series.rrule === null) {
    const base: Occurrence = series.allDay
      ? occurrenceFromWall(wallClockAt(series.startAt, timeZone), geometry)
      : {
          startAt: series.startAt,
          endAt: series.endAt,
          recurrenceAt: series.startAt,
          allDay: false,
        };
    const exception = exceptions.get(base.recurrenceAt);
    const applied = exception === undefined ? base : applyException(base, exception, geometry);
    return applied !== null && intersects(applied, range) ? [applied] : [];
  }

  const parts = parseRule(series.rrule, limits, false);
  if (ruleCannotMatch(parts)) {
    return [];
  }
  const startWall = wallClockAt(series.startAt, timeZone);
  const untilWall = parts.until === null ? null : wallClockAt(parts.until, timeZone);
  if (untilWall !== null && untilWall < startWall) {
    return [];
  }
  const searchTo = wallClockAt(range.to, timeZone);
  if (searchTo < startWall) {
    return [];
  }
  const searchFrom = Math.max(
    startWall,
    wallClockAt(range.from, timeZone) - geometry.durationMs - DAY_MS,
  );
  const rule = ruleFromParts(parts, fastForwardWallStart(parts, startWall, searchFrom), untilWall);

  const result: Occurrence[] = [];
  let generated = 0;
  const iterationCap =
    work === undefined
      ? limits.maxIterations
      : Math.max(0, Math.min(limits.maxIterations, work.remaining) + 1);

  rule.between(new Date(searchFrom), new Date(searchTo), true, (date) => {
    if (generated >= limits.maxOccurrences || generated >= iterationCap) {
      return false;
    }
    generated += 1;
    const base = occurrenceFromWall(toWall(date), geometry);
    const exception = exceptions.get(base.recurrenceAt);
    if (exception !== undefined) {
      exceptions.delete(base.recurrenceAt);
    }
    const applied = exception === undefined ? base : applyException(base, exception, geometry);
    if (applied !== null && intersects(applied, range)) {
      result.push(applied);
    }
    return generated < limits.maxOccurrences && generated < iterationCap;
  });

  if (work !== undefined) {
    work.onSeries?.(generated);
    if (generated > work.remaining) {
      work.exhausted = true;
      work.remaining = 0;
    } else {
      work.remaining -= generated;
    }
  }

  for (const exception of exceptions.values()) {
    if (
      exception.kind !== 'override' ||
      exception.startAt === null ||
      exception.startAt === undefined
    ) {
      continue;
    }
    const allDay = exception.allDay ?? series.allDay;
    const occurrence: Occurrence = {
      startAt: exception.startAt,
      endAt: exception.endAt ?? defaultEndFromStart(exception.startAt, allDay, geometry),
      recurrenceAt: exception.recurrenceAt,
      allDay,
    };
    if (intersects(occurrence, range) && result.length < limits.maxOccurrences) {
      result.push(occurrence);
    }
  }

  result.sort(
    (left, right) => left.startAt - right.startAt || left.recurrenceAt - right.recurrenceAt,
  );
  return result.slice(0, limits.maxOccurrences);
}

export function nextAfter(
  series: NextSeriesInput,
  instant: number,
  limits: RecurrenceLimits,
): Occurrence | null {
  const endAt = validateNextSeries(series);
  if (!Number.isFinite(instant)) {
    throw new ValidationError('Instante inválido.');
  }
  const timeZone = resolveTimeZone(series.timeZone);
  const geometry = geometryOf({ startAt: series.startAt, endAt, allDay: series.allDay }, timeZone);

  if (series.rrule === null) {
    const occurrence: Occurrence = series.allDay
      ? occurrenceFromWall(wallClockAt(series.startAt, timeZone), geometry)
      : {
          startAt: series.startAt,
          endAt,
          recurrenceAt: series.startAt,
          allDay: false,
        };
    return occurrence.startAt > instant ? occurrence : null;
  }

  const parts = parseRule(series.rrule, limits, false);
  if (ruleCannotMatch(parts)) {
    return null;
  }
  const startWall = wallClockAt(series.startAt, timeZone);
  const untilWall = parts.until === null ? null : wallClockAt(parts.until, timeZone);
  if (untilWall !== null && untilWall < startWall) {
    return null;
  }
  const cursorWall = wallClockAt(instant, timeZone);
  const rule = ruleFromParts(parts, fastForwardWallStart(parts, startWall, cursorWall), untilWall);
  const horizon = untilWall ?? Math.min(cursorWall + NEXT_HORIZON_MS, MAX_DATE_MS);
  if (horizon < cursorWall) {
    return null;
  }
  const exceptions = new Map<number, SeriesException>(
    (series.exceptions ?? []).map((exception) => [exception.recurrenceAt, exception]),
  );

  let found: Occurrence | null = null;
  let generated = 0;
  try {
    rule.between(new Date(cursorWall), new Date(horizon), false, (date) => {
      if (generated >= limits.maxIterations) {
        return false;
      }
      generated += 1;
      const base = occurrenceFromWall(toWall(date), geometry);
      const exception = exceptions.get(base.recurrenceAt);
      const applied = exception === undefined ? base : applyException(base, exception, geometry);
      if (applied === null || applied.startAt <= instant) {
        return true;
      }
      found = applied;
      return false;
    });
  } catch {
    throw new ValidationError('Ocorrência inválida.');
  }
  return found;
}

export interface SplitAnchor {
  readonly startAt: number;
  readonly timeZone: string;
}

export interface SplitRuleResult {
  readonly before: string;
  readonly after: string;
}

export function splitRule(
  rule: string,
  cutoff: number,
  limits: RecurrenceLimits,
  anchor?: SplitAnchor,
): SplitRuleResult {
  if (!Number.isFinite(cutoff)) {
    throw new ValidationError('Corte da série inválido.');
  }
  const parts = parseRule(rule, limits, false);
  if (ruleCannotMatch(parts)) {
    throw new ValidationError('O corte não é uma ocorrência da regra.');
  }
  if (parts.until !== null && cutoff - 1 > parts.until) {
    throw new ValidationError('Corte depois do fim da série.');
  }

  const beforeParts: RuleParts = {
    ...parts,
    count: null,
    until: cutoff - 1,
  };

  if (parts.count === null) {
    return { before: canonicalText(beforeParts), after: canonicalText(parts) };
  }

  if (anchor === undefined) {
    throw new ValidationError('Divisão com COUNT exige o início da série.');
  }
  const timeZone = resolveTimeZone(anchor.timeZone);
  const startWall = wallClockAt(anchor.startAt, timeZone);
  const cutoffWall = wallClockAt(cutoff, timeZone);
  const baseRule = ruleFromParts(parts, startWall, null);

  let inclusiveCount = 0;
  let matchedCutoff = 0;
  baseRule.between(new Date(startWall), new Date(cutoffWall), true, (date) => {
    inclusiveCount += 1;
    if (instantAtWallClock(toWall(date), timeZone) === cutoff) {
      matchedCutoff += 1;
    }
    return inclusiveCount < limits.maxCount;
  });

  if (matchedCutoff === 0) {
    throw new ValidationError('O corte não é uma ocorrência da regra.');
  }
  const beforeCount = inclusiveCount - 1;
  const remaining = parts.count - beforeCount;
  if (remaining < 1) {
    throw new ValidationError('Corte depois do fim da série.');
  }

  return {
    before: canonicalText(beforeParts),
    after: canonicalText({ ...parts, count: remaining, until: null }),
  };
}
