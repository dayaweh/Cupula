import { and, asc, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { safeEventLink, LIMITS } from '@cupula/contracts';
import type {
  EventCreateInput,
  EventDetail,
  EventException,
  EventStatus,
  EventSummary,
  EventWriteResult,
} from '@cupula/contracts';
import {
  calendars,
  eventExceptions,
  events,
  newId,
  pages,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  CalendarEvent as EventRow,
  EventException as EventExceptionRow,
  JsonObject,
  JsonValue,
} from '@cupula/db';
import {
  addDays,
  allDayRange,
  assertSupportedTimeZone,
  dayStartMs,
  daysBetween,
  formatDay,
  parseDay,
  resolveTimeZone,
} from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import {
  defaultRecurrenceLimits,
  nextAfter,
  parseAndCanonicalize,
  splitRule,
} from '../recurrence.ts';
import type { Occurrence, SeriesException, SeriesInput } from '../recurrence.ts';
import { toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';

/**
 * Motor das ocorrências de evento (contrato da fase 2, seções 2.1, 2.2, 2.9, 2.10 e 3.4).
 *
 * A série mora em `events`; uma ocorrência alterada ou cancelada mora em
 * `event_exceptions`, identificada por `recurrence_at` (o início que a regra daria).
 * Este módulo concentra o que `events.ts` precisa para escrever: validação da ocorrência
 * contra a regra, conversão de dia inteiro × horário, os três escopos e os dois
 * manipuladores de desfazer sem tabela (`event_series` e `event_delete`).
 *
 * A dependência é de mão única — `events.ts` importa daqui —, o que evita ciclo entre os
 * dois módulos.
 */

const DAY_MS = 24 * 60 * 60 * 1_000;

/** Tipos de log sem tabela própria (3.4). */
export const EVENT_SERIES_TYPE = 'event_series';
export const EVENT_DELETE_TYPE = 'event_delete';
/**
 * Ocorrência alterada (QA-2-15). A exceção não é entidade de topo, mas o desfazer precisa
 * devolver exatamente o estado anterior daquela ocorrência — inclusive remover a exceção
 * criada por um arrasto. Por isso a escrita de `scope=this` tem um retrato próprio.
 */
export const EVENT_OCCURRENCE_TYPE = 'event_occurrence';

/** Campos que uma ocorrência pode sobrescrever (2.1); os demais ficam na série. */
export interface EventPatch {
  readonly calendarId?: string;
  readonly title?: string;
  readonly description?: string | null;
  readonly location?: string | null;
  readonly linkUrl?: string | null;
  readonly allDay?: boolean;
  readonly startAt?: number;
  readonly endAt?: number;
  readonly startDate?: string;
  readonly endDate?: string;
  readonly timeZone?: string;
  readonly travelMinutes?: number | null;
  readonly rrule?: string | null;
  readonly reminderMinutes?: readonly number[] | null;
  readonly pageId?: string | null;
  readonly status?: EventStatus;
}

/** Estado resolvido que vai para a linha de `events`. */
interface EventValues {
  calendarId: string;
  title: string;
  description: string | null;
  location: string | null;
  linkUrl: string | null;
  allDay: boolean;
  startAt: number;
  endAt: number;
  startDate: string | null;
  endDate: string | null;
  timeZone: string;
  travelMinutes: number | null;
  rrule: string | null;
  reminderMinutes: number[] | null;
  pageId: string | null;
  status: EventStatus;
}

interface ResolvedTimes {
  allDay: boolean;
  startAt: number;
  endAt: number;
  startDate: string | null;
  endDate: string | null;
}

interface ExceptionValues {
  kind: 'cancelled' | 'override';
  startAt: number | null;
  endAt: number | null;
  allDay: boolean | null;
  startDate: string | null;
  endDate: string | null;
  title: string | null;
  description: string | null;
  location: string | null;
  linkUrl: string | null;
  timeZone: string | null;
  travelMinutes: number | null;
  status: EventStatus | null;
}

/* ------------------------------------------------------------------------------------------------
 * Leitura de linha e tradução para o contrato
 * ---------------------------------------------------------------------------------------------- */

/** Linha viva do evento; qualquer outro estado é `404` (6.6). */
export function findEventRow(db: CupulaDatabase, userId: string, id: string): EventRow {
  const row = db
    .select()
    .from(events)
    .where(and(scoped(events, userId), eq(events.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError('Evento não encontrado.');
  }
  return row;
}

/** Linha do evento em qualquer estado (inclusive excluída), para retratos de desfazer. */
function eventRowAnyState(db: CupulaDatabase, userId: string, id: string): EventRow | undefined {
  return db
    .select()
    .from(events)
    .where(and(eq(events.userId, userId), eq(events.id, id)))
    .get();
}

/**
 * Revisão otimista (2.8): a escrita carrega a revisão que o cliente leu. Divergiu, a
 * resposta é `409` com a revisão atual e nada é gravado. O `baseRevision` é obrigatório
 * por contrato — ausente é `400`, para cliente novo não escrever por cima.
 */
export function assertBaseRevision(row: EventRow, baseRevision: number): void {
  if (!Number.isInteger(baseRevision) || baseRevision < 1) {
    throw new ValidationError('Revisão base do evento inválida.');
  }
  if (baseRevision !== row.revision) {
    throw new ConflictError('O evento mudou em outra aba. Recarregue antes de salvar.', {
      currentRevision: row.revision,
      updatedAt: row.updatedAt,
    });
  }
}

/** Calendário do usuário que precisa existir e estar vivo (6.6). */
export function findCalendarRow(db: CupulaDatabase, userId: string, id: string): void {
  const row = db
    .select({ id: calendars.id })
    .from(calendars)
    .where(and(scoped(calendars, userId), eq(calendars.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError('Calendário não encontrado.');
  }
}

/** Nota do evento: precisa ser do usuário e estar viva (2.13 e 6.6). */
export function assertLivePage(db: CupulaDatabase, userId: string, pageId: string): void {
  const row = db
    .select({ id: pages.id })
    .from(pages)
    .where(and(scoped(pages, userId), eq(pages.id, pageId)))
    .get();
  if (row === undefined) {
    throw new NotFoundError('Página não encontrada.');
  }
}

export function toEventSummary(row: EventRow): EventSummary {
  return {
    id: row.id,
    calendarId: row.calendarId,
    title: row.title,
    allDay: row.allDay,
    startAt: row.startAt,
    endAt: row.endAt,
    startDate: row.startDate,
    endDate: row.endDate,
    timeZone: row.timeZone,
    rrule: row.rrule,
    status: row.status,
    revision: row.revision,
    origin: row.origin,
    pageId: row.pageId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function toEventException(row: EventExceptionRow): EventException {
  return {
    id: row.id,
    eventId: row.eventId,
    recurrenceAt: row.recurrenceAt,
    kind: row.kind,
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    startDate: row.startDate,
    endDate: row.endDate,
    title: row.title,
    description: row.description,
    location: row.location,
    linkUrl: row.linkUrl,
    timeZone: row.timeZone,
    travelMinutes: row.travelMinutes,
    status: row.status,
  };
}

export function toEventDetail(
  row: EventRow,
  exceptions: readonly EventExceptionRow[],
): EventDetail {
  return {
    ...toEventSummary(row),
    description: row.description,
    location: row.location,
    linkUrl: row.linkUrl,
    travelMinutes: row.travelMinutes,
    reminderMinutes: row.reminderMinutes === null ? null : [...row.reminderMinutes],
    // Bloco de tempo de tarefa (fase 6, 2.7): só saída; a entrada genérica nunca os aceita.
    taskId: row.taskId,
    taskOccurrenceAt: row.taskOccurrenceAt,
    exceptions: exceptions.slice(0, LIMITS.eventExceptions).map(toEventException),
  };
}

/** Exceções vivas da série, na ordem da chave (inclusive excluídas quando pedido). */
function exceptionRows(
  db: CupulaDatabase,
  userId: string,
  eventId: string,
  includeDeleted = false,
): EventExceptionRow[] {
  return db
    .select()
    .from(eventExceptions)
    .where(
      and(
        eq(eventExceptions.userId, userId),
        eq(eventExceptions.eventId, eventId),
        includeDeleted ? undefined : isNull(eventExceptions.deletedAt),
      ),
    )
    .orderBy(asc(eventExceptions.recurrenceAt), asc(eventExceptions.id))
    .all();
}

/**
 * Exceções da janela pedida (ou todas, quando não há janela), com teto de 500.
 *
 * A janela usa `recurrence_at` — a chave original da ocorrência —, com o fim exclusivo
 * como toda consulta por faixa. Quando a leitura pede uma ocorrência específica, ela é
 * incluída mesmo que a exceção a tenha movido para fora da janela.
 */
export function listExceptionRows(
  db: CupulaDatabase,
  userId: string,
  eventId: string,
  window: { from: number; to: number } | null,
  occurrence: number | undefined,
): EventExceptionRow[] {
  return db
    .select()
    .from(eventExceptions)
    .where(
      and(
        eq(eventExceptions.userId, userId),
        eq(eventExceptions.eventId, eventId),
        isNull(eventExceptions.deletedAt),
        window === null
          ? undefined
          : or(
              and(
                gte(eventExceptions.recurrenceAt, window.from),
                lt(eventExceptions.recurrenceAt, window.to),
              ),
              occurrence === undefined ? undefined : eq(eventExceptions.recurrenceAt, occurrence),
            ),
      ),
    )
    .orderBy(asc(eventExceptions.recurrenceAt), asc(eventExceptions.id))
    .limit(LIMITS.eventExceptions)
    .all();
}

/**
 * Exceções vivas de várias séries em **uma** consulta, agrupadas por série e limitadas ao
 * teto de cada uma (2.1). É o caminho do job do horizonte, que antes fazia uma consulta por
 * evento (REV-2-09); o provedor do feed segue o mesmo desenho.
 */
export function listExceptionRowsForEvents(
  db: CupulaDatabase,
  userId: string,
  eventIds: readonly string[],
): Map<string, EventExceptionRow[]> {
  const grouped = new Map<string, EventExceptionRow[]>();
  if (eventIds.length === 0) {
    return grouped;
  }
  const rows = db
    .select()
    .from(eventExceptions)
    .where(
      and(
        eq(eventExceptions.userId, userId),
        inArray(eventExceptions.eventId, [...eventIds]),
        isNull(eventExceptions.deletedAt),
      ),
    )
    .orderBy(
      asc(eventExceptions.eventId),
      asc(eventExceptions.recurrenceAt),
      asc(eventExceptions.id),
    )
    .all();
  for (const row of rows) {
    const list = grouped.get(row.eventId) ?? [];
    if (list.length < LIMITS.eventExceptions) {
      list.push(row);
      grouped.set(row.eventId, list);
    }
  }
  return grouped;
}

function findLiveException(
  db: CupulaDatabase,
  userId: string,
  eventId: string,
  recurrenceAt: number,
): EventExceptionRow | undefined {
  return db
    .select()
    .from(eventExceptions)
    .where(
      and(
        scoped(eventExceptions, userId),
        eq(eventExceptions.eventId, eventId),
        eq(eventExceptions.recurrenceAt, recurrenceAt),
      ),
    )
    .get();
}

/* ------------------------------------------------------------------------------------------------
 * Validação de entrada (defesa em profundidade: a rota já valida com Zod)
 * ---------------------------------------------------------------------------------------------- */

function assertText(value: string, max: number, allowNewlines: boolean): string {
  if (value.length > max) {
    throw new ValidationError('Texto do evento longo demais.');
  }
  const forbidden = allowNewlines ? /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/ : /\p{Cc}/u;
  if (forbidden.test(value)) {
    throw new ValidationError('Caracteres de controle não são aceitos.');
  }
  return value;
}

function normalizedTitle(value: string): string {
  return assertText(value.trim(), LIMITS.eventTitle, false);
}

function normalizedDescription(value: string | null): string | null {
  return value === null ? null : assertText(value, LIMITS.eventDescription, true);
}

function normalizedLocation(value: string | null): string | null {
  return value === null ? null : assertText(value.trim(), LIMITS.eventLocation, false);
}

/** Link do evento: vazio vira nulo; o resto passa por `safeEventLink` (6.3). */
function normalizedLink(value: string | null): string | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const safe = safeEventLink(trimmed);
  if (safe === null) {
    throw new ValidationError('Link inválido: use http ou https.');
  }
  return safe;
}

function assertTravelMinutes(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  if (!Number.isInteger(value) || value < 0 || value > LIMITS.eventTravelMinutes) {
    throw new ValidationError('Tempo de deslocamento inválido.');
  }
  return value;
}

/** Ordena, remove repetição e confere o teto de três offsets (2.11). */
export function normalizeReminderMinutes(value: readonly number[]): number[] {
  if (value.length > LIMITS.eventReminders) {
    throw new ValidationError('No máximo três lembretes por evento.');
  }
  const unique = new Set<number>();
  for (const minutes of value) {
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > LIMITS.eventReminderMinutes) {
      throw new ValidationError('Lembrete inválido.');
    }
    unique.add(minutes);
  }
  return [...unique].sort((left, right) => left - right);
}

/** Valida e devolve a regra canônica (6.1). */
export function canonicalRule(rule: string, now: number): string {
  return parseAndCanonicalize(rule, defaultRecurrenceLimits(now));
}

function assertDayRange(startDate: string, endDate: string): void {
  parseDay(startDate);
  parseDay(endDate);
  const span = daysBetween(startDate, endDate);
  if (span < 0) {
    throw new ValidationError('O fim precisa ser no mesmo dia do início ou depois.');
  }
  if (span + 1 > LIMITS.eventDurationDays) {
    throw new ValidationError('A duração do evento passa de 365 dias.');
  }
}

function assertTimedSpan(startAt: number, endAt: number): void {
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt <= startAt) {
    throw new ValidationError('O fim precisa ser depois do início.');
  }
  if (endAt - startAt > LIMITS.eventDurationDays * DAY_MS) {
    throw new ValidationError('A duração do evento passa de 365 dias.');
  }
}

function resolveCreateTimes(input: {
  readonly allDay: boolean;
  readonly timeZone: string;
  readonly startAt?: number | undefined;
  readonly endAt?: number | undefined;
  readonly startDate?: string | undefined;
  readonly endDate?: string | undefined;
}): ResolvedTimes {
  if (input.allDay) {
    if (input.startAt !== undefined || input.endAt !== undefined) {
      throw new ValidationError('Evento de dia inteiro usa datas, não instantes.');
    }
    if (input.startDate === undefined || input.endDate === undefined) {
      throw new ValidationError('Evento de dia inteiro exige startDate e endDate.');
    }
    assertDayRange(input.startDate, input.endDate);
    const range = allDayRange(input.startDate, input.endDate, resolveTimeZone(input.timeZone));
    return { allDay: true, ...range, startDate: input.startDate, endDate: input.endDate };
  }
  if (input.startDate !== undefined || input.endDate !== undefined) {
    throw new ValidationError('Evento com horário usa instantes, não datas.');
  }
  if (input.startAt === undefined || input.endAt === undefined) {
    throw new ValidationError('Evento com horário exige startAt e endAt.');
  }
  assertTimedSpan(input.startAt, input.endAt);
  return {
    allDay: false,
    startAt: input.startAt,
    endAt: input.endAt,
    startDate: null,
    endDate: null,
  };
}

/** Aplica as mudanças de tempo sobre a linha atual, tratando troca de dia inteiro × horário. */
function resolveUpdateTimes(row: EventRow, patch: EventPatch, timeZone: string): ResolvedTimes {
  if ((patch.startAt === undefined) !== (patch.endAt === undefined)) {
    throw new ValidationError('Informe início e fim juntos.');
  }
  if ((patch.startDate === undefined) !== (patch.endDate === undefined)) {
    throw new ValidationError('Informe as duas datas juntas.');
  }
  const allDay = patch.allDay ?? row.allDay;
  const zone = resolveTimeZone(timeZone);

  if (allDay) {
    if (patch.startAt !== undefined || patch.endAt !== undefined) {
      throw new ValidationError('Evento de dia inteiro usa datas, não instantes.');
    }
    let startDate = patch.startDate ?? row.startDate;
    let endDate = patch.endDate ?? row.endDate;
    if (startDate === null || endDate === null) {
      // Troca de horário para dia inteiro sem datas: deriva os dias do intervalo atual.
      startDate = formatDay(row.startAt, zone);
      endDate = formatDay(row.endAt - 1, zone);
    }
    assertDayRange(startDate, endDate);
    const range = allDayRange(startDate, endDate, zone);
    return { allDay: true, ...range, startDate, endDate };
  }

  if (patch.startDate !== undefined || patch.endDate !== undefined) {
    throw new ValidationError('Evento com horário usa instantes, não datas.');
  }
  let startAt = patch.startAt;
  let endAt = patch.endAt;
  if (startAt === undefined || endAt === undefined) {
    if (row.allDay) {
      // Troca de dia inteiro para horário sem instantes: usa a meia-noite local dos dias.
      if (row.startDate === null || row.endDate === null) {
        throw new ValidationError('Evento com horário exige startAt e endAt.');
      }
      const range = allDayRange(row.startDate, row.endDate, zone);
      startAt = range.startAt;
      endAt = range.endAt;
    } else {
      startAt = row.startAt;
      endAt = row.endAt;
    }
  }
  assertTimedSpan(startAt, endAt);
  return { allDay: false, startAt, endAt, startDate: null, endDate: null };
}

/* ------------------------------------------------------------------------------------------------
 * Montagem dos valores da série
 * ---------------------------------------------------------------------------------------------- */

export function createValues(
  db: CupulaDatabase,
  userId: string,
  now: number,
  input: EventCreateInput,
): EventValues {
  findCalendarRow(db, userId, input.calendarId);
  const timeZone = assertSupportedTimeZone(input.timeZone);
  const times = resolveCreateTimes({
    allDay: input.allDay,
    timeZone,
    startAt: input.startAt,
    endAt: input.endAt,
    startDate: input.startDate,
    endDate: input.endDate,
  });
  if (input.pageId !== undefined && input.pageId !== null) {
    assertLivePage(db, userId, input.pageId);
  }
  return {
    calendarId: input.calendarId,
    title: normalizedTitle(input.title),
    description: normalizedDescription(input.description ?? null),
    location: normalizedLocation(input.location ?? null),
    linkUrl: normalizedLink(input.linkUrl ?? null),
    ...times,
    timeZone,
    travelMinutes: assertTravelMinutes(input.travelMinutes ?? null),
    rrule:
      input.rrule === undefined || input.rrule === null ? null : canonicalRule(input.rrule, now),
    reminderMinutes:
      input.reminderMinutes === undefined || input.reminderMinutes === null
        ? null
        : normalizeReminderMinutes(input.reminderMinutes),
    pageId: input.pageId ?? null,
    status: input.status ?? 'confirmed',
  };
}

export function updateValues(
  db: CupulaDatabase,
  userId: string,
  now: number,
  row: EventRow,
  patch: EventPatch,
): EventValues {
  if (patch.calendarId !== undefined && patch.calendarId !== row.calendarId) {
    findCalendarRow(db, userId, patch.calendarId);
  }
  if (patch.pageId !== undefined && patch.pageId !== null) {
    assertLivePage(db, userId, patch.pageId);
  }
  const timeZone =
    patch.timeZone === undefined ? row.timeZone : assertSupportedTimeZone(patch.timeZone);
  const times = resolveUpdateTimes(row, patch, timeZone);
  const rrule =
    patch.rrule === undefined
      ? row.rrule
      : patch.rrule === null
        ? null
        : canonicalRule(patch.rrule, now);
  const reminderMinutes =
    patch.reminderMinutes === undefined
      ? row.reminderMinutes === null
        ? null
        : [...row.reminderMinutes]
      : patch.reminderMinutes === null
        ? null
        : normalizeReminderMinutes(patch.reminderMinutes);
  return {
    calendarId: patch.calendarId ?? row.calendarId,
    title: patch.title === undefined ? row.title : normalizedTitle(patch.title),
    description:
      patch.description === undefined ? row.description : normalizedDescription(patch.description),
    location: patch.location === undefined ? row.location : normalizedLocation(patch.location),
    linkUrl: patch.linkUrl === undefined ? row.linkUrl : normalizedLink(patch.linkUrl),
    ...times,
    timeZone,
    travelMinutes:
      patch.travelMinutes === undefined
        ? row.travelMinutes
        : assertTravelMinutes(patch.travelMinutes),
    rrule,
    reminderMinutes,
    pageId: patch.pageId === undefined ? row.pageId : patch.pageId,
    status: patch.status ?? row.status,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Ocorrências: validação contra a regra
 * ---------------------------------------------------------------------------------------------- */

function seriesOf(row: EventRow, exceptions: readonly SeriesException[] = []): SeriesInput {
  return {
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    timeZone: row.timeZone,
    rrule: row.rrule,
    exceptions,
  };
}

/**
 * Confere que `occurrence` é uma ocorrência da **regra** (sem exceções) e devolve o
 * intervalo original dela. É o que impede exceção órfã (2.1, R6 e S9).
 */
export function assertRuleOccurrence(row: EventRow, occurrence: number, now: number): Occurrence {
  if (!Number.isFinite(occurrence)) {
    throw new ValidationError('Ocorrência inválida.');
  }
  const limits = defaultRecurrenceLimits(now);
  if (row.rrule === null) {
    if (row.startAt !== occurrence) {
      throw new ValidationError('O evento não tem ocorrência nesse instante.');
    }
    return {
      startAt: row.startAt,
      endAt: row.endAt,
      recurrenceAt: row.startAt,
      allDay: row.allDay,
    };
  }
  const found = nextAfter({ ...seriesOf(row), exceptions: [] }, occurrence - 1, limits);
  if (found === null || found.startAt !== occurrence) {
    throw new ValidationError('A ocorrência não pertence à regra do evento.');
  }
  return found;
}

/**
 * Ocorrência efetiva com a exceção aplicada (ou nulo quando cancelada). Precisa do banco
 * porque a exceção não é entidade de topo (3.4) e só existe dentro da série.
 */
export function effectiveOccurrence(
  db: CupulaDatabase,
  row: EventRow,
  occurrence: number,
  now: number,
): Occurrence | null {
  const base = assertRuleOccurrence(row, occurrence, now);
  const exception = findLiveException(db, row.userId, row.id, occurrence);
  return exception === undefined ? base : applyExceptionRow(base, exception, row.timeZone);
}

function applyExceptionRow(
  base: Occurrence,
  exception: EventExceptionRow,
  seriesTimeZone: string,
): Occurrence | null {
  if (exception.kind === 'cancelled') {
    return null;
  }
  const allDay = exception.allDay ?? base.allDay;
  const zone = resolveTimeZone(exception.timeZone ?? seriesTimeZone);
  let startAt = exception.startAt ?? base.startAt;
  if (allDay && exception.startDate !== null) {
    startAt = dayStartMs(exception.startDate, zone);
  }
  let endAt = exception.endAt;
  if (endAt === null && allDay && exception.endDate !== null) {
    endAt = dayStartMs(addDays(exception.endDate, 1), zone);
  }
  return {
    startAt,
    endAt: endAt ?? startAt + (base.endAt - base.startAt),
    recurrenceAt: base.recurrenceAt,
    allDay,
  };
}

/* ------------------------------------------------------------------------------------------------
 * Escopo `this`: uma exceção
 * ---------------------------------------------------------------------------------------------- */

const THIS_FORBIDDEN_FIELDS: readonly (keyof EventPatch)[] = [
  'calendarId',
  'pageId',
  'reminderMinutes',
  'rrule',
];

function emptyExceptionValues(kind: 'cancelled' | 'override'): ExceptionValues {
  return {
    kind,
    startAt: null,
    endAt: null,
    allDay: null,
    startDate: null,
    endDate: null,
    title: null,
    description: null,
    location: null,
    linkUrl: null,
    timeZone: null,
    travelMinutes: null,
    status: null,
  };
}

function exceptionValuesFrom(row: EventExceptionRow): ExceptionValues {
  return {
    kind: 'override',
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    startDate: row.startDate,
    endDate: row.endDate,
    title: row.title,
    description: row.description,
    location: row.location,
    linkUrl: row.linkUrl,
    timeZone: row.timeZone,
    travelMinutes: row.travelMinutes,
    status: row.status,
  };
}

function hasAnyOverride(values: ExceptionValues): boolean {
  return Object.entries(values).some(
    ([key, value]) => key !== 'kind' && value !== null && value !== undefined,
  );
}

function timeFieldsTouched(patch: EventPatch): boolean {
  return (
    patch.allDay !== undefined ||
    patch.startAt !== undefined ||
    patch.endAt !== undefined ||
    patch.startDate !== undefined ||
    patch.endDate !== undefined
  );
}

/**
 * Monta os campos da exceção de `scope=this`. Campo não enviado herda o que já estava na
 * exceção (ou a série); nulo também herda, como manda a 3.1.
 */
function buildThisValues(
  row: EventRow,
  base: Occurrence,
  existing: EventExceptionRow | undefined,
  patch: EventPatch,
): ExceptionValues {
  for (const field of THIS_FORBIDDEN_FIELDS) {
    if (patch[field] !== undefined) {
      throw new ValidationError('Este campo é da série; altere com o escopo "todos".');
    }
  }
  const values =
    existing === undefined ? emptyExceptionValues('override') : exceptionValuesFrom(existing);
  const zone = resolveTimeZone(patch.timeZone ?? existing?.timeZone ?? row.timeZone);

  if (timeFieldsTouched(patch)) {
    const allDay = patch.allDay ?? existing?.allDay ?? base.allDay;
    if ((patch.startAt === undefined) !== (patch.endAt === undefined)) {
      throw new ValidationError('Informe início e fim juntos.');
    }
    if ((patch.startDate === undefined) !== (patch.endDate === undefined)) {
      throw new ValidationError('Informe as duas datas juntas.');
    }
    if (allDay) {
      if (patch.startAt !== undefined || patch.endAt !== undefined) {
        throw new ValidationError('Evento de dia inteiro usa datas, não instantes.');
      }
      const startInstant = existing?.startAt ?? base.startAt;
      const endInstant = existing?.endAt ?? base.endAt;
      const startDate = patch.startDate ?? existing?.startDate ?? formatDay(startInstant, zone);
      const endDate = patch.endDate ?? existing?.endDate ?? formatDay(endInstant - 1, zone);
      assertDayRange(startDate, endDate);
      const range = allDayRange(startDate, endDate, zone);
      values.allDay = true;
      values.startDate = startDate;
      values.endDate = endDate;
      values.startAt = range.startAt;
      values.endAt = range.endAt;
    } else {
      if (patch.startDate !== undefined || patch.endDate !== undefined) {
        throw new ValidationError('Evento com horário usa instantes, não datas.');
      }
      const startAt = patch.startAt ?? existing?.startAt ?? base.startAt;
      const endAt = patch.endAt ?? existing?.endAt ?? startAt + (base.endAt - base.startAt);
      assertTimedSpan(startAt, endAt);
      values.allDay = false;
      values.startAt = startAt;
      values.endAt = endAt;
      values.startDate = null;
      values.endDate = null;
    }
  }

  if (patch.title !== undefined) {
    values.title = normalizedTitle(patch.title);
  }
  if (patch.description !== undefined) {
    values.description = normalizedDescription(patch.description);
  }
  if (patch.location !== undefined) {
    values.location = normalizedLocation(patch.location);
  }
  if (patch.linkUrl !== undefined) {
    values.linkUrl = normalizedLink(patch.linkUrl);
  }
  if (patch.timeZone !== undefined) {
    values.timeZone = assertSupportedTimeZone(patch.timeZone);
  }
  if (patch.travelMinutes !== undefined) {
    values.travelMinutes = assertTravelMinutes(patch.travelMinutes);
  }
  if (patch.status !== undefined) {
    values.status = patch.status;
  }
  return values;
}

function bumpRevision(db: CupulaDatabase, row: EventRow, now: number): number {
  const revision = row.revision + 1;
  db.update(events)
    .set({ revision, ...touch(now) })
    .where(and(eq(events.userId, row.userId), eq(events.id, row.id)))
    .run();
  return revision;
}

function writeException(
  db: CupulaDatabase,
  userId: string,
  now: number,
  eventId: string,
  recurrenceAt: number,
  existing: EventExceptionRow | undefined,
  values: ExceptionValues,
): void {
  if (!hasAnyOverride(values) && values.kind === 'override') {
    // Sem nenhum campo próprio a ocorrência volta a herdar a série: a exceção some.
    // `cancelled` não tem campos por definição e continua gravada (3.1).
    if (existing !== undefined) {
      db.update(eventExceptions)
        .set(softDelete(now))
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, existing.id)))
        .run();
    }
    return;
  }
  if (existing === undefined) {
    // Teto de exceções por série (6.4): a leitura carrega no máximo 500.
    const total = db
      .select({ n: sql<number>`count(*)` })
      .from(eventExceptions)
      .where(
        and(
          eq(eventExceptions.userId, userId),
          eq(eventExceptions.eventId, eventId),
          isNull(eventExceptions.deletedAt),
        ),
      )
      .get();
    if ((total?.n ?? 0) >= LIMITS.eventExceptions) {
      throw new ConflictError('Limite de exceções desta série atingido.');
    }
    db.insert(eventExceptions)
      .values({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        eventId,
        recurrenceAt,
        ...values,
      })
      .run();
    return;
  }
  db.update(eventExceptions)
    .set({ ...values, ...touch(now) })
    .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, existing.id)))
    .run();
}

/** Escrita de uma ocorrência (`scope=this`). */
export function writeOccurrenceThis(
  db: CupulaDatabase,
  ctx: Ctx,
  row: EventRow,
  patch: EventPatch,
  occurrence: number,
): EventWriteResult {
  const now = ctx.now();
  const base = assertRuleOccurrence(row, occurrence, now);
  const existing = findLiveException(db, ctx.userId, row.id, occurrence);
  const values = buildThisValues(row, base, existing, patch);
  writeException(db, ctx.userId, now, row.id, occurrence, existing, values);
  const revision = bumpRevision(db, row, now);
  return { eventId: row.id, revision, split: null };
}

/** "Apagar só este": grava uma exceção cancelada (2.10). */
export function cancelOccurrenceThis(
  db: CupulaDatabase,
  ctx: Ctx,
  row: EventRow,
  occurrence: number,
): EventWriteResult {
  const now = ctx.now();
  assertRuleOccurrence(row, occurrence, now);
  const existing = findLiveException(db, ctx.userId, row.id, occurrence);
  writeException(
    db,
    ctx.userId,
    now,
    row.id,
    occurrence,
    existing,
    emptyExceptionValues('cancelled'),
  );
  const revision = bumpRevision(db, row, now);
  return { eventId: row.id, revision, split: null };
}

/* ------------------------------------------------------------------------------------------------
 * Escopo `following`: divisão da série
 * ---------------------------------------------------------------------------------------------- */

export function seriesEntityId(oldEventId: string, newEventId: string, occurrence: number): string {
  return `${oldEventId}:${newEventId}:${String(occurrence)}`;
}

export interface SeriesEntityId {
  readonly oldEventId: string;
  readonly newEventId: string;
  /**
   * Ocorrência do corte: as exceções a partir dela são as que a divisão move. Nulo em
   * entradas de histórico gravadas antes de a ocorrência entrar no `entityId`.
   */
  readonly occurrence: number | null;
}

export function parseSeriesEntityId(entityId: string): SeriesEntityId {
  const parts = entityId.split(':');
  const [oldEventId, newEventId, occurrenceText] = parts;
  if (
    (parts.length !== 2 && parts.length !== 3) ||
    oldEventId === undefined ||
    newEventId === undefined ||
    oldEventId.length === 0 ||
    newEventId.length === 0
  ) {
    throw new ValidationError('Retrato da série inválido.');
  }
  if (parts.length === 2) {
    // Entrada antiga (`<velho>:<novo>`): sem o corte, o desfazer religa as exceções todas.
    return { oldEventId, newEventId, occurrence: null };
  }
  if (occurrenceText === undefined || !/^\d{1,17}$/.test(occurrenceText)) {
    throw new ValidationError('Retrato da série inválido.');
  }
  return { oldEventId, newEventId, occurrence: Number(occurrenceText) };
}

function seriesDates(
  occurrence: Occurrence,
  timeZone: string,
): { startDate: string; endDate: string } | null {
  if (!occurrence.allDay) {
    return null;
  }
  const zone = resolveTimeZone(timeZone);
  return {
    startDate: formatDay(occurrence.startAt, zone),
    endDate: formatDay(occurrence.endAt - 1, zone),
  };
}

function insertSeries(
  db: CupulaDatabase,
  userId: string,
  now: number,
  id: string,
  values: EventValues,
  revision: number,
  deletedAt: number | null,
): void {
  db.insert(events)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      deletedAt,
      revision,
      origin: 'local',
      ...values,
    })
    .run();
}

