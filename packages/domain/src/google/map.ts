import { LIMITS, safeEventLink } from '@cupula/contracts';
import type { EventStatus } from '@cupula/contracts';
import {
  addDays,
  allDayRange,
  dayStartMs,
  daysBetween,
  parseDay,
  resolveTimeZone,
  toZonedParts,
  zoneOffsetMs,
} from '../calendar-time.ts';
import type {
  RemoteEvent,
  RemoteEventBody,
  RemoteEventReminders,
  RemoteEventTime,
} from './client.ts';
import { ValidationError } from '../errors.ts';
import { flattenHtml, truncateText } from './html.ts';
import { buildGoogleRecurrence, importRecurrence } from './recurrence-map.ts';
import type { MirrorReason } from './recurrence-map.ts';

/**
 * Adaptador do evento: Google ⇄ Cúpula (contrato da fase 3, 2.7, 6.3, R10 e S29).
 *
 * É o **único** lugar do domínio que conhece o vocabulário do Google. O que entra é tratado
 * como hostil (6.3): texto sem marcas de direção e sem controle, descrição achatada, link só
 * `https`, id validado, data real, duração com teto, lembretes com teto. O que não couber é
 * pulado com motivo fechado — nunca derruba a página nem ecoa o valor recebido.
 *
 * Regras finas que o teste cobra:
 *
 * - `end.date` do Google é **exclusivo**; nosso `end_date` é inclusivo. Zero dias no Google
 *   (`end.date == start.date`) vira um dia e é contado.
 * - O instante de evento com hora vem do **offset da string**, nunca de `new Date(texto)`
 *   reinterpretado no fuso local; `time_zone` desconhecido cai no fuso do usuário.
 * - `status=cancelled` sem `recurringEventId` é exclusão lógica; com `recurringEventId` é
 *   exceção `cancelled` da série.
 * - `EXDATE`/`RDATE` viram exceções (`recurrence-map.ts`); regra fora da gramática vira
 *   `mirror`.
 * - `hangoutLink` só vira `link_url` se for `https` válido (S29).
 */

const GOOGLE_ID = /^[A-Za-z0-9_@.+-]{1,320}$/u;
const LOCAL_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const ETAG = /^[\x20-\x7e]{1,128}$/u;
const EXTENDED_PROPERTY = /^[A-Za-z0-9_@.+-]{1,64}$/u;
const DIGITS = /^\d{1,20}$/u;
const RFC3339_DATE_TIME =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u;
const BIDI = /[\u202a-\u202e\u2066-\u2069]/gu;
const SINGLE_LINE_SEPARATORS = /[\s\p{Cc}]+/gu;
const MAX_TIMESTAMP = 8_640_000_000_000_000;
const MAX_REMOTE_UPDATED = 64;

function isEventStatus(value: string): value is EventStatus {
  return value === 'confirmed' || value === 'tentative' || value === 'cancelled';
}

/** O que o adaptador precisa saber do contexto local. */
export interface MapContext {
  /** Relógio de quem chama: a janela de `UNTIL` da gramática é medida contra ele. */
  readonly now: number;
  /** `users.timezone`: fallback quando o Google não manda fuso ou manda um que o Node não conhece. */
  readonly fallbackTimeZone: string;
}

/** Contadores que o status mostra sem dizer qual item (2.7). */
export interface MapNotes {
  /** Algum texto passou do teto e foi cortado. */
  readonly truncated: boolean;
  /** Lembretes descartados (método diferente de `popup`, fora de 0–10 080, quarto em diante). */
  readonly remindersDropped: number;
  /** `end.date == start.date` no Google: tratado como um dia. */
  readonly zeroDayAllDay: boolean;
}

/** Campos locais de um evento, já normalizados. */
export interface LocalEventFields {
  readonly title: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly linkUrl: string | null;
  readonly allDay: boolean;
  readonly startAt: number;
  readonly endAt: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly timeZone: string;
  readonly rrule: string | null;
  readonly reminderMinutes: readonly number[] | null;
  readonly status: EventStatus;
}

