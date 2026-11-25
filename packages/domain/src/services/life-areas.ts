import { and, asc, desc, eq, isNotNull, isNull, max, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  DreamCount,
  LifeArea,
  LifeAreaCreateInput,
  LifeAreaList,
  LifeAreaOrderInput,
  LifeAreaUpdateInput,
} from '@cupula/contracts';
import {
  dreams,
  goals,
  habits,
  lifeAreas,
  newId,
  people,
  projectMemberAreas,
  projects,
  scoped,
  softDelete,
  touch,
  travelTrips,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject, LifeArea as LifeAreaRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError, ValidationError } from '../errors.ts';
import { assertBelowLimit } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';

export const DEFAULT_LIFE_AREAS = [
  'Saúde',
  'Finanças',
  'Carreira',
  'Estudos',
  'Relacionamentos',
  'Lazer',
] as const;

export function seedLifeAreas(db: CupulaDatabase, userId: string, now: number): void {
  DEFAULT_LIFE_AREAS.forEach((name, position) => {
    db.insert(lifeAreas).values({ userId, createdAt: now, updatedAt: now, name, position }).run();
  });
}

function toLifeArea(row: LifeAreaRow): LifeArea {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    icon: row.icon,
    position: row.position,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export const LIFE_AREA_ORDER_TYPE = 'life_area_order';

function liveAreasInOrder(db: CupulaDatabase, userId: string): LifeAreaRow[] {
  return db
    .select()
    .from(lifeAreas)
    .where(scoped(lifeAreas, userId))
    .orderBy(asc(lifeAreas.position), asc(lifeAreas.createdAt), asc(lifeAreas.id))
    .all();
}

function applyOrder(db: CupulaDatabase, userId: string, ids: readonly string[], now: number): void {
  const positions = new Map(liveAreasInOrder(db, userId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) !== position) {
      db.update(lifeAreas)
        .set({ position, ...touch(now) })
        .where(and(scoped(lifeAreas, userId), eq(lifeAreas.id, id)))
        .run();
    }
  });
}

function readIds(snapshot: JsonObject): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem das áreas inválido.');
  }
  return ids.filter((id) => typeof id === 'string');
}

export const lifeAreaOrderUndo: UndoHandler = {
  type: LIFE_AREA_ORDER_TYPE,
  snapshot(db, userId) {
    return { ids: liveAreasInOrder(db, userId).map((row) => row.id) };
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyOrder(db, userId, readIds(snapshot), now);
  },
};

export const LIFE_AREA_DELETE_TYPE = 'life_area_delete';

type ProjectAreaPair = {
  readonly projectId: string;
  readonly lifeAreaId: string;
};

interface LifeAreaDeleteSnapshot {
  readonly areaId: string;
  readonly habitIds: readonly string[];
  readonly goalIds: readonly string[];
  readonly personIds: readonly string[];
  readonly tripIds: readonly string[];
  readonly dreamIds: readonly string[];
  readonly projectAreas: readonly ProjectAreaPair[];
  readonly deleted: boolean;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((id) => typeof id === 'string');
}

function readProjectAreaPairs(value: unknown): ProjectAreaPair[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const pairs: ProjectAreaPair[] = [];
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) {
      return null;
    }
    const { projectId, lifeAreaId } = entry as Record<string, unknown>;
    if (typeof projectId !== 'string' || typeof lifeAreaId !== 'string') {
      return null;
    }
    pairs.push({ projectId, lifeAreaId });
  }
  return pairs;
}

