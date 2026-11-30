import { and, desc, eq, isNull } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  SearchQuery,
  SearchRecent,
  SearchRecentList,
  SearchResult,
  SearchSpecial,
} from '@cupula/contracts';
import {
  cupolas,
  dreamBoards,
  dreams,
  eventExceptions,
  events,
  journalDays,
  newId,
  people,
  projectMemberAreas,
  projects,
  routines,
  scoped,
  searchIndex,
  searchRecents,
  specialPages,
  travelPlaces,
  travelReservations,
  travelTrips,
  weeklyReviews,
} from '@cupula/db';
import type { CupulaDatabase, EventException as EventExceptionRow } from '@cupula/db';
import { addDays, dayStartMs, formatDay, weekdayOfDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { defaultRecurrenceLimits, nextAfter } from '../recurrence.ts';
import type { SeriesException, SeriesInput } from '../recurrence.ts';
import { travelRoleOf } from '../travel/access.ts';
import { boardRoleOf, dreamRoleOf } from '../dreams/access.ts';
import { cupolaRoleOf, resolveLivePageAccess } from './page-access.ts';
import { userTimeZone } from './settings.ts';

export interface SearchService {
  query(ctx: Ctx, input: SearchQuery): SearchResult;
  reindex(ctx: Ctx): { indexed: number };
  recents: SearchRecentsService;
}

export interface SearchRecentsService {
  list(ctx: Ctx): SearchRecentList;
  add(ctx: Ctx, query: string): SearchRecent;
  clear(ctx: Ctx): void;
  remove(ctx: Ctx, id: string): void;
}

const RECENT_MISSING_MESSAGE = 'Busca não encontrada.';
const RECENT_QUERY_MESSAGE = 'Digite o que procurar.';

function recentQueryKey(query: string): string {
  return query
    .trim()
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/\s+/gu, ' ')
    .trim();
}

