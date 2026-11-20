import { and, asc, eq, isNull } from 'drizzle-orm';
import { GOOGLE_LIMITS } from '@cupula/contracts';
import type { EventScope, GoogleErrorCode } from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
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
  CalendarAccountCalendar,
  CalendarEvent as EventRow,
  CalendarMirrorSeries,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { createGoogleCalendarClient } from '../google/client.ts';
import type { GoogleCalendarClient, RemoteEvent } from '../google/client.ts';
import type { GoogleEndpoints } from '../google/endpoints.ts';
import { GoogleApiError } from '../google/errors.ts';
import { mapRemoteOccurrence } from '../google/map.ts';
import type { LocalEventFields, MapContext, MappedRemote } from '../google/map.ts';
import { contentSyncHash } from './google-conflicts.ts';
import type { OutboxEnqueueInput } from './google-sync-push.ts';
import type {
  SupportedSeriesInput,
  UnsupportedSeriesInput,
  UnsupportedSeriesSink,
} from './google-sync-pull.ts';
import { userTimeZone } from './settings.ts';

export interface MirrorWindow {
  readonly from: number;
  readonly to: number;
}

export interface GoogleMirrorTokenSource {
  accessToken(ctx: Ctx, accountId: string, forceRefresh?: boolean): Promise<string>;
}

export interface GoogleMirrorOutbox {
  enqueue(ctx: Ctx, input: OutboxEnqueueInput): boolean;
}

export interface GoogleMirrorOptions {
  readonly client?: GoogleCalendarClient | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly fetch?: typeof fetch | undefined;
  readonly logger?: Logger | undefined;
  readonly tokens: GoogleMirrorTokenSource;
  readonly outbox?: GoogleMirrorOutbox | undefined;
}

export interface MirrorRefreshOptions {
  readonly deadline?: number | undefined;
  readonly maxSeries?: number | undefined;
  readonly maxOccurrences?: number | undefined;
}

export interface MirrorRefreshOutcome {
  readonly seriesId: string;
  readonly occurrences: number;
  readonly removed: number;
  readonly skipped: number;
  readonly error: GoogleErrorCode | null;
  readonly window: MirrorWindow;
}

export interface MirrorRefreshResult {
  readonly series: number;
  readonly occurrences: number;
  readonly removed: number;
  readonly skipped: number;
  readonly errors: number;
  readonly exhausted: boolean;
}

export interface GoogleMirrorService extends UnsupportedSeriesSink {
  onSupportedSeries(ctx: Ctx, input: SupportedSeriesInput): void;
  onUnsupportedSeries(ctx: Ctx, input: UnsupportedSeriesInput): void;
  refreshSeries(
    ctx: Ctx,
    seriesId: string,
    options?: MirrorRefreshOptions,
  ): Promise<MirrorRefreshOutcome>;
  refreshMirrors(
    ctx: Ctx,
    accountId: string,
    options?: MirrorRefreshOptions,
  ): Promise<MirrorRefreshResult>;
  seriesOfEvent(ctx: Ctx, eventId: string): CalendarMirrorSeries | null;
  assertScopeEditable(ctx: Ctx, eventId: string, scope: EventScope): void;
}

const DAY_MS = 86_400_000;
const SYNC_ACTOR_ID = 'google';
const MAX_SUMMARY = 200;
const MAX_RULE_TEXT = 2_000;
const BIDI = /[\u202a-\u202e\u2066-\u2069]/gu;
const SINGLE_LINE_SEPARATORS = /[\s\p{Cc}]+/gu;
const RULE_CONTROL = /[\u0000-\u0009\u000b-\u001f\u007f]/gu;

type MappedOccurrence = Extract<MappedRemote, { type: 'event' }>;

interface OccurrenceValues {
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
  rrule: null;
  reminderMinutes: readonly number[] | null;
  status: EventRow['status'];
}

export function mirrorWindow(now: number): MirrorWindow {
  if (!Number.isFinite(now) || now < 0) {
    throw new ValidationError('Relógio inválido.');
  }
  return {
    from: now - GOOGLE_LIMITS.mirrorDaysBack * DAY_MS,
    to: now + GOOGLE_LIMITS.mirrorDaysAhead * DAY_MS,
  };
}

function cleanSummary(value: string): string {
  const withoutBidi = value.replace(BIDI, '');
  const collapsed = withoutBidi.replace(SINGLE_LINE_SEPARATORS, ' ').trim();
  return collapsed.slice(0, MAX_SUMMARY);
}