function lifeAreaDeleteSnapshot(
  db: CupulaDatabase,
  userId: string,
  areaId: string,
): JsonObject | null {
  const row = db
    .select({ deletedAt: lifeAreas.deletedAt })
    .from(lifeAreas)
    .where(and(eq(lifeAreas.userId, userId), eq(lifeAreas.id, areaId)))
    .get();
  if (row === undefined) {
    return null;
  }
  const habitIds = db
    .select({ id: habits.id })
    .from(habits)
    .where(and(eq(habits.userId, userId), eq(habits.lifeAreaId, areaId)))
    .orderBy(asc(habits.id))
    .all()
    .map((habit) => habit.id);
  const goalIds = db
    .select({ id: goals.id })
    .from(goals)
    .where(and(eq(goals.userId, userId), eq(goals.lifeAreaId, areaId)))
    .orderBy(asc(goals.id))
    .all()
    .map((goal) => goal.id);
  const projectAreas = db
    .select({
      projectId: projectMemberAreas.projectId,
      lifeAreaId: projectMemberAreas.lifeAreaId,
    })
    .from(projectMemberAreas)
    .innerJoin(projects, eq(projects.id, projectMemberAreas.projectId))
    .where(
      and(
        eq(projectMemberAreas.userId, userId),
        eq(projectMemberAreas.lifeAreaId, areaId),
        isNull(projectMemberAreas.deletedAt),
        isNull(projects.deletedAt),
      ),
    )
    .orderBy(asc(projectMemberAreas.projectId))
    .all();
  const personIds = db
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.userId, userId), eq(people.lifeAreaId, areaId), isNull(people.deletedAt)))
    .orderBy(asc(people.id))
    .all()
    .map((person) => person.id);
  const tripIds = db
    .select({ id: travelTrips.id })
    .from(travelTrips)
    .where(
      and(
        eq(travelTrips.userId, userId),
        eq(travelTrips.lifeAreaId, areaId),
        isNull(travelTrips.deletedAt),
      ),
    )
    .orderBy(asc(travelTrips.id))
    .all()
    .map((trip) => trip.id);
  const dreamIds = db
    .select({ id: dreams.id })
    .from(dreams)
    .where(and(eq(dreams.userId, userId), eq(dreams.lifeAreaId, areaId), isNull(dreams.deletedAt)))
    .orderBy(asc(dreams.id))
    .all()
    .map((dream) => dream.id);
  return {
    areaId,
    habitIds,
    goalIds,
    personIds,
    tripIds,
    dreamIds,
    projectAreas,
    deleted: row.deletedAt !== null,
  };
}

function readLifeAreaDeleteSnapshot(snapshot: JsonObject): LifeAreaDeleteSnapshot {
  const { areaId, habitIds, goalIds, deleted } = snapshot;
  const personIds = snapshot['personIds'] ?? [];
  const tripIds = snapshot['tripIds'] ?? [];
  const dreamIds = snapshot['dreamIds'] ?? [];
  const projectAreas = readProjectAreaPairs(snapshot['projectAreas'] ?? []);
  if (
    typeof areaId !== 'string' ||
    typeof deleted !== 'boolean' ||
    !isStringArray(habitIds) ||
    !isStringArray(goalIds) ||
    !isStringArray(personIds) ||
    !isStringArray(tripIds) ||
    !isStringArray(dreamIds) ||
    projectAreas === null
  ) {
    throw new ValidationError('Retrato da área inválida.');
  }
  return { areaId, habitIds, goalIds, personIds, tripIds, dreamIds, projectAreas, deleted };
}