/** Exceção de série como o adaptador a devolve. */
export interface MappedException {
  /** Id do evento próprio no Google (instância ou evento autônomo); nulo em `EXDATE`/`RDATE`. */
  readonly googleEventId: string | null;
  readonly etag: string | null;
  readonly updatedAt: number | null;
  readonly recurrenceAt: number;
  readonly kind: 'cancelled' | 'override';
  readonly title: string | null;
  readonly description: string | null;
  readonly location: string | null;
  readonly linkUrl: string | null;
  readonly allDay: boolean | null;
  readonly startAt: number | null;
  readonly endAt: number | null;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly timeZone: string | null;
  readonly status: EventStatus | null;
}

/** Resultado do mapeamento de um item remoto. */
export type MappedRemote =
  | { readonly type: 'deleted'; readonly googleEventId: string }
  | {
      readonly type: 'mirror';
      readonly googleEventId: string;
      readonly reason: MirrorReason;
      readonly ruleText: string;
      readonly summary: string;
    }
  | {
      readonly type: 'instance';
      readonly googleEventId: string;
      /** Id da série-mãe (a `recurringEventId` do Google ou o `cupula_exception_of`). */
      readonly recurringEventId: string;
      readonly exception: MappedException;
    }
  | {
      readonly type: 'event';
      readonly googleEventId: string;
      /** Preenchido só na ocorrência materializada de série espelho (2.8). */
      readonly googleRecurringEventId: string | null;
      readonly etag: string | null;
      readonly updatedAt: number | null;
      readonly fields: LocalEventFields;
      readonly exceptions: readonly MappedException[];
      readonly cupulaEventId: string | null;
    };

/** Motivos de pulo do item remoto; nunca inclui o valor recebido. */
export type MapRejectionReason =
  'invalid_id' | 'invalid_time' | 'invalid_duration' | 'invalid_status' | 'unsupported_event_type';

export type MapRemoteResult =
  | { readonly ok: false; readonly reason: MapRejectionReason }
  | { readonly ok: true; readonly mapped: MappedRemote; readonly notes: MapNotes };

/** Entrada da exportação: o que está gravado na linha de `events`. */
export interface LocalEventInput {
  readonly title: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly allDay: boolean;
  readonly startAt: number;
  readonly endAt: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly timeZone: string;
  readonly rrule: string | null;
  readonly status: EventStatus;
  readonly reminderMinutes: readonly number[] | null;
}

export interface RemoteBodyOptions {
  /** `iCalUID` determinístico da criação (2.5); não vai em `PATCH` repetido. */
  readonly iCalUID?: string | undefined;
  /** `recurrence_at` das exceções `cancelled`, para virar `EXDATE` na série inteira. */
  readonly cancelledExceptions?: readonly number[] | undefined;
  /** Série que virou evento único: envia `recurrence: []` para limpar no Google. */
  readonly clearRecurrence?: boolean | undefined;
  readonly extendedProperties?: Readonly<Record<string, string>> | undefined;
}

function notesOf(truncated: boolean, remindersDropped: number, zeroDayAllDay: boolean): MapNotes {
  return { truncated, remindersDropped, zeroDayAllDay };
}

function rejected(reason: MapRejectionReason): MapRemoteResult {
  return { ok: false, reason };
}

function accepted(mapped: MappedRemote, notes: MapNotes): MapRemoteResult {
  return { ok: true, mapped, notes };
}

function isRealDay(day: string): boolean {
  try {
    parseDay(day);
    return true;
  } catch {
    return false;
  }
}

/**
 * Instante de um `dateTime` do Google. Exige offset explícito (`Z` ou `±HH:MM`): sem ele,
 * `Date.parse` usaria o fuso do processo e o evento "andaria" (6.3 e 2.7).
 */
function parseRemoteDateTime(value: string): number | null {
  if (!RFC3339_DATE_TIME.test(value)) {
    return null;
  }
  const instant = Date.parse(value);
  return Number.isFinite(instant) && instant >= 0 && instant <= MAX_TIMESTAMP ? instant : null;
}

function cleanSingleLine(
  value: string,
  max: number,
): { readonly text: string; readonly truncated: boolean } {
  const withoutBidi = value.replace(BIDI, '');
  const collapsed = withoutBidi.replace(SINGLE_LINE_SEPARATORS, ' ').trim();
  return truncateText(collapsed, max);
}