/**
 * Divide a série em `occurrence`: a velha termina em `occurrence − 1 ms` e a nova começa
 * nela, recebendo as exceções a partir do corte (2.10). A edição pedida aplica-se à nova.
 */
export function splitSeriesForUpdate(
  db: CupulaDatabase,
  core: Core,
  ctx: Ctx,
  row: EventRow,
  patch: EventPatch,
  occurrence: number,
  newEventId: string,
): EventWriteResult {
  if (row.rrule === null) {
    throw new ValidationError('Evento único não tem ocorrências seguintes.');
  }
  const now = ctx.now();
  const base = assertRuleOccurrence(row, occurrence, now);
  const limits = defaultRecurrenceLimits(now);
  const { before, after } = splitRule(row.rrule, occurrence, limits, {
    startAt: row.startAt,
    timeZone: row.timeZone,
  });
  const dates = seriesDates(base, row.timeZone);
  const draft: EventRow = {
    ...row,
    id: newEventId,
    startAt: base.startAt,
    endAt: base.endAt,
    allDay: base.allDay,
    startDate: dates?.startDate ?? null,
    endDate: dates?.endDate ?? null,
    rrule: after,
    revision: 1,
    deletedAt: null,
  };
  const values = updateValues(db, ctx.userId, now, draft, patch);

  db.update(events)
    .set({ rrule: before, revision: row.revision + 1, ...touch(now) })
    .where(and(eq(events.userId, ctx.userId), eq(events.id, row.id)))
    .run();
  insertSeries(db, ctx.userId, now, newEventId, values, 1, null);
  db.update(eventExceptions)
    .set({ eventId: newEventId, ...touch(now) })
    .where(
      and(
        scoped(eventExceptions, ctx.userId),
        eq(eventExceptions.eventId, row.id),
        gte(eventExceptions.recurrenceAt, occurrence),
      ),
    )
    .run();

  const inserted = eventRowAnyState(db, ctx.userId, newEventId);
  if (inserted !== undefined) {
    core.syncSearch(ctx.userId, 'event', newEventId, toJsonObject(inserted));
  }
  return {
    eventId: newEventId,
    revision: 1,
    split: { oldEventId: row.id, newEventId },
  };
}

