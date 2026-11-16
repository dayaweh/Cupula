import { LIMITS } from '@cupula/contracts';
import {
  dayStartMs,
  formatDay,
  instantAtWallClock,
  parseDay,
  resolveTimeZone,
} from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';
import { defaultRecurrenceLimits, parseAndCanonicalize } from '../recurrence.ts';

/**
 * `recurrence[]` do Google ⇄ nosso modelo de série (contrato da fase 3, 2.7 e 2.8).
 *
 * A gramática fechada da fase 2 **não abre**: a regra que vem do Google passa pelo mesmo
 * `parseRruleGrammar`/`parseAndCanonicalize` da escrita local e o que é gravado é a forma
 * canônica. O que não couber vira **modo espelho**, com o motivo fechado que a tabela
 * `calendar_mirror_series` guarda (`reason`), e as ocorrências são materializadas depois.
 *
 * `EXDATE`/`RDATE` são traduzidos na importação: cancelamento vira exceção `cancelled` e
 * `RDATE` vira exceção `override` com `recurrence_at = start_at` = o instante listado. Na
 * exportação, só as exceções `cancelled` viram `EXDATE` — UTC para evento com hora,
 * `VALUE=DATE` para dia inteiro; `RDATE` nunca é emitido (override vai como instância).
 */

/** Motivos de espelho, iguais ao `CHECK` de `calendar_mirror_series` (3.1). */
export const MIRROR_REASONS = [
  'unsupported_freq',
  'unsupported_parts',
  'too_many',
  'multi_rule',
  'exrule',
  'too_many_exceptions',
] as const;
export type MirrorReason = (typeof MIRROR_REASONS)[number];

const MAX_RECURRENCE_LINE = 500;
const MAX_RULE_TEXT = 2_000;
const MAX_RRULE_PART_LENGTH = 500;
const MAX_COMPACT_DATE_TIME = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/u;
const COMPACT_DATE = /^(\d{4})(\d{2})(\d{2})$/u;

/** Exceção derivada de `EXDATE`/`RDATE`; a linha remota não tem identidade própria. */
export interface ImportedRecurrenceException {
  /** Início original da ocorrência (chave `event_exceptions.recurrence_at`). */
  readonly recurrenceAt: number;
  readonly kind: 'cancelled' | 'override';
  /** Só em `RDATE`: o instante listado, que também é o início da ocorrência. */
  readonly startAt: number | null;
}

/** Regra que não cabe na gramática: a série entra em modo espelho (2.8). */
export interface MirrorRecurrence {
  readonly reason: MirrorReason;
  /** Texto cru, ≤ 2 000, para diagnóstico; nunca vai para log nem para a tela. */
  readonly ruleText: string;
}

export type RecurrenceImport =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'rule';
      readonly rrule: string;
      readonly exceptions: readonly ImportedRecurrenceException[];
    }
  | ({ readonly kind: 'mirror' } & MirrorRecurrence);

export interface RecurrenceImportInput {
  /** `recurrence[]` do Google, como veio (cada linha já limitada a 500 no cliente). */
  readonly recurrence: readonly string[];
  readonly allDay: boolean;
  /** Fuso resolvido do evento, usado nas datas sem `TZID` e no dia inteiro. */
  readonly timeZone: string;
  /** Relógio de quem chama: a janela de `UNTIL` é medida contra ele (6.1). */
  readonly now: number;
  /** Teto de exceções da série (padrão: `LIMITS.eventExceptions`). */
  readonly maxExceptions?: number | undefined;
}

interface RecurrenceLine {
  readonly name: 'RRULE' | 'EXDATE' | 'RDATE' | 'EXRULE';
  readonly params: ReadonlyMap<string, string>;
  readonly value: string;
}

const PARAM_NAME = /^[A-Z0-9-]+$/u;
const PRINTABLE_ASCII = /^[\x20-\x7e]+$/u;

function parseLine(line: string): RecurrenceLine | null {
  if (line.length === 0 || line.length > MAX_RECURRENCE_LINE) {
    return null;
  }
  const colon = line.indexOf(':');
  if (colon <= 0) {
    return null;
  }
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = head.split(';');
  const name = parts[0];
  if (name !== 'RRULE' && name !== 'EXDATE' && name !== 'RDATE' && name !== 'EXRULE') {
    return null;
  }
  const params = new Map<string, string>();
  for (const part of parts.slice(1)) {
    const equals = part.indexOf('=');
    if (equals <= 0) {
      return null;
    }
    const key = part.slice(0, equals).toUpperCase();
    const paramValue = part.slice(equals + 1);
    if (!PARAM_NAME.test(key) || paramValue.length === 0 || params.has(key)) {
      return null;
    }
    params.set(key, paramValue);
  }
  return { name, params, value };
}

