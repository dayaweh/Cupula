import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  Circle,
  CircleCreateInput,
  CircleDeleteResult,
  CircleList,
  CirclePalette,
} from '@cupula/contracts';
import {
  circles,
  newId,
  people,
  personCircles,
  personNameKey,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type { Circle as CircleRow, CupulaDatabase, JsonObject } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, isUniqueViolation, NotFoundError, ValidationError } from '../errors.ts';
import { assertBelowLimit } from '../registry.ts';
import { CIRCLE_DELETE_TYPE, circleDeleteUndo } from '../entities.ts';

export const MISSING_CIRCLE_MESSAGE = 'Círculo não encontrado.';
export const CIRCLE_ORDER_TYPE = 'circle_order';
const DUPLICATE_MESSAGE = 'Já existe um círculo com esse nome.';
const NAME_MESSAGE = 'Nome do círculo inválido.';

export const DEFAULT_CIRCLES: readonly {
  readonly name: string;
  readonly palette: CirclePalette;
}[] = [
  { name: 'Família', palette: 'magenta' },
  { name: 'Amigos', palette: 'teal' },
  { name: 'Trabalho', palette: 'blue' },
  { name: 'Conhecidos', palette: 'amber' },
];

export interface CirclesService {
  list(ctx: Ctx): CircleList;
  create(ctx: Ctx, input: CircleCreateInput): Circle;
  update(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    patch: { readonly name?: string; readonly palette?: CirclePalette },
  ): Circle;
  remove(ctx: Ctx, id: string): CircleDeleteResult;
  reorder(ctx: Ctx, ids: readonly string[]): CircleList;
  ensureDefaults(ctx: Ctx): CircleList;
  setPersonCircles(ctx: Ctx, personId: string, circleIds: readonly string[]): void;
}

function liveCirclesInOrder(db: CupulaDatabase, userId: string): CircleRow[] {
  return db
    .select()
    .from(circles)
    .where(scoped(circles, userId))
    .orderBy(asc(circles.position), asc(circles.id))
    .all();
}

function readIds(snapshot: JsonObject): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem dos círculos inválido.');
  }
  return ids.filter((id) => typeof id === 'string');
}

function applyOrder(db: CupulaDatabase, userId: string, ids: readonly string[], now: number): void {
  const positions = new Map(liveCirclesInOrder(db, userId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) !== position) {
      db.update(circles)
        .set({ position, ...touch(now) })
        .where(and(scoped(circles, userId), eq(circles.id, id)))
        .run();
    }
  });
}

export const circleOrderUndo = {
  type: CIRCLE_ORDER_TYPE,
  snapshot(db: CupulaDatabase, userId: string) {
    return { ids: liveCirclesInOrder(db, userId).map((row) => row.id) };
  },
  restore(
    db: CupulaDatabase,
    userId: string,
    _entityId: string,
    snapshot: JsonObject,
    now: number,
  ) {
    applyOrder(db, userId, readIds(snapshot), now);
  },
};

export function insertDefaultCircles(db: CupulaDatabase, userId: string, now: number): void {
  const existing = db.select({ id: circles.id }).from(circles).where(scoped(circles, userId)).get();
  if (existing !== undefined) {
    return;
  }
  DEFAULT_CIRCLES.forEach((circle, position) => {
    db.insert(circles)
      .values({
        id: newId(),
        userId,
        createdAt: now,
        updatedAt: now,
        name: circle.name,
        nameKey: personNameKey(circle.name),
        palette: circle.palette,
        position,
        revision: 1,
      })
      .run();
  });
}