/**
 * "Apagar este e os próximos": a série velha termina antes do corte e a parte nova nasce
 * já excluída, com as exceções que caíram junto. O desfazer `event_series` devolve a regra
 * antiga e ressuscita as exceções.
 */
export function splitSeriesForDelete(
  db: CupulaDatabase,
  ctx: Ctx,
  row: EventRow,
  occurrence: number,
  newEventId: string,
): EventWriteResult {
  if (row.rrule === null) {
    throw new ValidationError('Evento único não tem ocorrências seguintes.');
  }
  const now = ctx.now();
  const base = assertRuleOccurrence(row, occurrence, now);
  const limits = defaultRecurrenceLimits(now);
  const { before, after } = splitRule(row.rrule, occurrence, limits, {
    startAt: row.startAt,
    timeZone: row.timeZone,
  });
  const dates = seriesDates(base, row.timeZone);
  const draft: EventRow = {
    ...row,
    id: newEventId,
    startAt: base.startAt,
    endAt: base.endAt,
    allDay: base.allDay,
    startDate: dates?.startDate ?? null,
    endDate: dates?.endDate ?? null,
    rrule: after,
    revision: 1,
    deletedAt: null,
  };
  const values = updateValues(db, ctx.userId, now, draft, {});

  db.update(events)
    .set({ rrule: before, revision: row.revision + 1, ...touch(now) })
    .where(and(eq(events.userId, ctx.userId), eq(events.id, row.id)))
    .run();
  insertSeries(db, ctx.userId, now, newEventId, values, 1, now);
  db.update(eventExceptions)
    .set({ eventId: newEventId, ...softDelete(now) })
    .where(
      and(
        scoped(eventExceptions, ctx.userId),
        eq(eventExceptions.eventId, row.id),
        gte(eventExceptions.recurrenceAt, occurrence),
      ),
    )
    .run();
  return {
    eventId: row.id,
    revision: row.revision + 1,
    split: { oldEventId: row.id, newEventId },
  };
}

