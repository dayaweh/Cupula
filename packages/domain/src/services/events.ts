import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  EventCreateInput,
  EventDetail,
  EventLinkPageInput,
  EventList,
  EventListQuery,
  EventMoveInput,
  EventRemindersInput,
  EventScope,
  EventScopeQuery,
  EventUpdateInput,
  EventWriteResult,
  PersonRef,
} from '@cupula/contracts';
import { eventPeople, events, newId, people, scoped, softDelete, tasks, touch } from '@cupula/db';
import type { CalendarEvent as EventRow } from '@cupula/db';
import { formatDay, resolveTimeZone } from '../calendar-time.ts';
import { afterKeyCursor, encodeCursor, toKeyPage } from '../core.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ValidationError, NotFoundError } from '../errors.ts';
import { defaultRecurrenceLimits, nextAfter } from '../recurrence.ts';
import type { SeriesInput } from '../recurrence.ts';
import { assertBlockShape, resolveProjectAccess } from './task-blocks.ts';
import {
  assertBaseRevision,
  assertLivePage,
  cancelOccurrenceThis,
  createValues,
  deleteWholeSeries,
  EVENT_DELETE_TYPE,
  EVENT_OCCURRENCE_TYPE,
  EVENT_SERIES_TYPE,
  eventDeleteUndo,
  eventOccurrenceUndo,
  eventSeriesUndo,
  effectiveOccurrence,
  findCalendarRow,
  findEventRow,
  listExceptionRows,
  normalizeReminderMinutes,
  occurrenceEntityId,
  seriesEntityId,
  splitSeriesForDelete,
  splitSeriesForUpdate,
  toEventDetail,
  toEventSummary,
  updateValues,
  writeOccurrenceThis,
} from './events-occurrences.ts';
import type { EventPatch } from './events-occurrences.ts';
import type { OutboxEnqueueInput } from './google-sync-push.ts';
import { createRemindersService } from './reminders.ts';

const DAY_MS = 24 * 60 * 60 * 1_000;

const LIST_SCAN_ROUNDS = 20;

const MAX_EVENT_PEOPLE = LIMITS.eventPeople;
const EVENT_PEOPLE_LIMIT_MESSAGE = `Um evento tem no máximo ${String(LIMITS.eventPeople)} pessoas.`;
const PERSON_MESSAGE = 'Pessoa não encontrada.';

export interface EventGetOptions {
  readonly from?: number;
  readonly to?: number;
  readonly occurrence?: number;
}

export interface EventsService {
  list(ctx: Ctx, query: EventListQuery): EventList;
  get(ctx: Ctx, id: string, options?: EventGetOptions): EventDetail;
  create(ctx: Ctx, input: EventCreateInput): EventDetail;
  update(ctx: Ctx, id: string, input: EventUpdateInput): EventWriteResult;
  move(ctx: Ctx, id: string, input: EventMoveInput): EventWriteResult;
  delete(ctx: Ctx, id: string, query: EventScopeQuery): EventWriteResult;
  duplicate(ctx: Ctx, id: string, input: { readonly occurrence: number }): EventDetail;
  setReminders(ctx: Ctx, id: string, input: EventRemindersInput): EventDetail;
  linkPage(ctx: Ctx, id: string, input: EventLinkPageInput): EventDetail;
}

export interface EventsGoogleOptions {
  readonly outbox?: Pick<{ enqueue(ctx: Ctx, input: OutboxEnqueueInput): boolean }, 'enqueue'>;
  readonly findMirror?:
    | ((
        userId: string,
        calendarId: string,
      ) => { readonly accountId: string; readonly calendarId: string } | null)
    | undefined;
  readonly assertScopeEditable?:
    ((ctx: Ctx, eventId: string, scope: EventScope) => void) | undefined;
}