export function replacePersonCircles(
  db: CupulaDatabase,
  userId: string,
  personId: string,
  circleIds: readonly string[],
  now: number,
): void {
  const wanted = [...new Set(circleIds)];
  if (wanted.length > LIMITS.circlesPerPerson) {
    throw new ConflictError(
      `Uma pessoa tem no máximo ${String(LIMITS.circlesPerPerson)} círculos.`,
    );
  }
  if (wanted.length > 0) {
    const found = db
      .select({ id: circles.id })
      .from(circles)
      .where(and(scoped(circles, userId), inArray(circles.id, wanted)))
      .all();
    if (found.length !== wanted.length) {
      throw new NotFoundError(MISSING_CIRCLE_MESSAGE);
    }
  }
  const current = db
    .select({ id: personCircles.id, circleId: personCircles.circleId })
    .from(personCircles)
    .where(and(scoped(personCircles, userId), eq(personCircles.personId, personId)))
    .all();
  const keep = new Set(wanted);
  for (const row of current) {
    if (!keep.has(row.circleId)) {
      db.update(personCircles).set(softDelete(now)).where(eq(personCircles.id, row.id)).run();
    }
  }
  const existing = new Set(current.map((row) => row.circleId));
  for (const circleId of wanted) {
    if (!existing.has(circleId)) {
      db.insert(personCircles)
        .values({
          id: newId(),
          userId,
          createdAt: now,
          updatedAt: now,
          personId,
          circleId,
          revision: 1,
        })
        .run();
    }
  }
}

