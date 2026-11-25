import { and, eq } from 'drizzle-orm';
import type { SearchQuery, SearchResult } from '@cupula/contracts';
import {
  dreamBoards,
  dreams,
  eventExceptions,
  events,
  people,
  projects,
  routines,
  scoped,
  searchIndex,
  travelPlaces,
  travelReservations,
  travelTrips,
} from '@cupula/db';
import type { CupulaDatabase, EventException as EventExceptionRow } from '@cupula/db';
import { addDays, formatDay, weekdayOfDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';
import { defaultRecurrenceLimits, nextAfter } from '../recurrence.ts';
import type { SeriesException, SeriesInput } from '../recurrence.ts';
import { travelRoleOf } from '../travel/access.ts';
import { boardRoleOf, dreamRoleOf } from '../dreams/access.ts';
import { cupolaRoleOf, resolveLivePageAccess } from './page-access.ts';
import { userTimeZone } from './settings.ts';

export interface SearchService {
  query(ctx: Ctx, input: SearchQuery): SearchResult;
  reindex(ctx: Ctx): { indexed: number };
}

const MAX_SEARCH_FETCH = 100;
const MAX_SEARCH_ROUNDS = 8;

export function reindexUser(core: Core, userId: string): number {
  searchIndex.clearUser(core.handle, userId);
  let indexed = 0;
  for (const type of core.registry.searchableTypes()) {
    const definition = core.registry.get(type);
    for (const row of core.registry.liveRows(core.db, definition, userId)) {
      if (typeof row.id === 'string') {
        core.syncSearch(userId, type, row.id, row);
        indexed += 1;
      }
    }
  }
  return indexed;
}

function toSeriesException(row: EventExceptionRow): SeriesException {
  return {
    recurrenceAt: row.recurrenceAt,
    kind: row.kind,
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
  };
}

function nextEventDay(
  db: CupulaDatabase,
  userId: string,
  now: number,
  eventId: string,
): string | null {
  const row = db
    .select()
    .from(events)
    .where(and(scoped(events, userId), eq(events.id, eventId)))
    .get();
  if (row === undefined) return null;
  const exceptions = db
    .select()
    .from(eventExceptions)
    .where(and(scoped(eventExceptions, userId), eq(eventExceptions.eventId, eventId)))
    .all();
  const series: SeriesInput = {
    startAt: row.startAt,
    endAt: row.endAt,
    allDay: row.allDay,
    timeZone: row.timeZone,
    rrule: row.rrule,
    exceptions: exceptions.map(toSeriesException),
  };
  let occurrence;
  try {
    occurrence = nextAfter(series, now, defaultRecurrenceLimits(now));
  } catch {
    return null;
  }
  if (occurrence === null) return null;
  return formatDay(occurrence.startAt, userTimeZone(db, userId));
}

function nextRoutineDay(
  db: CupulaDatabase,
  userId: string,
  now: number,
  routineId: string,
): string | null {
  const row = db
    .select({ daysOfWeek: routines.daysOfWeek, isActive: routines.isActive })
    .from(routines)
    .where(and(scoped(routines, userId), eq(routines.id, routineId)))
    .get();
  if (row === undefined || !row.isActive) return null;
  const today = formatDay(now, userTimeZone(db, userId));
  const days = new Set(
    row.daysOfWeek
      .split(',')
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value)),
  );
  for (let offset = 0; offset < 7; offset += 1) {
    const day = addDays(today, offset);
    if (days.has(weekdayOfDay(day))) return day;
  }
  return null;
}