function cleanRuleText(value: string): string {
  return value.replace(BIDI, '').replace(RULE_CONTROL, '').slice(0, MAX_RULE_TEXT);
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return max;
  }
  return Math.min(Math.max(Math.trunc(value), min), max);
}

function syncContext(ctx: Ctx): Ctx {
  return {
    userId: ctx.userId,
    actor: { type: 'sync', id: SYNC_ACTOR_ID },
    requestId: ctx.requestId,
    now: () => ctx.now(),
  };
}

function sameReminders(left: readonly number[] | null, right: readonly number[] | null): boolean {
  if (left === null || right === null) {
    return left === right;
  }
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function occurrenceValues(fields: LocalEventFields): OccurrenceValues {
  return {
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
    rrule: null,
    reminderMinutes: fields.reminderMinutes === null ? null : [...fields.reminderMinutes],
    status: fields.status,
  };
}

function occurrenceHash(values: OccurrenceValues): string | null {
  try {
    return contentSyncHash({
      title: values.title,
      description: values.description,
      location: values.location,
      allDay: values.allDay,
      startAt: values.startAt,
      endAt: values.endAt,
      startDate: values.startDate,
      endDate: values.endDate,
      timeZone: values.timeZone,
      rrule: null,
      status: values.status,
      reminderMinutes: values.reminderMinutes === null ? null : [...values.reminderMinutes],
    });
  } catch {
    return null;
  }
}

function sameOccurrence(row: EventRow, values: OccurrenceValues, hash: string | null): boolean {
  return (
    row.deletedAt === null &&
    row.title === values.title &&
    row.description === values.description &&
    row.location === values.location &&
    row.linkUrl === values.linkUrl &&
    row.allDay === values.allDay &&
    row.startAt === values.startAt &&
    row.endAt === values.endAt &&
    row.startDate === values.startDate &&
    row.endDate === values.endDate &&
    row.timeZone === values.timeZone &&
    row.rrule === null &&
    row.status === values.status &&
    sameReminders(row.reminderMinutes, values.reminderMinutes) &&
    (hash === null || row.googleSyncHash === hash)
  );
}

function insideWindow(fields: LocalEventFields, window: MirrorWindow): boolean {
  return fields.startAt < window.to && fields.endAt > window.from;
}

export function createGoogleMirrorService(
  core: Core,
  options: GoogleMirrorOptions,
): GoogleMirrorService {
  const { db } = core;
  const logger = options.logger;
  const client =
    options.client ??
    createGoogleCalendarClient({
      ...(options.endpoints === undefined ? {} : { endpoints: options.endpoints }),
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      ...(options.logger === undefined
        ? {}
        : {
            logger: {
              warn(entry): void {
                options.logger?.warn('Chamada ao Google falhou.', {
                  status: entry.status ?? 0,
                  code: entry.code,
                  attempt: entry.attempt,
                });
              },
            },
          }),
    });

  function findAccount(userId: string, accountId: string): CalendarAccount | undefined {
    return db
      .select()
      .from(calendarAccounts)
      .where(and(scoped(calendarAccounts, userId), eq(calendarAccounts.id, accountId)))
      .get();
  }

  function requireAccount(userId: string, accountId: string): CalendarAccount {
    const account = findAccount(userId, accountId);
    if (account === undefined) {
      throw new NotFoundError('Conta do Google não encontrada.');
    }
    return account;
  }

  function findCalendar(userId: string, calendarId: string) {
    return db
      .select()
      .from(calendars)
      .where(and(scoped(calendars, userId), eq(calendars.id, calendarId)))
      .get();
  }

  function findAccountCalendar(
    userId: string,
    accountId: string,
    localCalendarId: string,
  ): CalendarAccountCalendar | undefined {
    return db
      .select()
      .from(calendarAccountCalendars)
      .where(
        and(
          scoped(calendarAccountCalendars, userId),
          eq(calendarAccountCalendars.accountId, accountId),
          eq(calendarAccountCalendars.localCalendarId, localCalendarId),
        ),
      )
      .orderBy(asc(calendarAccountCalendars.createdAt), asc(calendarAccountCalendars.id))
      .get();
  }

  function findSeriesById(userId: string, seriesId: string): CalendarMirrorSeries | undefined {
    return db
      .select()
      .from(calendarMirrorSeries)
      .where(and(scoped(calendarMirrorSeries, userId), eq(calendarMirrorSeries.id, seriesId)))
      .get();
  }

  function findSeriesForEvent(
    userId: string,
    calendarId: string,
    googleEventId: string,
  ): CalendarMirrorSeries | undefined {
    return db
      .select()
      .from(calendarMirrorSeries)
      .where(
        and(
          scoped(calendarMirrorSeries, userId),
          eq(calendarMirrorSeries.calendarId, calendarId),
          eq(calendarMirrorSeries.googleEventId, googleEventId),
        ),
      )
      .get();
  }

  function countSeries(userId: string, accountId: string): number {
    return db
      .select({ id: calendarMirrorSeries.id })
      .from(calendarMirrorSeries)
      .where(
        and(scoped(calendarMirrorSeries, userId), eq(calendarMirrorSeries.accountId, accountId)),
      )
      .all().length;
  }

  function findEventByGoogleId(
    userId: string,
    calendarId: string,
    googleEventId: string,
  ): EventRow | undefined {
    const rows = db
      .select()
      .from(events)
      .where(
        and(
          eq(events.userId, userId),
          eq(events.calendarId, calendarId),
          eq(events.googleEventId, googleEventId),
        ),
      )
      .orderBy(asc(events.createdAt), asc(events.id))
      .all();
    return rows.find((row) => row.deletedAt === null) ?? rows[0];
  }

  function findEventAnyState(userId: string, eventId: string): EventRow | undefined {
    return db
      .select()
      .from(events)
      .where(and(eq(events.userId, userId), eq(events.id, eventId)))
      .get();
  }

  function liveOccurrences(userId: string, series: CalendarMirrorSeries): EventRow[] {
    return db
      .select()
      .from(events)
      .where(
        and(
          scoped(events, userId),
          eq(events.calendarId, series.calendarId),
          eq(events.origin, 'google'),
          eq(events.googleRecurringEventId, series.googleEventId),
        ),
      )
      .orderBy(asc(events.startAt), asc(events.id))
      .all();
  }

  function hasPendingOutbox(userId: string, accountId: string, eventId: string): boolean {
    const row = db
      .select({ id: calendarOutbox.id })
      .from(calendarOutbox)
      .where(
        and(
          scoped(calendarOutbox, userId),
          eq(calendarOutbox.accountId, accountId),
          eq(calendarOutbox.eventId, eventId),
          isNull(calendarOutbox.doneAt),
        ),
      )
      .get();
    return row !== undefined;
  }

  return {
    onUnsupportedSeries(ctx, input) {
      registerSeries(ctx, input);
    },
    onSupportedSeries(ctx, input) {
      const series = findSeriesForEvent(ctx.userId, input.localCalendarId, input.googleEventId);
      if (series !== undefined) {
        retireSeries(ctx, series, 'Série do Google passou a ser suportada pela Cúpula');
      }
    },
    refreshSeries,
    refreshMirrors,
    seriesOfEvent,
    assertScopeEditable,
  };

  function registerSeries(ctx: Ctx, input: UnsupportedSeriesInput): void {
    const account = requireAccount(ctx.userId, input.accountId);
    const calendar = findCalendar(ctx.userId, input.localCalendarId);
    if (
      calendar === undefined ||
      calendar.origin !== 'google' ||
      calendar.googleCalendarId !== input.googleCalendarId
    ) {
      logger?.warn('Série espelho ignorada: calendário local não é espelho desta conta.', {
        event: input.googleEventId,
      });
      return;
    }

    const summary = cleanSummary(input.summary);
    const ruleText = cleanRuleText(input.ruleText);
    const existing = findSeriesForEvent(ctx.userId, input.localCalendarId, input.googleEventId);
    const syncCtx = syncContext(ctx);
    const now = ctx.now();

    if (existing === undefined) {
      if (countSeries(ctx.userId, account.id) >= GOOGLE_LIMITS.unsupportedSeries) {
        logger?.warn('Teto de séries em modo espelho atingido; série ignorada.', {
          reason: input.reason,
        });
        return;
      }
      const id = newId();
      core.mutate(
        syncCtx,
        {
          action: 'create',
          entityType: 'calendar_mirror_series',
          entityId: id,
          summary: 'Série do Google em modo espelho',
          snapshot: () => null,
          undoable: false,
        },
        () => {
          db.insert(calendarMirrorSeries)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              accountId: account.id,
              calendarId: input.localCalendarId,
              googleEventId: input.googleEventId,
              summary,
              reason: input.reason,
              ruleText,
            })
            .run();
        },
      );
      logger?.info('Série do Google fora da gramática entrou em modo espelho.', {
        event: input.googleEventId,
        reason: input.reason,
      });
      return;
    }

    core.mutate(
      syncCtx,
      {
        action: 'update',
        entityType: 'calendar_mirror_series',
        entityId: existing.id,
        summary: 'Série do Google em modo espelho atualizada',
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarMirrorSeries)
          .set({
            summary,
            reason: input.reason,
            ruleText,
            ...touch(now),
          })
          .where(
            and(
              eq(calendarMirrorSeries.userId, ctx.userId),
              eq(calendarMirrorSeries.id, existing.id),
            ),
          )
          .run();
      },
    );
  }

  async function refreshSeries(
    ctx: Ctx,
    seriesId: string,
    refreshOptions: MirrorRefreshOptions = {},
  ): Promise<MirrorRefreshOutcome> {
    const series = findSeriesById(ctx.userId, seriesId);
    if (series === undefined) {
      throw new NotFoundError('Série espelho não encontrada.');
    }
    return await refreshSeriesRow(ctx, series, refreshOptions);
  }

  async function refreshMirrors(
    ctx: Ctx,
    accountId: string,
    refreshOptions: MirrorRefreshOptions = {},
  ): Promise<MirrorRefreshResult> {
    const account = requireAccount(ctx.userId, accountId);
    const empty: MirrorRefreshResult = {
      series: 0,
      occurrences: 0,
      removed: 0,
      skipped: 0,
      errors: 0,
      exhausted: false,
    };
    if (account.status !== 'connected' || account.refreshTokenCipher === null) {
      return empty;
    }

    const maxSeries = clamp(
      refreshOptions.maxSeries ?? GOOGLE_LIMITS.unsupportedSeries,
      1,
      GOOGLE_LIMITS.unsupportedSeries,
    );
    const deadline = refreshOptions.deadline ?? ctx.now() + GOOGLE_LIMITS.runBudgetMs;
    const rows = db
      .select()
      .from(calendarMirrorSeries)
      .where(
        and(
          scoped(calendarMirrorSeries, ctx.userId),
          eq(calendarMirrorSeries.accountId, account.id),
        ),
      )
      .orderBy(asc(calendarMirrorSeries.createdAt), asc(calendarMirrorSeries.id))
      .limit(maxSeries)
      .all();

    let series = 0;
    let occurrences = 0;
    let removed = 0;
    let skipped = 0;
    let errors = 0;
    let exhausted = false;
    for (const row of rows) {
      if (ctx.now() >= deadline) {
        exhausted = true;
        break;
      }
      const outcome = await refreshSeriesRow(ctx, row, refreshOptions);
      series += 1;
      occurrences += outcome.occurrences;
      removed += outcome.removed;
      skipped += outcome.skipped;
      if (outcome.error !== null) {
        errors += 1;
      }
    }
    return { series, occurrences, removed, skipped, errors, exhausted };
  }

  async function refreshSeriesRow(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    refreshOptions: MirrorRefreshOptions,
  ): Promise<MirrorRefreshOutcome> {
    const window = mirrorWindow(ctx.now());
    const calendar = findCalendar(ctx.userId, series.calendarId);
    const accountCalendar = findAccountCalendar(ctx.userId, series.accountId, series.calendarId);
    if (
      calendar === undefined ||
      calendar.origin !== 'google' ||
      calendar.googleCalendarId === null ||
      accountCalendar === undefined ||
      !accountCalendar.isSelected
    ) {
      return { seriesId: series.id, occurrences: 0, removed: 0, skipped: 0, error: null, window };
    }

    const maxOccurrences = clamp(
      refreshOptions.maxOccurrences ?? GOOGLE_LIMITS.mirrorOccurrences,
      1,
      GOOGLE_LIMITS.mirrorOccurrences,
    );

    let remoteEvents: readonly RemoteEvent[];
    try {
      remoteEvents = await fetchInstances(
        ctx,
        series,
        calendar.googleCalendarId,
        window,
        maxOccurrences,
      );
    } catch (error) {
      if (!(error instanceof GoogleApiError)) {
        throw error;
      }
      if (error.status === 404 || error.status === 410 || error.code === 'not_found') {
        const removed = retireSeries(ctx, series, 'Série do Google apagada no Google');
        return {
          seriesId: series.id,
          occurrences: 0,
          removed,
          skipped: 0,
          error: null,
          window,
        };
      }
      recordSeriesError(ctx, series, error.code);
      logger?.warn('Não foi possível atualizar a série espelho.', {
        event: series.googleEventId,
        code: error.code,
      });
      return {
        seriesId: series.id,
        occurrences: 0,
        removed: 0,
        skipped: 0,
        error: error.code,
        window,
      };
    }

    const now = ctx.now();
    const context: MapContext = {
      now,
      fallbackTimeZone: userTimeZone(db, ctx.userId),
    };
    const seen = new Set<string>();
    let occurrences = 0;
    let skipped = 0;

    for (const remote of remoteEvents.slice(0, maxOccurrences)) {
      const mapped = mapRemoteOccurrence(remote, context);
      if (!mapped.ok) {
        if (mapped.reason !== 'invalid_id') {
          seen.add(remote.id);
        }
        skipped += 1;
        continue;
      }
      const occurrence: MappedRemote = mapped.mapped;
      if (
        occurrence.type !== 'event' ||
        occurrence.googleRecurringEventId !== series.googleEventId
      ) {
        if (occurrence.type !== 'deleted') {
          seen.add(remote.id);
        }
        skipped += 1;
        continue;
      }
      if (!insideWindow(occurrence.fields, window)) {
        skipped += 1;
        continue;
      }
      seen.add(occurrence.googleEventId);

      const existing = findEventByGoogleId(ctx.userId, series.calendarId, occurrence.googleEventId);
      if (existing !== undefined && hasPendingOutbox(ctx.userId, series.accountId, existing.id)) {
        skipped += 1;
        continue;
      }

      const values = occurrenceValues(occurrence.fields);
      const hash = occurrenceHash(values);
      if (existing === undefined) {
        createOccurrence(ctx, series, occurrence, values, hash, now);
        occurrences += 1;
        continue;
      }
      if (sameOccurrence(existing, values, hash)) {
        occurrences += 1;
        continue;
      }
      updateOccurrence(ctx, series, existing, occurrence, values, hash, now);
      occurrences += 1;
    }

    const removed = removeMissingOccurrences(ctx, series, seen, now);
    writeSeriesState(ctx, series, window, now);
    return { seriesId: series.id, occurrences, removed, skipped, error: null, window };
  }

  async function fetchInstances(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    googleCalendarId: string,
    window: MirrorWindow,
    maxOccurrences: number,
  ): Promise<readonly RemoteEvent[]> {
    const request = (accessToken: string): Promise<RemoteEvent[]> =>
      client.listInstances({
        calendarId: googleCalendarId,
        eventId: series.googleEventId,
        accessToken,
        timeMin: window.from,
        timeMax: window.to,
        maxResults: maxOccurrences,
        signal: AbortSignal.timeout(GOOGLE_LIMITS.requestTimeoutMs),
      });
    const token = await options.tokens.accessToken(ctx, series.accountId, false);
    try {
      return await request(token);
    } catch (error) {
      if (!(error instanceof GoogleApiError) || error.code !== 'unauthorized') {
        throw error;
      }
      const refreshed = await options.tokens.accessToken(ctx, series.accountId, true);
      return await request(refreshed);
    }
  }

  function createOccurrence(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    occurrence: MappedOccurrence,
    values: OccurrenceValues,
    hash: string | null,
    now: number,
  ): void {
    const id = newId();
    core.mutate(
      syncContext(ctx),
      {
        action: 'create',
        entityType: 'event',
        entityId: id,
        summary: 'Ocorrência de série do Google materializada',
        undoable: false,
      },
      () => {
        db.insert(events)
          .values({
            id,
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            calendarId: series.calendarId,
            ...values,
            pageId: null,
            travelMinutes: null,
            revision: 1,
            origin: 'google',
            googleEventId: occurrence.googleEventId,
            googleEtag: occurrence.etag,
            googleRecurringEventId: series.googleEventId,
            externalUpdatedAt: occurrence.updatedAt,
            googleSyncHash: hash,
          })
          .run();
      },
    );
  }

  function updateOccurrence(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    row: EventRow,
    occurrence: MappedOccurrence,
    values: OccurrenceValues,
    hash: string | null,
    now: number,
  ): void {
    core.mutate(
      syncContext(ctx),
      {
        action: 'update',
        entityType: 'event',
        entityId: row.id,
        summary: 'Ocorrência de série do Google atualizada',
        undoable: false,
      },
      () => {
        db.update(events)
          .set({
            ...values,
            googleEventId: occurrence.googleEventId,
            googleEtag: occurrence.etag,
            googleRecurringEventId: series.googleEventId,
            externalUpdatedAt: occurrence.updatedAt,
            googleSyncHash: hash,
            revision: row.revision + 1,
            deletedAt: null,
            ...touch(now),
          })
          .where(and(eq(events.userId, ctx.userId), eq(events.id, row.id)))
          .run();
      },
    );
  }

  function removeMissingOccurrences(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    seen: ReadonlySet<string>,
    now: number,
  ): number {
    let removed = 0;
    for (const row of liveOccurrences(ctx.userId, series)) {
      const googleEventId = row.googleEventId;
      if (googleEventId !== null && seen.has(googleEventId)) {
        continue;
      }
      if (hasPendingOutbox(ctx.userId, series.accountId, row.id)) {
        continue;
      }
      removeOccurrence(ctx, row, now);
      removed += 1;
    }
    return removed;
  }

  function retireSeries(ctx: Ctx, series: CalendarMirrorSeries, summary: string): number {
    const now = ctx.now();
    const removed = removeMissingOccurrences(ctx, series, new Set<string>(), now);
    core.mutate(
      syncContext(ctx),
      {
        action: 'delete',
        entityType: 'calendar_mirror_series',
        entityId: series.id,
        summary,
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarMirrorSeries)
          .set(softDelete(now))
          .where(
            and(
              eq(calendarMirrorSeries.userId, ctx.userId),
              eq(calendarMirrorSeries.id, series.id),
            ),
          )
          .run();
      },
    );
    logger?.info('Série do Google saiu do modo espelho.', { reason: summary });
    return removed;
  }

  function removeOccurrence(ctx: Ctx, row: EventRow, now: number): void {
    core.mutate(
      syncContext(ctx),
      {
        action: 'delete',
        entityType: 'event',
        entityId: row.id,
        summary: 'Ocorrência de série do Google removida',
        undoable: false,
      },
      () => {
        db.update(events)
          .set(softDelete(now))
          .where(and(eq(events.userId, ctx.userId), eq(events.id, row.id)))
          .run();
        db.update(eventExceptions)
          .set(softDelete(now))
          .where(and(eq(eventExceptions.userId, ctx.userId), eq(eventExceptions.eventId, row.id)))
          .run();
      },
    );
  }

  function writeSeriesState(
    ctx: Ctx,
    series: CalendarMirrorSeries,
    window: MirrorWindow,
    now: number,
  ): void {
    core.mutate(
      syncContext(ctx),
      {
        action: 'update',
        entityType: 'calendar_mirror_series',
        entityId: series.id,
        summary: 'Janela da série espelho atualizada',
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarMirrorSeries)
          .set({
            expandedFrom: window.from,
            expandedTo: window.to,
            lastExpandedAt: now,
            lastErrorCode: null,
            ...touch(now),
          })
          .where(
            and(
              eq(calendarMirrorSeries.userId, ctx.userId),
              eq(calendarMirrorSeries.id, series.id),
            ),
          )
          .run();
      },
    );
  }

  function recordSeriesError(ctx: Ctx, series: CalendarMirrorSeries, code: GoogleErrorCode): void {
    const now = ctx.now();
    core.mutate(
      syncContext(ctx),
      {
        action: 'update',
        entityType: 'calendar_mirror_series',
        entityId: series.id,
        summary: 'Falha ao atualizar série espelho',
        snapshot: () => null,
        undoable: false,
      },
      () => {
        db.update(calendarMirrorSeries)
          .set({ lastErrorCode: code, ...touch(now) })
          .where(
            and(
              eq(calendarMirrorSeries.userId, ctx.userId),
              eq(calendarMirrorSeries.id, series.id),
            ),
          )
          .run();
      },
    );
  }

  function seriesOfEvent(ctx: Ctx, eventId: string): CalendarMirrorSeries | null {
    const row = findEventAnyState(ctx.userId, eventId);
    if (
      row === undefined ||
      row.deletedAt !== null ||
      row.origin !== 'google' ||
      row.googleRecurringEventId === null
    ) {
      return null;
    }
    return findSeriesForEvent(ctx.userId, row.calendarId, row.googleRecurringEventId) ?? null;
  }

  function assertScopeEditable(ctx: Ctx, eventId: string, scope: EventScope): void {
    const series = seriesOfEvent(ctx, eventId);
    if (series === null || scope === 'this') {
      return;
    }
    throw new ConflictError(
      'Série do Google com regra fora do formato da Cúpula — edite a série no Google.',
    );
  }
}