/* ------------------------------------------------------------------------------------------------
 * Exclusão da série inteira
 * ---------------------------------------------------------------------------------------------- */

/** Soft delete da série e das exceções vivas; a busca do evento sai do índice. */
export function deleteWholeSeries(
  db: CupulaDatabase,
  core: Core,
  ctx: Ctx,
  row: EventRow,
): EventWriteResult {
  const now = ctx.now();
  db.update(events)
    .set({ revision: row.revision + 1, ...softDelete(now) })
    .where(and(eq(events.userId, ctx.userId), eq(events.id, row.id)))
    .run();
  db.update(eventExceptions)
    .set(softDelete(now))
    .where(and(scoped(eventExceptions, ctx.userId), eq(eventExceptions.eventId, row.id)))
    .run();
  core.syncSearch(ctx.userId, 'event', row.id, null);
  return { eventId: row.id, revision: row.revision + 1, split: null };
}

/* ------------------------------------------------------------------------------------------------
 * Desfazer sem tabela (2.9)
 * ---------------------------------------------------------------------------------------------- */

function readNullableString(snapshot: JsonObject, key: string): string | null {
  const value = snapshot[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new ValidationError('Retrato da série inválido.');
  }
  return value;
}

function readIdList(snapshot: JsonObject, key: string): string[] {
  const value = snapshot[key];
  if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
    throw new ValidationError('Retrato da série inválido.');
  }
  return value.filter((item): item is string => typeof item === 'string');
}

