import { RRule, Weekday } from 'rrule';
import type { Frequency, Options } from 'rrule';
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
 * Regra de repetição (contrato da fase 2, seções 2.1, 2.10, 4.1 e 6.1).
 *
 * O módulo é puro: não lê banco nem ambiente. A biblioteca `rrule` interpreta a
 * regra; aqui ficam a lista fechada de partes, a forma canônica e os tetos que
 * impedem expansão explosiva.
 *
 * Toda recorrência é expandida em **hora de parede** do fuso do evento (o mesmo
 * caminho de `time.ts`): assim "todo dia às 9h" continua às 9h quando o
 * deslocamento muda. Cada ocorrência só vira instante UTC na saída.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;

/** Horizonte máximo de busca de `nextAfter` quando a regra não tem `UNTIL`. */
const NEXT_HORIZON_MS = 50 * 365 * DAY_MS;

const RULE_PREFIX = 'RRULE:';

const ALLOWED_CHARACTERS = /^[A-Z0-9=;:,\-]+$/;
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/;

type WeekdayName = 'MO' | 'TU' | 'WE' | 'TH' | 'FR' | 'SA' | 'SU';

const WEEKDAY_INDEX: Record<WeekdayName, number> = {
  MO: 0,
  TU: 1,
  WE: 2,
  TH: 3,
  FR: 4,
  SA: 5,
  SU: 6,
};

type RuleFrequency = 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

const FREQUENCY_VALUE: Record<RuleFrequency, Frequency> = {
  DAILY: RRule.DAILY,
  WEEKLY: RRule.WEEKLY,
  MONTHLY: RRule.MONTHLY,
  YEARLY: RRule.YEARLY,
};

/** Dias máximos de cada mês quando fevereiro pode ser bissexto. */
const MAX_DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

const ALL_MONTHS: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const RULE_PARTS = new Set([
  'FREQ',
  'INTERVAL',
  'COUNT',
  'UNTIL',
  'BYDAY',
  'BYMONTHDAY',
  'BYMONTH',
  'BYSETPOS',
  'WKST',
]);

/** Ocorrência concreta de uma série. */
export interface Occurrence {
  readonly startAt: number;
  /** UTC ms; para dia inteiro, meia-noite local do dia seguinte ao fim. */
  readonly endAt: number;
  /** Chave estável da ocorrência: início que a regra daria, antes de exceções. */
  readonly recurrenceAt: number;
  readonly allDay: boolean;
}

/** Janela de consulta em UTC ms. */
export interface RecurrenceRange {
  readonly from: number;
  readonly to: number;
}

/** Exceção já carregada pelo serviço (2.1). Campo nulo herda da série. */
export interface SeriesException {
  readonly recurrenceAt: number;
  readonly kind: 'cancelled' | 'override';
  readonly startAt?: number | null;
  readonly endAt?: number | null;
  readonly allDay?: boolean | null;
}

/** Série como o serviço a monta antes de expandir. */
export interface SeriesInput {
  /** Início da primeira ocorrência, UTC ms. */
  readonly startAt: number;
  readonly endAt: number;
  readonly allDay: boolean;
  readonly timeZone: string;
  /** Regra canônica de 6.1; nulo = evento único. */
  readonly rrule: string | null;
  readonly exceptions?: readonly SeriesException[];
}

/** Tetos da seção 6.4 que a expansão respeita. */
export interface RecurrenceLimits {
  readonly maxOccurrences: number;
  readonly maxIterations: number;
  readonly maxCount: number;
  readonly maxRuleLength: number;
  /** Instante de referência para a janela aceita de `UNTIL`. */
  readonly now: number;
}

/** Limites padrão da seção 6.4, ancorados no instante informado. */
export function defaultRecurrenceLimits(now: number): RecurrenceLimits {
  return {
    maxOccurrences: 400,
    maxIterations: 1_000,
    maxCount: 500,
    maxRuleLength: 500,
    now,
  };
}

interface ByDayPart {
  readonly weekday: WeekdayName;
  /** Nulo quando o dia não tem ordinal (`MO`); senão `1..53` ou `-1..-53`. */
  readonly ordinal: number | null;
}