function cleanDescription(value: string): { readonly text: string; readonly truncated: boolean } {
  const flattened = flattenHtml(value, LIMITS.eventDescription + 1);
  return truncateText(flattened, LIMITS.eventDescription);
}

function niceLink(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const safe = safeEventLink(value);
  if (safe === null || !/^https:\/\//iu.test(safe)) {
    return null;
  }
  return safe;
}

function validEtag(value: string | null): string | null {
  return value !== null && ETAG.test(value) ? value : null;
}

function readUpdated(value: string | null): number | null {
  if (value === null || value.length > MAX_REMOTE_UPDATED) {
    return null;
  }
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > MAX_TIMESTAMP) {
    return null;
  }
  return parsed;
}

function readStatus(value: string | null): EventStatus | null {
  if (value === null) {
    return 'confirmed';
  }
  return isEventStatus(value) ? value : null;
}

function mapReminders(reminders: RemoteEventReminders | null): {
  readonly minutes: number[] | null;
  readonly dropped: number;
} {
  if (reminders === null || reminders.useDefault) {
    return { minutes: null, dropped: 0 };
  }
  const read = reminders.overrides.slice(0, 5);
  let dropped = reminders.overrides.length - read.length;
  const seen = new Set<number>();
  const minutes: number[] = [];
  for (const override of read) {
    if (override.method !== 'popup') {
      dropped += 1;
      continue;
    }
    if (
      !Number.isInteger(override.minutes) ||
      override.minutes < 0 ||
      override.minutes > LIMITS.eventReminderMinutes
    ) {
      dropped += 1;
      continue;
    }
    if (seen.has(override.minutes)) {
      continue;
    }
    if (minutes.length >= LIMITS.eventReminders) {
      dropped += 1;
      continue;
    }
    seen.add(override.minutes);
    minutes.push(override.minutes);
  }
  minutes.sort((left, right) => left - right);
  return { minutes: minutes.length === 0 ? null : minutes, dropped };
}

interface ParsedRange {
  readonly allDay: boolean;
  readonly startAt: number;
  readonly endAt: number;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly timeZone: string;
  readonly zeroDay: boolean;
}

type RangeResult =
  | { readonly ok: true; readonly range: ParsedRange }
  | { readonly ok: false; readonly reason: 'invalid_time' | 'invalid_duration' };

function parseRange(
  start: RemoteEventTime | null,
  end: RemoteEventTime | null,
  context: MapContext,
): RangeResult {
  if (start === null || end === null) {
    return { ok: false, reason: 'invalid_time' };
  }
  const zone = resolveTimeZone(
    start.timeZone ?? end.timeZone ?? context.fallbackTimeZone,
    context.fallbackTimeZone,
  );
  const startDay = start.date ?? null;
  const endDay = end.date ?? null;
  if (startDay !== null || endDay !== null) {
    if (startDay === null || endDay === null || !isRealDay(startDay) || !isRealDay(endDay)) {
      return { ok: false, reason: 'invalid_time' };
    }
    const span = daysBetween(startDay, endDay);
    if (span < 0) {
      return { ok: false, reason: 'invalid_time' };
    }
    if (span + 1 > LIMITS.eventDurationDays) {
      return { ok: false, reason: 'invalid_duration' };
    }
    const inclusiveEnd = span === 0 ? startDay : addDays(endDay, -1);
    const range = allDayRange(startDay, inclusiveEnd, zone);
    if (range.endAt <= range.startAt) {
      return { ok: false, reason: 'invalid_time' };
    }
    return {
      ok: true,
      range: {
        allDay: true,
        startAt: range.startAt,
        endAt: range.endAt,
        startDate: startDay,
        endDate: inclusiveEnd,
        timeZone: zone,
        zeroDay: span === 0,
      },
    };
  }
  const startDateTime = start.dateTime ?? null;
  const endDateTime = end.dateTime ?? null;
  if (startDateTime === null || endDateTime === null) {
    return { ok: false, reason: 'invalid_time' };
  }
  const startAt = parseRemoteDateTime(startDateTime);
  const endAt = parseRemoteDateTime(endDateTime);
  if (startAt === null || endAt === null) {
    return { ok: false, reason: 'invalid_time' };
  }
  if (endAt <= startAt) {
    return { ok: false, reason: 'invalid_duration' };
  }
  if (endAt - startAt > LIMITS.eventDurationDays * 24 * 60 * 60 * 1_000) {
    return { ok: false, reason: 'invalid_duration' };
  }
  return {
    ok: true,
    range: {
      allDay: false,
      startAt,
      endAt,
      startDate: null,
      endDate: null,
      timeZone: zone,
      zeroDay: false,
    },
  };
}