export function createSearchService(core: Core): SearchService {
  const { db } = core;

  function stillVisible(ctx: Ctx, entityType: string, entityId: string): boolean {
    if (entityType === 'page') {
      try {
        resolveLivePageAccess(db, ctx.userId, entityId, 'read');
        return true;
      } catch (error) {
        if (error instanceof NotFoundError) {
          return false;
        }
        throw error;
      }
    }
    if (entityType === 'project') {
      const row = db
        .select({ cupolaId: projects.cupolaId, deletedAt: projects.deletedAt })
        .from(projects)
        .where(eq(projects.id, entityId))
        .get();
      if (row === undefined || row.deletedAt !== null) {
        return false;
      }
      return cupolaRoleOf(db, row.cupolaId, ctx.userId) !== null;
    }
    if (entityType === 'dream') {
      const row = db.select().from(dreams).where(eq(dreams.id, entityId)).get();
      if (row === undefined || row.deletedAt !== null) {
        return false;
      }
      return dreamRoleOf(db, ctx.userId, row) !== null;
    }
    if (entityType === 'dream_board') {
      const row = db.select().from(dreamBoards).where(eq(dreamBoards.id, entityId)).get();
      if (row === undefined || row.deletedAt !== null) {
        return false;
      }
      return boardRoleOf(db, ctx.userId, row) !== null;
    }
    if (entityType === 'person') {
      const row = db
        .select({ id: people.id })
        .from(people)
        .where(and(scoped(people, ctx.userId), eq(people.id, entityId)))
        .get();
      return row !== undefined;
    }
    if (entityType === 'travel_trip') {
      const row = db.select().from(travelTrips).where(eq(travelTrips.id, entityId)).get();
      return (
        row !== undefined && row.deletedAt === null && travelRoleOf(db, ctx.userId, row) !== null
      );
    }
    if (entityType === 'travel_reservation') {
      const row = db
        .select({ tripId: travelReservations.tripId, deletedAt: travelReservations.deletedAt })
        .from(travelReservations)
        .where(eq(travelReservations.id, entityId))
        .get();
      if (row === undefined || row.deletedAt !== null) {
        return false;
      }
      const trip = db.select().from(travelTrips).where(eq(travelTrips.id, row.tripId)).get();
      return (
        trip !== undefined && trip.deletedAt === null && travelRoleOf(db, ctx.userId, trip) !== null
      );
    }
    if (entityType === 'travel_place') {
      const row = db
        .select({ id: travelPlaces.id })
        .from(travelPlaces)
        .where(and(scoped(travelPlaces, ctx.userId), eq(travelPlaces.id, entityId)))
        .get();
      return row !== undefined;
    }
    return true;
  }

  function tripIdOfHit(ctx: Ctx, entityType: string, entityId: string): string | null {
    if (entityType !== 'travel_reservation') {
      return null;
    }
    const row = db
      .select({ tripId: travelReservations.tripId, deletedAt: travelReservations.deletedAt })
      .from(travelReservations)
      .where(eq(travelReservations.id, entityId))
      .get();
    if (row === undefined || row.deletedAt !== null) {
      return null;
    }
    const trip = db.select().from(travelTrips).where(eq(travelTrips.id, row.tripId)).get();
    if (trip === undefined || trip.deletedAt !== null) {
      return null;
    }
    return travelRoleOf(db, ctx.userId, trip) === null ? null : row.tripId;
  }

  function hitVisibility(
    ctx: Ctx,
    entityType: string,
    entityId: string,
  ): { readonly visible: boolean; readonly tripId: string | null } {
    if (entityType === 'travel_reservation') {
      const tripId = tripIdOfHit(ctx, entityType, entityId);
      return { visible: tripId !== null, tripId };
    }
    return { visible: stillVisible(ctx, entityType, entityId), tripId: null };
  }

  return {
    query(ctx, input) {
      input.entityTypes?.forEach((type) => core.registry.get(type));
      const wanted = Number.isFinite(input.limit) ? Math.max(1, Math.trunc(input.limit)) : 1;
      let fetchLimit = Math.min(wanted, MAX_SEARCH_FETCH);
      let hits: ReturnType<typeof searchIndex.query> = [];
      let checked: {
        readonly hit: (typeof hits)[number];
        readonly visible: boolean;
        readonly tripId: string | null;
      }[] = [];
      let visible: typeof checked = [];
      for (let round = 0; round < MAX_SEARCH_ROUNDS; round += 1) {
        hits = searchIndex.query(core.handle, {
          userId: ctx.userId,
          q: input.q,
          limit: fetchLimit,
          ...(input.entityTypes === undefined ? {} : { entityTypes: input.entityTypes }),
        });
        checked = hits.map((hit) => ({
          hit,
          ...hitVisibility(ctx, hit.entityType, hit.entityId),
        }));
        visible = checked.filter((entry) => entry.visible);
        if (
          visible.length >= wanted ||
          hits.length < fetchLimit ||
          fetchLimit >= MAX_SEARCH_FETCH
        ) {
          break;
        }
        fetchLimit = Math.min(fetchLimit * 2, MAX_SEARCH_FETCH);
      }
      visible = visible.slice(0, wanted);
      const now = ctx.now();
      return {
        items: visible.map(({ hit, tripId }) => ({
          entityType: hit.entityType,
          entityId: hit.entityId,
          title: hit.title,
          snippet: hit.snippet,
          tripId,
          day:
            hit.entityType === 'event'
              ? nextEventDay(db, ctx.userId, now, hit.entityId)
              : hit.entityType === 'routine'
                ? nextRoutineDay(db, ctx.userId, now, hit.entityId)
                : null,
        })),
      };
    },

    reindex(ctx) {
      return core.transaction(() => ({ indexed: reindexUser(core, ctx.userId) }));
    },
  };
}
