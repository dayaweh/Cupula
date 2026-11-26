import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  DreamDetail,
  DreamFromTravelInput,
  DreamLink,
  DreamLinkInput,
  DreamLinkTarget,
  DreamLinks,
  DreamRef,
  DreamTravelCandidates,
  DreamTravelPlaceCandidate,
  DreamTravelTripCandidate,
  DreamTransformInput,
} from '@cupula/contracts';
import {
  cupolas,
  dreamBoardItems,
  dreamLinks,
  dreams,
  goals as goalsTable,
  newId,
  projects,
  softDelete,
  taggings,
  tags,
  tasks,
  touch,
  travelPlaces,
  travelReservations,
  travelStops,
  travelTrips,
} from '@cupula/db';
import type { CupulaDatabase, Dream as DreamRow } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, isUniqueViolation } from '../errors.ts';
import { DREAM_TRANSFORM_TYPE, dreamTransformSnapshot } from '../entities.ts';
import { afterLink } from '../dreams/status.ts';
import { requireBoard, requireDream, scopeRoleOf, cupolaScopeRole } from '../dreams/access.ts';
import { projectProgress } from '../projects/progress.ts';
import { effectiveRange } from '../travel/dates.ts';
import { statusOf } from '../travel/status.ts';
import { createDreamsService } from './dreams.ts';
import { createRemindersService } from './reminders.ts';
import { userTimeZone } from './settings.ts';
import type { GoalsService } from './goals.ts';
import type { ProjectsService } from './projects.ts';
import type { TravelPlacesService } from './travel-places.ts';
import type { TravelTripsService } from './travel-trips.ts';
import type { DreamImagesService } from './dream-images.ts';

const MISSING_LINK_MESSAGE = 'Ligação não encontrada.';
const MISSING_TARGET_MESSAGE = 'O registro ligado não foi encontrado.';
const TOO_MANY_MESSAGE = `Um sonho tem no máximo ${String(LIMITS.dreamLinksPerDream)} ligações.`;
const REPEATED_MESSAGE = 'Este sonho já está ligado a esse registro.';

const TRIP_LABELS: Readonly<Record<string, string>> = {
  dream: 'sonho',
  planning: 'planejando',
  booked: 'reservado',
  ongoing: 'acontecendo',
  done: 'concluída',
  cancelled: 'cancelada',
};

export interface DreamTargetRef {
  readonly targetType: DreamLinkTarget;
  readonly targetId: string;
}

export interface DreamTargetReading {
  readonly title: string;
  readonly label: string;
  readonly percent: number | null;
  readonly fulfilled: boolean;
}

export interface DreamLinksDeps {
  readonly goals: GoalsService;
  readonly projects: ProjectsService;
  readonly trips: TravelTripsService;
  readonly places: TravelPlacesService;
  readonly images: DreamImagesService;
}

export interface DreamLinksService {
  list(ctx: Ctx, dreamId: string): DreamLinks;
  transform(ctx: Ctx, dreamId: string, input: DreamTransformInput): DreamDetail;
  link(ctx: Ctx, dreamId: string, target: DreamLinkInput): DreamDetail;
  unlink(ctx: Ctx, dreamId: string, linkId: string): DreamDetail;
  dismissSuggestion(ctx: Ctx, dreamId: string, linkId: string): DreamLink;
  fromTravel(ctx: Ctx, boardId: string, input: DreamFromTravelInput): Promise<DreamDetail>;
  travelCandidates(ctx: Ctx, boardId: string): DreamTravelCandidates;
  readTargets(ctx: Ctx, links: readonly DreamTargetRef[]): Map<string, DreamTargetReading>;
  dreamOf(ctx: Ctx, targetType: DreamLinkTarget, targetId: string): DreamRef | null;
}

export function dreamTargetKey(targetType: DreamLinkTarget, targetId: string): string {
  return `${targetType}:${targetId}`;
}

function personalLink(targetType: DreamLinkTarget): boolean {
  return targetType === 'goal' || targetType === 'travel_place';
}

export function dreamRefOf(
  db: CupulaDatabase,
  ctx: Ctx,
  targetType: DreamLinkTarget,
  targetId: string,
): DreamRef | null {
  return dreamRefsOf(db, ctx, targetType, [targetId]).get(targetId) ?? null;
}

