import { and, asc, eq, isNull, lte } from 'drizzle-orm';
import { GOOGLE_LIMITS } from '@cupula/contracts';
import type { GoogleErrorCode } from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarOutbox,
  calendars,
  eventExceptions,
  events,
  newId,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CalendarAccount,
  CalendarEvent,
  CalendarOutboxOperation,
  CalendarOutboxRow,
  EventException,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { addDays, daysBetween, formatDay } from '../calendar-time.ts';
import { createGoogleCalendarClient } from '../google/client.ts';
import type { GoogleCalendarClient, RemoteEvent, RemoteEventBody } from '../google/client.ts';
import { GOOGLE_ENDPOINTS } from '../google/endpoints.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { GoogleApiError, googleRetryDelayMs, isTransientGoogleError } from '../google/errors.ts';
import { mapRemoteEvent, toRemoteEventBody } from '../google/map.ts';
import type { LocalEventInput, MappedException } from '../google/map.ts';
import {
  bodyOfContent,
  bodySyncHash,
  contentOfEvent,
  contentSyncHash,
  createGoogleConflictsService,
  eventBody,
  remoteUpdatedOf,
} from './google-conflicts.ts';
import type { GoogleConflictsService } from './google-conflicts.ts';

export interface PushBudget {
  readonly maxOperations?: number | undefined;
  readonly maxMs?: number | undefined;
}

export interface PushOutcome {
  readonly attempted: number;
  readonly pushed: number;
  readonly skipped: number;
  readonly conflicts: number;
  readonly errors: number;
  readonly deferred: number;
  readonly requests: number;
  readonly breakerOpen: boolean;
  readonly busy: boolean;
  readonly accountError: GoogleErrorCode | null;
  readonly exhausted: boolean;
}

export interface OutboxEnqueueInput {
  readonly accountId: string;
  readonly calendarId: string;
  readonly eventId: string;
  readonly operation: CalendarOutboxOperation;
}

export interface GooglePushOptions {
  readonly accessToken: (ctx: Ctx, accountId: string) => Promise<string>;
  readonly conflicts?: GoogleConflictsService | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly client?: GoogleCalendarClient | undefined;
  readonly logger?: Logger | undefined;
  readonly random?: (() => number) | undefined;
  readonly exceptionMode?: 'instance' | 'autonomous' | undefined;
  readonly onAccountError?:
    ((ctx: Ctx, accountId: string, code: GoogleErrorCode) => void) | undefined;
  readonly onItemError?: ((ctx: Ctx, code: GoogleErrorCode) => void) | undefined;
}

export interface GooglePushService {
  enqueue(ctx: Ctx, input: OutboxEnqueueInput): boolean;
  pushOutbox(ctx: Ctx, accountId: string, budget?: PushBudget): Promise<PushOutcome>;
}

const DEFAULT_RUN_MS = 20_000;
const ACCOUNT_ERROR_CODES: ReadonlySet<GoogleErrorCode> = new Set([
  'unauthorized',
  'insufficient_permissions',
  'revoked',
  'not_configured',
]);
const COMPACT_INSTANCE_SUFFIX = /^(?:\d{8}|\d{8}T\d{6}Z)$/u;

function emptyOutcome(overrides: Partial<PushOutcome> = {}): PushOutcome {
  return {
    attempted: 0,
    pushed: 0,
    skipped: 0,
    conflicts: 0,
    errors: 0,
    deferred: 0,
    requests: 0,
    breakerOpen: false,
    busy: false,
    accountError: null,
    exhausted: false,
    ...overrides,
  };
}