interface RuleParts {
  readonly freq: RuleFrequency;
  readonly interval: number;
  readonly count: number | null;
  readonly until: number | null;
  readonly byDay: readonly ByDayPart[];
  readonly byMonthDay: readonly number[];
  readonly byMonth: readonly number[];
  readonly bySetPos: readonly number[];
  readonly weekStart: WeekdayName | null;
}

interface SeriesGeometry {
  readonly timeZone: string;
  readonly allDay: boolean;
  readonly durationMs: number;
  /** Dias corridos de um evento de dia inteiro (`end_date` inclusivo → ≥ 1). */
  readonly allDayDays: number;
}

function invalidRule(): ValidationError {
  return new ValidationError('Regra de recorrência inválida.');
}

function isWeekdayName(value: string): value is WeekdayName {
  return (
    value === 'MO' ||
    value === 'TU' ||
    value === 'WE' ||
    value === 'TH' ||
    value === 'FR' ||
    value === 'SA' ||
    value === 'SU'
  );
}

function parseInteger(value: string): number {
  if (!/^-?\d{1,6}$/.test(value)) {
    throw invalidRule();
  }
  return Number(value);
}

function parseUntil(value: string): number {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (match === null) {
    throw invalidRule();
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (year < 1000 || month < 1 || month > 12 || date < 1 || date > 31) {
    throw invalidRule();
  }
  if (hour > 23 || minute > 59 || second > 59) {
    throw invalidRule();
  }
  const instant = Date.UTC(year, month - 1, date, hour, minute, second);
  const check = new Date(instant);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== date ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute ||
    check.getUTCSeconds() !== second
  ) {
    throw invalidRule();
  }
  return instant;
}

function shiftYears(instant: number, years: number): number {
  const date = new Date(instant);
  date.setUTCFullYear(date.getUTCFullYear() + years);
  return date.getTime();
}

function parseByDay(value: string): readonly ByDayPart[] {
  const items = value.split(',');
  if (items.length === 0 || items.length > 7) {
    throw invalidRule();
  }
  const seen = new Set<string>();
  const parsed: ByDayPart[] = [];
  for (const item of items) {
    const match = /^(-?\d{1,2})?(MO|TU|WE|TH|FR|SA|SU)$/.exec(item);
    if (match === null) {
      throw invalidRule();
    }
    const day = match[2];
    if (day === undefined || !isWeekdayName(day)) {
      throw invalidRule();
    }
    const ordinalText = match[1];
    let ordinal: number | null = null;
    if (ordinalText !== undefined) {
      ordinal = Number(ordinalText);
      if (ordinal === 0 || Math.abs(ordinal) > 53) {
        throw invalidRule();
      }
    }
    const key = `${String(ordinal ?? '')}${day}`;
    if (seen.has(key)) {
      throw invalidRule();
    }
    seen.add(key);
    parsed.push({ weekday: day, ordinal });
  }
  const order = (part: ByDayPart): number =>
    WEEKDAY_INDEX[part.weekday] * 100 + (part.ordinal ?? 0);
  return parsed.sort((left, right) => order(left) - order(right));
}

function parseNumberList(
  value: string,
  maxItems: number,
  min: number,
  max: number,
  allowZero: boolean,
): readonly number[] {
  const items = value.split(',');
  if (items.length === 0 || items.length > maxItems) {
    throw invalidRule();
  }
  const numbers: number[] = [];
  for (const item of items) {
    const number = parseInteger(item);
    if (number < min || number > max || (!allowZero && number === 0)) {
      throw invalidRule();
    }
    if (numbers.includes(number)) {
      throw invalidRule();
    }
    numbers.push(number);
  }
  return numbers.sort((left, right) => left - right);
}

/**
 * Interpreta e valida a regra pela lista fechada de 6.1. Nunca aceita texto
 * fora do alfabeto e nunca repassa valor do usuário na mensagem de erro.
 */
