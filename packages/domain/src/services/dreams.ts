import { createHash } from 'node:crypto';
import { and, asc, desc, eq, exists, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  Dream,
  DreamBoardRef,
  DreamCreateInput,
  DreamCredit,
  DreamDetail,
  DreamFilePair,
  DreamHorizon,
  DreamImageRef,
  DreamImageUploadInput,
  DreamImpact,
  DreamLinkTarget,
  DreamList,
  DreamListQuery,
  DreamProgress,
  DreamRealizeInput,
  DreamRealizedTimeline,
  DreamToday,
  DreamUpdateInput,
} from '@cupula/contracts';
import { decryptBlob, encryptBlob } from '@cupula/crypto';
import {
  dreamBoardItems,
  dreamBoards,
  dreamLinks,
  dreams,
  files,
  goals as goalsTable,
  lifeAreas,
  links,
  newId,
  pages,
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
import type { CupulaDatabase, CupolaRole, Dream as DreamRow, JsonObject } from '@cupula/db';
import { formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  isUniqueViolation,
} from '../errors.ts';
import { DREAM_DELETE_TYPE, dreamDeleteSnapshot, dreamEntity } from '../entities.ts';
import { assertHorizon } from '../dreams/horizon.ts';
import { dreamOfDay } from '../dreams/today.ts';
import { afterUnrealize, realizedSuggestion } from '../dreams/status.ts';
import type { DreamLinkCandidate, DreamLinkReading } from '../dreams/status.ts';
import { projectProgress } from '../projects/progress.ts';
import { toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { statusOf } from '../travel/status.ts';
import { effectiveRange } from '../travel/dates.ts';
import {
  MISSING_CUPOLA_MESSAGE,
  assertScopeEdit,
  cupolaScopeRole,
  requireBoard,
  requireDream,
} from '../dreams/access.ts';
import { createGoalsService } from './goals.ts';
import { userTimeZone } from './settings.ts';

export const CONFLICT_MESSAGE = 'O sonho mudou em outra aba. Recarregue antes de salvar.';
export const DREAM_EDIT_TYPE = 'dream_edit';
export const DREAM_REALIZE_TYPE = 'dream_realize';
export const DREAM_UNREALIZE_TYPE = 'dream_unrealize';
export const DREAM_COPY_TYPE = 'dream_copy';

const MISSING_AREA_MESSAGE = 'Área da vida não encontrada.';
const MISSING_TAG_MESSAGE = 'Tag não encontrada.';
const MISSING_FILE_MESSAGE = 'Arquivo não encontrado.';
const MISSING_PAGE_MESSAGE = 'Nota não encontrada.';
const PAGE_TAKEN_MESSAGE = 'A nota já está ligada a outro sonho.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.dreams)} sonhos.`;
const TOO_MANY_TAGS_MESSAGE = `Um sonho tem no máximo ${String(LIMITS.dreamTagsPerDream)} tags.`;
const CURSOR_MESSAGE = 'Cursor de paginação inválido.';
const CROSS_SCOPE_MESSAGE = 'Use Copiar para… para levar o sonho a outro escopo.';
const REALIZED_FUTURE_MESSAGE = 'O dia do realizado não pode estar no futuro.';

const TRIP_LABELS: Readonly<Record<string, string>> = {
  dream: 'sonho',
  planning: 'planejando',
  booked: 'reservado',
  ongoing: 'acontecendo',
  done: 'concluída',
  cancelled: 'cancelada',
};

interface CreditColumns {
  readonly creditCreator: string | null;
  readonly creditCreatorUrl: string | null;
  readonly creditLicense: 'cc0' | 'by' | 'by-sa' | null;
  readonly creditLicenseVersion: string | null;
  readonly creditLicenseUrl: string | null;
  readonly creditLandingUrl: string | null;
  readonly creditSourceId: string | null;
}

interface ImageColumns {
  readonly imageFileId: string | null;
  readonly imageThumbFileId: string | null;
  readonly imageSource: 'upload' | 'app' | 'openverse' | null;
}

export function creditOf(row: CreditColumns): DreamCredit | null {
  if (row.creditLicense === null || row.creditSourceId === null) {
    return null;
  }
  return {
    creator: row.creditCreator,
    creatorUrl: row.creditCreatorUrl,
    license: row.creditLicense,
    licenseVersion: row.creditLicenseVersion,
    licenseUrl: row.creditLicenseUrl,
    landingUrl: row.creditLandingUrl,
    sourceId: row.creditSourceId,
  };
}

export function imageRefOf(row: ImageColumns): DreamImageRef | null {
  if (row.imageFileId === null || row.imageThumbFileId === null) {
    return null;
  }
  return {
    fileId: row.imageFileId,
    thumbFileId: row.imageThumbFileId,
    source: row.imageSource ?? 'upload',
  };
}

export function filePairOf(
  fileId: string | null,
  thumbFileId: string | null,
): DreamFilePair | null {
  if (fileId === null || thumbFileId === null) {
    return null;
  }
  return { fileId, thumbFileId };
}

function horizonOf(row: {
  readonly horizonKind: 'year' | 'someday' | 'date';
  readonly horizonYear: number | null;
  readonly horizonDay: string | null;
}): DreamHorizon {
  return { kind: row.horizonKind, year: row.horizonYear, day: row.horizonDay };
}

interface DreamRelationBag {
  readonly tagIds: readonly string[];
  readonly boards: readonly DreamBoardRef[];
  readonly page: { readonly id: string; readonly title: string } | null;
  readonly links: readonly {
    readonly id: string;
    readonly targetType: DreamLinkTarget;
    readonly targetId: string;
    readonly suggestionDismissedAt: number | null;
  }[];
  readonly progress: readonly DreamProgress[];
  readonly readings: readonly DreamLinkReading[];
}

interface TargetReading {
  readonly title: string;
  readonly label: string;
  readonly percent: number | null;
  readonly fulfilled: boolean;
}

export function buildDreams(core: Core, ctx: Ctx, rows: readonly DreamRow[]): Dream[] {
  if (rows.length === 0) {
    return [];
  }
  const { db } = core;
  const ids = rows.map((row) => row.id);
  const ownerIds = new Set(rows.map((row) => row.userId));
  const cupolaIds = new Set(rows.flatMap((row) => (row.cupolaId === null ? [] : [row.cupolaId])));
  const today = formatDay(ctx.now(), userTimeZone(db, ctx.userId));

  const tagRows = db
    .select({ entityId: taggings.entityId, tagId: taggings.tagId })
    .from(taggings)
    .innerJoin(tags, and(eq(tags.id, taggings.tagId), isNull(tags.deletedAt)))
    .where(
      and(
        eq(taggings.entityType, 'dream'),
        inArray(taggings.entityId, ids),
        inArray(taggings.userId, [...ownerIds]),
        isNull(taggings.deletedAt),
      ),
    )
    .orderBy(asc(taggings.tagId))
    .all();
  const tagMap = new Map<string, string[]>();
  for (const row of tagRows) {
    const bucket = tagMap.get(row.entityId);
    if (bucket === undefined) {
      tagMap.set(row.entityId, [row.tagId]);
    } else {
      bucket.push(row.tagId);
    }
  }

  const boardRows = db
    .select({
      dreamId: dreamBoardItems.dreamId,
      id: dreamBoards.id,
      name: dreamBoards.name,
      isMain: dreamBoards.isMain,
    })
    .from(dreamBoardItems)
    .innerJoin(
      dreamBoards,
      and(eq(dreamBoards.id, dreamBoardItems.boardId), isNull(dreamBoards.deletedAt)),
    )
    .where(
      and(
        eq(dreamBoardItems.kind, 'dream'),
        inArray(dreamBoardItems.dreamId, ids),
        isNull(dreamBoardItems.deletedAt),
      ),
    )
    .orderBy(asc(dreamBoards.position), asc(dreamBoards.id))
    .all();
  const boardMap = new Map<string, DreamBoardRef[]>();
  for (const row of boardRows) {
    if (row.dreamId === null) {
      continue;
    }
    const ref: DreamBoardRef = { id: row.id, name: row.name, isMain: row.isMain };
    const bucket = boardMap.get(row.dreamId);
    if (bucket === undefined) {
      boardMap.set(row.dreamId, [ref]);
    } else if (!bucket.some((entry) => entry.id === ref.id)) {
      bucket.push(ref);
    }
  }

  const pageIds = rows.flatMap((row) => (row.pageId === null ? [] : [row.pageId]));
  const pageRows =
    pageIds.length === 0
      ? []
      : db
          .select({ id: pages.id, title: pages.title })
          .from(pages)
          .where(and(inArray(pages.id, pageIds), isNull(pages.deletedAt)))
          .all();
  const pageMap = new Map(pageRows.map((row) => [row.id, { id: row.id, title: row.title }]));

  const linkRows = db
    .select()
    .from(dreamLinks)
    .where(and(inArray(dreamLinks.dreamId, ids), isNull(dreamLinks.deletedAt)))
    .orderBy(asc(dreamLinks.createdAt), asc(dreamLinks.id))
    .all();
  const visibleLinks = linkRows.filter(
    (row) =>
      (row.targetType !== 'goal' && row.targetType !== 'travel_place') || row.userId === ctx.userId,
  );
  const linkMap = new Map<string, typeof visibleLinks>();
  for (const row of visibleLinks) {
    const bucket = linkMap.get(row.dreamId);
    if (bucket === undefined) {
      linkMap.set(row.dreamId, [row]);
    } else {
      bucket.push(row);
    }
  }

  const targets = readTargets(core, ctx, visibleLinks, today);

  const roleMap = new Map<string, CupolaRole>();
  for (const cupolaId of cupolaIds) {
    const role = cupolaScopeRole(db, ctx.userId, cupolaId);
    if (role !== null) {
      roleMap.set(cupolaId, role);
    }
  }

  return rows.map((row) => {
    const bag = dreamBag(row, tagMap, boardMap, pageMap, linkMap, targets);
    const role = row.cupolaId === null ? null : (roleMap.get(row.cupolaId) ?? null);
    return toDream(row, bag, role);
  });
}

function dreamBag(
  row: DreamRow,
  tagMap: Map<string, string[]>,
  boardMap: Map<string, DreamBoardRef[]>,
  pageMap: Map<string, { id: string; title: string }>,
  linkMap: Map<string, readonly dreamLinksRow[]>,
  targets: Map<string, TargetReading>,
): DreamRelationBag {
  const links = (linkMap.get(row.id) ?? []).map((link) => ({
    id: link.id,
    targetType: link.targetType,
    targetId: link.targetId,
    suggestionDismissedAt: link.suggestionDismissedAt,
  }));
  const progress: DreamProgress[] = [];
  const readings: DreamLinkReading[] = [];
  for (const link of links) {
    const target = targets.get(targetKey(link.targetType, link.targetId));
    if (target === undefined) {
      continue;
    }
    progress.push({
      linkId: link.id,
      targetType: link.targetType,
      targetId: link.targetId,
      title: target.title,
      label: target.label,
      percent: target.percent,
      fulfilled: target.fulfilled,
    });
    readings.push({
      targetType: link.targetType,
      targetId: link.targetId,
      title: target.title,
      fulfilled: target.fulfilled,
    });
  }
  return {
    tagIds: tagMap.get(row.id) ?? [],
    boards: boardMap.get(row.id) ?? [],
    page: row.pageId === null ? null : (pageMap.get(row.pageId) ?? null),
    links,
    progress,
    readings,
  };
}

type dreamLinksRow = typeof dreamLinks.$inferSelect;

function targetKey(targetType: string, targetId: string): string {
  return `${targetType}:${targetId}`;
}

function readTargets(
  core: Core,
  ctx: Ctx,
  links: readonly dreamLinksRow[],
  today: string,
): Map<string, TargetReading> {
  const { db } = core;
  const result = new Map<string, TargetReading>();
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
    const goals = createGoalsService(core);
    const readings = goals.readMany(ctx, goalIds);
    const completed = db
      .select({ id: goalsTable.id, completedAt: goalsTable.completedAt })
      .from(goalsTable)
      .where(and(inArray(goalsTable.id, goalIds), isNull(goalsTable.deletedAt)))
      .all();
    for (const goal of completed) {
      const reading = readings.get(goal.id);
      if (reading === undefined) {
        continue;
      }
      result.set(targetKey('goal', goal.id), {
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
      result.set(targetKey('project', project.id), {
        title: project.name,
        label: `projeto ${String(progress.percent)}%`,
        percent: progress.percent,
        fulfilled: project.closedAt !== null,
      });
    }
  }

  const tripIds = [...(byType.get('travel_trip') ?? [])];
  if (tripIds.length > 0) {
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
      result.set(targetKey('travel_trip', trip.id), {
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
      .where(and(inArray(travelPlaces.id, placeIds), isNull(travelPlaces.deletedAt)))
      .all();
    for (const place of placeRows) {
      const visited = place.kind === 'visited';
      result.set(targetKey('travel_place', place.id), {
        title: place.name,
        label: visited ? `visitado em ${place.visitedDay ?? ''}` : 'quero conhecer',
        percent: null,
        fulfilled: visited,
      });
    }
  }

  return result;
}

function toDream(row: DreamRow, bag: DreamRelationBag, role: CupolaRole | null): Dream {
  const candidates: DreamLinkCandidate[] = bag.links.map((link) => ({
    targetType: link.targetType,
    targetId: link.targetId,
    suggestionDismissedAt: link.suggestionDismissedAt,
  }));
  return {
    id: row.id,
    title: row.title,
    phrase: row.phrase,
    cupolaId: row.cupolaId,
    myRole: row.cupolaId === null ? null : role,
    status: row.status,
    horizon: horizonOf(row),
    image: imageRefOf(row),
    credit: creditOf(row),
    lifeAreaId: row.lifeAreaId,
    tagIds: [...bag.tagIds],
    page: bag.page,
    boardIds: bag.boards.map((board) => board.id),
    progress: [...bag.progress],
    realizedSuggestion: realizedSuggestion({ status: row.status }, candidates, bag.readings),
    realized:
      row.status === 'realized'
        ? {
            day: row.realizedDay ?? '',
            note: row.realizedNote,
            photo: filePairOf(row.realizedFileId, row.realizedThumbFileId),
          }
        : null,
    position: row.position,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function assertOwnArea(db: CupulaDatabase, ownerId: string, lifeAreaId: string): void {
  const row = db
    .select({ id: lifeAreas.id })
    .from(lifeAreas)
    .where(
      and(eq(lifeAreas.id, lifeAreaId), eq(lifeAreas.userId, ownerId), isNull(lifeAreas.deletedAt)),
    )
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_AREA_MESSAGE);
  }
}

function assertOwnTags(db: CupulaDatabase, ownerId: string, tagIds: readonly string[]): string[] {
  const wanted = [...new Set(tagIds)];
  if (wanted.length > LIMITS.dreamTagsPerDream) {
    throw new ConflictError(TOO_MANY_TAGS_MESSAGE);
  }
  if (wanted.length === 0) {
    return [];
  }
  const rows = db
    .select({ id: tags.id })
    .from(tags)
    .where(and(eq(tags.userId, ownerId), inArray(tags.id, wanted), isNull(tags.deletedAt)))
    .all();
  if (rows.length !== wanted.length) {
    throw new NotFoundError(MISSING_TAG_MESSAGE);
  }
  return wanted.sort();
}

function assertFilePair(
  db: CupulaDatabase,
  ownerId: string,
  cupolaId: string | null,
  pair: { readonly fileId: string; readonly thumbFileId: string },
): void {
  const rows = db
    .select({ id: files.id })
    .from(files)
    .where(and(inArray(files.id, [pair.fileId, pair.thumbFileId]), isNull(files.deletedAt)))
    .all();
  const found = new Set(rows.map((row) => row.id));
  if (!found.has(pair.fileId) || !found.has(pair.thumbFileId)) {
    throw new NotFoundError(MISSING_FILE_MESSAGE);
  }
  const owners = db
    .select({ id: files.id, userId: files.userId })
    .from(files)
    .where(inArray(files.id, [pair.fileId, pair.thumbFileId]))
    .all();
  for (const file of owners) {
    const inScope =
      file.userId === ownerId ||
      (cupolaId !== null && cupolaScopeRole(db, file.userId, cupolaId) !== null);
    if (!inScope) {
      throw new NotFoundError(MISSING_FILE_MESSAGE);
    }
  }
}

function writeTags(
  db: CupulaDatabase,
  ownerId: string,
  dreamId: string,
  tagIds: readonly string[],
  now: number,
): void {
  db.update(taggings)
    .set(softDelete(now))
    .where(
      and(
        eq(taggings.userId, ownerId),
        eq(taggings.entityType, 'dream'),
        eq(taggings.entityId, dreamId),
      ),
    )
    .run();
  for (const tagId of tagIds) {
    db.insert(taggings)
      .values({
        id: newId(),
        userId: ownerId,
        createdAt: now,
        updatedAt: now,
        tagId,
        entityType: 'dream',
        entityId: dreamId,
      })
      .run();
  }
}

function readTagIdsOf(db: CupulaDatabase, dream: DreamRow): string[] {
  return db
    .select({ tagId: taggings.tagId })
    .from(taggings)
    .innerJoin(tags, and(eq(tags.id, taggings.tagId), isNull(tags.deletedAt)))
    .where(
      and(
        eq(taggings.userId, dream.userId),
        eq(taggings.entityType, 'dream'),
        eq(taggings.entityId, dream.id),
        isNull(taggings.deletedAt),
      ),
    )
    .orderBy(asc(taggings.tagId))
    .all()
    .map((row) => row.tagId);
}

function softDeleteFiles(
  db: CupulaDatabase,
  previous: readonly (string | null)[],
  next: readonly string[],
  now: number,
): void {
  const keep = new Set(next);
  const ids = previous.filter((id): id is string => id !== null && !keep.has(id));
  if (ids.length === 0) {
    return;
  }
  db.update(files).set(softDelete(now)).where(inArray(files.id, ids)).run();
}

function nextPosition(db: CupulaDatabase, ownerId: string, cupolaId: string | null): number {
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

function fileRowsOf(db: CupulaDatabase, row: DreamRow): JsonObject[] {
  const ids = [
    row.imageFileId,
    row.imageThumbFileId,
    row.realizedFileId,
    row.realizedThumbFileId,
  ].filter((id): id is string => id !== null);
  if (ids.length === 0) {
    return [];
  }
  return db.select().from(files).where(inArray(files.id, ids)).all().map(toJsonObject);
}

function dreamEditSnapshot(db: CupulaDatabase, entityId: string): JsonObject {
  const row = db.select().from(dreams).where(eq(dreams.id, entityId)).get();
  if (row !== undefined) {
    return { kind: 'dream', dream: toJsonObject(row), files: fileRowsOf(db, row) };
  }
  const positions = db
    .select({ id: dreams.id, position: dreams.position, revision: dreams.revision })
    .from(dreams)
    .where(and(eq(dreams.userId, entityId), isNull(dreams.deletedAt)))
    .orderBy(asc(dreams.position), asc(dreams.id))
    .all();
  return {
    kind: 'order',
    positions: positions.map((entry) => ({
      id: entry.id,
      position: entry.position,
      revision: entry.revision,
    })),
  };
}

function readSnapshotObjects(value: unknown): JsonObject[] {
  return Array.isArray(value)
    ? value.filter(
        (entry): entry is JsonObject =>
          entry !== null && typeof entry === 'object' && !Array.isArray(entry),
      )
    : [];
}

function restoreDreamRow(
  core: Core,
  db: CupulaDatabase,
  userId: string,
  id: string,
  row: JsonObject,
  now: number,
): void {
  core.registry.applySnapshot(db, dreamEntity, userId, id, row, now);
}

function makeDreamEditUndo(core: Core, type: string): UndoHandler {
  return {
    type,
    snapshot(db, _userId, entityId) {
      return dreamEditSnapshot(db, entityId);
    },
    restore(db, userId, entityId, snapshot, now) {
      if (snapshot.kind === 'order') {
        for (const entry of readSnapshotObjects(snapshot.positions)) {
          if (typeof entry.id !== 'string') {
            continue;
          }
          db.update(dreams)
            .set({
              position: typeof entry.position === 'number' ? entry.position : 0,
              revision: typeof entry.revision === 'number' ? entry.revision : 1,
              updatedAt: now,
            })
            .where(eq(dreams.id, entry.id))
            .run();
        }
        return;
      }
      const row = snapshot.dream;
      if (row === undefined || typeof row !== 'object' || row === null) {
        throw new ValidationError('Retrato do sonho inválido.');
      }
      restoreDreamRow(core, db, userId, entityId, row as JsonObject, now);
      for (const file of readSnapshotObjects(snapshot.files)) {
        if (typeof file.id !== 'string') {
          continue;
        }
        core.registry.applySnapshot(db, core.registry.get('file'), userId, file.id, file, now);
      }
    },
    resync(db, userId, entityId, _snapshot, coreInstance) {
      const row = db.select().from(dreams).where(eq(dreams.id, entityId)).get();
      coreInstance.syncSearch(
        row?.userId ?? userId,
        'dream',
        entityId,
        row === undefined ? null : toJsonObject(row),
      );
    },
  };
}

function dreamCopySnapshot(db: CupulaDatabase, entityId: string): JsonObject {
  const row = db.select().from(dreams).where(eq(dreams.id, entityId)).get();
  return {
    kind: 'copy',
    dream: row === undefined ? null : toJsonObject(row),
    files: row === undefined ? [] : fileRowsOf(db, row),
  };
}

function makeDreamCopyUndo(core: Core): UndoHandler {
  return {
    type: DREAM_COPY_TYPE,
    snapshot(db, userId, entityId) {
      return dreamCopySnapshot(db, entityId);
    },
    restore(db, userId, entityId, snapshot, now) {
      if (snapshot.dream !== null && snapshot.dream !== undefined) {
        restoreDreamRow(core, db, userId, entityId, snapshot.dream as JsonObject, now);
        for (const file of readSnapshotObjects(snapshot.files)) {
          if (typeof file.id !== 'string') {
            continue;
          }
          core.registry.applySnapshot(db, core.registry.get('file'), userId, file.id, file, now);
        }
        return;
      }
      const row = db.select().from(dreams).where(eq(dreams.id, entityId)).get();
      if (row === undefined) {
        return;
      }
      db.update(dreams).set(softDelete(now)).where(eq(dreams.id, entityId)).run();
      db.update(dreamBoardItems)
        .set(softDelete(now))
        .where(eq(dreamBoardItems.dreamId, entityId))
        .run();
      db.update(taggings)
        .set(softDelete(now))
        .where(and(eq(taggings.entityType, 'dream'), eq(taggings.entityId, entityId)))
        .run();
      const fileIds = [
        row.imageFileId,
        row.imageThumbFileId,
        row.realizedFileId,
        row.realizedThumbFileId,
      ].filter((id): id is string => id !== null);
      if (fileIds.length > 0) {
        db.update(files).set(softDelete(now)).where(inArray(files.id, fileIds)).run();
      }
    },
  };
}

export type DreamListInput = Omit<DreamListQuery, 'sort'> & {
  readonly sort?: DreamListQuery['sort'] | undefined;
};

export interface DreamsService {
  list(ctx: Ctx, query: DreamListInput): DreamList;
  get(ctx: Ctx, id: string): DreamDetail;
  create(ctx: Ctx, input: DreamCreateInput): DreamDetail;
  update(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    patch: Omit<DreamUpdateInput, 'baseRevision'>,
  ): DreamDetail;
  remove(ctx: Ctx, id: string): DreamImpact;
  reorder(ctx: Ctx, ids: readonly string[]): void;
  setImage(ctx: Ctx, id: string, upload: DreamImageUploadInput | null): DreamDetail;
  realize(ctx: Ctx, id: string, input: DreamRealizeInput): DreamDetail;
  unrealize(ctx: Ctx, id: string): DreamDetail;
  realizedTimeline(
    ctx: Ctx,
    query: { readonly cupolaId?: string | undefined; readonly areaId?: string | undefined },
  ): DreamRealizedTimeline;
  today(ctx: Ctx): DreamToday;
  copyTo(ctx: Ctx, id: string, cupolaId: string | null): Promise<DreamDetail>;
  impact(ctx: Ctx, id: string): DreamImpact;
  setPage(ctx: Ctx, id: string, pageId: string | null): DreamDetail;
}

export function createDreamsService(core: Core): DreamsService {
  const { db } = core;

  for (const type of [DREAM_EDIT_TYPE, DREAM_REALIZE_TYPE, DREAM_UNREALIZE_TYPE]) {
    if (core.registry.findUndoHandler(type) === undefined) {
      core.registry.registerUndoHandler(makeDreamEditUndo(core, type));
    }
  }
  if (core.registry.findUndoHandler(DREAM_COPY_TYPE) === undefined) {
    core.registry.registerUndoHandler(makeDreamCopyUndo(core));
  }

  function todayOf(ctx: Ctx): string {
    return formatDay(ctx.now(), userTimeZone(db, ctx.userId));
  }

  function boardsOfRows(
    dbRef: CupulaDatabase,
    rows: readonly DreamRow[],
  ): Map<string, DreamBoardRef[]> {
    const ids = rows.map((row) => row.id);
    if (ids.length === 0) {
      return new Map();
    }
    const found = dbRef
      .select({
        dreamId: dreamBoardItems.dreamId,
        id: dreamBoards.id,
        name: dreamBoards.name,
        isMain: dreamBoards.isMain,
      })
      .from(dreamBoardItems)
      .innerJoin(
        dreamBoards,
        and(eq(dreamBoards.id, dreamBoardItems.boardId), isNull(dreamBoards.deletedAt)),
      )
      .where(
        and(
          eq(dreamBoardItems.kind, 'dream'),
          inArray(dreamBoardItems.dreamId, ids),
          isNull(dreamBoardItems.deletedAt),
        ),
      )
      .orderBy(asc(dreamBoards.position), asc(dreamBoards.id))
      .all();
    const map = new Map<string, DreamBoardRef[]>();
    for (const row of found) {
      if (row.dreamId === null) {
        continue;
      }
      const ref = { id: row.id, name: row.name, isMain: row.isMain };
      const bucket = map.get(row.dreamId);
      if (bucket === undefined) {
        map.set(row.dreamId, [ref]);
      } else if (!bucket.some((entry) => entry.id === ref.id)) {
        bucket.push(ref);
      }
    }
    return map;
  }

  function detailOf(ctx: Ctx, row: DreamRow): DreamDetail {
    const dream = buildDreams(core, ctx, [row])[0] as Dream;
    return { ...dream, boards: boardsOfRows(db, [row]).get(row.id) ?? [] };
  }

  function assertRevision(row: DreamRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError(CONFLICT_MESSAGE, {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  function assertPage(dbRef: CupulaDatabase, dream: DreamRow, pageId: string): void {
    const page = dbRef
      .select({ id: pages.id, userId: pages.userId, cupolaId: pages.cupolaId })
      .from(pages)
      .where(and(eq(pages.id, pageId), isNull(pages.deletedAt)))
      .get();
    const visible =
      page !== undefined &&
      (dream.cupolaId === null
        ? page.cupolaId === null && page.userId === dream.userId
        : page.cupolaId === dream.cupolaId);
    if (page === undefined || !visible) {
      throw new NotFoundError(MISSING_PAGE_MESSAGE);
    }
    const other = dbRef
      .select({ id: dreams.id })
      .from(dreams)
      .where(and(eq(dreams.pageId, pageId), isNull(dreams.deletedAt)))
      .get();
    if (other !== undefined && other.id !== dream.id) {
      throw new ConflictError(PAGE_TAKEN_MESSAGE);
    }
  }

  function horizonPatch(
    input: DreamUpdateInput['horizon'],
    fallback?: DreamRow,
  ): { kind: 'year' | 'someday' | 'date'; year: number | null; day: string | null } {
    if (input === undefined) {
      if (fallback === undefined) {
        return { kind: 'someday', year: null, day: null };
      }
      return { kind: fallback.horizonKind, year: fallback.horizonYear, day: fallback.horizonDay };
    }
    return assertHorizon(input);
  }

  const service: DreamsService = {
    list(ctx, query) {
      const sort = query.sort ?? 'position';
      if (
        query.cupolaId !== undefined &&
        cupolaScopeRole(db, ctx.userId, query.cupolaId) === null
      ) {
        throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
      }
      const conditions: SQL[] = [isNull(dreams.deletedAt), visibleCondition(ctx)];
      if (query.cupolaId !== undefined) {
        conditions.push(eq(dreams.cupolaId, query.cupolaId));
      }
      if (query.status !== undefined) {
        conditions.push(eq(dreams.status, query.status));
      } else {
        conditions.push(ne(dreams.status, 'realized'));
      }
      if (query.areaId !== undefined) {
        conditions.push(eq(dreams.lifeAreaId, query.areaId));
      }
      if (query.tagId !== undefined) {
        conditions.push(
          sql`exists(select 1 from taggings g where g.entity_type = 'dream' and g.entity_id = ${dreams.id} and g.tag_id = ${query.tagId} and g.deleted_at is null)`,
        );
      }
      if (query.horizon !== undefined) {
        conditions.push(eq(dreams.horizonKind, query.horizon));
      }
      if (query.boardId !== undefined) {
        conditions.push(
          sql`exists(select 1 from dream_board_items i inner join dream_boards b on b.id = i.board_id and b.deleted_at is null where i.dream_id = ${dreams.id} and i.board_id = ${query.boardId} and i.deleted_at is null)`,
        );
      }
      const text = query.q?.trim().toLocaleLowerCase('pt-BR');
      if (text !== undefined && text.length > 0) {
        conditions.push(
          sql`(instr(lower(${dreams.title}), ${text}) > 0 or instr(lower(coalesce(${dreams.phrase}, '')), ${text}) > 0)`,
        );
      }
      const rows = db
        .select()
        .from(dreams)
        .where(and(...conditions))
        .orderBy(...orderFor(sort))
        .all();
      const start =
        query.cursor === undefined ? 0 : cursorStart(rows, decodeDreamCursor(query.cursor, sort));
      const page = rows.slice(start, start + query.limit);
      const last = page.at(-1);
      const hasMore = rows.length > start + query.limit;
      return {
        items: buildDreams(core, ctx, page),
        nextCursor: hasMore && last !== undefined ? encodeDreamCursor(cursorOf(sort, last)) : null,
      };
    },

    get(ctx, id) {
      const access = requireDream(db, ctx, id, 'viewer');
      return detailOf(ctx, access.row);
    },

    create(ctx, input) {
      const cupolaId = input.cupolaId ?? null;
      const ownerId = ctx.userId;
      if (cupolaId !== null) {
        assertScopeEdit(db, ctx, cupolaId);
      }
      if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
        assertOwnArea(db, ownerId, input.lifeAreaId);
      }
      const tagIds = input.tagIds === undefined ? [] : assertOwnTags(db, ownerId, input.tagIds);
      const horizon = horizonPatch(input.horizon);
      let board: {
        readonly id: string;
        readonly ownerId: string;
        readonly cupolaId: string | null;
      } | null = null;
      if (input.boardId !== undefined) {
        const access = requireBoard(db, ctx, input.boardId, 'editor');
        if (access.cupolaId !== cupolaId || (cupolaId === null && access.ownerId !== ownerId)) {
          throw new ValidationError(CROSS_SCOPE_MESSAGE);
        }
        board = { id: access.row.id, ownerId: access.ownerId, cupolaId: access.cupolaId };
      }
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'dream', entityId: id, summary: 'Sonho criado' },
        () => {
          assertBelowLimit(ctx.userId);
          const now = ctx.now();
          try {
            db.insert(dreams)
              .values({
                id,
                userId: ownerId,
                createdAt: now,
                updatedAt: now,
                cupolaId,
                title: input.title,
                phrase: input.phrase ?? null,
                imageFileId: null,
                imageThumbFileId: null,
                imageSource: null,
                lifeAreaId: input.lifeAreaId ?? null,
                horizonKind: horizon.kind,
                horizonYear: horizon.year,
                horizonDay: horizon.day,
                status: 'dreaming',
                pageId: null,
                realizedDay: null,
                realizedNote: null,
                realizedFileId: null,
                realizedThumbFileId: null,
                position: nextPosition(db, ownerId, cupolaId),
                revision: 1,
              })
              .run();
          } catch (error) {
            if (isUniqueViolation(error)) {
              throw new ConflictError('Já existe um sonho igual.');
            }
            throw error;
          }
          if (input.image !== undefined && input.image !== null) {
            applyImage(ctx, id, ownerId, cupolaId, input.image, 1);
          }
          writeTags(db, ownerId, id, tagIds, now);
          if (board !== null) {
            addBoardItem(ctx, board, id, input.at);
          }
          const row = requireDream(db, ctx, id, 'viewer').row;
          return detailOf(ctx, row);
        },
      );
    },

    update(ctx, id, baseRevision, patch) {
      const access = requireDream(db, ctx, id, 'editor');
      const row = access.row;
      assertRevision(row, baseRevision);
      if (patch.lifeAreaId !== undefined && patch.lifeAreaId !== null) {
        assertOwnArea(db, row.userId, patch.lifeAreaId);
      }
      const tagIds =
        patch.tagIds === undefined ? null : assertOwnTags(db, row.userId, patch.tagIds);
      if (patch.pageId !== undefined && patch.pageId !== null && patch.pageId !== row.pageId) {
        assertPage(db, row, patch.pageId);
      }
      const horizon = horizonPatch(patch.horizon, row);
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: DREAM_EDIT_TYPE,
          entityId: id,
          summary: 'Sonho alterado',
          snapshot: () => dreamEditSnapshot(db, id),
        },
        () => {
          const now = ctx.now();
          const status = patch.status ?? row.status;
          const realized = status === 'realized';
          db.update(dreams)
            .set({
              title: patch.title ?? row.title,
              phrase: patch.phrase === undefined ? row.phrase : patch.phrase,
              lifeAreaId: patch.lifeAreaId === undefined ? row.lifeAreaId : patch.lifeAreaId,
              horizonKind: horizon.kind,
              horizonYear: horizon.year,
              horizonDay: horizon.day,
              status,
              pageId: patch.pageId === undefined ? row.pageId : patch.pageId,
              realizedDay: realized ? row.realizedDay : null,
              realizedNote: realized ? row.realizedNote : null,
              realizedFileId: realized ? row.realizedFileId : null,
              realizedThumbFileId: realized ? row.realizedThumbFileId : null,
              position: patch.position === undefined ? row.position : patch.position,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(eq(dreams.id, id))
            .run();
          if (tagIds !== null) {
            writeTags(db, row.userId, id, tagIds, now);
          }
          return detailOf(ctx, requireDream(db, ctx, id, 'viewer').row);
        },
      );
    },

    remove(ctx, id) {
      const access = requireDream(db, ctx, id, 'editor');
      const row = access.row;
      if (row.userId !== ctx.userId && access.role !== 'owner') {
        throw new ForbiddenError('Só o dono da cúpula apaga o sonho de outro membro.');
      }
      const impact = impactOf(id);
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: DREAM_DELETE_TYPE,
          entityId: id,
          summary: 'Sonho excluído',
          snapshot: () => dreamDeleteSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          db.update(dreamBoardItems)
            .set(softDelete(now))
            .where(and(eq(dreamBoardItems.dreamId, id), isNull(dreamBoardItems.deletedAt)))
            .run();
          db.update(dreamLinks)
            .set(softDelete(now))
            .where(and(eq(dreamLinks.dreamId, id), isNull(dreamLinks.deletedAt)))
            .run();
          db.update(links)
            .set(softDelete(now))
            .where(
              and(
                eq(links.targetType, 'dream'),
                eq(links.targetId, id),
                eq(links.relation, 'mentions'),
                isNull(links.deletedAt),
              ),
            )
            .run();
          db.update(taggings)
            .set(softDelete(now))
            .where(and(eq(taggings.entityType, 'dream'), eq(taggings.entityId, id)))
            .run();
          db.update(dreams).set(softDelete(now)).where(eq(dreams.id, id)).run();
          core.syncSearch(row.userId, 'dream', id, null);
        },
      );
      return impact;
    },

    reorder(ctx, ids) {
      const rows = ids.map((id) => requireDream(db, ctx, id, 'editor').row);
      const first = rows[0];
      if (first === undefined) {
        return;
      }
      for (const row of rows) {
        if (row.cupolaId !== first.cupolaId || row.userId !== first.userId) {
          throw new ValidationError('A ordem mistura escopos.');
        }
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: DREAM_EDIT_TYPE,
          entityId: ctx.userId,
          summary: 'Ordem dos sonhos alterada',
          snapshot: () => dreamEditSnapshot(db, ctx.userId),
        },
        () => {
          const now = ctx.now();
          rows.forEach((row, position) => {
            if (row.position === position) {
              return;
            }
            db.update(dreams)
              .set({ position, revision: row.revision + 1, ...touch(now) })
              .where(eq(dreams.id, row.id))
              .run();
          });
        },
      );
    },

    setImage(ctx, id, upload) {
      const access = requireDream(db, ctx, id, 'editor');
      const row = access.row;
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: DREAM_EDIT_TYPE,
          entityId: id,
          summary: 'Imagem do sonho alterada',
          snapshot: () => dreamEditSnapshot(db, id),
        },
        () => {
          const now = ctx.now();
          softDeleteFiles(
            db,
            [row.imageFileId, row.imageThumbFileId],
            upload === null ? [] : [upload.fileId, upload.thumbFileId],
            now,
          );
          if (upload === null) {
            db.update(dreams)
              .set({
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
                revision: row.revision + 1,
                ...touch(now),
              })
              .where(eq(dreams.id, id))
              .run();
          } else {
            applyImage(ctx, id, row.userId, row.cupolaId, upload, row.revision + 1);
          }
          return detailOf(ctx, requireDream(db, ctx, id, 'viewer').row);
        },
      );
    },

    realize(ctx, id, input) {
      const access = requireDream(db, ctx, id, 'editor');
      const row = access.row;
      parseDay(input.day);
      if (input.day > todayOf(ctx)) {
        throw new ValidationError(REALIZED_FUTURE_MESSAGE);
      }
      if (input.photo !== undefined && input.photo !== null) {
        assertFilePair(db, row.userId, row.cupolaId, input.photo);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: DREAM_REALIZE_TYPE,
          entityId: id,
          summary: 'Sonho realizado',
          snapshot: () => dreamEditSnapshot(db, id),
        },
        () => {
          const now = ctx.now();
          softDeleteFiles(
            db,
            [row.realizedFileId, row.realizedThumbFileId],
            input.photo === undefined || input.photo === null
              ? []
              : [input.photo.fileId, input.photo.thumbFileId],
            now,
          );
          db.update(dreams)
            .set({
              status: 'realized',
              realizedDay: input.day,
              realizedNote: input.note ?? null,
              realizedFileId: input.photo?.fileId ?? null,
              realizedThumbFileId: input.photo?.thumbFileId ?? null,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(eq(dreams.id, id))
            .run();
          return detailOf(ctx, requireDream(db, ctx, id, 'viewer').row);
        },
      );
    },

    unrealize(ctx, id) {
      const access = requireDream(db, ctx, id, 'editor');
      const row = access.row;
      const hasLinks = db
        .select({ id: dreamLinks.id })
        .from(dreamLinks)
        .where(and(eq(dreamLinks.dreamId, id), isNull(dreamLinks.deletedAt)))
        .get();
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: DREAM_UNREALIZE_TYPE,
          entityId: id,
          summary: 'Sonho levado de volta',
          snapshot: () => dreamEditSnapshot(db, id),
        },
        () => {
          const now = ctx.now();
          softDeleteFiles(db, [row.realizedFileId, row.realizedThumbFileId], [], now);
          db.update(dreams)
            .set({
              status: afterUnrealize(hasLinks !== undefined),
              realizedDay: null,
              realizedNote: null,
              realizedFileId: null,
              realizedThumbFileId: null,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(eq(dreams.id, id))
            .run();
          return detailOf(ctx, requireDream(db, ctx, id, 'viewer').row);
        },
      );
    },

    realizedTimeline(ctx, query) {
      if (
        query.cupolaId !== undefined &&
        cupolaScopeRole(db, ctx.userId, query.cupolaId) === null
      ) {
        throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
      }
      const conditions: SQL[] = [
        isNull(dreams.deletedAt),
        eq(dreams.status, 'realized'),
        visibleCondition(ctx),
      ];
      if (query.cupolaId !== undefined) {
        conditions.push(eq(dreams.cupolaId, query.cupolaId));
      }
      if (query.areaId !== undefined) {
        conditions.push(eq(dreams.lifeAreaId, query.areaId));
      }
      const rows = db
        .select()
        .from(dreams)
        .where(and(...conditions))
        .orderBy(desc(dreams.realizedDay), asc(dreams.id))
        .all();
      const dreamsBuilt = buildDreams(core, ctx, rows);
      const years = new Map<number, Dream[]>();
      for (const dream of dreamsBuilt) {
        const day = dream.realized?.day ?? '';
        const year = Number(day.slice(0, 4));
        const bucket = years.get(year);
        if (bucket === undefined) {
          years.set(year, [dream]);
        } else {
          bucket.push(dream);
        }
      }
      return {
        total: dreamsBuilt.length,
        years: [...years.entries()]
          .sort((left, right) => right[0] - left[0])
          .map(([year, list]) => ({ year, dreams: list })),
      };
    },

    today(ctx) {
      const board = db
        .select({ id: dreamBoards.id })
        .from(dreamBoards)
        .where(
          and(
            eq(dreamBoards.userId, ctx.userId),
            isNull(dreamBoards.cupolaId),
            eq(dreamBoards.isMain, true),
            isNull(dreamBoards.deletedAt),
          ),
        )
        .get();
      if (board === undefined) {
        return null;
      }
      const rows = db
        .select({ dream: dreams })
        .from(dreamBoardItems)
        .innerJoin(dreams, and(eq(dreams.id, dreamBoardItems.dreamId), isNull(dreams.deletedAt)))
        .where(
          and(
            eq(dreamBoardItems.boardId, board.id),
            eq(dreamBoardItems.kind, 'dream'),
            isNull(dreamBoardItems.deletedAt),
            eq(dreams.userId, ctx.userId),
            isNull(dreams.cupolaId),
            ne(dreams.status, 'realized'),
            or(isNotNull(dreams.imageFileId), and(isNotNull(dreams.phrase), ne(dreams.phrase, ''))),
          ),
        )
        .all()
        .map((row) => row.dream);
      const chosen = dreamOfDay(rows, todayOf(ctx));
      if (chosen === null) {
        return null;
      }
      const built = buildDreams(core, ctx, [chosen])[0];
      if (built === undefined) {
        return null;
      }
      return { dream: built, boardId: board.id };
    },

    async copyTo(ctx, id, cupolaId) {
      const access = requireDream(db, ctx, id, 'viewer');
      const source = access.row;
      if (cupolaId === null) {
        if (source.cupolaId === null && source.userId === ctx.userId) {
          throw new ConflictError('O sonho já está no seu quadro pessoal.');
        }
      } else {
        assertScopeEdit(db, ctx, cupolaId);
        if (source.cupolaId === cupolaId) {
          throw new ConflictError('O sonho já está nesse quadro.');
        }
      }
      const ownerId = ctx.userId;
      const tagIds = readTagIdsOf(db, source).filter((tagId) => {
        const tag = db
          .select({ id: tags.id })
          .from(tags)
          .where(and(eq(tags.id, tagId), eq(tags.userId, ownerId), isNull(tags.deletedAt)))
          .get();
        return tag !== undefined;
      });
      const areaId =
        source.lifeAreaId !== null && cupolaId === null
          ? source.lifeAreaId
          : source.lifeAreaId !== null && source.userId === ownerId
            ? source.lifeAreaId
            : null;
      const newIdValue = newId();
      const now = ctx.now();
      const copied = await copyPair(
        core,
        source.imageFileId === null || source.imageThumbFileId === null
          ? null
          : { fileId: source.imageFileId, thumbFileId: source.imageThumbFileId },
        ownerId,
        now,
      );
      try {
        return core.mutate(
          ctx,
          {
            action: 'create',
            entityType: DREAM_COPY_TYPE,
            entityId: newIdValue,
            summary: 'Sonho copiado',
            snapshot: () => dreamCopySnapshot(db, newIdValue),
          },
          () => {
            const stamp = ctx.now();
            db.insert(dreams)
              .values({
                id: newIdValue,
                userId: ownerId,
                createdAt: stamp,
                updatedAt: stamp,
                cupolaId,
                title: source.title,
                phrase: source.phrase,
                imageFileId: copied?.fileId ?? null,
                imageThumbFileId: copied?.thumbFileId ?? null,
                imageSource: copied === null ? null : (source.imageSource ?? 'upload'),
                creditCreator: source.creditCreator,
                creditCreatorUrl: source.creditCreatorUrl,
                creditLicense: source.creditLicense,
                creditLicenseVersion: source.creditLicenseVersion,
                creditLicenseUrl: source.creditLicenseUrl,
                creditLandingUrl: source.creditLandingUrl,
                creditSourceId: source.creditSourceId,
                lifeAreaId: areaId,
                horizonKind: source.horizonKind,
                horizonYear: source.horizonYear,
                horizonDay: source.horizonDay,
                status: 'dreaming',
                pageId: null,
                realizedDay: null,
                realizedNote: null,
                realizedFileId: null,
                realizedThumbFileId: null,
                position: nextPosition(db, ownerId, cupolaId),
                revision: 1,
              })
              .run();
            writeTags(db, ownerId, newIdValue, tagIds, stamp);
            return detailOf(ctx, requireDream(db, ctx, newIdValue, 'viewer').row);
          },
        );
      } catch (error) {
        if (copied !== null) {
          await core.fileStore.delete(copied.fileId).catch(() => undefined);
          await core.fileStore.delete(copied.thumbFileId).catch(() => undefined);
        }
        throw error;
      }
    },

    impact(ctx, id) {
      requireDream(db, ctx, id, 'viewer');
      return impactOf(id);
    },

    setPage(ctx, id, pageId) {
      const access = requireDream(db, ctx, id, 'editor');
      const row = access.row;
      if (pageId !== null && pageId !== row.pageId) {
        assertPage(db, row, pageId);
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: DREAM_EDIT_TYPE,
          entityId: id,
          summary: pageId === null ? 'Nota do sonho desligada' : 'Nota do sonho ligada',
          snapshot: () => dreamEditSnapshot(db, id),
        },
        () => {
          db.update(dreams)
            .set({ pageId, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(eq(dreams.id, id))
            .run();
          return detailOf(ctx, requireDream(db, ctx, id, 'viewer').row);
        },
      );
    },
  };

  function visibleCondition(ctx: Ctx): SQL {
    return (
      or(
        and(isNull(dreams.cupolaId), eq(dreams.userId, ctx.userId)),
        and(
          isNotNull(dreams.cupolaId),
          exists(
            db
              .select({ one: sql`1` })
              .from(sql`cupola_members m`)
              .where(
                sql`m.cupola_id = ${dreams.cupolaId} and m.user_id = ${ctx.userId} and m.deleted_at is null`,
              ),
          ),
        ),
      ) ?? sql`1 = 0`
    );
  }

  function impactOf(id: string): DreamImpact {
    const boardCount = db
      .select({ n: sql<number>`count(distinct ${dreamBoardItems.boardId})` })
      .from(dreamBoardItems)
      .innerJoin(
        dreamBoards,
        and(eq(dreamBoards.id, dreamBoardItems.boardId), isNull(dreamBoards.deletedAt)),
      )
      .where(and(eq(dreamBoardItems.dreamId, id), isNull(dreamBoardItems.deletedAt)))
      .get();
    const linkCount = db
      .select({ n: sql<number>`count(*)` })
      .from(dreamLinks)
      .where(and(eq(dreamLinks.dreamId, id), isNull(dreamLinks.deletedAt)))
      .get();
    const mentionCount = db
      .select({ n: sql<number>`count(*)` })
      .from(links)
      .where(
        and(
          eq(links.targetType, 'dream'),
          eq(links.targetId, id),
          eq(links.relation, 'mentions'),
          isNull(links.deletedAt),
        ),
      )
      .get();
    return {
      boards: boardCount?.n ?? 0,
      links: linkCount?.n ?? 0,
      mentions: mentionCount?.n ?? 0,
    };
  }

  function assertBelowLimit(ownerId: string): void {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(dreams)
      .where(and(eq(dreams.userId, ownerId), isNull(dreams.deletedAt)))
      .get();
    if ((row?.n ?? 0) >= LIMITS.dreams) {
      throw new ConflictError(TOO_MANY_MESSAGE);
    }
  }

  function applyImage(
    ctx: Ctx,
    id: string,
    ownerId: string,
    cupolaId: string | null,
    upload: DreamImageUploadInput,
    revision: number,
  ): void {
    assertFilePair(db, ownerId, cupolaId, upload);
    const credit = upload.credit ?? null;
    db.update(dreams)
      .set({
        imageFileId: upload.fileId,
        imageThumbFileId: upload.thumbFileId,
        imageSource: upload.source,
        creditCreator: credit?.creator ?? null,
        creditCreatorUrl: credit?.creatorUrl ?? null,
        creditLicense: credit?.license ?? null,
        creditLicenseVersion: credit?.licenseVersion ?? null,
        creditLicenseUrl: credit?.licenseUrl ?? null,
        creditLandingUrl: credit?.landingUrl ?? null,
        creditSourceId: credit?.sourceId ?? null,
        revision,
        ...touch(ctx.now()),
      })
      .where(eq(dreams.id, id))
      .run();
  }

  function addBoardItem(
    ctxRef: Ctx,
    board: { readonly id: string; readonly ownerId: string },
    dreamId: string,
    at: { readonly x: number; readonly y: number } | undefined,
  ): void {
    const now = ctxRef.now();
    const last = db
      .select({ value: sql<number>`coalesce(max(${dreamBoardItems.z}), -1)` })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, board.id), isNull(dreamBoardItems.deletedAt)))
      .get();
    const mosaic = db
      .select({ value: sql<number>`coalesce(max(${dreamBoardItems.mosaicPosition}), -1)` })
      .from(dreamBoardItems)
      .where(and(eq(dreamBoardItems.boardId, board.id), isNull(dreamBoardItems.deletedAt)))
      .get();
    db.insert(dreamBoardItems)
      .values({
        id: newId(),
        userId: board.ownerId,
        createdAt: now,
        updatedAt: now,
        boardId: board.id,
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
        x: at?.x ?? 0,
        y: at?.y ?? 0,
        width: 240,
        height: 180,
        rotation: 0,
        z: (last?.value ?? -1) + 1,
        mosaicPosition: (mosaic?.value ?? -1) + 1,
        revision: 1,
      })
      .run();
  }

  function orderFor(sort: DreamListQuery['sort']): SQL[] {
    if (sort === 'name') {
      return [sql`${dreams.title} asc`, sql`${dreams.id} asc`];
    }
    if (sort === 'created') {
      return [sql`${dreams.createdAt} desc`, sql`${dreams.id} asc`];
    }
    if (sort === 'horizon') {
      return [
        sql`case ${dreams.horizonKind} when 'year' then ${dreams.horizonYear} || '-01-01' when 'date' then ${dreams.horizonDay} else '9999-12-31' end asc`,
        sql`${dreams.position} asc`,
        sql`${dreams.id} asc`,
      ];
    }
    return [sql`${dreams.position} asc`, sql`${dreams.id} asc`];
  }

  type DreamCursor =
    | { readonly sort: 'position'; readonly position: number; readonly id: string }
    | { readonly sort: 'name'; readonly name: string; readonly id: string }
    | { readonly sort: 'created'; readonly createdAt: number; readonly id: string }
    | {
        readonly sort: 'horizon';
        readonly key: string;
        readonly position: number;
        readonly id: string;
      };

  function encodeDreamCursor(cursor: DreamCursor): string {
    return Buffer.from(JSON.stringify(cursor), 'utf8').toString('base64url');
  }

  function decodeDreamCursor(value: string, sort: string): DreamCursor {
    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));
    } catch {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    const record = parsed as Record<string, unknown>;
    if (record['sort'] !== sort || typeof record['id'] !== 'string') {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    const id = record['id'];
    if (sort === 'name') {
      if (typeof record['name'] !== 'string') {
        throw new ValidationError(CURSOR_MESSAGE);
      }
      return { sort: 'name', name: record['name'], id };
    }
    if (sort === 'created') {
      if (typeof record['createdAt'] !== 'number') {
        throw new ValidationError(CURSOR_MESSAGE);
      }
      return { sort: 'created', createdAt: record['createdAt'], id };
    }
    if (sort === 'horizon') {
      if (typeof record['key'] !== 'string' || typeof record['position'] !== 'number') {
        throw new ValidationError(CURSOR_MESSAGE);
      }
      return {
        sort: 'horizon',
        key: record['key'],
        position: record['position'],
        id,
      };
    }
    if (typeof record['position'] !== 'number') {
      throw new ValidationError(CURSOR_MESSAGE);
    }
    return { sort: 'position', position: record['position'], id };
  }

  function cursorOf(sort: DreamListQuery['sort'], row: DreamRow): DreamCursor {
    if (sort === 'name') {
      return { sort: 'name', name: row.title, id: row.id };
    }
    if (sort === 'created') {
      return { sort: 'created', createdAt: row.createdAt, id: row.id };
    }
    if (sort === 'horizon') {
      const key =
        row.horizonKind === 'year'
          ? `${String(row.horizonYear ?? 2000)}-01-01`
          : row.horizonKind === 'date'
            ? (row.horizonDay ?? '9999-12-31')
            : '9999-12-31';
      return { sort: 'horizon', key, position: row.position, id: row.id };
    }
    return { sort: 'position', position: row.position, id: row.id };
  }

  function cursorStart(rows: readonly DreamRow[], cursor: DreamCursor): number {
    const index = rows.findIndex((row) => {
      if (cursor.sort === 'name') {
        return row.title > cursor.name || (row.title === cursor.name && row.id > cursor.id);
      }
      if (cursor.sort === 'created') {
        return (
          row.createdAt < cursor.createdAt ||
          (row.createdAt === cursor.createdAt && row.id > cursor.id)
        );
      }
      if (cursor.sort === 'horizon') {
        const key =
          row.horizonKind === 'year'
            ? `${String(row.horizonYear ?? 2000)}-01-01`
            : row.horizonKind === 'date'
              ? (row.horizonDay ?? '9999-12-31')
              : '9999-12-31';
        if (key !== cursor.key) {
          return key > cursor.key;
        }
        if (row.position !== cursor.position) {
          return row.position > cursor.position;
        }
        return row.id > cursor.id;
      }
      if (row.position !== cursor.position) {
        return row.position > cursor.position;
      }
      return row.id > cursor.id;
    });
    return index === -1 ? rows.length : index;
  }

  return service;
}