function dayInstant(value: RemoteEventTime, context: MapContext): number | null {
  if (value.date !== undefined) {
    if (!isRealDay(value.date)) {
      return null;
    }
    const zone = resolveTimeZone(
      value.timeZone ?? context.fallbackTimeZone,
      context.fallbackTimeZone,
    );
    return dayStartMs(value.date, zone);
  }
  if (value.dateTime !== undefined) {
    return parseRemoteDateTime(value.dateTime);
  }
  return null;
}

function readPrivateProperty(
  properties: Readonly<Record<string, string>> | null,
  key: string,
): string | null {
  if (properties === null) {
    return null;
  }
  const value = properties[key];
  if (value === undefined || !EXTENDED_PROPERTY.test(value)) {
    return null;
  }
  return value;
}

function readOriginalStart(properties: Readonly<Record<string, string>> | null): number | null {
  // Propriedade nossa, gravada pelo envio autônomo da exceção (2.8): o evento criado no
  // Google não aceita `originalStartTime` de série, então o instante original viaja aqui.
  const value = readPrivateProperty(properties, 'cupula_original_start');
  if (value === null || !DIGITS.test(value)) {
    return null;
  }
  const instant = Number(value);
  return Number.isSafeInteger(instant) && instant >= 0 && instant <= MAX_TIMESTAMP ? instant : null;
}

interface ExceptionFields {
  readonly title: string | null;
  readonly description: string | null;
  readonly location: string | null;
  readonly linkUrl: string | null;
  readonly allDay: boolean | null;
  readonly startAt: number | null;
  readonly endAt: number | null;
  readonly startDate: string | null;
  readonly endDate: string | null;
  readonly timeZone: string | null;
  readonly truncated: boolean;
}

const EMPTY_EXCEPTION_FIELDS: ExceptionFields = {
  title: null,
  description: null,
  location: null,
  linkUrl: null,
  allDay: null,
  startAt: null,
  endAt: null,
  startDate: null,
  endDate: null,
  timeZone: null,
  truncated: false,
};

type ExceptionFieldsResult =
  | {
      readonly ok: true;
      readonly fields: ExceptionFields;
      readonly startAt: number | null;
    }
  | { readonly ok: false; readonly reason: MapRejectionReason };

function exceptionFields(remote: RemoteEvent, context: MapContext): ExceptionFieldsResult {
  const start = remote.start;
  if (start === null) {
    return { ok: true, fields: EMPTY_EXCEPTION_FIELDS, startAt: null };
  }
  const startAt = dayInstant(start, context);
  if (startAt === null) {
    return { ok: false, reason: 'invalid_time' };
  }
  const allDay = start.date !== undefined;
  const zone = resolveTimeZone(
    start.timeZone ?? context.fallbackTimeZone,
    context.fallbackTimeZone,
  );
  let endAt: number | null = null;
  let endDate: string | null = null;
  const end = remote.end;
  if (end !== null) {
    if (allDay) {
      const endDay = end.date ?? null;
      const startDay = start.date;
      if (endDay === null || !isRealDay(endDay)) {
        return { ok: false, reason: 'invalid_time' };
      }
      const span = daysBetween(startDay, endDay);
      if (span < 0) {
        return { ok: false, reason: 'invalid_time' };
      }
      endDate = span === 0 ? startDay : addDays(endDay, -1);
      endAt = dayStartMs(addDays(endDate, 1), zone);
    } else {
      const endDateTime = end.dateTime ?? null;
      if (endDateTime === null) {
        return { ok: false, reason: 'invalid_time' };
      }
      const instant = parseRemoteDateTime(endDateTime);
      if (instant === null || instant <= startAt) {
        return { ok: false, reason: 'invalid_time' };
      }
      endAt = instant;
    }
  }
  let truncated = false;
  let title: string | null = null;
  if (remote.summary !== null) {
    const cleaned = cleanSingleLine(remote.summary, LIMITS.eventTitle);
    title = cleaned.text;
    truncated = cleaned.truncated;
  }
  let description: string | null = null;
  if (remote.description !== null) {
    const cleaned = cleanDescription(remote.description);
    description = cleaned.text;
    truncated = truncated || cleaned.truncated;
  }
  let location: string | null = null;
  if (remote.location !== null) {
    const cleaned = cleanSingleLine(remote.location, LIMITS.eventLocation);
    location = cleaned.text;
    truncated = truncated || cleaned.truncated;
  }
  return {
    ok: true,
    startAt,
    fields: {
      title,
      description,
      location,
      linkUrl: niceLink(remote.hangoutLink),
      allDay,
      startAt,
      endAt,
      startDate: allDay ? (start.date ?? null) : null,
      endDate,
      timeZone: zone,
      truncated,
    },
  };
}