function parseRule(input: string, limits: RecurrenceLimits): RuleParts {
  if (input.length === 0 || input.length > limits.maxRuleLength) {
    throw invalidRule();
  }
  if (!PRINTABLE_ASCII.test(input) || !ALLOWED_CHARACTERS.test(input)) {
    throw invalidRule();
  }

  let freq: RuleFrequency | null = null;
  let interval = 1;
  let count: number | null = null;
  let until: number | null = null;
  let byDay: readonly ByDayPart[] = [];
  let byMonthDay: readonly number[] = [];
  let byMonth: readonly number[] = [];
  let bySetPos: readonly number[] = [];
  let weekStart: WeekdayName | null = null;
  const seen = new Set<string>();

  for (const segment of input.split(';')) {
    const match = /^([A-Z]+)=(.+)$/.exec(segment);
    if (match === null) {
      throw invalidRule();
    }
    const key = match[1];
    const value = match[2];
    if (key === undefined || value === undefined || !RULE_PARTS.has(key) || seen.has(key)) {
      throw invalidRule();
    }
    seen.add(key);

    switch (key) {
      case 'FREQ': {
        if (value !== 'DAILY' && value !== 'WEEKLY' && value !== 'MONTHLY' && value !== 'YEARLY') {
          throw invalidRule();
        }
        freq = value;
        break;
      }
      case 'INTERVAL': {
        interval = parseInteger(value);
        if (interval < 1 || interval > 366) {
          throw invalidRule();
        }
        break;
      }
      case 'COUNT': {
        count = parseInteger(value);
        if (count < 1 || count > limits.maxCount) {
          throw invalidRule();
        }
        break;
      }
      case 'UNTIL': {
        until = parseUntil(value);
        if (until < shiftYears(limits.now, -5) || until > shiftYears(limits.now, 50)) {
          throw invalidRule();
        }
        break;
      }
      case 'BYDAY': {
        byDay = parseByDay(value);
        break;
      }
      case 'BYMONTHDAY': {
        byMonthDay = parseNumberList(value, 31, -31, 31, false);
        break;
      }
      case 'BYMONTH': {
        byMonth = parseNumberList(value, 12, 1, 12, false);
        break;
      }
      case 'BYSETPOS': {
        bySetPos = parseNumberList(value, 5, -366, 366, false);
        break;
      }
      case 'WKST': {
        if (!isWeekdayName(value)) {
          throw invalidRule();
        }
        weekStart = value;
        break;
      }
      default: {
        throw invalidRule();
      }
    }
  }

  if (freq === null) {
    throw invalidRule();
  }
  if (count !== null && until !== null) {
    throw invalidRule();
  }

  return { freq, interval, count, until, byDay, byMonthDay, byMonth, bySetPos, weekStart };
}