function applyLifeAreaDeleteState(
  db: CupulaDatabase,
  userId: string,
  snapshot: LifeAreaDeleteSnapshot,
  now: number,
): void {
  const areaCondition = and(eq(lifeAreas.userId, userId), eq(lifeAreas.id, snapshot.areaId));
  if (snapshot.deleted) {
    db.update(lifeAreas).set(softDelete(now)).where(areaCondition).run();
    db.update(habits)
      .set({ lifeAreaId: null, revision: sql`${habits.revision} + 1`, ...touch(now) })
      .where(and(eq(habits.userId, userId), eq(habits.lifeAreaId, snapshot.areaId)))
      .run();
    db.update(goals)
      .set({ lifeAreaId: null, revision: sql`${goals.revision} + 1`, ...touch(now) })
      .where(and(eq(goals.userId, userId), eq(goals.lifeAreaId, snapshot.areaId)))
      .run();
    db.update(projectMemberAreas)
      .set({ lifeAreaId: null, ...softDelete(now) })
      .where(
        and(
          eq(projectMemberAreas.userId, userId),
          eq(projectMemberAreas.lifeAreaId, snapshot.areaId),
        ),
      )
      .run();
    db.update(people)
      .set({ lifeAreaId: null, revision: sql`${people.revision} + 1`, ...touch(now) })
      .where(
        and(
          eq(people.userId, userId),
          eq(people.lifeAreaId, snapshot.areaId),
          isNull(people.deletedAt),
        ),
      )
      .run();
    db.update(travelTrips)
      .set({ lifeAreaId: null, revision: sql`${travelTrips.revision} + 1`, ...touch(now) })
      .where(
        and(
          eq(travelTrips.userId, userId),
          eq(travelTrips.lifeAreaId, snapshot.areaId),
          isNull(travelTrips.deletedAt),
        ),
      )
      .run();
    db.update(dreams)
      .set({ lifeAreaId: null, revision: sql`${dreams.revision} + 1`, ...touch(now) })
      .where(
        and(
          eq(dreams.userId, userId),
          eq(dreams.lifeAreaId, snapshot.areaId),
          isNull(dreams.deletedAt),
        ),
      )
      .run();
    return;
  }
  db.update(lifeAreas)
    .set({ deletedAt: null, ...touch(now) })
    .where(areaCondition)
    .run();
  for (const habitId of snapshot.habitIds) {
    db.update(habits)
      .set({
        lifeAreaId: snapshot.areaId,
        revision: sql`${habits.revision} + 1`,
        ...touch(now),
      })
      .where(and(eq(habits.userId, userId), eq(habits.id, habitId), isNull(habits.lifeAreaId)))
      .run();
  }
  for (const goalId of snapshot.goalIds) {
    db.update(goals)
      .set({ lifeAreaId: snapshot.areaId, revision: sql`${goals.revision} + 1`, ...touch(now) })
      .where(and(eq(goals.userId, userId), eq(goals.id, goalId), isNull(goals.lifeAreaId)))
      .run();
  }
  for (const personId of snapshot.personIds) {
    db.update(people)
      .set({ lifeAreaId: snapshot.areaId, revision: sql`${people.revision} + 1`, ...touch(now) })
      .where(and(eq(people.userId, userId), eq(people.id, personId), isNull(people.lifeAreaId)))
      .run();
  }
  for (const tripId of snapshot.tripIds) {
    db.update(travelTrips)
      .set({
        lifeAreaId: snapshot.areaId,
        revision: sql`${travelTrips.revision} + 1`,
        ...touch(now),
      })
      .where(
        and(
          eq(travelTrips.userId, userId),
          eq(travelTrips.id, tripId),
          isNull(travelTrips.lifeAreaId),
          isNull(travelTrips.deletedAt),
        ),
      )
      .run();
  }
  for (const dreamId of snapshot.dreamIds) {
    db.update(dreams)
      .set({ lifeAreaId: snapshot.areaId, revision: sql`${dreams.revision} + 1`, ...touch(now) })
      .where(
        and(
          eq(dreams.userId, userId),
          eq(dreams.id, dreamId),
          isNull(dreams.lifeAreaId),
          isNull(dreams.deletedAt),
        ),
      )
      .run();
  }
  for (const pair of snapshot.projectAreas) {
    const live = db
      .select({ id: projectMemberAreas.id, lifeAreaId: projectMemberAreas.lifeAreaId })
      .from(projectMemberAreas)
      .where(
        and(
          eq(projectMemberAreas.userId, userId),
          eq(projectMemberAreas.projectId, pair.projectId),
          isNull(projectMemberAreas.deletedAt),
        ),
      )
      .get();
    if (live !== undefined) {
      if (live.lifeAreaId !== null) {
        continue;
      }
      db.update(projectMemberAreas)
        .set({
          lifeAreaId: pair.lifeAreaId,
          revision: sql`${projectMemberAreas.revision} + 1`,
          ...touch(now),
        })
        .where(eq(projectMemberAreas.id, live.id))
        .run();
      continue;
    }
    const deletedRow = db
      .select({ id: projectMemberAreas.id })
      .from(projectMemberAreas)
      .where(
        and(
          eq(projectMemberAreas.userId, userId),
          eq(projectMemberAreas.projectId, pair.projectId),
          isNotNull(projectMemberAreas.deletedAt),
        ),
      )
      .orderBy(desc(projectMemberAreas.updatedAt), desc(projectMemberAreas.id))
      .get();
    if (deletedRow !== undefined) {
      db.update(projectMemberAreas)
        .set({
          lifeAreaId: pair.lifeAreaId,
          deletedAt: null,
          revision: sql`${projectMemberAreas.revision} + 1`,
          ...touch(now),
        })
        .where(eq(projectMemberAreas.id, deletedRow.id))
        .run();
      continue;
    }
    db.insert(projectMemberAreas)
      .values({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        projectId: pair.projectId,
        lifeAreaId: pair.lifeAreaId,
        revision: 1,
      })
      .run();
  }
}

export const lifeAreaDeleteUndo: UndoHandler = {
  type: LIFE_AREA_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return lifeAreaDeleteSnapshot(db, userId, entityId);
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyLifeAreaDeleteState(db, userId, readLifeAreaDeleteSnapshot(snapshot), now);
  },
};

export interface LifeAreasService {
  list(ctx: Ctx): LifeAreaList;
  create(ctx: Ctx, input: LifeAreaCreateInput): LifeArea;
  update(ctx: Ctx, id: string, input: LifeAreaUpdateInput): LifeArea;
  delete(ctx: Ctx, id: string): void;
  reorder(ctx: Ctx, input: LifeAreaOrderInput): LifeAreaList;
  dreamCounts(ctx: Ctx): DreamCount[];
}