function cancelledException(
  googleEventId: string,
  recurrenceAt: number,
  remote: RemoteEvent,
): MappedException {
  return {
    googleEventId,
    etag: validEtag(remote.etag),
    updatedAt: readUpdated(remote.updated),
    recurrenceAt,
    kind: 'cancelled',
    title: null,
    description: null,
    location: null,
    linkUrl: null,
    allDay: null,
    startAt: null,
    endAt: null,
    startDate: null,
    endDate: null,
    timeZone: null,
    status: null,
  };
}

function overrideException(
  googleEventId: string,
  recurrenceAt: number,
  remote: RemoteEvent,
  fields: ExceptionFields,
  status: EventStatus | null,
): MappedException {
  return {
    googleEventId,
    etag: validEtag(remote.etag),
    updatedAt: readUpdated(remote.updated),
    recurrenceAt,
    kind: 'override',
    title: fields.title,
    description: fields.description,
    location: fields.location,
    linkUrl: fields.linkUrl,
    allDay: fields.allDay,
    startAt: fields.startAt,
    endAt: fields.endAt,
    startDate: fields.startDate,
    endDate: fields.endDate,
    timeZone: fields.timeZone,
    status,
  };
}

function recurrenceException(
  recurrenceAt: number,
  kind: 'cancelled' | 'override',
  startAt: number | null,
): MappedException {
  return {
    googleEventId: null,
    etag: null,
    updatedAt: null,
    recurrenceAt,
    kind,
    title: null,
    description: null,
    location: null,
    linkUrl: null,
    allDay: null,
    startAt,
    endAt: null,
    startDate: null,
    endDate: null,
    timeZone: null,
    status: null,
  };
}