function ruleFromParts(
  parts: RuleParts,
  startWall: number | null,
  untilWall: number | null,
): RRule {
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

/**
 * Valida e devolve a forma canônica da regra (6.1). Usada só na escrita. A ordem
 * das partes é fixa (FREQ, INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH,
 * BYSETPOS, WKST) e valores equivalentes geram o mesmo texto.
 */
export function parseAndCanonicalize(input: string, limits: RecurrenceLimits): string {
  return canonicalText(parseRule(input, limits));
}

/**
 * Teto de candidatos que um período da regra pode produzir. É o que prova que um
 * `BYSETPOS` maior que o período nunca casa: sem essa prova, o `rrule` percorre
 * períodos até o ano 9999 (contrato 6.1 e R1).
 */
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

function geometryOf(series: SeriesInput, timeZone: string): SeriesGeometry {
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

/**
 * Expande a série dentro da janela, aplicando as exceções já carregadas pelo
 * serviço. Devolve no máximo `limits.maxOccurrences` ocorrências e nunca itera
 * mais que `limits.maxIterations` vezes. Estourar o teto não é erro (4.1).
 */
export function expandSeries(
  series: SeriesInput,
  range: RecurrenceRange,
  limits: RecurrenceLimits,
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

  const parts = parseRule(series.rrule, limits);
  if (ruleCannotMatch(parts)) {
    return [];
  }
  const startWall = wallClockAt(series.startAt, timeZone);
  const untilWall = parts.until === null ? null : wallClockAt(parts.until, timeZone);
  if (untilWall !== null && untilWall < startWall) {
    return [];
  }
  const rule = ruleFromParts(parts, startWall, untilWall);
  const searchTo = wallClockAt(range.to, timeZone);
  if (searchTo < startWall) {
    return [];
  }
  const searchFrom = Math.max(
    startWall,
    wallClockAt(range.from, timeZone) - geometry.durationMs - DAY_MS,
  );

  const result: Occurrence[] = [];
  let generated = 0;

  rule.between(new Date(searchFrom), new Date(searchTo), true, (date) => {
    if (generated >= limits.maxOccurrences || generated >= limits.maxIterations) {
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
    return generated < limits.maxOccurrences && generated < limits.maxIterations;
  });

  // Exceção que move para dentro da janela uma ocorrência original de fora: o
  // expansor não a gerou, mas o serviço a carregou (2.1).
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

/**
 * Próxima ocorrência estritamente depois de `instant`, já com exceções. Devolve
 * `null` quando a regra terminou (`COUNT`/`UNTIL`) ou quando não há próxima dentro
 * do horizonte aceito. Usado pela tarefa recorrente rolante (2.4 e S15).
 */
export function nextAfter(
  series: SeriesInput,
  instant: number,
  limits: RecurrenceLimits,
): Occurrence | null {
  validateSeries(series);
  if (!Number.isFinite(instant)) {
    throw new ValidationError('Instante inválido.');
  }
  const timeZone = resolveTimeZone(series.timeZone);
  const geometry = geometryOf(series, timeZone);

  if (series.rrule === null) {
    const occurrence: Occurrence = series.allDay
      ? occurrenceFromWall(wallClockAt(series.startAt, timeZone), geometry)
      : {
          startAt: series.startAt,
          endAt: series.endAt,
          recurrenceAt: series.startAt,
          allDay: false,
        };
    return occurrence.startAt > instant ? occurrence : null;
  }

  const parts = parseRule(series.rrule, limits);
  if (ruleCannotMatch(parts)) {
    return null;
  }
  const startWall = wallClockAt(series.startAt, timeZone);
  const untilWall = parts.until === null ? null : wallClockAt(parts.until, timeZone);
  if (untilWall !== null && untilWall < startWall) {
    return null;
  }
  const rule = ruleFromParts(parts, startWall, untilWall);
  // Não prendemos o cursor ao início: `between` já começa em `dtstart` e assim a
  // primeira ocorrência continua valendo quando `instant` é anterior à série.
  const cursorWall = wallClockAt(instant, timeZone);
  const horizon = untilWall ?? cursorWall + NEXT_HORIZON_MS;
  if (horizon < cursorWall) {
    return null;
  }
  const exceptions = new Map<number, SeriesException>(
    (series.exceptions ?? []).map((exception) => [exception.recurrenceAt, exception]),
  );

  let found: Occurrence | null = null;
  let generated = 0;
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
  return found;
}

/** Contexto necessário para recalcular `COUNT` numa divisão de série. */
export interface SplitAnchor {
  /** Início da série original, UTC ms. */
  readonly startAt: number;
  readonly timeZone: string;
}

export interface SplitRuleResult {
  readonly before: string;
  readonly after: string;
}

/**
 * Divide a regra em "antes do corte" e "a partir do corte" (2.10).
 *
 * A série velha recebe `UNTIL = corte − 1 ms` e perde `COUNT`. A série nova
 * mantém as demais partes; com `COUNT`, o valor é recalculado como
 * `COUNT − ocorrências anteriores ao corte` (o corte continua incluído), e o
 * `UNTIL` original é herdado quando não há `COUNT`.
 *
 * O contrato assinatura `splitRule(rule, cutoff, limits)` não carrega o início da
 * série nem o fuso, mas os dois são indispensáveis para contar as ocorrências.
 * Por isso o quarto parâmetro, opcional só quando a regra não tem `COUNT`.
 */
export function splitRule(
  rule: string,
  cutoff: number,
  limits: RecurrenceLimits,
  anchor?: SplitAnchor,
): SplitRuleResult {
  if (!Number.isFinite(cutoff)) {
    throw new ValidationError('Corte da série inválido.');
  }
  const parts = parseRule(rule, limits);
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