function seriesReachesFrom(row: EventRow, from: number, now: number): boolean {
  if (row.rrule === null) {
    return true;
  }
  if (!/(?:^|;)COUNT=|(?:^|;)UNTIL=/.test(row.rrule)) {
    return true;
  }
  const duration = Math.max(0, row.endAt - row.startAt);
  const series: SeriesInput = {
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    timeZone: row.timeZone,
    rrule: row.rrule,
  };
  try {
    return nextAfter(series, from - duration - 1, defaultRecurrenceLimits(now)) !== null;
  } catch {
    return true;
  }
}

function readWindow(options: EventGetOptions | undefined): { from: number; to: number } | null {
  if (options === undefined) {
    return null;
  }
  const { from, to } = options;
  if (from === undefined && to === undefined) {
    return null;
  }
  if (from === undefined || to === undefined) {
    throw new ValidationError('Informe o início e o fim da janela juntos.');
  }
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    throw new ValidationError('Intervalo da consulta inválido.');
  }
  if (to - from > LIMITS.agendaWindowDays * DAY_MS) {
    throw new ValidationError('A janela da consulta passa de 62 dias.');
  }
  return { from, to };
}

function requireOccurrence(occurrence: number | undefined): number {
  if (occurrence === undefined) {
    throw new ValidationError('Escopo por ocorrência exige a ocorrência.');
  }
  return occurrence;
}

function updatePatch(input: EventUpdateInput): EventPatch {
  return {
    ...(input.calendarId === undefined ? {} : { calendarId: input.calendarId }),
    ...(input.title === undefined ? {} : { title: input.title }),
    ...(input.description === undefined ? {} : { description: input.description }),
    ...(input.location === undefined ? {} : { location: input.location }),
    ...(input.linkUrl === undefined ? {} : { linkUrl: input.linkUrl }),
    ...(input.allDay === undefined ? {} : { allDay: input.allDay }),
    ...(input.startAt === undefined ? {} : { startAt: input.startAt }),
    ...(input.endAt === undefined ? {} : { endAt: input.endAt }),
    ...(input.startDate === undefined ? {} : { startDate: input.startDate }),
    ...(input.endDate === undefined ? {} : { endDate: input.endDate }),
    ...(input.timeZone === undefined ? {} : { timeZone: input.timeZone }),
    ...(input.travelMinutes === undefined ? {} : { travelMinutes: input.travelMinutes }),
    ...(input.rrule === undefined ? {} : { rrule: input.rrule }),
    ...(input.reminderMinutes === undefined ? {} : { reminderMinutes: input.reminderMinutes }),
    ...(input.pageId === undefined ? {} : { pageId: input.pageId }),
    ...(input.status === undefined ? {} : { status: input.status }),
  };
}

function movePatch(input: EventMoveInput): EventPatch {
  return {
    ...(input.allDay === undefined ? {} : { allDay: input.allDay }),
    ...(input.start === undefined ? {} : { startAt: input.start }),
    ...(input.end === undefined ? {} : { endAt: input.end }),
    ...(input.startDate === undefined ? {} : { startDate: input.startDate }),
    ...(input.endDate === undefined ? {} : { endDate: input.endDate }),
  };
}