export function dreamCountsOf(db: CupulaDatabase, userId: string): DreamCount[] {
  const rows = db
    .select({ lifeAreaId: dreams.lifeAreaId, status: dreams.status })
    .from(dreams)
    .where(and(eq(dreams.userId, userId), isNotNull(dreams.lifeAreaId), isNull(dreams.deletedAt)))
    .all();
  const counts = new Map<string, { active: number; realized: number }>();
  for (const row of rows) {
    if (row.lifeAreaId === null) {
      continue;
    }
    const current = counts.get(row.lifeAreaId) ?? { active: 0, realized: 0 };
    if (row.status === 'realized') {
      current.realized += 1;
    } else {
      current.active += 1;
    }
    counts.set(row.lifeAreaId, current);
  }
  const result: DreamCount[] = [];
  for (const area of liveAreasInOrder(db, userId)) {
    const count = counts.get(area.id);
    if (count === undefined) {
      continue;
    }
    result.push({ lifeAreaId: area.id, active: count.active, realized: count.realized });
  }
  return result;
}

export function createLifeAreasService(core: Core): LifeAreasService {
  const { db } = core;

  if (core.registry.findUndoHandler(LIFE_AREA_DELETE_TYPE) === undefined) {
    core.registry.registerUndoHandler(lifeAreaDeleteUndo);
  }

  function find(ctx: Ctx, id: string): LifeAreaRow {
    const row = db
      .select()
      .from(lifeAreas)
      .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Área não encontrada.');
    }
    return row;
  }

  return {
    list(ctx) {
      return { items: liveAreasInOrder(db, ctx.userId).map(toLifeArea) };
    },

    dreamCounts(ctx) {
      return dreamCountsOf(db, ctx.userId);
    },

    reorder(ctx, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: LIFE_AREA_ORDER_TYPE,
          entityId: ctx.userId,
          summary: 'Áreas reordenadas',
          snapshot: () => lifeAreaOrderUndo.snapshot(db, ctx.userId, ctx.userId),
        },
        () => {
          const live = new Set(liveAreasInOrder(db, ctx.userId).map((row) => row.id));
          const given = new Set(input.ids);
          if (
            given.size !== input.ids.length ||
            given.size !== live.size ||
            input.ids.some((id) => !live.has(id))
          ) {
            throw new ValidationError(
              'A nova ordem precisa conter todas as suas áreas, cada uma uma vez só.',
            );
          }
          applyOrder(db, ctx.userId, input.ids, ctx.now());
          return { items: liveAreasInOrder(db, ctx.userId).map(toLifeArea) };
        },
      );
    },

    create(ctx, input) {
      const id = newId();
      const now = ctx.now();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'life_area', entityId: id, summary: 'Área criada' },
        () => {
          assertBelowLimit(
            db,
            lifeAreas,
            ctx.userId,
            LIMITS.lifeAreas,
            'Limite de áreas da vida atingido.',
          );
          const last = db
            .select({ value: max(lifeAreas.position) })
            .from(lifeAreas)
            .where(scoped(lifeAreas, ctx.userId))
            .get();
          db.insert(lifeAreas)
            .values({
              id,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              name: input.name,
              color: input.color ?? null,
              icon: input.icon ?? null,
              position: input.position ?? (last?.value ?? -1) + 1,
            })
            .run();
          return toLifeArea(find(ctx, id));
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'life_area', entityId: id, summary: 'Área alterada' },
        () => {
          const row = find(ctx, id);
          db.update(lifeAreas)
            .set({
              name: input.name ?? row.name,
              color: input.color === undefined ? row.color : input.color,
              icon: input.icon === undefined ? row.icon : input.icon,
              position: input.position ?? row.position,
              ...touch(ctx.now()),
            })
            .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, id)))
            .run();
          return toLifeArea(find(ctx, id));
        },
      );
    },

    delete(ctx, id) {
      const now = ctx.now();
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: LIFE_AREA_DELETE_TYPE,
          entityId: id,
          summary: 'Área excluída',
          snapshot: () => lifeAreaDeleteSnapshot(db, ctx.userId, id),
        },
        () => {
          find(ctx, id);
          applyLifeAreaDeleteState(
            db,
            ctx.userId,
            {
              areaId: id,
              habitIds: [],
              goalIds: [],
              personIds: [],
              tripIds: [],
              dreamIds: [],
              projectAreas: [],
              deleted: true,
            },
            now,
          );
        },
      );
    },
  };
}