function padded(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

function compactUtc(instant: number): string {
  const date = new Date(instant);
  return `${String(date.getUTCFullYear()).padStart(4, '0')}${padded(date.getUTCMonth() + 1)}${padded(
    date.getUTCDate(),
  )}T${padded(date.getUTCHours())}${padded(date.getUTCMinutes())}${padded(date.getUTCSeconds())}Z`;
}

function instanceSuffix(instant: number, allDay: boolean, timeZone: string): string {
  return allDay ? formatDay(instant, timeZone).replaceAll('-', '') : compactUtc(instant);
}

/** O Google nomeia a instância como `"<masterId>_<originalStart>"`. */
function instanceIdOf(seriesId: string, instant: number, allDay: boolean, zone: string): string {
  return `${seriesId}_${instanceSuffix(instant, allDay, zone)}`;
}

function isInstanceOf(seriesId: string | null, eventId: string | null): boolean {
  if (seriesId === null || eventId === null || !eventId.startsWith(`${seriesId}_`)) {
    return false;
  }
  return COMPACT_INSTANCE_SUFFIX.test(eventId.slice(seriesId.length + 1));
}

function uniqueSorted(values: readonly number[]): number[] {
  return [...new Set(values)].sort((left, right) => left - right);
}

export function seriesSyncHash(
  row: CalendarEvent,
  exceptions: readonly EventException[],
): string | null {
  const cancelled = exceptions
    .filter((exception) => exception.kind === 'cancelled')
    .map((exception) => exception.recurrenceAt);
  const autonomous = exceptions
    .filter(
      (exception) =>
        exception.kind === 'override' &&
        exception.googleEventId !== null &&
        !isInstanceOf(row.googleEventId, exception.googleEventId),
    )
    .map((exception) => exception.recurrenceAt);
  try {
    return contentSyncHash(contentOfEvent(row), uniqueSorted([...cancelled, ...autonomous]));
  } catch {
    return null;
  }
}

function occurrenceBase(
  series: CalendarEvent,
  recurrenceAt: number,
): Pick<LocalEventInput, 'startAt' | 'endAt' | 'startDate' | 'endDate'> {
  const startAt = recurrenceAt;
  const endAt = recurrenceAt + (series.endAt - series.startAt);
  if (!series.allDay || series.startDate === null || series.endDate === null) {
    return { startAt, endAt, startDate: series.startDate, endDate: series.endDate };
  }
  const startDate = formatDay(recurrenceAt, series.timeZone);
  return {
    startAt,
    endAt,
    startDate,
    endDate: addDays(startDate, daysBetween(series.startDate, series.endDate)),
  };
}

function exceptionContent(series: CalendarEvent, exception: EventException): LocalEventInput {
  const allDay = exception.allDay ?? series.allDay;
  const timeZone = exception.timeZone ?? series.timeZone;
  const base = occurrenceBase(series, exception.recurrenceAt);
  return {
    title: exception.title ?? series.title,
    description: exception.description ?? series.description,
    location: exception.location ?? series.location,
    allDay,
    startAt: exception.startAt ?? base.startAt,
    endAt: exception.endAt ?? base.endAt,
    startDate: allDay ? (exception.startDate ?? base.startDate) : null,
    endDate: allDay ? (exception.endDate ?? base.endDate) : null,
    timeZone,
    rrule: null,
    status: exception.status ?? 'confirmed',
    reminderMinutes: null,
  };
}

function instanceContent(series: CalendarEvent, mapped: MappedException): LocalEventInput {
  const allDay = mapped.allDay ?? series.allDay;
  const base = occurrenceBase(series, mapped.recurrenceAt);
  return {
    title: mapped.title ?? series.title,
    description: mapped.description ?? series.description,
    location: mapped.location ?? series.location,
    allDay,
    startAt: mapped.startAt ?? base.startAt,
    endAt: mapped.endAt ?? base.endAt,
    startDate: allDay ? (mapped.startDate ?? base.startDate) : null,
    endDate: allDay ? (mapped.endDate ?? base.endDate) : null,
    timeZone: mapped.timeZone ?? series.timeZone,
    rrule: null,
    status: mapped.status ?? 'confirmed',
    reminderMinutes: null,
  };
}

function instanceDivergentFields(
  series: CalendarEvent,
  exception: EventException,
  mapped: MappedException,
): string[] {
  const local = exceptionContent(series, exception);
  const remote = instanceContent(series, mapped);
  const names: string[] = [];
  const add = (name: string, different: boolean): void => {
    if (different && names.length < 24) {
      names.push(name);
    }
  };
  add('title', local.title !== remote.title);
  add('description', (local.description ?? null) !== (remote.description ?? null));
  add('location', (local.location ?? null) !== (remote.location ?? null));
  add('all_day', local.allDay !== remote.allDay);
  add('start_at', local.startAt !== remote.startAt);
  add('end_at', local.endAt !== remote.endAt);
  add('time_zone', local.timeZone !== remote.timeZone);
  add('status', local.status !== remote.status);
  return names;
}

type RowStatus =
  'done' | 'skipped' | 'deferred' | 'failed' | 'conflict' | 'conflict_deferred' | 'account';

interface RoundState {
  readonly accountId: string;
  readonly maxRequests: number;
  readonly deadline: number;
  requests: number;
  rateLimited: number;
  breakerOpen: boolean;
  token: string | null;
  accountError: GoogleErrorCode | null;
  conflicts: number;
  readonly itemErrors: Set<GoogleErrorCode>;
}

function hasBudget(state: RoundState, ctx: Ctx): boolean {
  return !state.breakerOpen && state.requests < state.maxRequests && ctx.now() < state.deadline;
}

function noteRateLimit(state: RoundState): void {
  state.rateLimited += 1;
  if (state.rateLimited >= 2) {
    state.breakerOpen = true;
  }
}

export function createGooglePushService(core: Core, options: GooglePushOptions): GooglePushService {
  const { db } = core;
  const random = options.random ?? Math.random;
  const conflicts = options.conflicts ?? createGoogleConflictsService(core);
  const endpoints = options.endpoints ?? GOOGLE_ENDPOINTS;
  const logger = options.logger;
  const exceptionMode = options.exceptionMode ?? 'instance';
  const client =
    options.client ??
    createGoogleCalendarClient({
      endpoints,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
  const inFlight = new Set<string>();

  function findAccount(ctx: Ctx, accountId: string): CalendarAccount {
    const account = db
      .select()
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, ctx.userId), eq(calendarAccounts.id, accountId)))
      .get();
    if (account === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }
    return account;
  }

  function findEventAnyState(userId: string, eventId: string): CalendarEvent | undefined {
    return db
      .select()
      .from(events)
      .where(and(eq(events.userId, userId), eq(events.id, eventId)))
      .get();
  }

  function findCalendar(userId: string, calendarId: string) {
    return db
      .select()
      .from(calendars)
      .where(and(scoped(calendars, userId), eq(calendars.id, calendarId)))
      .get();
  }

  function findAccountCalendar(userId: string, accountId: string, googleCalendarId: string) {
    return db
      .select()
      .from(calendarAccountCalendars)
      .where(
        and(
          scoped(calendarAccountCalendars, userId),
          eq(calendarAccountCalendars.accountId, accountId),
          eq(calendarAccountCalendars.googleCalendarId, googleCalendarId),
        ),
      )
      .get();
  }

  function liveExceptions(userId: string, eventId: string): EventException[] {
    return db
      .select()
      .from(eventExceptions)
      .where(and(scoped(eventExceptions, userId), eq(eventExceptions.eventId, eventId)))
      .orderBy(asc(eventExceptions.recurrenceAt), asc(eventExceptions.id))
      .all();
  }

  function markDone(row: CalendarOutboxRow, now: number, code: GoogleErrorCode | null): void {
    core.transaction(() => {
      db.update(calendarOutbox)
        .set({ doneAt: now, lastErrorCode: code, ...touch(now) })
        .where(
          and(
            eq(calendarOutbox.userId, row.userId),
            eq(calendarOutbox.id, row.id),
            isNull(calendarOutbox.doneAt),
          ),
        )
        .run();
    });
  }

  function defer(row: CalendarOutboxRow, now: number, code: GoogleErrorCode | null): void {
    const attempts = row.attempts + 1;
    core.transaction(() => {
      db.update(calendarOutbox)
        .set({
          attempts,
          nextAttemptAt: now + googleRetryDelayMs(attempts, random),
          lastErrorCode: code,
          ...touch(now),
        })
        .where(and(eq(calendarOutbox.userId, row.userId), eq(calendarOutbox.id, row.id)))
        .run();
    });
  }

  function retryNextRound(row: CalendarOutboxRow, now: number): void {
    core.transaction(() => {
      db.update(calendarOutbox)
        .set({ nextAttemptAt: now, lastErrorCode: null, ...touch(now) })
        .where(and(eq(calendarOutbox.userId, row.userId), eq(calendarOutbox.id, row.id)))
        .run();
    });
  }

  function saveEventMeta(userId: string, eventId: string, remote: RemoteEvent, hash: string): void {
    core.transaction(() => {
      db.update(events)
        .set({
          googleEventId: remote.id,
          googleEtag: remote.etag,
          externalUpdatedAt: remoteUpdatedOf(remote),
          googleSyncHash: hash,
        })
        .where(and(eq(events.userId, userId), eq(events.id, eventId)))
        .run();
    });
  }

  function saveExceptionMeta(
    userId: string,
    exceptionId: string,
    remote: RemoteEvent,
    hash: string,
    now: number,
  ): void {
    core.transaction(() => {
      db.update(eventExceptions)
        .set({
          googleEventId: remote.id,
          googleEtag: remote.etag,
          googleSyncHash: hash,
          ...touch(now),
        })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    });
  }

  function saveExceptionEtag(userId: string, exceptionId: string, etag: string | null): void {
    core.transaction(() => {
      db.update(eventExceptions)
        .set({ googleEtag: etag })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    });
  }

  function clearExceptionRemote(userId: string, exceptionId: string, now: number): void {
    core.transaction(() => {
      db.update(eventExceptions)
        .set({
          googleEventId: null,
          googleEtag: null,
          googleSyncHash: null,
          ...touch(now),
        })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    });
  }

  function applyRemoteInstance(
    userId: string,
    exceptionId: string,
    mapped: MappedException,
    hash: string | null,
    now: number,
  ): void {
    core.transaction(() => {
      db.update(eventExceptions)
        .set({
          kind: mapped.kind,
          startAt: mapped.startAt,
          endAt: mapped.endAt,
          allDay: mapped.allDay,
          startDate: mapped.startDate,
          endDate: mapped.endDate,
          title: mapped.title,
          description: mapped.description,
          location: mapped.location,
          linkUrl: mapped.linkUrl,
          timeZone: mapped.timeZone,
          status: mapped.status,
          googleEventId: mapped.googleEventId,
          googleEtag: mapped.etag,
          googleSyncHash: hash,
          origin: 'google',
          ...touch(now),
        })
        .where(and(eq(eventExceptions.userId, userId), eq(eventExceptions.id, exceptionId)))
        .run();
    });
  }

  function exceptionNeedsPush(series: CalendarEvent, exception: EventException): boolean {
    if (exception.kind === 'cancelled') {
      return exception.googleEventId !== null;
    }
    if (exception.googleEventId === null) {
      return true;
    }
    return exception.googleSyncHash !== contentSyncHash(exceptionContent(series, exception));
  }

  function eventNeedsPush(row: CalendarEvent, exceptions: readonly EventException[]): boolean {
    if (row.deletedAt !== null) {
      return row.googleEventId !== null;
    }
    if (row.googleEventId === null) {
      return true;
    }
    const hash = seriesSyncHash(row, exceptions);
    if (hash === null || row.googleSyncHash !== hash) {
      return true;
    }
    return exceptions.some((exception) => exceptionNeedsPush(row, exception));
  }

  function enqueue(ctx: Ctx, input: OutboxEnqueueInput): boolean {
    findAccount(ctx, input.accountId);
    const event = findEventAnyState(ctx.userId, input.eventId);
    if (event === undefined) {
      throw new NotFoundError('Evento não encontrado.');
    }
    const exceptions = liveExceptions(ctx.userId, event.id);
    if (!eventNeedsPush(event, exceptions)) {
      return false;
    }
    const now = ctx.now();
    core.transaction(() => {
      const pending = db
        .select()
        .from(calendarOutbox)
        .where(
          and(
            eq(calendarOutbox.userId, ctx.userId),
            eq(calendarOutbox.eventId, event.id),
            isNull(calendarOutbox.doneAt),
          ),
        )
        .get();
      if (pending === undefined) {
        db.insert(calendarOutbox)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            accountId: input.accountId,
            calendarId: input.calendarId,
            eventId: event.id,
            operation: input.operation,
            attempts: 0,
            nextAttemptAt: now,
          })
          .run();
      } else {
        db.update(calendarOutbox)
          .set({
            accountId: input.accountId,
            calendarId: input.calendarId,
            operation: input.operation,
            attempts: 0,
            nextAttemptAt: now,
            lastErrorCode: null,
            deletedAt: null,
            ...touch(now),
          })
          .where(and(eq(calendarOutbox.userId, ctx.userId), eq(calendarOutbox.id, pending.id)))
          .run();
      }
    });
    return true;
  }

  function handleGoogleError(
    state: RoundState,
    row: CalendarOutboxRow,
    error: GoogleApiError,
    now: number,
  ): RowStatus {
    if (ACCOUNT_ERROR_CODES.has(error.code)) {
      state.accountError = error.code;
      return 'account';
    }
    if (error.code === 'rate_limited') {
      noteRateLimit(state);
    }
    if (isTransientGoogleError(error.code) || error.code === 'quota') {
      defer(row, now, error.code);
      return 'deferred';
    }
    logger?.warn('Envio de evento ao Google falhou de forma permanente.', {
      code: error.code,
      status: error.status ?? 0,
    });
    state.itemErrors.add(error.code);
    markDone(row, now, error.code);
    return 'failed';
  }

  async function accessTokenFor(ctx: Ctx, state: RoundState): Promise<string> {
    if (state.token !== null) {
      return state.token;
    }
    const token = await options.accessToken(ctx, state.accountId);
    state.token = token;
    return token;
  }

  type AdoptedEvent =
    | { readonly ok: true; readonly remote: RemoteEvent }
    | { readonly ok: false; readonly reason: 'exhausted' | 'missing' };

  async function adoptByICalUid(
    ctx: Ctx,
    state: RoundState,
    calendarId: string,
    iCalUid: string,
  ): Promise<AdoptedEvent> {
    if (!hasBudget(state, ctx)) {
      return { ok: false, reason: 'exhausted' };
    }
    state.requests += 1;
    const page = await client.listEvents({
      calendarId,
      accessToken: await accessTokenFor(ctx, state),
      iCalUid,
      maxResults: 10,
    });
    const remote = page.items.find((item) => item.iCalUID === iCalUid) ?? null;
    return remote === null ? { ok: false, reason: 'missing' } : { ok: true, remote };
  }

  async function resolvePrecondition(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
    reason: 'precondition_failed' | 'both_changed',
  ): Promise<RowStatus> {
    const now = ctx.now();
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    const remote = await client.getEvent(
      remoteCalendarId,
      event.googleEventId ?? '',
      await accessTokenFor(ctx, state),
    );
    const winner = conflicts.resolve(ctx, {
      accountId: state.accountId,
      calendarId: event.calendarId,
      eventId: event.id,
      googleEventId: event.googleEventId,
      localUpdatedAt: event.updatedAt,
      remoteUpdatedAt: remote === null ? null : remoteUpdatedOf(remote),
      remote,
      reason: remote === null ? 'remote_deleted' : reason,
    });
    if (winner === 'remote') {
      markDone(row, now, null);
      return 'conflict';
    }
    retryNextRound(row, now);
    return 'conflict_deferred';
  }

  async function insertSeries(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
    body: RemoteEventBody,
    hash: string,
  ): Promise<RowStatus> {
    const now = ctx.now();
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    const accessToken = await accessTokenFor(ctx, state);
    try {
      const remote = await client.insertEvent(remoteCalendarId, body, accessToken);
      saveEventMeta(ctx.userId, event.id, remote, hash);
      return 'done';
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 409) {
        // O Google responde `409` quando o evento com o mesmo `iCalUID` já existe.
        const iCalUid = `${event.id}@cupula.local`;
        const adopted = await adoptByICalUid(ctx, state, remoteCalendarId, iCalUid);
        if (!adopted.ok) {
          if (adopted.reason === 'exhausted') {
            return 'deferred';
          }
          markDone(row, now, 'invalid_request');
          return 'failed';
        }
        saveEventMeta(ctx.userId, event.id, adopted.remote, '');
        if (!hasBudget(state, ctx)) {
          return 'deferred';
        }
        state.requests += 1;
        try {
          const patched = await client.patchEvent({
            calendarId: remoteCalendarId,
            eventId: adopted.remote.id,
            body,
            accessToken: await accessTokenFor(ctx, state),
            etag: adopted.remote.etag,
          });
          saveEventMeta(ctx.userId, event.id, patched, hash);
          return 'done';
        } catch (patchError) {
          if (!(patchError instanceof GoogleApiError)) {
            throw patchError;
          }
          if (patchError.status === 412) {
            return resolvePrecondition(
              ctx,
              state,
              row,
              { ...event, googleEventId: adopted.remote.id, googleEtag: adopted.remote.etag },
              remoteCalendarId,
              'precondition_failed',
            );
          }
          return handleGoogleError(state, row, patchError, now);
        }
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  async function patchSeries(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
    body: RemoteEventBody,
    hash: string,
    clearExceptions = false,
  ): Promise<RowStatus | null> {
    const now = ctx.now();
    if (event.googleEventId === null) {
      return insertSeries(ctx, state, row, event, remoteCalendarId, body, hash);
    }
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    try {
      const remote = await client.patchEvent({
        calendarId: remoteCalendarId,
        eventId: event.googleEventId,
        body,
        accessToken: await accessTokenFor(ctx, state),
        etag: event.googleEtag,
      });
      if (clearExceptions) {
        core.transaction(() => {
          db.update(events)
            .set({
              googleEventId: remote.id,
              googleEtag: remote.etag,
              externalUpdatedAt: remoteUpdatedOf(remote),
              googleSyncHash: hash,
            })
            .where(and(eq(events.userId, ctx.userId), eq(events.id, event.id)))
            .run();
          db.update(eventExceptions)
            .set(softDelete(now))
            .where(
              and(eq(eventExceptions.userId, ctx.userId), eq(eventExceptions.eventId, event.id)),
            )
            .run();
        });
      } else {
        saveEventMeta(ctx.userId, event.id, remote, hash);
      }
      return null;
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 412) {
        return resolvePrecondition(ctx, state, row, event, remoteCalendarId, 'precondition_failed');
      }
      if (error.status === 404 || error.status === 410) {
        const winner = conflicts.resolve(ctx, {
          accountId: state.accountId,
          calendarId: event.calendarId,
          eventId: event.id,
          googleEventId: event.googleEventId,
          localUpdatedAt: event.updatedAt,
          remoteUpdatedAt: null,
          remote: null,
          reason: 'remote_deleted',
        });
        if (winner === 'remote') {
          markDone(row, now, null);
          return 'conflict';
        }
        retryNextRound(row, now);
        return 'deferred';
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  async function deleteExceptionRemote(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    exception: EventException,
    remoteCalendarId: string,
  ): Promise<RowStatus | null> {
    if (exception.googleEventId === null) {
      return null;
    }
    const now = ctx.now();
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    try {
      await client.deleteEvent({
        calendarId: remoteCalendarId,
        eventId: exception.googleEventId,
        accessToken: await accessTokenFor(ctx, state),
        etag: exception.googleEtag,
      });
      clearExceptionRemote(ctx.userId, exception.id, now);
      return null;
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 404 || error.status === 410) {
        clearExceptionRemote(ctx.userId, exception.id, now);
        return null;
      }
      if (error.status === 412) {
        if (hasBudget(state, ctx)) {
          state.requests += 1;
          const remote = await client.getEvent(
            remoteCalendarId,
            exception.googleEventId,
            await accessTokenFor(ctx, state),
          );
          if (remote !== null) {
            saveExceptionEtag(ctx.userId, exception.id, remote.etag);
          } else {
            clearExceptionRemote(ctx.userId, exception.id, now);
            return null;
          }
        }
        defer(row, now, null);
        return 'deferred';
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  async function writeAutonomousExdate(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    series: CalendarEvent,
    remoteCalendarId: string,
    exdate: number,
  ): Promise<RowStatus | null> {
    if (series.googleEventId === null) {
      return 'deferred';
    }
    const exceptions = liveExceptions(ctx.userId, series.id);
    const cancelled = exceptions
      .filter((exception) => exception.kind === 'cancelled')
      .map((exception) => exception.recurrenceAt);
    const autonomous = exceptions
      .filter(
        (exception) =>
          exception.kind === 'override' &&
          exception.googleEventId !== null &&
          !isInstanceOf(series.googleEventId, exception.googleEventId),
      )
      .map((exception) => exception.recurrenceAt);
    const all = uniqueSorted([...cancelled, ...autonomous, exdate]);
    const body = bodyOfContent(contentOfEvent(series), { cancelled: all });
    const hash = bodySyncHash(body);
    if (series.googleSyncHash === hash) {
      return null;
    }
    return patchSeries(ctx, state, row, series, remoteCalendarId, body, hash);
  }

  async function pushOverride(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    series: CalendarEvent,
    remoteCalendarId: string,
    exception: EventException,
  ): Promise<RowStatus | null> {
    const now = ctx.now();
    const content = exceptionContent(series, exception);
    let body: RemoteEventBody;
    let hash: string;
    try {
      body = toRemoteEventBody(content);
      hash = contentSyncHash(content);
    } catch {
      markDone(row, now, 'invalid_request');
      return 'failed';
    }
    if (exception.googleEventId !== null && exception.googleSyncHash === hash) {
      return null;
    }

    const autonomous = async (): Promise<RowStatus | null> => {
      const status = await writeAutonomousExdate(
        ctx,
        state,
        row,
        series,
        remoteCalendarId,
        exception.recurrenceAt,
      );
      if (status !== null) {
        return status;
      }
      if (series.googleEventId === null || !hasBudget(state, ctx)) {
        return 'deferred';
      }
      state.requests += 1;
      const standalone = toRemoteEventBody(content, {
        iCalUID: `${exception.id}@cupula.local`,
        extendedProperties: {
          cupula_exception_of: series.googleEventId,
          cupula_original_start: String(exception.recurrenceAt),
        },
      });
      try {
        const remote = await client.insertEvent(
          remoteCalendarId,
          standalone,
          await accessTokenFor(ctx, state),
        );
        saveExceptionMeta(ctx.userId, exception.id, remote, hash, now);
        return null;
      } catch (error) {
        if (!(error instanceof GoogleApiError)) {
          throw error;
        }
        if (error.status === 409) {
          const adopted = await adoptByICalUid(
            ctx,
            state,
            remoteCalendarId,
            `${exception.id}@cupula.local`,
          );
          if (!adopted.ok) {
            if (adopted.reason === 'exhausted') {
              return 'deferred';
            }
            markDone(row, now, 'invalid_request');
            return 'failed';
          }
          saveExceptionMeta(ctx.userId, exception.id, adopted.remote, hash, now);
          return null;
        }
        return handleGoogleError(state, row, error, now);
      }
    };

    if (exceptionMode === 'autonomous') {
      return autonomous();
    }
    if (series.googleEventId === null) {
      return 'deferred';
    }
    const synthesized = exception.googleEventId === null;
    const targetId =
      exception.googleEventId ??
      instanceIdOf(
        series.googleEventId,
        exception.recurrenceAt,
        exception.allDay ?? series.allDay,
        exception.timeZone ?? series.timeZone,
      );
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    try {
      const remote = await client.patchEvent({
        calendarId: remoteCalendarId,
        eventId: targetId,
        body,
        accessToken: await accessTokenFor(ctx, state),
        etag: exception.googleEtag,
      });
      saveExceptionMeta(ctx.userId, exception.id, remote, hash, now);
      return null;
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 404 || error.status === 410 || (synthesized && error.status === 400)) {
        // O `410` de item no Google é "não existe mais", não "syncToken expirou".
        return autonomous();
      }
      if (error.status === 412) {
        if (!hasBudget(state, ctx)) {
          defer(row, now, null);
          return 'deferred';
        }
        state.requests += 1;
        const remote = await client.getEvent(
          remoteCalendarId,
          targetId,
          await accessTokenFor(ctx, state),
        );
        if (remote === null) {
          return autonomous();
        }
        const mapped = mapRemoteEvent(remote, { now, fallbackTimeZone: series.timeZone });
        const mappedFields =
          mapped.ok && mapped.mapped.type === 'instance' ? mapped.mapped.exception : null;
        const winner = conflicts.resolveOccurrence(ctx, {
          accountId: state.accountId,
          calendarId: series.calendarId,
          eventId: series.id,
          googleEventId: targetId,
          localUpdatedAt: exception.updatedAt,
          remoteUpdatedAt: remoteUpdatedOf(remote),
          reason: 'precondition_failed',
          fields:
            mappedFields === null ? [] : instanceDivergentFields(series, exception, mappedFields),
        });
        state.conflicts += 1;
        if (winner === 'remote') {
          if (mappedFields === null) {
            saveExceptionEtag(ctx.userId, exception.id, remote.etag);
            return null;
          }
          let remoteHash: string | null;
          try {
            remoteHash = contentSyncHash(instanceContent(series, mappedFields));
          } catch {
            remoteHash = null;
          }
          applyRemoteInstance(ctx.userId, exception.id, mappedFields, remoteHash, now);
          return null;
        }
        if (!hasBudget(state, ctx)) {
          defer(row, now, null);
          return 'deferred';
        }
        state.requests += 1;
        try {
          const patched = await client.patchEvent({
            calendarId: remoteCalendarId,
            eventId: targetId,
            body,
            accessToken: await accessTokenFor(ctx, state),
            etag: remote.etag,
          });
          saveExceptionMeta(ctx.userId, exception.id, patched, hash, now);
          return null;
        } catch (retryError) {
          if (!(retryError instanceof GoogleApiError)) {
            throw retryError;
          }
          return handleGoogleError(state, row, retryError, now);
        }
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  async function pushExceptions(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    series: CalendarEvent,
    remoteCalendarId: string,
  ): Promise<RowStatus | null> {
    if (series.rrule === null) {
      return null;
    }
    const exceptions = liveExceptions(ctx.userId, series.id);
    for (const exception of exceptions) {
      const current = findEventAnyState(ctx.userId, series.id) ?? series;
      if (exception.kind === 'cancelled') {
        const status = await deleteExceptionRemote(ctx, state, row, exception, remoteCalendarId);
        if (status !== null) {
          return status;
        }
        continue;
      }
      const status = await pushOverride(ctx, state, row, current, remoteCalendarId, exception);
      if (status !== null) {
        return status;
      }
    }
    return null;
  }

  async function processUpsert(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
  ): Promise<RowStatus> {
    const now = ctx.now();
    const exceptions = liveExceptions(ctx.userId, event.id);
    const cancelled = exceptions
      .filter((exception) => exception.kind === 'cancelled')
      .map((exception) => exception.recurrenceAt);
    const autonomous = exceptions
      .filter(
        (exception) =>
          exception.kind === 'override' &&
          exception.googleEventId !== null &&
          !isInstanceOf(event.googleEventId, exception.googleEventId),
      )
      .map((exception) => exception.recurrenceAt);
    const seriesCancelled = uniqueSorted([...cancelled, ...autonomous]);
    // `PATCH` sem `recurrence` mescla e o Google preserva a regra antiga.
    const becameSingle = event.googleEventId !== null && event.rrule === null;
    let body: RemoteEventBody;
    let hash: string;
    try {
      body = eventBody(event, {
        cancelled: becameSingle ? [] : seriesCancelled,
        ...(event.googleEventId === null
          ? {
              iCalUID: `${event.id}@cupula.local`,
              extendedProperties: { cupula_event_id: event.id },
            }
          : {}),
        ...(becameSingle ? { clearRecurrence: true } : {}),
      });
      hash = bodySyncHash(body);
    } catch {
      markDone(row, now, 'invalid_request');
      return 'failed';
    }

    let series = event;
    if (series.googleEventId === null) {
      const status = await insertSeries(ctx, state, row, series, remoteCalendarId, body, hash);
      if (status !== 'done') {
        return status;
      }
      const inserted = findEventAnyState(ctx.userId, series.id);
      if (inserted !== undefined) {
        series = inserted;
      }
    } else if (series.googleSyncHash !== hash) {
      const status = await patchSeries(
        ctx,
        state,
        row,
        series,
        remoteCalendarId,
        body,
        hash,
        becameSingle,
      );
      if (status !== null) {
        return status;
      }
      const patched = findEventAnyState(ctx.userId, series.id);
      if (patched !== undefined) {
        series = patched;
      }
    }

    const status = await pushExceptions(ctx, state, row, series, remoteCalendarId);
    if (status !== null) {
      return status;
    }
    markDone(row, now, null);
    return 'done';
  }

  async function processDelete(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
    event: CalendarEvent,
    remoteCalendarId: string,
  ): Promise<RowStatus> {
    const now = ctx.now();
    if (event.googleEventId === null) {
      markDone(row, now, null);
      return 'skipped';
    }
    if (!hasBudget(state, ctx)) {
      return 'deferred';
    }
    state.requests += 1;
    try {
      await client.deleteEvent({
        calendarId: remoteCalendarId,
        eventId: event.googleEventId,
        accessToken: await accessTokenFor(ctx, state),
        etag: event.googleEtag,
      });
      markDone(row, now, null);
      return 'done';
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 404 || error.status === 410) {
        markDone(row, now, null);
        return 'skipped';
      }
      if (error.status === 412) {
        return resolvePrecondition(ctx, state, row, event, remoteCalendarId, 'precondition_failed');
      }
      return handleGoogleError(state, row, error, now);
    }
  }

  async function processRow(
    ctx: Ctx,
    state: RoundState,
    row: CalendarOutboxRow,
  ): Promise<RowStatus> {
    const before = state.requests;
    const event = findEventAnyState(ctx.userId, row.eventId);
    if (event === undefined) {
      markDone(row, ctx.now(), null);
      return 'skipped';
    }
    const calendar = findCalendar(ctx.userId, row.calendarId);
    if (calendar === undefined || calendar.googleCalendarId === null) {
      markDone(row, ctx.now(), null);
      return 'skipped';
    }
    const accountCalendar = findAccountCalendar(
      ctx.userId,
      state.accountId,
      calendar.googleCalendarId,
    );
    if (accountCalendar === undefined || !accountCalendar.isSelected) {
      markDone(row, ctx.now(), null);
      return 'skipped';
    }

    const status =
      event.deletedAt === null
        ? await processUpsert(ctx, state, row, event, calendar.googleCalendarId)
        : await processDelete(ctx, state, row, event, calendar.googleCalendarId);
    if (status === 'done' && state.requests === before) {
      return 'skipped';
    }
    return status;
  }

  async function pushOutbox(
    ctx: Ctx,
    accountId: string,
    budget: PushBudget = {},
  ): Promise<PushOutcome> {
    if (inFlight.has(accountId)) {
      return emptyOutcome({ busy: true });
    }
    const account = findAccount(ctx, accountId);
    if (account.status !== 'connected' || account.refreshTokenCipher === null) {
      throw new ConflictError('Conecte o Google antes de sincronizar.');
    }
    inFlight.add(accountId);
    const now = ctx.now();
    const state: RoundState = {
      accountId,
      maxRequests: Math.max(1, budget.maxOperations ?? GOOGLE_LIMITS.outboxBatch),
      deadline: now + Math.max(1, budget.maxMs ?? DEFAULT_RUN_MS),
      requests: 0,
      rateLimited: 0,
      breakerOpen: false,
      token: null,
      accountError: null,
      conflicts: 0,
      itemErrors: new Set<GoogleErrorCode>(),
    };

    let attempted = 0;
    let pushed = 0;
    let skipped = 0;
    let conflictsCount = 0;
    let errors = 0;
    let deferred = 0;
    let exhausted = false;

    try {
      const due = db
        .select()
        .from(calendarOutbox)
        .where(
          and(
            scoped(calendarOutbox, ctx.userId),
            eq(calendarOutbox.accountId, accountId),
            isNull(calendarOutbox.doneAt),
            lte(calendarOutbox.nextAttemptAt, now),
          ),
        )
        .orderBy(asc(calendarOutbox.nextAttemptAt), asc(calendarOutbox.id))
        .limit(state.maxRequests)
        .all();

      for (const row of due) {
        if (!hasBudget(state, ctx)) {
          exhausted = true;
          break;
        }
        attempted += 1;
        const status = await processRow(ctx, state, row);
        switch (status) {
          case 'done':
            pushed += 1;
            break;
          case 'skipped':
            skipped += 1;
            break;
          case 'conflict':
            conflictsCount += 1;
            break;
          case 'conflict_deferred':
            conflictsCount += 1;
            deferred += 1;
            break;
          case 'failed':
            errors += 1;
            break;
          case 'account':
            deferred += 1;
            break;
          case 'deferred':
            deferred += 1;
            break;
        }
        if (status === 'account' || state.breakerOpen) {
          break;
        }
      }
    } finally {
      inFlight.delete(accountId);
    }

    if (state.accountError !== null) {
      options.onAccountError?.(ctx, accountId, state.accountError);
    }
    for (const code of state.itemErrors) {
      options.onItemError?.(ctx, code);
    }
    return emptyOutcome({
      attempted,
      pushed,
      skipped,
      conflicts: conflictsCount + state.conflicts,
      errors,
      deferred,
      requests: state.requests,
      breakerOpen: state.breakerOpen,
      accountError: state.accountError,
      exhausted,
    });
  }

  return { enqueue, pushOutbox };
}
