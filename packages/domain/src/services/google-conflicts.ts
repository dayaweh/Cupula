import { and, desc, eq, isNull } from 'drizzle-orm';
import { GOOGLE_LIMITS, googleEventIdSchema } from '@cupula/contracts';
import type {
  GoogleConflict,
  GoogleConflictList,
  GoogleConflictReason,
  GoogleConflictWinner,
  LimitQuery,
} from '@cupula/contracts';
import {
  calendarAccounts,
  calendarOutbox,
  calendarSyncConflicts,
  calendars,
  eventExceptions,
  events,
  newId,
  scoped,
  softDelete,
  touch,
  users,
} from '@cupula/db';
import type { CalendarEvent, EventException } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import type { RemoteEvent, RemoteEventBody, RemoteEventTime } from '../google/client.ts';
import { syncHash } from '../google/hash.ts';
import { mapRemoteEvent, toRemoteEventBody } from '../google/map.ts';
import type { LocalEventFields, LocalEventInput, MappedException } from '../google/map.ts';

export const CONFLICT_MARGIN_MS = 2_000;
const REMOTE_WON_SUMMARY = 'Conflito de sincronização resolvido: versão do Google';
const LOCAL_WON_SUMMARY = 'Conflito de sincronização resolvido: versão da Cúpula';
const MAX_CONFLICT_FIELDS = 24;
const MAX_FIELD_NAME_LENGTH = 40;
const MAX_ETAG_LENGTH = 128;
const PRINTABLE_ETAG = /^[\x20-\x7e]{1,128}$/u;
const MAX_REMOTE_UPDATED_LENGTH = 64;

export interface ConflictDecisionInput {
  readonly localUpdatedAt: number;
  readonly remoteUpdatedAt: number | null;
  readonly reason: GoogleConflictReason;
  readonly remoteDeleted?: boolean | undefined;
}

export interface ConflictDecision {
  readonly winner: GoogleConflictWinner;
  readonly reason: GoogleConflictReason;
}

export function decideConflict(input: ConflictDecisionInput): ConflictDecision {
  if (input.remoteDeleted === true || input.reason === 'remote_deleted') {
    return { winner: 'remote', reason: 'remote_deleted' };
  }
  const remote = input.remoteUpdatedAt;
  if (remote === null) {
    return { winner: 'local', reason: input.reason };
  }
  if (remote > input.localUpdatedAt + CONFLICT_MARGIN_MS) {
    return { winner: 'remote', reason: input.reason };
  }
  if (Math.abs(remote - input.localUpdatedAt) <= CONFLICT_MARGIN_MS) {
    return { winner: 'local', reason: 'tie' };
  }
  return { winner: 'local', reason: input.reason };
}