export function createCirclesService(core: Core): CirclesService {
  const { db, registry } = core;
  if (registry.findUndoHandler(CIRCLE_ORDER_TYPE) === undefined) {
    registry.registerUndoHandler(circleOrderUndo);
  }

  function assertName(name: string): string {
    const trimmed = name.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > LIMITS.personCircleName ||
      /\p{Cc}/u.test(trimmed)
    ) {
      throw new ValidationError(NAME_MESSAGE);
    }
    return trimmed;
  }

  function findCircle(ctx: Ctx, id: string): CircleRow {
    const row = db
      .select()
      .from(circles)
      .where(and(scoped(circles, ctx.userId), eq(circles.id, id)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_CIRCLE_MESSAGE);
    }
    return row;
  }

  function assertNameFree(ctx: Ctx, nameKey: string, exceptId?: string): void {
    const clash = db
      .select({ id: circles.id })
      .from(circles)
      .where(and(scoped(circles, ctx.userId), eq(circles.nameKey, nameKey)))
      .get();
    if (clash !== undefined && clash.id !== exceptId) {
      throw new ConflictError(DUPLICATE_MESSAGE);
    }
  }

  function personCounts(ctx: Ctx): Map<string, number> {
    const rows = db
      .select({
        circleId: personCircles.circleId,
        total: sql<number>`count(distinct ${personCircles.personId})`,
      })
      .from(personCircles)
      .innerJoin(
        people,
        and(eq(people.id, personCircles.personId), sql`${people.deletedAt} is null`),
      )
      .where(scoped(personCircles, ctx.userId))
      .groupBy(personCircles.circleId)
      .all();
    return new Map(rows.map((row) => [row.circleId, row.total]));
  }

  function toCircle(row: CircleRow, count: number): Circle {
    return {
      id: row.id,
      name: row.name,
      palette: row.palette,
      position: row.position,
      personCount: count,
      revision: row.revision,
    };
  }

  function listOf(ctx: Ctx): CircleList {
    const counts = personCounts(ctx);
    return {
      items: liveCirclesInOrder(db, ctx.userId).map((row) =>
        toCircle(row, counts.get(row.id) ?? 0),
      ),
    };
  }

  function guardDuplicate<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictError(DUPLICATE_MESSAGE);
      }
      throw error;
    }
  }

  return {
    list(ctx) {
      return listOf(ctx);
    },

    create(ctx, input) {
      const name = assertName(input.name);
      const nameKey = personNameKey(name);
      const id = newId();
      const now = ctx.now();
      return guardDuplicate(() =>
        core.mutate(
          ctx,
          { action: 'create', entityType: 'circle', entityId: id, summary: 'Círculo criado' },
          () => {
            assertNameFree(ctx, nameKey);
            assertBelowLimit(
              db,
              circles,
              ctx.userId,
              LIMITS.circles,
              'Limite de círculos atingido.',
            );
            const last = db
              .select({ position: sql<number>`coalesce(max(${circles.position}), -1)` })
              .from(circles)
              .where(scoped(circles, ctx.userId))
              .get();
            db.insert(circles)
              .values({
                id,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                name,
                nameKey,
                palette: input.palette,
                position: (last?.position ?? -1) + 1,
                revision: 1,
              })
              .run();
            return toCircle(findCircle(ctx, id), 0);
          },
        ),
      );
    },

    update(ctx, id, baseRevision, patch) {
      const row = findCircle(ctx, id);
      if (patch.name === undefined && patch.palette === undefined) {
        throw new ValidationError('Informe ao menos um campo.');
      }
      if (row.revision !== baseRevision) {
        throw new ConflictError('O círculo mudou em outra aba. Recarregue antes de salvar.', {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const name = patch.name === undefined ? row.name : assertName(patch.name);
      const nameKey = personNameKey(name);
      return guardDuplicate(() =>
        core.mutate(
          ctx,
          { action: 'update', entityType: 'circle', entityId: id, summary: 'Círculo alterado' },
          () => {
            assertNameFree(ctx, nameKey, id);
            db.update(circles)
              .set({
                name,
                nameKey,
                palette: patch.palette ?? row.palette,
                revision: row.revision + 1,
                ...touch(ctx.now()),
              })
              .where(and(scoped(circles, ctx.userId), eq(circles.id, id)))
              .run();
            return toCircle(findCircle(ctx, id), personCounts(ctx).get(id) ?? 0);
          },
        ),
      );
    },

    remove(ctx, id) {
      const row = findCircle(ctx, id);
      const personCount = personCounts(ctx).get(id) ?? 0;
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: CIRCLE_DELETE_TYPE,
          entityId: id,
          summary: 'Círculo excluído',
          snapshot: () => circleDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          db.update(personCircles)
            .set(softDelete(now))
            .where(and(scoped(personCircles, ctx.userId), eq(personCircles.circleId, row.id)))
            .run();
          db.update(circles)
            .set(softDelete(now))
            .where(and(scoped(circles, ctx.userId), eq(circles.id, row.id)))
            .run();
        },
      );
      return { ok: true, personCount };
    },

    reorder(ctx, ids) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: CIRCLE_ORDER_TYPE,
          entityId: ctx.userId,
          summary: 'Círculos reordenados',
          snapshot: () => circleOrderUndo.snapshot(db, ctx.userId),
        },
        () => {
          const live = liveCirclesInOrder(db, ctx.userId).map((row) => row.id);
          const liveSet = new Set(live);
          const given = new Set(ids);
          if (given.size !== ids.length) {
            throw new ValidationError('A lista tem círculos repetidos.');
          }
          for (const id of ids) {
            if (!liveSet.has(id)) {
              throw new NotFoundError(MISSING_CIRCLE_MESSAGE);
            }
          }
          applyOrder(db, ctx.userId, [...ids, ...live.filter((id) => !given.has(id))], ctx.now());
          return listOf(ctx);
        },
      );
    },

    ensureDefaults(ctx) {
      const existing = db
        .select({ id: circles.id })
        .from(circles)
        .where(scoped(circles, ctx.userId))
        .get();
      if (existing === undefined) {
        core.mutate(
          ctx,
          {
            action: 'create',
            entityType: 'circle',
            entityId: ctx.userId,
            summary: 'Círculos padrão criados',
            undoable: false,
            snapshot: () => null,
          },
          () => {
            insertDefaultCircles(db, ctx.userId, ctx.now());
          },
        );
      }
      return listOf(ctx);
    },

    setPersonCircles(ctx, personId, circleIds) {
      const person = db
        .select({ id: people.id })
        .from(people)
        .where(and(scoped(people, ctx.userId), eq(people.id, personId)))
        .get();
      if (person === undefined) {
        throw new NotFoundError('Pessoa não encontrada.');
      }
      core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'person_circles',
          entityId: personId,
          summary: 'Círculos da pessoa alterados',
          undoable: false,
          snapshot: () => null,
        },
        () => {
          replacePersonCircles(db, ctx.userId, personId, circleIds, ctx.now());
        },
      );
    },
  };
}