async function copyPair(
  core: Core,
  pair: { readonly fileId: string; readonly thumbFileId: string } | null,
  ownerId: string,
  now: number,
): Promise<{ readonly fileId: string; readonly thumbFileId: string } | null> {
  if (pair === null) {
    return null;
  }
  const fileId = newId();
  const thumbFileId = newId();
  const written: string[] = [];
  try {
    for (const [sourceId, targetId] of [
      [pair.fileId, fileId],
      [pair.thumbFileId, thumbFileId],
    ] as const) {
      const source = core.db.select().from(files).where(eq(files.id, sourceId)).get();
      if (source === undefined || source.deletedAt !== null) {
        throw new NotFoundError(MISSING_FILE_MESSAGE);
      }
      const blob = await core.fileStore.get(source.storageKey);
      const plain = decryptBlob(core.filesKey, blob, source.id);
      await core.fileStore.put(targetId, encryptBlob(core.filesKey, plain, targetId));
      written.push(targetId);
      core.db
        .insert(files)
        .values({
          id: targetId,
          userId: ownerId,
          createdAt: now,
          updatedAt: now,
          storageKey: targetId,
          sha256: createHash('sha256').update(plain).digest('hex'),
          mime: source.mime,
          size: plain.length,
          originalName: source.originalName,
          width: source.width,
          height: source.height,
          extractedText: null,
        })
        .run();
    }
  } catch (error) {
    for (const id of written) {
      await core.fileStore.delete(id).catch(() => undefined);
      core.db.delete(files).where(eq(files.id, id)).run();
    }
    throw error;
  }
  return { fileId, thumbFileId };
}