function mirror(reason: MirrorReason, lines: readonly string[]): RecurrenceImport {
  return { kind: 'mirror', reason, ruleText: lines.join('\n').slice(0, MAX_RULE_TEXT) };
}

/**
 * Motivo do espelho para uma regra que a gramática recusou. A ordem importa: uma regra
 * horária com `BYHOUR` é `unsupported_freq` (a frequência é o que impede o modelo), não
 * `unsupported_parts`.
 */
export function mirrorReasonForRule(rule: string): MirrorReason {
  const upper = rule.toUpperCase();
  if (/(?:^|;)FREQ=(?:HOURLY|MINUTELY|SECONDLY)(?:;|$)/u.test(upper)) {
    return 'unsupported_freq';
  }
  if (/(?:^|;)(?:BYHOUR|BYMINUTE|BYSECOND|BYYEARDAY|BYWEEKNO)=/u.test(upper)) {
    return 'unsupported_parts';
  }
  if (/(?:^|;)COUNT=/u.test(upper) && /(?:^|;)UNTIL=/u.test(upper)) {
    return 'unsupported_parts';
  }
  const count = /(?:^|;)COUNT=(\d{1,6})(?:;|$)/u.exec(upper);
  if (count !== null && Number(count[1]) > LIMITS.rruleCount) {
    return 'too_many';
  }
  const interval = /(?:^|;)INTERVAL=(\d{1,6})(?:;|$)/u.exec(upper);
  if (interval !== null && Number(interval[1]) > 366) {
    return 'too_many';
  }
  return 'unsupported_parts';
}

function compactToDay(value: string): string | null {
  const match = COMPACT_DATE.exec(value);
  if (match === null) {
    return null;
  }
  const day = `${match[1] ?? ''}-${match[2] ?? ''}-${match[3] ?? ''}`;
  try {
    parseDay(day);
    return day;
  } catch {
    return null;
  }
}

interface CompactDateTime {
  /** Relógio de parede expresso como se fosse UTC. */
  readonly wall: number;
  readonly utc: boolean;
}

function compactToDateTime(value: string): CompactDateTime | null {
  const match = MAX_COMPACT_DATE_TIME.exec(value);
  if (match === null) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || date < 1 || date > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }
  const wall = Date.UTC(year, month - 1, date, hour, minute, second);
  const check = new Date(wall);
  const real =
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === date &&
    check.getUTCHours() === hour &&
    check.getUTCMinutes() === minute &&
    check.getUTCSeconds() === second;
  if (!real) {
    return null;
  }
  return { wall, utc: match[7] === 'Z' };
}

function itemInstant(
  item: string,
  params: ReadonlyMap<string, string>,
  allDay: boolean,
  eventTimeZone: string,
): number | null {
  const valueType = params.get('VALUE')?.toUpperCase() ?? null;
  if (valueType !== null && valueType !== 'DATE' && valueType !== 'DATE-TIME') {
    return null;
  }
  if (valueType === 'DATE' || (valueType === null && allDay && COMPACT_DATE.test(item))) {
    const day = compactToDay(item);
    if (day === null) {
      return null;
    }
    const tzid = params.get('TZID');
    return dayStartMs(
      day,
      tzid === undefined ? eventTimeZone : resolveTimeZone(tzid, eventTimeZone),
    );
  }
  const parsed = compactToDateTime(item);
  if (parsed === null) {
    return null;
  }
  if (parsed.utc) {
    return parsed.wall;
  }
  const tzid = params.get('TZID');
  const timeZone = tzid === undefined ? eventTimeZone : resolveTimeZone(tzid, eventTimeZone);
  return instantAtWallClock(parsed.wall, timeZone);
}

function parseExceptionLine(
  line: RecurrenceLine,
  allDay: boolean,
  eventTimeZone: string,
): ImportedRecurrenceException[] | null {
  const exceptions: ImportedRecurrenceException[] = [];
  for (const item of line.value.split(',')) {
    if (item.length === 0) {
      return null;
    }
    const instant = itemInstant(item, line.params, allDay, eventTimeZone);
    if (instant === null) {
      return null;
    }
    exceptions.push(
      line.name === 'EXDATE'
        ? { recurrenceAt: instant, kind: 'cancelled', startAt: null }
        : { recurrenceAt: instant, kind: 'override', startAt: instant },
    );
  }
  return exceptions;
}

/**
 * Interpreta `recurrence[]` do Google. Nunca lança: regra fora da gramática vira
 * `{ kind: 'mirror' }` com o motivo fechado, e `EXDATE`/`RDATE` inválidos também (o item
 * remoto é hostil por definição, 6.3).
 */