/**
 * Retrato da divisão de série (2.9): `{ oldEventId, newEventId, oldUntil, movedExceptionIds }`.
 *
 * - `oldUntil` guarda a regra **inteira** da série velha antes da divisão, e não só o
 *   `UNTIL`: a divisão troca `COUNT` por `UNTIL`, então sem a regra completa não há como
 *   voltar (o nome segue o contrato, o conteúdo é o que o desfazer precisa).
 * - `newEventId` é nulo antes da divisão; o id real vai no `entityId` composto
 *   (`<velho>:<novo>:<ocorrência>`), porque o retrato precisa ser determinístico antes e
 *   depois da escrita para o desfazer conseguir comparar.
 * - `movedExceptionIds` é o conjunto de exceções que a divisão leva para a série nova —
 *   as da série **velha** com `recurrenceAt >= occurrence` antes da escrita, e as da série
 *   nova (inclusive excluídas pela divisão de "apagar este e os próximos") depois. É o mesmo
 *   conjunto de linhas: a divisão só muda `event_id` e, no caso da exclusão, `deleted_at`
 *   (REV-2-14). O desfazer religa só estes ids.
 * - `oldRevision`/`newRevision` guardam as revisões das duas séries: editar qualquer uma
 *   depois da divisão invalida o desfazer com `409`, em vez de apagar a edição (SEG-2-05).
 */