export function dreamRefsOf(
  db: CupulaDatabase,
  ctx: Ctx,
  targetType: DreamLinkTarget,
  targetIds: readonly string[],
): Map<string, DreamRef> {
  const result = new Map<string, DreamRef>();
  if (targetIds.length === 0) {
    return result;
  }
  const rows = db
    .select({
      targetId: dreamLinks.targetId,
      id: dreams.id,
      title: dreams.title,
      cupolaId: dreams.cupolaId,
      ownerId: dreams.userId,
    })
    .from(dreamLinks)
    .innerJoin(dreams, and(eq(dreams.id, dreamLinks.dreamId), isNull(dreams.deletedAt)))
    .where(
      and(
        eq(dreamLinks.targetType, targetType),
        inArray(dreamLinks.targetId, [...targetIds]),
        isNull(dreamLinks.deletedAt),
        personalLink(targetType) ? eq(dreamLinks.userId, ctx.userId) : undefined,
      ),
    )
    .orderBy(asc(dreamLinks.createdAt), asc(dreamLinks.id))
    .all();
  for (const row of rows) {
    if (result.has(row.targetId)) {
      continue;
    }
    if (scopeRoleOf(db, ctx.userId, row.ownerId, row.cupolaId) !== null) {
      result.set(row.targetId, { id: row.id, title: row.title });
    }
  }
  return result;
}

export function readDreamTargets(
  core: Core,
  goals: GoalsService,
  ctx: Ctx,
  links: readonly DreamTargetRef[],
): Map<string, DreamTargetReading> {
  const { db } = core;
  const result = new Map<string, DreamTargetReading>();
  const byType = new Map<DreamLinkTarget, Set<string>>();
  for (const link of links) {
    const bucket = byType.get(link.targetType);
    if (bucket === undefined) {
      byType.set(link.targetType, new Set([link.targetId]));
    } else {
      bucket.add(link.targetId);
    }
  }

  const goalIds = [...(byType.get('goal') ?? [])];
  if (goalIds.length > 0) {
    const readings = goals.readMany(ctx, goalIds);
    const states = db
      .select({ id: goalsTable.id, completedAt: goalsTable.completedAt })
      .from(goalsTable)
      .where(
        and(
          inArray(goalsTable.id, goalIds),
          eq(goalsTable.userId, ctx.userId),
          isNull(goalsTable.deletedAt),
        ),
      )
      .all();
    for (const goal of states) {
      const reading = readings.get(goal.id);
      if (reading === undefined) {
        continue;
      }
      result.set(dreamTargetKey('goal', goal.id), {
        title: reading.title,
        label: `meta ${String(reading.percent)}%`,
        percent: reading.percent,
        fulfilled: goal.completedAt !== null,
      });
    }
  }

  const projectIds = [...(byType.get('project') ?? [])];
  if (projectIds.length > 0) {
    const projectRows = db
      .select({
        id: projects.id,
        name: projects.name,
        closedAt: projects.closedAt,
        manualProgress: projects.manualProgress,
      })
      .from(projects)
      .where(and(inArray(projects.id, projectIds), isNull(projects.deletedAt)))
      .all();
    const taskRows = db
      .select({
        projectId: tasks.projectId,
        status: tasks.status,
        parentId: tasks.parentId,
        rrule: tasks.rrule,
        deletedAt: tasks.deletedAt,
      })
      .from(tasks)
      .where(and(inArray(tasks.projectId, projectIds), isNull(tasks.deletedAt)))
      .all();
    for (const project of projectRows) {
      const own = taskRows.filter((task) => task.projectId === project.id);
      const progress = projectProgress(own, project.manualProgress);
      result.set(dreamTargetKey('project', project.id), {
        title: project.name,
        label: `projeto ${String(progress.percent)}%`,
        percent: progress.percent,
        fulfilled: project.closedAt !== null,
      });
    }
  }

  const tripIds = [...(byType.get('travel_trip') ?? [])];
  if (tripIds.length > 0) {
    const today = formatDay(ctx.now(), userTimeZone(db, ctx.userId));
    const tripRows = db
      .select()
      .from(travelTrips)
      .where(and(inArray(travelTrips.id, tripIds), isNull(travelTrips.deletedAt)))
      .all();
    const stopRows = db
      .select({
        tripId: travelStops.tripId,
        startDay: travelStops.startDay,
        endDay: travelStops.endDay,
      })
      .from(travelStops)
      .where(and(inArray(travelStops.tripId, tripIds), isNull(travelStops.deletedAt)))
      .orderBy(asc(travelStops.position), asc(travelStops.id))
      .all();
    const confirmedRows = db
      .select({ tripId: travelReservations.tripId })
      .from(travelReservations)
      .where(
        and(
          inArray(travelReservations.tripId, tripIds),
          eq(travelReservations.status, 'confirmed'),
          isNull(travelReservations.deletedAt),
        ),
      )
      .groupBy(travelReservations.tripId)
      .all();
    const confirmedSet = new Set(confirmedRows.map((row) => row.tripId));
    for (const trip of tripRows) {
      const stops = stopRows.filter((stop) => stop.tripId === trip.id);
      const range = effectiveRange(trip, stops);
      const status = statusOf({
        stored: trip.status,
        range,
        hasConfirmedReservation: confirmedSet.has(trip.id),
        today,
      });
      result.set(dreamTargetKey('travel_trip', trip.id), {
        title: trip.name,
        label: `viagem: ${TRIP_LABELS[status] ?? status}`,
        percent: null,
        fulfilled: status === 'done',
      });
    }
  }

  const placeIds = [...(byType.get('travel_place') ?? [])];
  if (placeIds.length > 0) {
    const placeRows = db
      .select({
        id: travelPlaces.id,
        name: travelPlaces.name,
        kind: travelPlaces.kind,
        visitedDay: travelPlaces.visitedDay,
      })
      .from(travelPlaces)
      .where(
        and(
          inArray(travelPlaces.id, placeIds),
          eq(travelPlaces.userId, ctx.userId),
          isNull(travelPlaces.deletedAt),
        ),
      )
      .all();
    for (const place of placeRows) {
      const visited = place.kind === 'visited';
      result.set(dreamTargetKey('travel_place', place.id), {
        title: place.name,
        label: visited ? `visitado em ${place.visitedDay ?? ''}` : 'quero conhecer',
        percent: null,
        fulfilled: visited,
      });
    }
  }

  return result;
}