function mapAsEvent(
  remote: RemoteEvent,
  context: MapContext,
  forceOccurrence: boolean,
): MapRemoteResult {
  if (!GOOGLE_ID.test(remote.id)) {
    return rejected('invalid_id');
  }
  const id = remote.id;
  const eventType = remote.eventType ?? 'default';
  if (eventType !== 'default') {
    return rejected('unsupported_event_type');
  }
  const status = readStatus(remote.status);
  if (status === null) {
    return rejected('invalid_status');
  }
  const cancelled = status === 'cancelled';
  const rawRecurringEventId = remote.recurringEventId;
  if (rawRecurringEventId !== null && !GOOGLE_ID.test(rawRecurringEventId)) {
    return rejected('invalid_id');
  }
  const properties = remote.extendedProperties;
  const cupulaEventIdValue = readPrivateProperty(properties, 'cupula_event_id');
  const cupulaEventId =
    cupulaEventIdValue !== null && LOCAL_ID.test(cupulaEventIdValue) ? cupulaEventIdValue : null;

  if (cancelled && rawRecurringEventId === null) {
    // O guia do Google: cancelado sem `recurringEventId` é evento apagado.
    return accepted({ type: 'deleted', googleEventId: id }, notesOf(false, 0, false));
  }

  if (!forceOccurrence && rawRecurringEventId !== null) {
    const originalStart = remote.originalStartTime;
    if (originalStart === null) {
      return rejected('invalid_time');
    }
    const recurrenceAt = dayInstant(originalStart, context);
    if (recurrenceAt === null) {
      return rejected('invalid_time');
    }
    if (cancelled) {
      return accepted(
        {
          type: 'instance',
          googleEventId: id,
          recurringEventId: rawRecurringEventId,
          exception: cancelledException(id, recurrenceAt, remote),
        },
        notesOf(false, 0, false),
      );
    }
    const fields = exceptionFields(remote, context);
    if (!fields.ok) {
      return rejected(fields.reason);
    }
    return accepted(
      {
        type: 'instance',
        googleEventId: id,
        recurringEventId: rawRecurringEventId,
        exception: overrideException(id, recurrenceAt, remote, fields.fields, status),
      },
      notesOf(fields.fields.truncated, 0, false),
    );
  }

  if (!forceOccurrence) {
    const exceptionOf = readPrivateProperty(properties, 'cupula_exception_of');
    if (exceptionOf !== null && GOOGLE_ID.test(exceptionOf)) {
      if (cancelled) {
        return accepted({ type: 'deleted', googleEventId: id }, notesOf(false, 0, false));
      }
      const fields = exceptionFields(remote, context);
      if (!fields.ok || fields.startAt === null) {
        return rejected('invalid_time');
      }
      const recurrenceAt = readOriginalStart(properties) ?? fields.startAt;
      return accepted(
        {
          type: 'instance',
          googleEventId: id,
          recurringEventId: exceptionOf,
          exception: overrideException(id, recurrenceAt, remote, fields.fields, status),
        },
        notesOf(fields.fields.truncated, 0, false),
      );
    }
  }

  const range = parseRange(remote.start, remote.end, context);
  if (!range.ok) {
    return rejected(range.reason);
  }
  const title = remote.summary === null ? null : cleanSingleLine(remote.summary, LIMITS.eventTitle);
  let truncated = title?.truncated ?? false;
  const titleText = title?.text ?? '';
  let description: string | null = null;
  if (remote.description !== null) {
    const cleaned = cleanDescription(remote.description);
    description = cleaned.text;
    truncated = truncated || cleaned.truncated;
  }
  let location: string | null = null;
  if (remote.location !== null) {
    const cleaned = cleanSingleLine(remote.location, LIMITS.eventLocation);
    location = cleaned.text;
    truncated = truncated || cleaned.truncated;
  }
  const reminders = mapReminders(remote.reminders);
  const recurrence = importRecurrence({
    recurrence: remote.recurrence ?? [],
    allDay: range.range.allDay,
    timeZone: range.range.timeZone,
    now: context.now,
  });
  if (recurrence.kind === 'mirror') {
    return accepted(
      {
        type: 'mirror',
        googleEventId: id,
        reason: recurrence.reason,
        ruleText: recurrence.ruleText,
        summary: titleText,
      },
      notesOf(truncated, reminders.dropped, range.range.zeroDay),
    );
  }
  const exceptions =
    recurrence.kind === 'rule'
      ? recurrence.exceptions.map((exception) =>
          recurrenceException(exception.recurrenceAt, exception.kind, exception.startAt),
        )
      : [];
  return accepted(
    {
      type: 'event',
      googleEventId: id,
      googleRecurringEventId: forceOccurrence ? rawRecurringEventId : null,
      etag: validEtag(remote.etag),
      updatedAt: readUpdated(remote.updated),
      fields: {
        title: titleText,
        description,
        location,
        linkUrl: niceLink(remote.hangoutLink),
        allDay: range.range.allDay,
        startAt: range.range.startAt,
        endAt: range.range.endAt,
        startDate: range.range.startDate,
        endDate: range.range.endDate,
        timeZone: range.range.timeZone,
        rrule: recurrence.kind === 'rule' ? recurrence.rrule : null,
        reminderMinutes: reminders.minutes,
        status,
      },
      exceptions,
      cupulaEventId,
    },
    notesOf(truncated, reminders.dropped, range.range.zeroDay),
  );
}

/**
 * Mapeia um item remoto para o modelo local. `recurringEventId` vira `instance` (exceção da
 * série); regra fora da gramática vira `mirror` com o motivo fechado.
 */