function seriesSnapshot(
  db: CupulaDatabase,
  userId: string,
  oldEventId: string,
  newEventId: string,
  occurrence: number | null,
): JsonObject {
  const oldRow = eventRowAnyState(db, userId, oldEventId);
  const newRow = eventRowAnyState(db, userId, newEventId);
  const movedIds = (): string[] => {
    if (newRow !== undefined) {
      // Depois da divisão: as mesmas linhas, agora na série nova (a de "apagar" nasce excluída).
      return exceptionRows(db, userId, newEventId, true).map((row) => row.id);
    }
    if (occurrence === null) {
      // Retrato antigo (sem o corte) tomado antes da escrita: só existe com a série nova.
      return [];
    }
    // Antes da divisão: as exceções vivas que estão no corte ou depois dele.
    return db
      .select({ id: eventExceptions.id })
      .from(eventExceptions)
      .where(
        and(
          scoped(eventExceptions, userId),
          eq(eventExceptions.eventId, oldEventId),
          gte(eventExceptions.recurrenceAt, occurrence),
        ),
      )
      .orderBy(asc(eventExceptions.id))
      .all()
      .map((row) => row.id);
  };
  return {
    oldEventId,
    newEventId: newRow === undefined ? null : newEventId,
    oldUntil: oldRow?.rrule ?? null,
    // As revisões entram no retrato para o desfazer perceber edição posterior em qualquer
    // das duas séries: sem elas, desfazer a divisão apagava a edição feita na série nova,
    // sem `409` (SEG-2-05).
    oldRevision: oldRow?.revision ?? null,
    newRevision: newRow?.revision ?? null,
    movedExceptionIds: movedIds().sort((left, right) => left.localeCompare(right)),
  };
}