export function createEventsService(core: Core, google: EventsGoogleOptions = {}): EventsService {
  const { db } = core;
  const reminders = createRemindersService(core);

  function assertPeople(userId: string, personIds: readonly string[]): string[] {
    const wanted = [...new Set(personIds)];
    if (wanted.length > MAX_EVENT_PEOPLE) {
      throw new ValidationError(EVENT_PEOPLE_LIMIT_MESSAGE);
    }
    if (wanted.length === 0) {
      return wanted;
    }
    const found = db
      .select({ id: people.id })
      .from(people)
      .where(and(scoped(people, userId), inArray(people.id, wanted)))
      .all();
    if (found.length !== wanted.length) {
      throw new NotFoundError(PERSON_MESSAGE);
    }
    return wanted;
  }

  function peopleOf(userId: string, eventId: string): PersonRef[] {
    return db
      .select({
        id: people.id,
        name: people.name,
        nickname: people.nickname,
        photoFileId: people.photoFileId,
      })
      .from(eventPeople)
      .innerJoin(
        people,
        and(
          eq(people.id, eventPeople.personId),
          eq(people.userId, userId),
          isNull(people.deletedAt),
        ),
      )
      .where(
        and(
          eq(eventPeople.userId, userId),
          eq(eventPeople.eventId, eventId),
          isNull(eventPeople.deletedAt),
        ),
      )
      .orderBy(asc(people.name), asc(people.id))
      .all();
  }

  function setEventPeople(
    userId: string,
    eventId: string,
    personIds: readonly string[],
    now: number,
  ): void {
    const wanted = assertPeople(userId, personIds);
    const current = db
      .select({ id: eventPeople.id, personId: eventPeople.personId })
      .from(eventPeople)
      .where(
        and(
          eq(eventPeople.userId, userId),
          eq(eventPeople.eventId, eventId),
          isNull(eventPeople.deletedAt),
        ),
      )
      .all();
    const kept = new Set(wanted);
    const present = new Set(current.map((link) => link.personId));
    for (const link of current) {
      if (!kept.has(link.personId)) {
        db.update(eventPeople).set(softDelete(now)).where(eq(eventPeople.id, link.id)).run();
      }
    }
    for (const personId of wanted) {
      if (present.has(personId)) {
        continue;
      }
      db.insert(eventPeople)
        .values({
          userId,
          createdAt: now,
          updatedAt: now,
          eventId,
          personId,
          revision: 1,
        })
        .run();
    }
  }

  function enqueue(ctx: Ctx, eventId: string, operation: 'upsert' | 'delete'): void {
    const outbox = google.outbox;
    const findMirror = google.findMirror;
    if (outbox === undefined || findMirror === undefined) {
      return;
    }
    const row = db
      .select()
      .from(events)
      .where(and(eq(events.userId, ctx.userId), eq(events.id, eventId)))
      .get();
    if (row === undefined) {
      return;
    }
    const mirror = findMirror(ctx.userId, row.calendarId);
    if (mirror === null) {
      return;
    }
    if (row.taskId !== null) {
      return;
    }
    outbox.enqueue(ctx, {
      accountId: mirror.accountId,
      calendarId: mirror.calendarId,
      eventId,
      operation,
    });
  }

  function enqueueWrite(ctx: Ctx, eventId: string, split: { oldEventId: string } | null): void {
    enqueue(ctx, eventId, 'upsert');
    if (split !== null) {
      enqueue(ctx, split.oldEventId, 'upsert');
    }
  }

  function assertScope(ctx: Ctx, eventId: string, scope: EventScope): void {
    google.assertScopeEditable?.(ctx, eventId, scope);
  }

  function assertTaskEventEditable(ctx: Ctx, row: EventRow): void {
    if (row.taskId === null) {
      return;
    }
    const task = db
      .select({ userId: tasks.userId, projectId: tasks.projectId, deletedAt: tasks.deletedAt })
      .from(tasks)
      .where(eq(tasks.id, row.taskId))
      .get();
    if (task === undefined || task.deletedAt !== null) {
      throw new NotFoundError('Evento não encontrado.');
    }
    if (task.projectId !== null) {
      resolveProjectAccess(db, ctx.userId, task.projectId, 'editor');
      return;
    }
    if (task.userId !== ctx.userId) {
      throw new NotFoundError('Evento não encontrado.');
    }
  }

  function detailOf(ctx: Ctx, id: string, options?: EventGetOptions): EventDetail {
    const row = findEventRow(db, ctx.userId, id);
    const window = readWindow(options);
    const occurrence = options?.occurrence;
    if (occurrence !== undefined && !Number.isFinite(occurrence)) {
      throw new ValidationError('Ocorrência inválida.');
    }
    const detail = toEventDetail(row, listExceptionRows(db, ctx.userId, id, window, occurrence));
    return {
      ...detail,
      externalUpdatedAt: row.externalUpdatedAt,
      googleRecurringEventId: row.googleRecurringEventId,
      people: peopleOf(ctx.userId, id),
    };
  }

  function writeUpdate(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    scopeInput: EventScope | undefined,
    occurrenceInput: number | undefined,
    patch: EventPatch,
    personIds: readonly string[] | undefined,
    withActivity: boolean,
  ): EventWriteResult {
    const current = findEventRow(db, ctx.userId, id);
    assertTaskEventEditable(ctx, current);
    assertScope(ctx, id, scopeInput ?? 'this');
    const scope: EventScope = current.rrule === null ? 'all' : (scopeInput ?? 'all');

    if (scope === 'following') {
      const occurrence = requireOccurrence(occurrenceInput);
      const newEventId = newId();
      const entityId = seriesEntityId(id, newEventId, occurrence);
      const outcome = core.mutateWithActivity(
        ctx,
        {
          action: 'update',
          entityType: EVENT_SERIES_TYPE,
          entityId,
          summary: 'Série de evento dividida',
          snapshot: () => eventSeriesUndo.snapshot(db, ctx.userId, entityId),
        },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          assertBaseRevision(row, baseRevision);
          const result = splitSeriesForUpdate(db, core, ctx, row, patch, occurrence, newEventId);
          if (personIds !== undefined) {
            setEventPeople(ctx.userId, result.eventId, personIds, ctx.now());
          }
          reminders.clearPendingForItem(ctx, 'event', id);
          reminders.clearPendingForItem(ctx, 'event', newEventId);
          enqueueWrite(ctx, newEventId, { oldEventId: id });
          return result;
        },
      );
      return withActivity ? { ...outcome.result, activityId: outcome.activityId } : outcome.result;
    }

    if (scope === 'this') {
      const occurrence = requireOccurrence(occurrenceInput);
      const entityId = occurrenceEntityId(id, occurrence);
      const outcome = core.mutateWithActivity(
        ctx,
        {
          action: 'update',
          entityType: EVENT_OCCURRENCE_TYPE,
          entityId,
          summary: 'Ocorrência alterada',
          snapshot: () => eventOccurrenceUndo.snapshot(db, ctx.userId, entityId),
        },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          assertBaseRevision(row, baseRevision);
          const result = writeOccurrenceThis(db, ctx, row, patch, occurrence);
          if (personIds !== undefined) {
            setEventPeople(ctx.userId, id, personIds, ctx.now());
          }
          reminders.clearPendingForItem(ctx, 'event', id);
          enqueueWrite(ctx, id, null);
          return result;
        },
      );
      return withActivity ? { ...outcome.result, activityId: outcome.activityId } : outcome.result;
    }

    const outcome = core.mutateWithActivity(
      ctx,
      { action: 'update', entityType: 'event', entityId: id, summary: 'Evento alterado' },
      () => {
        const row = findEventRow(db, ctx.userId, id);
        assertBaseRevision(row, baseRevision);
        const now = ctx.now();
        const values = updateValues(db, ctx.userId, now, row, patch);
        if (row.taskId !== null) {
          assertBlockShape(db, ctx.userId, values);
        }
        const revision = row.revision + 1;
        db.update(events)
          .set({ ...values, revision, ...touch(now) })
          .where(and(eq(events.userId, ctx.userId), eq(events.id, id)))
          .run();
        if (personIds !== undefined) {
          setEventPeople(ctx.userId, id, personIds, now);
        }
        reminders.clearPendingForItem(ctx, 'event', id);
        enqueueWrite(ctx, id, null);
        return { eventId: id, revision, split: null };
      },
    );
    return withActivity ? { ...outcome.result, activityId: outcome.activityId } : outcome.result;
  }

  return {
    list(ctx, query) {
      const { from, to } = query;
      if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
        throw new ValidationError('Intervalo da consulta inválido.');
      }
      if (query.calendarId !== undefined) {
        findCalendarRow(db, ctx.userId, query.calendarId);
      }
      const now = ctx.now();
      const kept: EventRow[] = [];
      let cursor = query.cursor;
      let lastScanned: EventRow | undefined;
      let more = true;
      for (let round = 0; round < LIST_SCAN_ROUNDS; round += 1) {
        const rows = db
          .select()
          .from(events)
          .where(
            and(
              scoped(events, ctx.userId),
              query.calendarId === undefined ? undefined : eq(events.calendarId, query.calendarId),
              lt(events.startAt, to),
              or(isNotNull(events.rrule), gt(events.endAt, from)),
              afterKeyCursor(events.startAt, events.id, cursor, 'asc'),
            ),
          )
          .orderBy(asc(events.startAt), asc(events.id))
          .limit(query.limit + 1)
          .all();
        more = rows.length > query.limit;
        lastScanned = rows.at(-1);
        for (const row of rows) {
          if (seriesReachesFrom(row, from, now)) {
            kept.push(row);
          }
        }
        if (!more || lastScanned === undefined || kept.length > query.limit) {
          break;
        }
        cursor = encodeCursor({ createdAt: lastScanned.startAt, id: lastScanned.id });
      }
      if (more && lastScanned !== undefined && kept.length <= query.limit) {
        return {
          items: kept.map(toEventSummary),
          nextCursor: encodeCursor({ createdAt: lastScanned.startAt, id: lastScanned.id }),
        };
      }
      return toKeyPage(kept, query.limit, (row) => row.startAt, toEventSummary);
    },

    get(ctx, id, options) {
      return detailOf(ctx, id, options);
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'event', entityId: id, summary: 'Evento criado' },
        () => {
          const now = ctx.now();
          const values = createValues(db, ctx.userId, now, input);
          db.insert(events)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              revision: 1,
              origin: 'local',
              ...values,
            })
            .run();
          if (input.personIds !== undefined) {
            setEventPeople(ctx.userId, id, input.personIds, now);
          }
          enqueueWrite(ctx, id, null);
          return {
            ...toEventDetail(findEventRow(db, ctx.userId, id), []),
            people: peopleOf(ctx.userId, id),
          };
        },
      );
    },

    update(ctx, id, input) {
      return writeUpdate(
        ctx,
        id,
        input.baseRevision,
        input.scope,
        input.occurrence,
        updatePatch(input),
        input.personIds,
        false,
      );
    },

    move(ctx, id, input) {
      return writeUpdate(
        ctx,
        id,
        input.baseRevision,
        input.scope,
        input.occurrence,
        movePatch(input),
        undefined,
        true,
      );
    },

    delete(ctx, id, query) {
      const current = findEventRow(db, ctx.userId, id);
      assertTaskEventEditable(ctx, current);
      assertScope(ctx, id, current.rrule === null ? 'this' : query.scope);
      const scope: EventScope = current.rrule === null ? 'all' : query.scope;

      if (scope === 'this') {
        const occurrence = requireOccurrence(query.occurrence);
        return core.mutate(
          ctx,
          { action: 'update', entityType: 'event', entityId: id, summary: 'Ocorrência cancelada' },
          () => {
            const row = findEventRow(db, ctx.userId, id);
            const result = cancelOccurrenceThis(db, ctx, row, occurrence);
            reminders.clearPendingForItem(ctx, 'event', id);
            enqueueWrite(ctx, id, null);
            return result;
          },
        );
      }

      if (scope === 'following') {
        const occurrence = requireOccurrence(query.occurrence);
        const newEventId = newId();
        const entityId = seriesEntityId(id, newEventId, occurrence);
        return core.mutate(
          ctx,
          {
            action: 'delete',
            entityType: EVENT_SERIES_TYPE,
            entityId,
            summary: 'Ocorrências excluídas',
            snapshot: () => eventSeriesUndo.snapshot(db, ctx.userId, entityId),
          },
          () => {
            const row = findEventRow(db, ctx.userId, id);
            const result = splitSeriesForDelete(db, ctx, row, occurrence, newEventId);
            reminders.clearPendingForItem(ctx, 'event', id);
            reminders.clearPendingForItem(ctx, 'event', newEventId);
            enqueueWrite(ctx, id, { oldEventId: newEventId });
            return result;
          },
        );
      }

      return core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: EVENT_DELETE_TYPE,
          entityId: id,
          summary: 'Evento excluído',
          snapshot: () => eventDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          const result = deleteWholeSeries(db, core, ctx, row);
          const now = ctx.now();
          db.update(eventPeople)
            .set(softDelete(now))
            .where(
              and(
                eq(eventPeople.userId, ctx.userId),
                eq(eventPeople.eventId, id),
                isNull(eventPeople.deletedAt),
              ),
            )
            .run();
          reminders.clearPendingForItem(ctx, 'event', id);
          enqueue(ctx, id, 'delete');
          return result;
        },
      );
    },

    duplicate(ctx, id, input) {
      const newEventId = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'event',
          entityId: newEventId,
          summary: 'Evento duplicado',
        },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          const occurrence = effectiveOccurrence(db, row, input.occurrence, ctx.now());
          if (occurrence === null) {
            throw new ValidationError('A ocorrência está cancelada.');
          }
          const zone = resolveTimeZone(row.timeZone);
          const now = ctx.now();
          db.insert(events)
            .values({
              id: newEventId,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              calendarId: row.calendarId,
              title: row.title,
              description: row.description,
              location: row.location,
              linkUrl: row.linkUrl,
              allDay: occurrence.allDay,
              startAt: occurrence.startAt,
              endAt: occurrence.endAt,
              startDate: occurrence.allDay ? formatDay(occurrence.startAt, zone) : null,
              endDate: occurrence.allDay ? formatDay(occurrence.endAt - 1, zone) : null,
              timeZone: row.timeZone,
              travelMinutes: row.travelMinutes,
              rrule: null,
              reminderMinutes: row.reminderMinutes === null ? null : [...row.reminderMinutes],
              pageId: row.pageId,
              status: row.status,
              revision: 1,
              origin: 'local',
            })
            .run();
          const links = db
            .select({ personId: eventPeople.personId })
            .from(eventPeople)
            .where(
              and(
                eq(eventPeople.userId, ctx.userId),
                eq(eventPeople.eventId, id),
                isNull(eventPeople.deletedAt),
              ),
            )
            .all();
          for (const link of links) {
            db.insert(eventPeople)
              .values({
                id: newId(),
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                eventId: newEventId,
                personId: link.personId,
                revision: 1,
              })
              .run();
          }
          enqueueWrite(ctx, newEventId, null);
          return {
            ...toEventDetail(findEventRow(db, ctx.userId, newEventId), []),
            people: peopleOf(ctx.userId, newEventId),
          };
        },
      );
    },

    setReminders(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'event', entityId: id, summary: 'Lembretes do evento' },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          assertTaskEventEditable(ctx, row);
          const minutes = normalizeReminderMinutes(input.minutes);
          const revision = row.revision + 1;
          db.update(events)
            .set({
              reminderMinutes: minutes.length === 0 ? null : minutes,
              revision,
              ...touch(ctx.now()),
            })
            .where(and(eq(events.userId, ctx.userId), eq(events.id, id)))
            .run();
          reminders.clearPendingForItem(ctx, 'event', id);
          enqueueWrite(ctx, id, null);
          return detailOf(ctx, id);
        },
      );
    },

    linkPage(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'event', entityId: id, summary: 'Nota do evento' },
        () => {
          const row = findEventRow(db, ctx.userId, id);
          assertTaskEventEditable(ctx, row);
          if (input.pageId !== null) {
            assertLivePage(db, ctx.userId, input.pageId);
          }
          const revision = row.revision + 1;
          db.update(events)
            .set({ pageId: input.pageId, revision, ...touch(ctx.now()) })
            .where(and(eq(events.userId, ctx.userId), eq(events.id, id)))
            .run();
          return detailOf(ctx, id);
        },
      );
    },
  };
}