export function fromRemoteEvent(remote: RemoteEvent, context: MapContext): MapRemoteResult {
  return mapAsEvent(remote, context, false);
}

/** Nome alternativo usado na descrição do contrato ("RemoteEvent → campos locais"). */
export const mapRemoteEvent = fromRemoteEvent;

/**
 * Mapeia uma ocorrência de série espelho como **evento local independente** (`rrule` nulo e
 * `google_recurring_event_id` preenchido), que é o que a materialização do 2.8 grava.
 */
export function mapRemoteOccurrence(remote: RemoteEvent, context: MapContext): MapRemoteResult {
  return mapAsEvent(remote, context, true);
}

function padded(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/** `dateTime` RFC 3339 com o offset do fuso do evento (o Google aceita e o instante manda). */
export function formatGoogleDateTime(
  instant: number,
  timeZone: string,
): { readonly dateTime: string; readonly timeZone: string } {
  const zone = resolveTimeZone(timeZone);
  const parts = toZonedParts(instant, zone);
  const offset = zoneOffsetMs(instant, zone);
  const sign = offset < 0 ? '-' : '+';
  const absolute = Math.abs(offset);
  const hours = Math.floor(absolute / 3_600_000);
  const minutes = Math.floor((absolute % 3_600_000) / 60_000);
  const dateTime = `${String(parts.year).padStart(4, '0')}-${padded(parts.month)}-${padded(
    parts.day,
  )}T${padded(parts.hour)}:${padded(parts.minute)}:${padded(parts.second)}${sign}${padded(
    hours,
  )}:${padded(minutes)}`;
  return { dateTime, timeZone: zone };
}

function eventTimes(
  input: LocalEventInput,
  timeZone: string,
): { readonly start: RemoteEventTime; readonly end: RemoteEventTime } {
  if (input.allDay) {
    if (
      input.startDate === null ||
      input.endDate === null ||
      !isRealDay(input.startDate) ||
      !isRealDay(input.endDate)
    ) {
      throw new ValidationError('Evento de dia inteiro sem datas válidas.');
    }
    // `end.date` é exclusivo no Google (2.7): nosso fim inclusivo + 1 dia.
    return {
      start: { date: input.startDate },
      end: { date: addDays(input.endDate, 1) },
    };
  }
  return {
    start: formatGoogleDateTime(input.startAt, timeZone),
    end: formatGoogleDateTime(input.endAt, timeZone),
  };
}

/**
 * Monta o corpo de escrita a partir da linha local (2.7). Só os campos que modelamos vão no
 * `PATCH`: `attendees`, `conferenceData` e `attachments` não aparecem e o Google os preserva.
 *
 * `description` e `location` vão sempre (nulos limpam); `recurrence` só quando há regra ou
 * exceção, salvo `clearRecurrence`; `reminders` só quando há lembrete — nulo não envia o campo
 * e o evento herda o padrão do calendário do Google.
 */
export function toRemoteEventBody(
  input: LocalEventInput,
  options: RemoteBodyOptions = {},
): RemoteEventBody {
  const timeZone = resolveTimeZone(input.timeZone);
  const times = eventTimes(input, timeZone);
  const recurrence = buildGoogleRecurrence({
    rrule: input.rrule,
    allDay: input.allDay,
    timeZone,
    cancelled: options.cancelledExceptions ?? [],
  });
  const reminderMinutes =
    input.reminderMinutes === null || input.reminderMinutes.length === 0
      ? null
      : input.reminderMinutes;
  const reminders: RemoteEventReminders | null =
    reminderMinutes === null
      ? null
      : {
          useDefault: false,
          overrides: reminderMinutes.map((minutes) => ({ method: 'popup', minutes })),
        };
  return {
    summary: input.title,
    description: input.description,
    location: input.location,
    start: times.start,
    end: times.end,
    status: input.status,
    ...(recurrence !== null
      ? { recurrence }
      : options.clearRecurrence === true
        ? { recurrence: [] }
        : {}),
    ...(reminders === null ? {} : { reminders }),
    ...(options.iCalUID === undefined ? {} : { iCalUID: options.iCalUID }),
    ...(options.extendedProperties === undefined
      ? {}
      : { extendedProperties: { private: options.extendedProperties } }),
  };
}
