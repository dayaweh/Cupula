import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  CupolaRole,
  SearchQuery,
  SearchRecent,
  SearchRecentList,
  SearchResult,
  SearchSpecial,
} from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  eventExceptions,
  events,
  journalDays,
  newId,
  projectMemberAreas,
  projects,
  routines,
  scoped,
  searchIndex,
  searchRecents,
  specialPages,
  travelTrips,
  weeklyReviews,
} from '@cupula/db';
import type { EventException as EventExceptionRow, JsonObject } from '@cupula/db';
import { addDays, dayStartMs, formatDay, weekdayOfDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { defaultRecurrenceLimits, nextAfter } from '../recurrence.ts';
import type { SeriesException, SeriesInput } from '../recurrence.ts';
import { toJsonObject } from '../registry.ts';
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

type SearchHitRow = ReturnType<typeof searchIndex.query>[number];

interface CupolaInfo {
  readonly live: boolean;
  readonly personal: boolean;
}

interface ResolvedHit {
  readonly row: JsonObject | null;
  readonly visible: boolean;
  readonly tripId: string | null;
}

const ROLE_TYPES = ['page', 'project', 'dream', 'dream_board', 'travel_trip'] as const;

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

function hitKey(hit: { entityType: string; entityId: string }): string {
  return `${hit.entityType}\u0000${hit.entityId}`;
}

export function createSearchService(core: Core): SearchService {
  const { db } = core;

  interface Resolver {
    resolve(hits: readonly SearchHitRow[]): void;
    keeps(hit: SearchHitRow): boolean;
    specialOf(hit: SearchHitRow): SearchSpecial | null;
    tripIdOf(hit: SearchHitRow): string | null;
    dayOf(hits: readonly SearchHitRow[]): Map<string, string | null>;
  }

  function createResolver(ctx: Ctx, input: SearchQuery): Resolver {
    const userId = ctx.userId;
    const resolved = new Map<string, ResolvedHit>();
    const cupolaInfo = new Map<string, CupolaInfo>();
    const cupolaChecked = new Set<string>();
    const memberRole = new Map<string, CupolaRole>();
    const memberChecked = new Set<string>();
    const projectCupolas = new Map<string, string | null>();
    const projectArea = new Map<string, string | null>();
    const reservationTrips = new Map<string, typeof travelTrips.$inferSelect>();
    const special = new Map<string, SearchSpecial | null>();
    let timeZone: string | null = null;

    function zone(): string {
      timeZone ??= userTimeZone(db, userId);
      return timeZone;
    }

    function loadCupolas(ids: readonly string[]): void {
      const missing = ids.filter((id) => !cupolaChecked.has(id));
      if (missing.length === 0) return;
      for (const row of db
        .select({ id: cupolas.id, isPersonal: cupolas.isPersonal, deletedAt: cupolas.deletedAt })
        .from(cupolas)
        .where(inArray(cupolas.id, missing))
        .all()) {
        cupolaInfo.set(row.id, { live: row.deletedAt === null, personal: row.isPersonal });
      }
      for (const id of missing) cupolaChecked.add(id);
    }

    function loadMembers(ids: readonly string[]): void {
      const missing = ids.filter((id) => !memberChecked.has(id));
      if (missing.length === 0) return;
      for (const row of db
        .select({ cupolaId: cupolaMembers.cupolaId, role: cupolaMembers.role })
        .from(cupolaMembers)
        .where(
          and(
            eq(cupolaMembers.userId, userId),
            inArray(cupolaMembers.cupolaId, missing),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .all()) {
        memberRole.set(row.cupolaId, row.role);
      }
      for (const id of missing) memberChecked.add(id);
    }

    function membershipOf(cupolaId: string | null): CupolaRole | null {
      if (cupolaId === null) return null;
      if (!memberChecked.has(cupolaId)) loadMembers([cupolaId]);
      return memberRole.get(cupolaId) ?? null;
    }

    function scopeRoleOf(cupolaId: string | null, ownerId: unknown): CupolaRole | null {
      if (cupolaId === null) {
        return ownerId === userId ? 'owner' : null;
      }
      if (!cupolaChecked.has(cupolaId)) loadCupolas([cupolaId]);
      if (cupolaInfo.get(cupolaId)?.live !== true) return null;
      return membershipOf(cupolaId);
    }

    function loadSpecial(pageIds: readonly string[]): void {
      const missing = pageIds.filter((id) => !special.has(id));
      if (missing.length === 0) return;
      for (const row of db
        .select({ pageId: journalDays.pageId })
        .from(journalDays)
        .where(and(scoped(journalDays, userId), inArray(journalDays.pageId, missing)))
        .all()) {
        if (row.pageId !== null) special.set(row.pageId, 'journal');
      }
      for (const row of db
        .select({ pageId: specialPages.pageId, kind: specialPages.kind })
        .from(specialPages)
        .where(and(scoped(specialPages, userId), inArray(specialPages.pageId, missing)))
        .all()) {
        if (!special.has(row.pageId)) {
          special.set(row.pageId, row.kind === 'journal' ? 'journal' : 'review');
        }
      }
      for (const row of db
        .select({ pageId: weeklyReviews.pageId })
        .from(weeklyReviews)
        .where(and(scoped(weeklyReviews, userId), inArray(weeklyReviews.pageId, missing)))
        .all()) {
        if (row.pageId !== null && !special.has(row.pageId)) {
          special.set(row.pageId, 'review');
        }
      }
      for (const id of missing) {
        if (!special.has(id)) special.set(id, null);
      }
    }

    function loadAreas(projectIds: readonly string[]): void {
      const missing = projectIds.filter((id) => !projectArea.has(id));
      if (missing.length === 0) return;
      for (const row of db
        .select({
          projectId: projectMemberAreas.projectId,
          lifeAreaId: projectMemberAreas.lifeAreaId,
        })
        .from(projectMemberAreas)
        .where(
          and(
            inArray(projectMemberAreas.projectId, missing),
            eq(projectMemberAreas.userId, userId),
            isNull(projectMemberAreas.deletedAt),
          ),
        )
        .all()) {
        if (!projectArea.has(row.projectId)) projectArea.set(row.projectId, row.lifeAreaId);
      }
      for (const id of missing) {
        if (!projectArea.has(id)) projectArea.set(id, null);
      }
    }

    function rowsOf(rowsByType: Map<string, Map<string, JsonObject>>, cupolaIds: Set<string>) {
      for (const type of ROLE_TYPES) {
        const rows = rowsByType.get(type);
        if (rows === undefined) continue;
        for (const row of rows.values()) {
          const cupolaId = row['cupolaId'];
          if (typeof cupolaId === 'string') cupolaIds.add(cupolaId);
        }
      }
    }

    function loadReservationTrips(rowsByType: Map<string, Map<string, JsonObject>>): string[] {
      const reservationRows = rowsByType.get('travel_reservation');
      if (reservationRows === undefined) return [];
      const cupolaIds: string[] = [];
      for (const row of reservationRows.values()) {
        const tripId = row['tripId'];
        if (typeof tripId !== 'string' || reservationTrips.has(tripId)) continue;
        const trip = db.select().from(travelTrips).where(eq(travelTrips.id, tripId)).get();
        if (trip !== undefined) reservationTrips.set(tripId, trip);
      }
      for (const trip of reservationTrips.values()) {
        if (trip.cupolaId !== null) cupolaIds.push(trip.cupolaId);
      }
      return cupolaIds;
    }

    function loadTaskProjects(rowsByType: Map<string, Map<string, JsonObject>>): string[] {
      const taskRows = rowsByType.get('task');
      if (taskRows === undefined) return [];
      const projectIds = new Set<string>();
      for (const row of taskRows.values()) {
        const projectId = row['projectId'];
        if (typeof projectId === 'string' && !projectCupolas.has(projectId)) {
          projectIds.add(projectId);
        }
      }
      if (projectIds.size > 0) {
        for (const row of db
          .select({ id: projects.id, cupolaId: projects.cupolaId })
          .from(projects)
          .where(inArray(projects.id, [...projectIds]))
          .all()) {
          projectCupolas.set(row.id, row.cupolaId);
        }
        for (const id of projectIds) {
          if (!projectCupolas.has(id)) projectCupolas.set(id, null);
        }
      }
      const cupolaIds: string[] = [];
      for (const row of taskRows.values()) {
        const projectId = row['projectId'];
        if (typeof projectId !== 'string') continue;
        const cupolaId = projectCupolas.get(projectId);
        if (typeof cupolaId === 'string') cupolaIds.push(cupolaId);
      }
      return cupolaIds;
    }

    function resolve(hits: readonly SearchHitRow[]): void {
      const fresh = hits.filter((hit) => !resolved.has(hitKey(hit)));
      if (fresh.length === 0) return;

      const byType = new Map<string, string[]>();
      for (const hit of fresh) {
        const list = byType.get(hit.entityType) ?? [];
        list.push(hit.entityId);
        byType.set(hit.entityType, list);
      }

      const rowsByType = new Map<string, Map<string, JsonObject>>();
      for (const [type, ids] of byType) {
        const definition = core.registry.find(type);
        const rows = new Map<string, JsonObject>();
        if (definition !== undefined) {
          for (const row of db
            .select()
            .from(definition.table)
            .where(inArray(definition.table.id, [...new Set(ids)]))
            .all()) {
            const id: unknown = Reflect.get(row, 'id');
            if (typeof id === 'string') {
              rows.set(id, toJsonObject(row));
            }
          }
        }
        rowsByType.set(type, rows);
      }

      const cupolaIds = new Set<string>();
      rowsOf(rowsByType, cupolaIds);
      for (const id of loadReservationTrips(rowsByType)) cupolaIds.add(id);
      for (const id of loadTaskProjects(rowsByType)) cupolaIds.add(id);
      loadCupolas([...cupolaIds]);
      loadMembers([...cupolaIds]);

      if (input.lifeAreaId !== undefined) {
        const projectRows = rowsByType.get('project');
        loadAreas(projectRows === undefined ? [] : [...projectRows.keys()]);
      }

      const pageRows = rowsByType.get('page');
      if (pageRows !== undefined) loadSpecial([...pageRows.keys()]);

      for (const hit of fresh) {
        const { entityType, entityId } = hit;
        const row = rowsByType.get(entityType)?.get(entityId) ?? null;
        let visible = true;
        let tripId: string | null = null;

        if (entityType === 'page') {
          visible =
            row !== null &&
            row['deletedAt'] === null &&
            (row['cupolaId'] === null
              ? row['userId'] === userId
              : membershipOf(row['cupolaId'] as string) !== null);
        } else if (entityType === 'project') {
          const cupolaId = row?.['cupolaId'];
          visible =
            row !== null &&
            row['deletedAt'] === null &&
            typeof cupolaId === 'string' &&
            membershipOf(cupolaId) !== null;
        } else if (entityType === 'dream' || entityType === 'dream_board') {
          visible =
            row !== null &&
            row['deletedAt'] === null &&
            scopeRoleOf(
              typeof row['cupolaId'] === 'string' ? row['cupolaId'] : null,
              row['userId'],
            ) !== null;
        } else if (entityType === 'person' || entityType === 'travel_place') {
          visible = row !== null && row['deletedAt'] === null && row['userId'] === userId;
        } else if (entityType === 'travel_trip') {
          visible =
            row !== null &&
            row['deletedAt'] === null &&
            scopeRoleOf(
              typeof row['cupolaId'] === 'string' ? row['cupolaId'] : null,
              row['userId'],
            ) !== null;
        } else if (entityType === 'travel_reservation') {
          const reservationTripId = row?.['tripId'];
          const trip =
            typeof reservationTripId === 'string'
              ? reservationTrips.get(reservationTripId)
              : undefined;
          visible =
            row !== null &&
            row['deletedAt'] === null &&
            trip !== undefined &&
            trip.deletedAt === null &&
            scopeRoleOf(trip.cupolaId, trip.userId) !== null;
          tripId = visible && typeof reservationTripId === 'string' ? reservationTripId : null;
        }

        resolved.set(hitKey(hit), { row, visible, tripId });
      }
    }

    function areaOf(entityType: string, row: JsonObject | null, entityId: string): unknown {
      if (entityType === 'project') {
        return projectArea.get(entityId);
      }
      if (row === null || !Object.hasOwn(row, 'lifeAreaId')) {
        return undefined;
      }
      return typeof row['lifeAreaId'] === 'string' ? row['lifeAreaId'] : null;
    }

    function cupolaOf(
      entityType: string,
      row: JsonObject | null,
      tripId: string | null,
    ): string | null {
      if (entityType === 'travel_reservation') {
        if (tripId === null) return null;
        return reservationTrips.get(tripId)?.cupolaId ?? null;
      }
      if (entityType === 'task') {
        const projectId = row?.['projectId'];
        if (typeof projectId !== 'string') return null;
        return projectCupolas.get(projectId) ?? null;
      }
      if (
        entityType === 'page' ||
        entityType === 'project' ||
        entityType === 'dream' ||
        entityType === 'dream_board' ||
        entityType === 'travel_trip'
      ) {
        const value = row?.['cupolaId'];
        return typeof value === 'string' ? value : null;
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
      if (!cupolaChecked.has(cupolaId)) loadCupolas([cupolaId]);
      return cupolaInfo.get(cupolaId)?.personal === true;
    }

    function matchesFilters(hit: SearchHitRow, record: ResolvedHit): boolean {
      const { row } = record;
      if (input.lifeAreaId !== undefined) {
        if (areaOf(hit.entityType, row, hit.entityId) !== input.lifeAreaId) {
          return false;
        }
      }
      if (input.from !== undefined || input.to !== undefined) {
        const updatedAt = row === null ? null : row['updatedAt'];
        if (typeof updatedAt !== 'number') {
          return false;
        }
        if (input.from !== undefined && updatedAt < dayStartMs(input.from, zone())) {
          return false;
        }
        if (input.to !== undefined && updatedAt >= dayStartMs(addDays(input.to, 1), zone())) {
          return false;
        }
      }
      if (input.scope !== undefined && input.scope !== 'all') {
        const cupolaId = cupolaOf(hit.entityType, row, record.tripId);
        if (input.scope === 'personal') {
          if (!isPersonalScope(hit.entityType, cupolaId)) {
            return false;
          }
        } else if (cupolaId !== input.scope) {
          return false;
        }
      }
      return true;
    }

    function dayOf(hits: readonly SearchHitRow[]): Map<string, string | null> {
      const days = new Map<string, string | null>();
      const eventIds = new Set<string>();
      const routineIds = new Set<string>();
      for (const hit of hits) {
        if (hit.entityType === 'event') eventIds.add(hit.entityId);
        if (hit.entityType === 'routine') routineIds.add(hit.entityId);
      }
      if (eventIds.size === 0 && routineIds.size === 0) {
        return days;
      }
      const now = ctx.now();
      if (eventIds.size > 0) {
        const exceptions = new Map<string, SeriesException[]>();
        for (const row of db
          .select()
          .from(eventExceptions)
          .where(inArray(eventExceptions.eventId, [...eventIds]))
          .all()) {
          const list = exceptions.get(row.eventId) ?? [];
          list.push(toSeriesException(row));
          exceptions.set(row.eventId, list);
        }
        for (const row of db
          .select()
          .from(events)
          .where(inArray(events.id, [...eventIds]))
          .all()) {
          const series: SeriesInput = {
            startAt: row.startAt,
            endAt: row.endAt,
            allDay: row.allDay,
            timeZone: row.timeZone,
            rrule: row.rrule,
            exceptions: exceptions.get(row.id) ?? [],
          };
          let day: string | null = null;
          try {
            const occurrence = nextAfter(series, now, defaultRecurrenceLimits(now));
            day = occurrence === null ? null : formatDay(occurrence.startAt, zone());
          } catch {
            day = null;
          }
          days.set(hitKey({ entityType: 'event', entityId: row.id }), day);
        }
      }
      if (routineIds.size > 0) {
        const today = formatDay(now, zone());
        for (const row of db
          .select({
            id: routines.id,
            daysOfWeek: routines.daysOfWeek,
            isActive: routines.isActive,
          })
          .from(routines)
          .where(inArray(routines.id, [...routineIds]))
          .all()) {
          let day: string | null = null;
          if (row.isActive) {
            const scheduled = new Set(
              row.daysOfWeek
                .split(',')
                .map((value) => Number(value))
                .filter((value) => Number.isInteger(value)),
            );
            for (let offset = 0; offset < 7; offset += 1) {
              const candidate = addDays(today, offset);
              if (scheduled.has(weekdayOfDay(candidate))) {
                day = candidate;
                break;
              }
            }
          }
          days.set(hitKey({ entityType: 'routine', entityId: row.id }), day);
        }
      }
      return days;
    }

    return {
      resolve,
      keeps(hit) {
        const record = resolved.get(hitKey(hit));
        if (record === undefined || !record.visible) return false;
        return matchesFilters(hit, record);
      },
      specialOf(hit) {
        if (hit.entityType !== 'page') return null;
        return special.get(hit.entityId) ?? null;
      },
      tripIdOf(hit) {
        return resolved.get(hitKey(hit))?.tripId ?? null;
      },
      dayOf,
    };
  }

  function scopeRoleOf(scope: string, userId: string): CupolaRole | null {
    const row = db
      .select({ role: cupolaMembers.role })
      .from(cupolaMembers)
      .where(
        and(
          eq(cupolaMembers.cupolaId, scope),
          eq(cupolaMembers.userId, userId),
          isNull(cupolaMembers.deletedAt),
        ),
      )
      .get();
    return row?.role ?? null;
  }

  return {
    query(ctx, input) {
      input.entityTypes?.forEach((type) => core.registry.get(type));
      if (
        typeof input.scope === 'string' &&
        input.scope !== 'all' &&
        input.scope !== 'personal' &&
        scopeRoleOf(input.scope, ctx.userId) === null
      ) {
        return { items: [] };
      }
      const wanted = Number.isFinite(input.limit) ? Math.max(1, Math.trunc(input.limit)) : 1;
      let fetchLimit = Math.min(wanted, MAX_SEARCH_FETCH);
      let hits: SearchHitRow[] = [];
      const resolver = createResolver(ctx, input);
      for (let round = 0; round < MAX_SEARCH_ROUNDS; round += 1) {
        hits = searchIndex.query(core.handle, {
          userId: ctx.userId,
          q: input.q,
          limit: fetchLimit,
          ...(input.entityTypes === undefined ? {} : { entityTypes: input.entityTypes }),
        });
        resolver.resolve(hits);
        const visible = hits.filter((hit) => resolver.keeps(hit));
        if (
          visible.length >= wanted ||
          hits.length < fetchLimit ||
          fetchLimit >= MAX_SEARCH_FETCH
        ) {
          break;
        }
        fetchLimit = Math.min(fetchLimit * 2, MAX_SEARCH_FETCH);
      }
      const chosen = hits.filter((hit) => resolver.keeps(hit)).slice(0, wanted);
      const days = resolver.dayOf(chosen);
      return {
        items: chosen.map((hit) => ({
          entityType: hit.entityType,
          entityId: hit.entityId,
          title: hit.title,
          snippet: hit.snippet,
          tripId: resolver.tripIdOf(hit),
          special: resolver.specialOf(hit),
          day: days.get(hitKey(hit)) ?? null,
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