function toRecent(row: { id: string; query: string; usedAt: number }): SearchRecent {
  return { id: row.id, query: row.query, usedAt: row.usedAt };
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

  function hitRow(entityType: string, entityId: string): Record<string, unknown> | null {
    const definition = core.registry.find(entityType);
    return definition === undefined ? null : core.registry.rawRow(db, definition, entityId);
  }

  function areaOf(ctx: Ctx, entityType: string, entityId: string): string | null | undefined {
    if (entityType === 'project') {
      const row = db
        .select({ lifeAreaId: projectMemberAreas.lifeAreaId })
        .from(projectMemberAreas)
        .where(
          and(
            eq(projectMemberAreas.projectId, entityId),
            eq(projectMemberAreas.userId, ctx.userId),
            isNull(projectMemberAreas.deletedAt),
          ),
        )
        .get();
      return row === undefined ? null : row.lifeAreaId;
    }
    const row = hitRow(entityType, entityId);
    if (row === null || !Object.hasOwn(row, 'lifeAreaId')) {
      return undefined;
    }
    return typeof row['lifeAreaId'] === 'string' ? row['lifeAreaId'] : null;
  }

  function matchesFilters(
    ctx: Ctx,
    entityType: string,
    entityId: string,
    tripId: string | null,
    input: SearchQuery,
  ): boolean {
    if (input.lifeAreaId !== undefined) {
      if (areaOf(ctx, entityType, entityId) !== input.lifeAreaId) {
        return false;
      }
    }
    if (input.from !== undefined || input.to !== undefined) {
      const row = hitRow(entityType, entityId);
      const updatedAt = row === null ? null : row['updatedAt'];
      if (typeof updatedAt !== 'number') {
        return false;
      }
      const timeZone = userTimeZone(db, ctx.userId);
      if (input.from !== undefined && updatedAt < dayStartMs(input.from, timeZone)) {
        return false;
      }
      if (input.to !== undefined && updatedAt >= dayStartMs(addDays(input.to, 1), timeZone)) {
        return false;
      }
    }
    if (input.scope !== undefined && input.scope !== 'all') {
      const cupolaId = cupolaOfHit(entityType, entityId, tripId);
      if (input.scope === 'personal') {
        if (!isPersonalScope(entityType, cupolaId)) {
          return false;
        }
      } else if (cupolaId !== input.scope) {
        return false;
      }
    }
    return true;
  }

  function cupolaOfHit(entityType: string, entityId: string, tripId: string | null): string | null {
    if (
      entityType === 'page' ||
      entityType === 'dream' ||
      entityType === 'dream_board' ||
      entityType === 'travel_trip'
    ) {
      const value = hitRow(entityType, entityId)?.['cupolaId'];
      return typeof value === 'string' ? value : null;
    }
    if (entityType === 'project') {
      const row = db
        .select({ cupolaId: projects.cupolaId })
        .from(projects)
        .where(eq(projects.id, entityId))
        .get();
      return row?.cupolaId ?? null;
    }
    if (entityType === 'travel_reservation' && tripId !== null) {
      const row = db
        .select({ cupolaId: travelTrips.cupolaId })
        .from(travelTrips)
        .where(eq(travelTrips.id, tripId))
        .get();
      return row?.cupolaId ?? null;
    }
    return null;
  }

  function isPersonalScope(entityType: string, cupolaId: string | null): boolean {
    if (cupolaId === null) {
      return true;
    }
    if (entityType !== 'project') {
      return false;
    }
    const row = db
      .select({ isPersonal: cupolas.isPersonal })
      .from(cupolas)
      .where(eq(cupolas.id, cupolaId))
      .get();
    return row?.isPersonal === true;
  }

  function specialOfHit(ctx: Ctx, entityType: string, entityId: string): SearchSpecial | null {
    if (entityType !== 'page') {
      return null;
    }
    const day = db
      .select({ id: journalDays.id })
      .from(journalDays)
      .where(and(scoped(journalDays, ctx.userId), eq(journalDays.pageId, entityId)))
      .get();
    if (day !== undefined) {
      return 'journal';
    }
    const mother = db
      .select({ kind: specialPages.kind })
      .from(specialPages)
      .where(and(scoped(specialPages, ctx.userId), eq(specialPages.pageId, entityId)))
      .get();
    if (mother !== undefined) {
      return mother.kind === 'journal' ? 'journal' : 'review';
    }
    const review = db
      .select({ id: weeklyReviews.id })
      .from(weeklyReviews)
      .where(and(scoped(weeklyReviews, ctx.userId), eq(weeklyReviews.pageId, entityId)))
      .get();
    if (review !== undefined) {
      return 'review';
    }
    return null;
  }

  return {
    query(ctx, input) {
      input.entityTypes?.forEach((type) => core.registry.get(type));
      if (
        typeof input.scope === 'string' &&
        input.scope !== 'all' &&
        input.scope !== 'personal' &&
        cupolaRoleOf(db, input.scope, ctx.userId) === null
      ) {
        return { items: [] };
      }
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
        visible = checked.filter(
          (entry) =>
            entry.visible &&
            matchesFilters(ctx, entry.hit.entityType, entry.hit.entityId, entry.tripId, input),
        );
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
          special: specialOfHit(ctx, hit.entityType, hit.entityId),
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

    recents: {
      list(ctx) {
        return {
          items: db
            .select()
            .from(searchRecents)
            .where(scoped(searchRecents, ctx.userId))
            .orderBy(desc(searchRecents.usedAt), desc(searchRecents.id))
            .limit(LIMITS.searchRecents)
            .all()
            .map(toRecent),
        };
      },

      add(ctx, input) {
        const query = input.trim();
        if (query.length === 0 || query.length > LIMITS.searchQuery) {
          throw new ValidationError(RECENT_QUERY_MESSAGE);
        }
        const queryKey = recentQueryKey(query);
        const now = ctx.now();
        const existing = db
          .select()
          .from(searchRecents)
          .where(and(scoped(searchRecents, ctx.userId), eq(searchRecents.queryKey, queryKey)))
          .get();
        const id = existing?.id ?? newId();
        if (existing === undefined) {
          db.insert(searchRecents)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              query,
              queryKey,
              usedAt: now,
            })
            .run();
        } else {
          db.update(searchRecents)
            .set({ query, usedAt: now, updatedAt: now })
            .where(and(eq(searchRecents.userId, ctx.userId), eq(searchRecents.id, id)))
            .run();
        }
        const stale = db
          .select({ id: searchRecents.id })
          .from(searchRecents)
          .where(eq(searchRecents.userId, ctx.userId))
          .orderBy(desc(searchRecents.usedAt), desc(searchRecents.id))
          .all()
          .slice(LIMITS.searchRecents);
        for (const row of stale) {
          db.delete(searchRecents)
            .where(and(eq(searchRecents.userId, ctx.userId), eq(searchRecents.id, row.id)))
            .run();
        }
        return toRecent(ownRecent(ctx.userId, id));
      },

      clear(ctx) {
        db.delete(searchRecents).where(eq(searchRecents.userId, ctx.userId)).run();
      },

      remove(ctx, id) {
        ownRecent(ctx.userId, id);
        db.delete(searchRecents)
          .where(and(eq(searchRecents.userId, ctx.userId), eq(searchRecents.id, id)))
          .run();
      },
    },
  };

  function ownRecent(userId: string, id: string) {
    const row = db
      .select()
      .from(searchRecents)
      .where(and(eq(searchRecents.userId, userId), eq(searchRecents.id, id)))
      .get();
    if (row === undefined || row.deletedAt !== null) {
      throw new NotFoundError(RECENT_MISSING_MESSAGE);
    }
    return row;
  }
}