export const eventSeriesUndo: UndoHandler = {
  type: EVENT_SERIES_TYPE,
  snapshot(db, userId, entityId) {
    const { oldEventId, newEventId, occurrence } = parseSeriesEntityId(entityId);
    return seriesSnapshot(db, userId, oldEventId, newEventId, occurrence);
  },
  restore(db, userId, entityId, snapshot, now) {
    const { oldEventId, newEventId, occurrence } = parseSeriesEntityId(entityId);
    const oldRule = readNullableString(snapshot, 'oldUntil');
    db.update(events)
      .set({ rrule: oldRule, ...touch(now) })
      .where(and(eq(events.userId, userId), eq(events.id, oldEventId)))
      .run();
    if (occurrence === null) {
      // Entrada antiga (sem o corte no `entityId`): volta tudo o que está na série nova.
      db.update(eventExceptions)
        .set({ eventId: oldEventId, deletedAt: null, ...touch(now) })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.eventId, newEventId)))
        .run();
    } else {
      // Só as exceções que a divisão levou (ou apagou junto) voltam para a série velha e vivas.
      for (const exceptionId of readIdList(snapshot, 'movedExceptionIds')) {
        db.update(eventExceptions)
          .set({ eventId: oldEventId, deletedAt: null, ...touch(now) })
          .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
          .run();
      }
    }
    // A série nova deixa de existir para todos os efeitos.
    db.update(events)
      .set(softDelete(now))
      .where(and(eq(events.userId, userId), eq(events.id, newEventId)))
      .run();
  },
  resync(db, userId, entityId, _snapshot, core) {
    const { oldEventId, newEventId } = parseSeriesEntityId(entityId);
    // A série velha volta a valer: o documento antigo é regravado a partir da linha atual.
    const oldRow = eventRowAnyState(db, userId, oldEventId);
    if (oldRow !== undefined) {
      core.syncSearch(userId, 'event', oldEventId, toJsonObject(oldRow));
    }
    // A série nova saiu da lista de eventos vivos: o documento não pode continuar na busca.
    core.syncSearch(userId, 'event', newEventId, null);
  },
};