export function createDreamLinksService(core: Core, deps: DreamLinksDeps): DreamLinksService {
  const { db } = core;
  const dreamsService = createDreamsService(core, { images: deps.images });
  const reminders = createRemindersService(core);

  function linkRowsOf(dreamId: string) {
    return db
      .select()
      .from(dreamLinks)
      .where(and(eq(dreamLinks.dreamId, dreamId), isNull(dreamLinks.deletedAt)))
      .orderBy(asc(dreamLinks.createdAt), asc(dreamLinks.id))
      .all();
  }

  function visibleRows(ctx: Ctx, dreamId: string) {
    return linkRowsOf(dreamId).filter(
      (row) => !personalLink(row.targetType) || row.userId === ctx.userId,
    );
  }

  function readTargets(
    ctx: Ctx,
    links: readonly DreamTargetRef[],
  ): Map<string, DreamTargetReading> {
    return readDreamTargets(core, deps.goals, ctx, links);
  }
  function readingsOf(
    ctx: Ctx,
    dreamId: string,
  ): { rows: ReturnType<typeof linkRowsOf>; readings: Map<string, DreamTargetReading> } {
    const rows = visibleRows(ctx, dreamId);
    return { rows, readings: readTargets(ctx, rows) };
  }

  function toLink(
    row: ReturnType<typeof linkRowsOf>[number],
    reading: DreamTargetReading,
  ): DreamLink {
    return {
      id: row.id,
      targetType: row.targetType,
      targetId: row.targetId,
      title: reading.title,
      label: reading.label,
      percent: reading.percent,
      fulfilled: reading.fulfilled,
      suggestionDismissedAt: row.suggestionDismissedAt,
    };
  }

  function insertLink(
    ctx: Ctx,
    dreamId: string,
    targetType: DreamLinkTarget,
    targetId: string,
    linkId = newId(),
  ): string {
    const now = ctx.now();
    try {
      db.insert(dreamLinks)
        .values({
          id: linkId,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          dreamId,
          targetType,
          targetId,
          suggestionDismissedAt: null,
          revision: 1,
        })
        .run();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(REPEATED_MESSAGE);
      }
      throw error;
    }
    return linkId;
  }

  function assertBelowLimit(dreamId: string): void {
    if (linkRowsOf(dreamId).length >= LIMITS.dreamLinksPerDream) {
      throw new ConflictError(TOO_MANY_MESSAGE);
    }
  }

  function applyAfterLink(ctx: Ctx, row: DreamRow): void {
    const status = afterLink(row.status);
    if (status === row.status) {
      return;
    }
    db.update(dreams)
      .set({ status, revision: row.revision + 1, ...touch(ctx.now()) })
      .where(eq(dreams.id, row.id))
      .run();
  }

  function detailOf(ctx: Ctx, dreamId: string): DreamDetail {
    return dreamsService.get(ctx, dreamId);
  }

  function projectScopeMatches(ctx: Ctx, row: DreamRow, projectCupolaId: string): boolean {
    if (row.cupolaId !== null) {
      return (
        projectCupolaId === row.cupolaId && cupolaScopeRole(db, ctx.userId, row.cupolaId) !== null
      );
    }
    const personal = db
      .select({ id: cupolas.id })
      .from(cupolas)
      .where(
        and(
          eq(cupolas.id, projectCupolaId),
          eq(cupolas.userId, ctx.userId),
          eq(cupolas.isPersonal, true),
          isNull(cupolas.deletedAt),
        ),
      )
      .get();
    return personal !== undefined;
  }

  function assertTargetInScope(
    ctx: Ctx,
    row: DreamRow,
    targetType: DreamLinkTarget,
    targetId: string,
  ): void {
    switch (targetType) {
      case 'goal': {
        const goal = db
          .select({ id: goalsTable.id })
          .from(goalsTable)
          .where(
            and(
              eq(goalsTable.id, targetId),
              eq(goalsTable.userId, ctx.userId),
              isNull(goalsTable.deletedAt),
            ),
          )
          .get();
        if (goal === undefined) {
          throw new NotFoundError(MISSING_TARGET_MESSAGE);
        }
        return;
      }
      case 'travel_place': {
        const place = db
          .select({ id: travelPlaces.id })
          .from(travelPlaces)
          .where(
            and(
              eq(travelPlaces.id, targetId),
              eq(travelPlaces.userId, ctx.userId),
              isNull(travelPlaces.deletedAt),
            ),
          )
          .get();
        if (place === undefined) {
          throw new NotFoundError(MISSING_TARGET_MESSAGE);
        }
        return;
      }
      case 'project': {
        const project = db
          .select({ id: projects.id, cupolaId: projects.cupolaId })
          .from(projects)
          .where(and(eq(projects.id, targetId), isNull(projects.deletedAt)))
          .get();
        if (project === undefined || !projectScopeMatches(ctx, row, project.cupolaId)) {
          throw new NotFoundError(MISSING_TARGET_MESSAGE);
        }
        return;
      }
      case 'travel_trip': {
        const trip = db
          .select({
            id: travelTrips.id,
            cupolaId: travelTrips.cupolaId,
            ownerId: travelTrips.userId,
          })
          .from(travelTrips)
          .where(and(eq(travelTrips.id, targetId), isNull(travelTrips.deletedAt)))
          .get();
        const matches =
          trip !== undefined &&
          (row.cupolaId === null
            ? trip.cupolaId === null && trip.ownerId === ctx.userId
            : trip.cupolaId === row.cupolaId);
        if (!matches) {
          throw new NotFoundError(MISSING_TARGET_MESSAGE);
        }
        return;
      }
    }
  }

  function visibleLinkOf(ctx: Ctx, dreamId: string, linkId: string) {
    const link = db
      .select()
      .from(dreamLinks)
      .where(
        and(
          eq(dreamLinks.id, linkId),
          eq(dreamLinks.dreamId, dreamId),
          isNull(dreamLinks.deletedAt),
        ),
      )
      .get();
    if (link === undefined || (personalLink(link.targetType) && link.userId !== ctx.userId)) {
      throw new NotFoundError(MISSING_LINK_MESSAGE);
    }
    return link;
  }

  function dreamTagIds(row: DreamRow): string[] {
    return db
      .select({ tagId: taggings.tagId })
      .from(taggings)
      .where(
        and(
          eq(taggings.userId, row.userId),
          eq(taggings.entityType, 'dream'),
          eq(taggings.entityId, row.id),
          isNull(taggings.deletedAt),
        ),
      )
      .orderBy(asc(taggings.tagId))
      .all()
      .map((entry) => entry.tagId);
  }

  function ownTagIds(ownerId: string, ids: readonly string[]): string[] {
    if (ids.length === 0) {
      return [];
    }
    return db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.userId, ownerId), inArray(tags.id, [...ids]), isNull(tags.deletedAt)))
      .orderBy(asc(tags.id))
      .all()
      .map((row) => row.id);
  }

  function transformTarget(ctx: Ctx, row: DreamRow, input: DreamTransformInput): string {
    const areaId = row.userId === ctx.userId ? (row.lifeAreaId ?? undefined) : undefined;
    switch (input.target) {
      case 'goal': {
        const fields = input.fields;
        const goal = deps.goals.create(ctx, {
          title: row.title,
          kind: fields.kind,
          ...(areaId === undefined ? {} : { lifeAreaId: areaId }),
          ...(fields.unit === undefined ? {} : { unit: fields.unit }),
          ...(fields.startValue === undefined ? {} : { startValue: fields.startValue }),
          ...(fields.targetValue === undefined ? {} : { targetValue: fields.targetValue }),
          ...(fields.dueDay === undefined ? {} : { dueDay: fields.dueDay }),
        });
        return goal.id;
      }
      case 'project': {
        const project = deps.projects.create(ctx, {
          name: row.title,
          ...(row.cupolaId === null ? {} : { cupolaId: row.cupolaId }),
          ...(areaId === undefined ? {} : { lifeAreaId: areaId }),
        });
        return project.id;
      }
      case 'travel_trip': {
        const fields = input.fields;
        const tagIds = ownTagIds(ctx.userId, dreamTagIds(row));
        const trip = deps.trips.create(ctx, {
          name: row.title,
          cupolaId: row.cupolaId,
          status: 'dream',
          ...(areaId === undefined ? {} : { lifeAreaId: areaId }),
          ...(tagIds.length === 0 ? {} : { tagIds }),
          ...(fields.startDay === undefined ? {} : { startDay: fields.startDay }),
          ...(fields.endDay === undefined ? {} : { endDay: fields.endDay }),
          ...(fields.timeZone === undefined || fields.timeZone === null
            ? {}
            : { timeZone: fields.timeZone }),
        });
        return trip.id;
      }
      case 'travel_place': {
        const fields = input.fields;
        const place = deps.places.create(ctx, {
          name: row.title,
          city: fields.city,
          country: fields.country,
          kind: 'wish',
        });
        return place.id;
      }
    }
  }

  function dreamScopeCondition(board: {
    readonly userId: string;
    readonly cupolaId: string | null;
  }) {
    return board.cupolaId === null
      ? and(isNull(dreams.cupolaId), eq(dreams.userId, board.userId))
      : eq(dreams.cupolaId, board.cupolaId);
  }

  function alreadyLinked(
    board: { readonly userId: string; readonly cupolaId: string | null },
    targetType: DreamLinkTarget,
    targetId: string,
  ): boolean {
    const row = db
      .select({ id: dreams.id })
      .from(dreamLinks)
      .innerJoin(dreams, and(eq(dreams.id, dreamLinks.dreamId), isNull(dreams.deletedAt)))
      .where(
        and(
          eq(dreamLinks.targetType, targetType),
          eq(dreamLinks.targetId, targetId),
          isNull(dreamLinks.deletedAt),
          dreamScopeCondition(board),
        ),
      )
      .get();
    return row !== undefined;
  }

  function scopeTrip(
    ctx: Ctx,
    board: { readonly userId: string; readonly cupolaId: string | null },
    tripId: string,
  ) {
    const trip = db
      .select()
      .from(travelTrips)
      .where(and(eq(travelTrips.id, tripId), isNull(travelTrips.deletedAt)))
      .get();
    const matches =
      trip !== undefined &&
      trip.status === 'dream' &&
      (board.cupolaId === null
        ? trip.cupolaId === null && trip.userId === ctx.userId
        : trip.cupolaId === board.cupolaId);
    if (!matches) {
      throw new NotFoundError(MISSING_TARGET_MESSAGE);
    }
    return trip;
  }

  function scopeWishPlace(
    ctx: Ctx,
    board: { readonly userId: string; readonly cupolaId: string | null },
    placeId: string,
  ) {
    const place = db
      .select()
      .from(travelPlaces)
      .where(
        and(
          eq(travelPlaces.id, placeId),
          eq(travelPlaces.userId, ctx.userId),
          eq(travelPlaces.kind, 'wish'),
          isNull(travelPlaces.deletedAt),
        ),
      )
      .get();
    if (place === undefined || board.cupolaId !== null) {
      throw new NotFoundError(MISSING_TARGET_MESSAGE);
    }
    return place;
  }

  function tripTagIds(ownerId: string, tripId: string): string[] {
    return db
      .select({ tagId: taggings.tagId })
      .from(taggings)
      .where(
        and(
          eq(taggings.userId, ownerId),
          eq(taggings.entityType, 'travel_trip'),
          eq(taggings.entityId, tripId),
          isNull(taggings.deletedAt),
        ),
      )
      .orderBy(asc(taggings.tagId))
      .all()
      .map((entry) => entry.tagId);
  }

  function nextDreamPosition(ownerId: string, cupolaId: string | null): number {
    const row = db
      .select({ value: sql<number>`coalesce(max(${dreams.position}), -1)` })
      .from(dreams)
      .where(
        and(
          eq(dreams.userId, ownerId),
          isNull(dreams.deletedAt),
          cupolaId === null ? isNull(dreams.cupolaId) : eq(dreams.cupolaId, cupolaId),
        ),
      )
      .get();
    return (row?.value ?? -1) + 1;
  }

  function insertBoardItem(ownerId: string, boardId: string, dreamId: string, now: number): void {
    const count = db
      .select({ n: sql<number>`count(*)` })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, boardId), isNull(dreamBoardItems.deletedAt)))
      .get();
    if ((count?.n ?? 0) >= LIMITS.dreamBoardItems) {
      throw new ConflictError(`Um quadro vai até ${String(LIMITS.dreamBoardItems)} itens.`);
    }
    const last = db
      .select({ value: sql<number>`coalesce(max(${dreamBoardItems.z}), -1)` })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, boardId), isNull(dreamBoardItems.deletedAt)))
      .get();
    const mosaic = db
      .select({ value: sql<number>`coalesce(max(${dreamBoardItems.mosaicPosition}), -1)` })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, boardId), isNull(dreamBoardItems.deletedAt)))
      .get();
    db.insert(dreamBoardItems)
      .values({
        id: newId(),
        userId: ownerId,
        createdAt: now,
        updatedAt: now,
        boardId,
        kind: 'dream',
        dreamId,
        text: null,
        textStyle: null,
        imageFileId: null,
        imageThumbFileId: null,
        imageSource: null,
        creditCreator: null,
        creditCreatorUrl: null,
        creditLicense: null,
        creditLicenseVersion: null,
        creditLicenseUrl: null,
        creditLandingUrl: null,
        creditSourceId: null,
        x: 0,
        y: 0,
        width: 240,
        height: 180,
        rotation: 0,
        z: (last?.value ?? -1) + 1,
        mosaicPosition: (mosaic?.value ?? -1) + 1,
        revision: 1,
      })
      .run();
  }

  function copyCoverPair(
    ctx: Ctx,
    board: { readonly cupolaId: string | null },
    coverFileId: string | null,
  ): Promise<{ readonly fileId: string; readonly thumbFileId: string } | null> {
    if (coverFileId === null) {
      return Promise.resolve(null);
    }
    return deps.images.copyPair(
      ctx,
      { fileId: coverFileId, thumbFileId: coverFileId },
      { cupolaId: board.cupolaId },
    );
  }

  function createDreamRow(
    ctx: Ctx,
    board: { readonly userId: string; readonly cupolaId: string | null },
    dreamId: string,
    input: {
      readonly title: string;
      readonly lifeAreaId: string | null;
      readonly tagIds: readonly string[];
      readonly image: { readonly fileId: string; readonly thumbFileId: string } | null;
    },
  ): string {
    const count = db
      .select({ n: sql<number>`count(*)` })
      .from(dreams)
      .where(and(eq(dreams.userId, ctx.userId), isNull(dreams.deletedAt)))
      .get();
    if ((count?.n ?? 0) >= LIMITS.dreams) {
      throw new ConflictError(`Você já tem ${String(LIMITS.dreams)} sonhos.`);
    }
    const id = dreamId;
    const now = ctx.now();
    db.insert(dreams)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        cupolaId: board.cupolaId,
        title: input.title,
        phrase: null,
        imageFileId: input.image?.fileId ?? null,
        imageThumbFileId: input.image?.thumbFileId ?? null,
        imageSource: input.image === null ? null : 'app',
        creditCreator: null,
        creditCreatorUrl: null,
        creditLicense: null,
        creditLicenseVersion: null,
        creditLicenseUrl: null,
        creditLandingUrl: null,
        creditSourceId: null,
        lifeAreaId: input.lifeAreaId,
        horizonKind: 'someday',
        horizonYear: null,
        horizonDay: null,
        status: afterLink('dreaming'),
        pageId: null,
        realizedDay: null,
        realizedNote: null,
        realizedFileId: null,
        realizedThumbFileId: null,
        position: nextDreamPosition(ctx.userId, board.cupolaId),
        revision: 1,
      })
      .run();
    for (const tagId of input.tagIds) {
      db.insert(taggings)
        .values({
          id: newId(),
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          tagId,
          entityType: 'dream',
          entityId: id,
        })
        .run();
    }
    return id;
  }

  return {
    list(ctx, dreamId) {
      requireDream(db, ctx, dreamId, 'viewer');
      const { rows, readings } = readingsOf(ctx, dreamId);
      const items: DreamLink[] = [];
      for (const row of rows) {
        const reading = readings.get(dreamTargetKey(row.targetType, row.targetId));
        if (reading === undefined) {
          continue;
        }
        items.push(toLink(row, reading));
      }
      return { items };
    },

    transform(ctx, dreamId, input) {
      const access = requireDream(db, ctx, dreamId, 'editor');
      const row = access.row;
      assertBelowLimit(dreamId);
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: DREAM_TRANSFORM_TYPE,
          entityId: dreamId,
          summary: 'Sonho transformado',
          snapshot: () => dreamTransformSnapshot(db, ctx.userId, dreamId),
        },
        () => {
          const targetId = transformTarget(ctx, row, input);
          insertLink(ctx, dreamId, input.target, targetId);
          applyAfterLink(ctx, requireDream(db, ctx, dreamId, 'editor').row);
          return detailOf(ctx, dreamId);
        },
      );
    },

    link(ctx, dreamId, target) {
      const access = requireDream(db, ctx, dreamId, 'editor');
      const row = access.row;
      assertTargetInScope(ctx, row, target.targetType, target.targetId);
      assertBelowLimit(dreamId);
      const linkId = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'dream_link',
          entityId: linkId,
          summary: 'Sonho ligado',
        },
        () => {
          insertLink(ctx, dreamId, target.targetType, target.targetId, linkId);
          applyAfterLink(ctx, requireDream(db, ctx, dreamId, 'editor').row);
          return detailOf(ctx, dreamId);
        },
      );
    },

    unlink(ctx, dreamId, linkId) {
      requireDream(db, ctx, dreamId, 'editor');
      const link = visibleLinkOf(ctx, dreamId, linkId);
      return core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'dream_link',
          entityId: link.id,
          summary: 'Ligação desfeita',
        },
        () => {
          db.update(dreamLinks).set(softDelete(ctx.now())).where(eq(dreamLinks.id, link.id)).run();
          reminders.clearPendingForItemEverywhere('dream_realized', link.id);
          return detailOf(ctx, dreamId);
        },
      );
    },

    dismissSuggestion(ctx, dreamId, linkId) {
      requireDream(db, ctx, dreamId, 'editor');
      const link = visibleLinkOf(ctx, dreamId, linkId);
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'dream_link',
          entityId: link.id,
          summary: 'Sugestão dispensada',
        },
        () => {
          const now = ctx.now();
          db.update(dreamLinks)
            .set({
              suggestionDismissedAt: now,
              revision: link.revision + 1,
              ...touch(now),
            })
            .where(eq(dreamLinks.id, link.id))
            .run();
          reminders.clearPendingForItemEverywhere('dream_realized', link.id);
          const reading = readTargets(ctx, [link]).get(
            dreamTargetKey(link.targetType, link.targetId),
          );
          const row = db.select().from(dreamLinks).where(eq(dreamLinks.id, link.id)).get();
          if (reading === undefined || row === undefined) {
            throw new NotFoundError(MISSING_TARGET_MESSAGE);
          }
          return toLink(row, reading);
        },
      );
    },

    async fromTravel(ctx, boardId, input) {
      const board = requireBoard(db, ctx, boardId, 'editor').row;
      const trip = 'tripId' in input ? scopeTrip(ctx, board, input.tripId) : null;
      const place = 'placeId' in input ? scopeWishPlace(ctx, board, input.placeId) : null;
      const targetType: DreamLinkTarget = trip === null ? 'travel_place' : 'travel_trip';
      const targetId = trip?.id ?? place?.id ?? '';
      if (alreadyLinked(board, targetType, targetId)) {
        throw new ConflictError(REPEATED_MESSAGE);
      }
      const tagIds = trip === null ? [] : ownTagIds(ctx.userId, tripTagIds(trip.userId, trip.id));
      const lifeAreaId = trip !== null && trip.userId === ctx.userId ? trip.lifeAreaId : null;
      const title =
        trip === null
          ? `${place?.name ?? ''}, ${place?.country ?? ''}`.slice(0, LIMITS.dreamTitle)
          : trip.name;
      const image = await copyCoverPair(ctx, board, trip?.coverFileId ?? null);
      const dreamId = newId();
      try {
        return core.mutate(
          ctx,
          {
            action: 'create',
            entityType: 'dream',
            entityId: dreamId,
            summary: 'Sonho trazido de Viagens',
          },
          () => {
            createDreamRow(ctx, board, dreamId, { title, lifeAreaId, tagIds, image });
            insertLink(ctx, dreamId, targetType, targetId);
            insertBoardItem(board.userId, board.id, dreamId, ctx.now());
            return detailOf(ctx, dreamId);
          },
        );
      } catch (error) {
        if (image !== null) {
          await core.fileStore.delete(image.fileId).catch(() => undefined);
          await core.fileStore.delete(image.thumbFileId).catch(() => undefined);
        }
        throw error;
      }
    },

    travelCandidates(ctx, boardId) {
      const board = requireBoard(db, ctx, boardId, 'viewer').row;
      const tripRows = db
        .select()
        .from(travelTrips)
        .where(
          and(
            eq(travelTrips.status, 'dream'),
            isNull(travelTrips.deletedAt),
            board.cupolaId === null
              ? and(isNull(travelTrips.cupolaId), eq(travelTrips.userId, ctx.userId))
              : eq(travelTrips.cupolaId, board.cupolaId),
          ),
        )
        .orderBy(asc(travelTrips.position), asc(travelTrips.id))
        .all();
      const trips: DreamTravelTripCandidate[] = tripRows
        .filter((trip) => !alreadyLinked(board, 'travel_trip', trip.id))
        .map((trip) => ({
          id: trip.id,
          name: trip.name,
          status: 'dream',
          startDay: trip.startDay,
          endDay: trip.endDay,
          coverFileId: trip.coverFileId,
        }));
      const placeRows =
        board.cupolaId === null
          ? db
              .select()
              .from(travelPlaces)
              .where(
                and(
                  eq(travelPlaces.userId, ctx.userId),
                  eq(travelPlaces.kind, 'wish'),
                  isNull(travelPlaces.deletedAt),
                ),
              )
              .orderBy(asc(travelPlaces.name), asc(travelPlaces.id))
              .all()
          : [];
      const places: DreamTravelPlaceCandidate[] = placeRows
        .filter((place) => !alreadyLinked(board, 'travel_place', place.id))
        .map((place) => ({
          id: place.id,
          name: place.name,
          city: place.city,
          country: place.country,
        }));
      return { trips, places };
    },

    readTargets,

    dreamOf(ctx, targetType, targetId) {
      return dreamRefOf(db, ctx, targetType, targetId);
    },
  };
}