export function importRecurrence(input: RecurrenceImportInput): RecurrenceImport {
  const maxExceptions = input.maxExceptions ?? LIMITS.eventExceptions;
  if (input.recurrence.length === 0) {
    return { kind: 'none' };
  }
  // `RRULE` + `EXRULE` + exceções: acima disso nem vale parsear (o corpo já é hostil, 6.3).
  if (input.recurrence.length > maxExceptions + 2) {
    return mirror('too_many_exceptions', input.recurrence);
  }
  const parsed: RecurrenceLine[] = [];
  for (const line of input.recurrence) {
    const entry = parseLine(line);
    if (entry === null) {
      return mirror('unsupported_parts', input.recurrence);
    }
    parsed.push(entry);
  }
  const rules = parsed.filter((line) => line.name === 'RRULE');
  if (rules.length > 1) {
    return mirror('multi_rule', input.recurrence);
  }
  if (parsed.some((line) => line.name === 'EXRULE')) {
    return mirror('exrule', input.recurrence);
  }
  const rule = rules[0];
  if (rule === undefined) {
    // Só `RDATE`/`EXDATE` não formam série: o modelo não tem onde pendurar a ocorrência.
    return parsed.some((line) => line.name === 'RDATE' || line.name === 'EXDATE')
      ? mirror('unsupported_parts', input.recurrence)
      : { kind: 'none' };
  }
  if (
    rule.value.length === 0 ||
    rule.value.length > MAX_RRULE_PART_LENGTH ||
    !PRINTABLE_ASCII.test(rule.value) ||
    rule.params.size > 0
  ) {
    return mirror('unsupported_parts', input.recurrence);
  }

  let canonical: string;
  try {
    canonical = parseAndCanonicalize(rule.value, defaultRecurrenceLimits(input.now));
  } catch {
    return mirror(mirrorReasonForRule(rule.value), input.recurrence);
  }

  const exceptions: ImportedRecurrenceException[] = [];
  for (const line of parsed) {
    if (line.name === 'RRULE') {
      continue;
    }
    const entries = parseExceptionLine(line, input.allDay, input.timeZone);
    if (entries === null) {
      return mirror('unsupported_parts', input.recurrence);
    }
    exceptions.push(...entries);
  }
  if (exceptions.length > maxExceptions) {
    return mirror('too_many_exceptions', input.recurrence);
  }
  return { kind: 'rule', rrule: canonical, exceptions };
}

export interface RecurrenceExportInput {
  /** Regra canônica (sem `RRULE:`), ou nulo para evento único. */
  readonly rrule: string | null;
  readonly allDay: boolean;
  readonly timeZone: string;
  /** `recurrence_at` das exceções `cancelled` da série. */
  readonly cancelled: readonly number[];
}

function padded(value: number): string {
  return String(value).padStart(2, '0');
}

/** `AAAAMMDDTHHMMSSZ` em UTC — o formato de `EXDATE` de evento com hora. */
function utcCompact(instant: number): string {
  const date = new Date(instant);
  return `${String(date.getUTCFullYear()).padStart(4, '0')}${padded(date.getUTCMonth() + 1)}${padded(
    date.getUTCDate(),
  )}T${padded(date.getUTCHours())}${padded(date.getUTCMinutes())}${padded(date.getUTCSeconds())}Z`;
}

/**
 * Monta o `recurrence[]` de envio a partir da regra canônica e das exceções canceladas.
 *
 * Devolve `null` para evento único sem exceções. `EXDATE` de evento com hora vai em UTC;
 * de dia inteiro vai como `VALUE=DATE` no fuso do evento. `RDATE` não é emitido — ocorrência
 * alterada é um evento próprio no Google (2.8).
 */
export function buildGoogleRecurrence(input: RecurrenceExportInput): string[] | null {
  const cancelled = [...new Set(input.cancelled)].sort((left, right) => left - right);
  if (cancelled.length > LIMITS.eventExceptions) {
    throw new ValidationError('Série com exceções demais.');
  }
  for (const instant of cancelled) {
    if (!Number.isFinite(instant) || instant < 0) {
      throw new ValidationError('Exceção de série inválida.');
    }
  }
  if (input.rrule === null) {
    if (cancelled.length > 0) {
      throw new ValidationError('Evento único não tem data excluída.');
    }
    return null;
  }
  const rule = input.rrule.startsWith('RRULE:') ? input.rrule.slice('RRULE:'.length) : input.rrule;
  if (rule.length === 0) {
    throw new ValidationError('Regra de recorrência inválida.');
  }
  const lines = [`RRULE:${rule}`];
  for (const instant of cancelled) {
    if (input.allDay) {
      const day = formatDay(instant, input.timeZone).replaceAll('-', '');
      lines.push(`EXDATE;VALUE=DATE:${day}`);
    } else {
      lines.push(`EXDATE:${utcCompact(instant)}`);
    }
  }
  return lines;
}