/**
 * Retrato da exclusão da série: `{ eventId, exceptionIds }`, com as exceções vivas que
 * caíram junto (`exceptionIds` fica vazio depois da exclusão, porque todas foram
 * marcadas como excluídas).
 */
function deleteSnapshot(db: CupulaDatabase, userId: string, eventId: string): JsonObject {
  return {
    eventId,
    exceptionIds: exceptionRows(db, userId, eventId)
      .map((row) => row.id)
      .sort((left, right) => left.localeCompare(right)),
  };
}

export const eventDeleteUndo: UndoHandler = {
  type: EVENT_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return deleteSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    db.update(events)
      .set({ deletedAt: null, ...touch(now) })
      .where(and(eq(events.userId, userId), eq(events.id, entityId)))
      .run();
    for (const exceptionId of readIdList(snapshot, 'exceptionIds')) {
      db.update(eventExceptions)
        .set({ deletedAt: null, ...touch(now) })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    // Apagar tirou o evento do índice; desfazer precisa pôr de volta (REV-2-03).
    const row = eventRowAnyState(db, userId, entityId);
    core.syncSearch(userId, 'event', entityId, row === undefined ? null : toJsonObject(row));
  },
};

/* ------------------------------------------------------------------------------------------------
 * Desfazer de uma ocorrência (QA-2-15)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Id composto da ocorrência alterada: `<eventId>:<recurrenceAt>`. Determinístico antes e
 * depois da escrita, como o da divisão de série — é o que o histórico compara.
 */
export function occurrenceEntityId(eventId: string, occurrence: number): string {
  return `${eventId}:${String(occurrence)}`;
}

export interface OccurrenceEntityRef {
  readonly eventId: string;
  readonly occurrence: number;
}

export function parseOccurrenceEntityId(entityId: string): OccurrenceEntityRef {
  const separator = entityId.lastIndexOf(':');
  const eventId = separator < 0 ? '' : entityId.slice(0, separator);
  const occurrenceText = separator < 0 ? '' : entityId.slice(separator + 1);
  if (eventId.length === 0 || !/^\d{1,17}$/.test(occurrenceText)) {
    throw new ValidationError('Retrato da ocorrência inválido.');
  }
  return { eventId, occurrence: Number(occurrenceText) };
}

function snapshotOfException(row: EventExceptionRow | undefined): JsonObject | null {
  if (row === undefined) return null;
  return {
    kind: row.kind,
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    startDate: row.startDate,
    endDate: row.endDate,
    title: row.title,
    description: row.description,
    location: row.location,
    linkUrl: row.linkUrl,
    timeZone: row.timeZone,
    travelMinutes: row.travelMinutes,
    status: row.status,
  };
}

/**
 * Retrato da ocorrência: a exceção viva daquele `recurrenceAt` (ou `null`, quando a
 * ocorrência ainda é a da série) e a revisão da série. Desfazer remove ou restaura a
 * exceção e devolve a revisão, sem gravar uma segunda mudança (QA-2-15).
 */
function occurrenceSnapshot(db: CupulaDatabase, userId: string, entityId: string): JsonObject {
  const { eventId, occurrence } = parseOccurrenceEntityId(entityId);
  const row = eventRowAnyState(db, userId, eventId);
  return {
    eventId,
    occurrence,
    revision: row?.revision ?? null,
    exception: snapshotOfException(findLiveException(db, userId, eventId, occurrence)),
  };
}

function readExceptionField(snapshot: JsonObject, field: keyof ExceptionValues): JsonValue | null {
  const value = snapshot[field];
  return value === undefined ? null : value;
}

function readExceptionStatus(value: JsonValue | null): EventStatus | null {
  if (value === null) return null;
  if (value === 'confirmed' || value === 'tentative' || value === 'cancelled') return value;
  throw new ValidationError('Retrato da ocorrência inválido.');
}

function readExceptionValues(snapshot: JsonObject): ExceptionValues {
  const kind = snapshot['kind'] === 'cancelled' ? 'cancelled' : 'override';
  const text = (field: keyof ExceptionValues): string | null => {
    const value = readExceptionField(snapshot, field);
    if (value === null) return null;
    if (typeof value !== 'string') throw new ValidationError('Retrato da ocorrência inválido.');
    return value;
  };
  const number = (field: keyof ExceptionValues): number | null => {
    const value = readExceptionField(snapshot, field);
    if (value === null) return null;
    if (typeof value !== 'number') throw new ValidationError('Retrato da ocorrência inválido.');
    return value;
  };
  const boolean = (field: keyof ExceptionValues): boolean | null => {
    const value = readExceptionField(snapshot, field);
    if (value === null) return null;
    if (typeof value !== 'boolean') throw new ValidationError('Retrato da ocorrência inválido.');
    return value;
  };
  const statusValue = readExceptionField(snapshot, 'status');
  return {
    kind,
    startAt: number('startAt'),
    endAt: number('endAt'),
    allDay: boolean('allDay'),
    startDate: text('startDate'),
    endDate: text('endDate'),
    title: text('title'),
    description: text('description'),
    location: text('location'),
    linkUrl: text('linkUrl'),
    timeZone: text('timeZone'),
    travelMinutes: number('travelMinutes'),
    status: readExceptionStatus(statusValue),
  };
}

export const eventOccurrenceUndo: UndoHandler = {
  type: EVENT_OCCURRENCE_TYPE,
  snapshot(db, userId, entityId) {
    return occurrenceSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    const { eventId, occurrence } = parseOccurrenceEntityId(entityId);
    const current = findLiveException(db, userId, eventId, occurrence);
    const before = snapshot['exception'];
    if (before === null || before === undefined) {
      // A ocorrência volta a ser a da série: a exceção criada pelo gesto deixa de existir.
      if (current !== undefined) {
        db.update(eventExceptions)
          .set(softDelete(now))
          .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, current.id)))
          .run();
      }
    } else if (typeof before === 'object' && !Array.isArray(before)) {
      const values = readExceptionValues(before);
      writeException(db, userId, now, eventId, occurrence, current, values);
    } else {
      throw new ValidationError('Retrato da ocorrência inválido.');
    }
    const revision = snapshot['revision'];
    if (typeof revision === 'number') {
      db.update(events)
        .set({ revision, ...touch(now) })
        .where(and(eq(events.userId, userId), eq(events.id, eventId)))
        .run();
    }
  },
};