export function remoteUpdatedOf(remote: RemoteEvent): number | null {
  const value = remote.updated;
  if (value === null || value.length > MAX_REMOTE_UPDATED_LENGTH) {
    return null;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function safeEtag(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return PRINTABLE_ETAG.test(value) ? value.slice(0, MAX_ETAG_LENGTH) : null;
}

export function contentOfEvent(row: CalendarEvent): LocalEventInput {
  return {
    title: row.title,
    description: row.description,
    location: row.location,
    allDay: row.allDay,
    startAt: row.startAt,
    endAt: row.endAt,
    startDate: row.startDate,
    endDate: row.endDate,
    timeZone: row.timeZone,
    rrule: row.rrule,
    status: row.status,
    reminderMinutes: row.reminderMinutes === null ? null : [...row.reminderMinutes],
  };
}

export interface EventBodyOptions {
  readonly cancelled?: readonly number[] | undefined;
  readonly iCalUID?: string | undefined;
  readonly extendedProperties?: Readonly<Record<string, string>> | undefined;
  readonly clearRecurrence?: boolean | undefined;
}

export function bodyOfContent(
  content: LocalEventInput,
  options: EventBodyOptions = {},
): RemoteEventBody {
  return toRemoteEventBody(content, {
    ...(options.cancelled === undefined ? {} : { cancelledExceptions: options.cancelled }),
    ...(options.iCalUID === undefined ? {} : { iCalUID: options.iCalUID }),
    ...(options.extendedProperties === undefined
      ? {}
      : { extendedProperties: options.extendedProperties }),
    ...(options.clearRecurrence === undefined ? {} : { clearRecurrence: options.clearRecurrence }),
  });
}

export function eventBody(row: CalendarEvent, options: EventBodyOptions = {}): RemoteEventBody {
  return bodyOfContent(contentOfEvent(row), options);
}

function hashTime(time: RemoteEventTime): {
  readonly date: string | null;
  readonly dateTime: string | null;
  readonly timeZone: string | null;
} {
  return {
    date: time.date ?? null,
    dateTime: time.dateTime ?? null,
    timeZone: time.timeZone ?? null,
  };
}

export function bodySyncHash(body: RemoteEventBody): string {
  const overrides = body.reminders?.overrides ?? [];
  const minutes =
    body.reminders === undefined || overrides.length === 0
      ? null
      : overrides.map((override) => override.minutes);
  return syncHash({
    summary: body.summary,
    description: body.description,
    location: body.location,
    start: hashTime(body.start),
    end: hashTime(body.end),
    status: body.status,
    recurrence: body.recurrence ?? [],
    reminders: minutes,
  });
}

export function contentSyncHash(
  content: LocalEventInput,
  cancelled: readonly number[] = [],
): string {
  return bodySyncHash(bodyOfContent(content, { cancelled }));
}

export interface ConflictResolutionInput {
  readonly accountId: string;
  readonly calendarId: string;
  readonly eventId: string;
  readonly googleEventId: string | null;
  readonly localUpdatedAt: number;
  readonly remoteUpdatedAt: number | null;
  readonly remote: RemoteEvent | null;
  readonly reason: GoogleConflictReason;
}

export interface OccurrenceConflictInput {
  readonly accountId: string;
  readonly calendarId: string;
  readonly eventId: string;
  readonly googleEventId: string | null;
  readonly localUpdatedAt: number;
  readonly remoteUpdatedAt: number | null;
  readonly reason: GoogleConflictReason;
  readonly fields: readonly string[];
}

export interface GoogleConflictsService {
  resolve(ctx: Ctx, input: ConflictResolutionInput): GoogleConflictWinner;
  resolveOccurrence(ctx: Ctx, input: OccurrenceConflictInput): GoogleConflictWinner;
  conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList;
}

function findEventRow(core: Core, userId: string, eventId: string): CalendarEvent | undefined {
  return core.db
    .select()
    .from(events)
    .where(and(eq(events.userId, userId), eq(events.id, eventId)))
    .get();
}

function fallbackTimeZone(core: Core, userId: string): string {
  const row = core.db
    .select({ timezone: users.timezone })
    .from(users)
    .where(eq(users.id, userId))
    .get();
  return row?.timezone ?? 'America/Sao_Paulo';
}

function liveCancelledExceptions(core: Core, userId: string, eventId: string): EventException[] {
  return core.db
    .select()
    .from(eventExceptions)
    .where(
      and(
        scoped(eventExceptions, userId),
        eq(eventExceptions.eventId, eventId),
        eq(eventExceptions.kind, 'cancelled'),
      ),
    )
    .all();
}

function divergedFields(row: CalendarEvent, fields: LocalEventFields): string[] {
  const names: string[] = [];
  const add = (name: string): void => {
    if (names.length < MAX_CONFLICT_FIELDS && name.length <= MAX_FIELD_NAME_LENGTH) {
      names.push(name);
    }
  };
  if (row.title !== fields.title) add('title');
  if ((row.description ?? null) !== (fields.description ?? null)) add('description');
  if ((row.location ?? null) !== (fields.location ?? null)) add('location');
  if ((row.linkUrl ?? null) !== (fields.linkUrl ?? null)) add('link_url');
  if (row.allDay !== fields.allDay) add('all_day');
  if (row.startAt !== fields.startAt) add('start_at');
  if (row.endAt !== fields.endAt) add('end_at');
  if (row.timeZone !== fields.timeZone) add('time_zone');
  if ((row.rrule ?? null) !== (fields.rrule ?? null)) add('rrule');
  if (row.status !== fields.status) add('status');
  const localReminders = row.reminderMinutes === null ? null : JSON.stringify(row.reminderMinutes);
  const remoteReminders =
    fields.reminderMinutes === null ? null : JSON.stringify(fields.reminderMinutes);
  if (localReminders !== remoteReminders) add('reminder_minutes');
  return names;
}

function cancelledOfExceptions(exceptions: readonly MappedException[]): number[] {
  return exceptions
    .filter((exception) => exception.kind === 'cancelled')
    .map((exception) => exception.recurrenceAt)
    .sort((left, right) => left - right);
}

function hashAfterRemote(
  row: CalendarEvent,
  fields: LocalEventFields,
  cancelled: readonly number[],
): string {
  const content: LocalEventInput = {
    title: fields.title,
    description: fields.description,
    location: fields.location,
    allDay: fields.allDay,
    startAt: fields.startAt,
    endAt: fields.endAt,
    startDate: fields.startDate,
    endDate: fields.endDate,
    timeZone: fields.timeZone,
    rrule: fields.rrule,
    status: fields.status,
    reminderMinutes: fields.reminderMinutes === null ? null : [...fields.reminderMinutes],
  };
  try {
    return contentSyncHash(content, cancelled);
  } catch {
    return row.googleSyncHash ?? '';
  }
}

function markOutboxDone(core: Core, userId: string, eventId: string, now: number): void {
  core.db
    .update(calendarOutbox)
    .set({ doneAt: now, ...touch(now) })
    .where(
      and(
        eq(calendarOutbox.userId, userId),
        eq(calendarOutbox.eventId, eventId),
        isNull(calendarOutbox.doneAt),
      ),
    )
    .run();
}

export function createGoogleConflictsService(core: Core): GoogleConflictsService {
  const { db } = core;

  function applyRemoteWin(
    ctx: Ctx,
    row: CalendarEvent,
    input: ConflictResolutionInput,
    mapped: ReturnType<typeof mapRemoteEvent> | null,
    now: number,
  ): void {
    const remote = input.remote;
    if (remote === null || (mapped !== null && mapped.ok && mapped.mapped.type === 'deleted')) {
      db.update(events)
        .set(softDelete(now))
        .where(and(scoped(events, ctx.userId), eq(events.id, row.id)))
        .run();
      db.update(eventExceptions)
        .set(softDelete(now))
        .where(and(scoped(eventExceptions, ctx.userId), eq(eventExceptions.eventId, row.id)))
        .run();
      markOutboxDone(core, ctx.userId, row.id, now);
      return;
    }
    if (mapped === null || !mapped.ok || mapped.mapped.type !== 'event') {
      db.update(events)
        .set({
          googleEtag: safeEtag(remote.etag) ?? row.googleEtag,
          externalUpdatedAt: remoteUpdatedOf(remote) ?? row.externalUpdatedAt,
        })
        .where(and(scoped(events, ctx.userId), eq(events.id, row.id)))
        .run();
      markOutboxDone(core, ctx.userId, row.id, now);
      return;
    }

    const event = mapped.mapped;
    const fields = event.fields;
    const cancelled = cancelledOfExceptions(event.exceptions);
    const hash = hashAfterRemote(row, fields, cancelled);
    db.update(events)
      .set({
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
        rrule: fields.rrule,
        reminderMinutes: fields.reminderMinutes === null ? null : [...fields.reminderMinutes],
        status: fields.status,
        revision: row.revision + 1,
        googleEtag: event.etag,
        externalUpdatedAt: event.updatedAt,
        googleSyncHash: hash,
        ...(row.deletedAt === null ? {} : { deletedAt: null }),
      })
      .where(and(scoped(events, ctx.userId), eq(events.id, row.id)))
      .run();

    const existing = liveCancelledExceptions(core, ctx.userId, row.id);
    const wanted = new Set(cancelled);
    for (const exception of existing) {
      if (!wanted.has(exception.recurrenceAt)) {
        db.update(eventExceptions)
          .set(softDelete(now))
          .where(and(scoped(eventExceptions, ctx.userId), eq(eventExceptions.id, exception.id)))
          .run();
      }
    }
    const byInstant = new Map(existing.map((exception) => [exception.recurrenceAt, exception]));
    for (const exception of event.exceptions) {
      if (exception.kind !== 'cancelled') {
        continue;
      }
      const current = byInstant.get(exception.recurrenceAt);
      if (current === undefined) {
        db.insert(eventExceptions)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            eventId: row.id,
            recurrenceAt: exception.recurrenceAt,
            kind: 'cancelled',
            googleEventId: exception.googleEventId,
            googleEtag: exception.etag,
            origin: 'google',
          })
          .run();
      } else {
        db.update(eventExceptions)
          .set({
            googleEventId: exception.googleEventId,
            googleEtag: exception.etag,
            origin: 'google',
            ...touch(now),
          })
          .where(and(scoped(eventExceptions, ctx.userId), eq(eventExceptions.id, current.id)))
          .run();
      }
    }
    markOutboxDone(core, ctx.userId, row.id, now);
  }

  function applyLocalWin(ctx: Ctx, row: CalendarEvent, input: ConflictResolutionInput): void {
    const remote = input.remote;
    db.update(events)
      .set({
        ...(remote === null ? {} : { googleEtag: safeEtag(remote.etag) ?? row.googleEtag }),
        externalUpdatedAt: input.remoteUpdatedAt ?? row.externalUpdatedAt,
      })
      .where(and(scoped(events, ctx.userId), eq(events.id, row.id)))
      .run();
  }

  function resolve(ctx: Ctx, input: ConflictResolutionInput): GoogleConflictWinner {
    const row = findEventRow(core, ctx.userId, input.eventId);
    if (row === undefined) {
      return 'remote';
    }
    const calendar = db
      .select({ id: calendars.id })
      .from(calendars)
      .where(and(scoped(calendars, ctx.userId), eq(calendars.id, row.calendarId)))
      .get();
    if (calendar === undefined || calendar.id !== input.calendarId) {
      throw new NotFoundError('Evento não encontrado.');
    }
    const account = db
      .select({ id: calendarAccounts.id })
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, ctx.userId), eq(calendarAccounts.id, input.accountId)))
      .get();
    if (account === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }

    const now = ctx.now();
    const mapped =
      input.remote === null
        ? null
        : mapRemoteEvent(input.remote, {
            now,
            fallbackTimeZone: fallbackTimeZone(core, ctx.userId),
          });
    const remoteDeleted = input.remote === null;
    const decision = decideConflict({
      localUpdatedAt: row.updatedAt,
      remoteUpdatedAt: input.remoteUpdatedAt,
      reason: input.reason,
      remoteDeleted,
    });
    const fields =
      mapped !== null && mapped.ok && mapped.mapped.type === 'event'
        ? divergedFields(row, mapped.mapped.fields)
        : [];
    const remoteStamp = input.remoteUpdatedAt ?? row.externalUpdatedAt ?? row.updatedAt;
    const conflictId = newId();
    const winner = decision.winner;
    const syncCtx: Ctx = { ...ctx, actor: { type: 'sync' } };

    core.mutate(
      syncCtx,
      {
        action: 'update',
        entityType: 'event',
        entityId: row.id,
        summary: winner === 'remote' ? REMOTE_WON_SUMMARY : LOCAL_WON_SUMMARY,
        ...(winner === 'remote' ? {} : { snapshot: () => null }),
        undoable: false,
      },
      () => {
        db.insert(calendarSyncConflicts)
          .values({
            id: conflictId,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            accountId: input.accountId,
            calendarId: row.calendarId,
            eventId: row.id,
            googleEventId: input.googleEventId ?? row.googleEventId,
            localUpdatedAt: row.updatedAt,
            remoteUpdatedAt: remoteStamp,
            winner,
            reason: decision.reason,
            fields,
            resolvedAt: now,
          })
          .run();
        if (winner === 'remote') {
          applyRemoteWin(ctx, row, input, mapped, now);
        } else {
          applyLocalWin(ctx, row, input);
        }
      },
    );
    return winner;
  }

  function resolveOccurrence(ctx: Ctx, input: OccurrenceConflictInput): GoogleConflictWinner {
    const row = findEventRow(core, ctx.userId, input.eventId);
    if (row === undefined) {
      return 'remote';
    }
    const calendar = db
      .select({ id: calendars.id })
      .from(calendars)
      .where(and(scoped(calendars, ctx.userId), eq(calendars.id, row.calendarId)))
      .get();
    if (calendar === undefined || calendar.id !== input.calendarId) {
      throw new NotFoundError('Evento não encontrado.');
    }
    const account = db
      .select({ id: calendarAccounts.id })
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, ctx.userId), eq(calendarAccounts.id, input.accountId)))
      .get();
    if (account === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }
    const now = ctx.now();
    const decision = decideConflict({
      localUpdatedAt: input.localUpdatedAt,
      remoteUpdatedAt: input.remoteUpdatedAt,
      reason: input.reason,
    });
    const fields = input.fields
      .filter((name) => name.length > 0 && name.length <= MAX_FIELD_NAME_LENGTH)
      .slice(0, MAX_CONFLICT_FIELDS);
    const remoteStamp = input.remoteUpdatedAt ?? row.externalUpdatedAt ?? row.updatedAt;
    const winner = decision.winner;
    core.mutate(
      { ...ctx, actor: { type: 'sync' } },
      {
        action: 'update',
        entityType: 'event',
        entityId: row.id,
        summary: winner === 'remote' ? REMOTE_WON_SUMMARY : LOCAL_WON_SUMMARY,
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.insert(calendarSyncConflicts)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            accountId: input.accountId,
            calendarId: row.calendarId,
            eventId: row.id,
            googleEventId: input.googleEventId,
            localUpdatedAt: input.localUpdatedAt,
            remoteUpdatedAt: remoteStamp,
            winner,
            reason: decision.reason,
            fields,
            resolvedAt: now,
          })
          .run();
      },
    );
    return winner;
  }

  function conflicts(ctx: Ctx, query: LimitQuery): GoogleConflictList {
    const limit = Math.min(Math.max(query.limit, 1), GOOGLE_LIMITS.conflictsKept, 50);
    const rows = db
      .select()
      .from(calendarSyncConflicts)
      .where(scoped(calendarSyncConflicts, ctx.userId))
      .orderBy(desc(calendarSyncConflicts.resolvedAt), desc(calendarSyncConflicts.id))
      .limit(limit)
      .all();
    const items: GoogleConflict[] = rows.map((row) => {
      const googleEventId = row.googleEventId;
      const validRemoteId =
        googleEventId !== null && googleEventIdSchema.safeParse(googleEventId).success;
      return {
        id: row.id,
        calendarId: row.calendarId,
        eventId: row.eventId,
        googleEventId: validRemoteId ? googleEventId : null,
        localUpdatedAt: row.localUpdatedAt,
        remoteUpdatedAt: row.remoteUpdatedAt,
        winner: row.winner,
        reason: row.reason,
        fields: row.fields
          .filter((name) => name.length > 0 && name.length <= MAX_FIELD_NAME_LENGTH)
          .slice(0, MAX_CONFLICT_FIELDS),
        resolvedAt: row.resolvedAt,
      };
    });
    return { items };
  }

  return { resolve, resolveOccurrence, conflicts };
}
