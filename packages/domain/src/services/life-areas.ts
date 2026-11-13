import { and, asc, eq, max } from 'drizzle-orm';
import type {
  LifeArea,
  LifeAreaCreateInput,
  LifeAreaList,
  LifeAreaUpdateInput,
} from '@cupula/contracts';
import { lifeAreas, newId, scoped, softDelete, touch } from '@cupula/db';
import type { CupulaDatabase, LifeArea as LifeAreaRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { NotFoundError } from '../errors.ts';

export const DEFAULT_LIFE_AREAS = [
  'Saúde',
  'Finanças',
  'Carreira',
  'Estudos',
  'Relacionamentos',
  'Lazer',
] as const;

/** Áreas criadas junto com o usuário. Roda dentro da transação do setup. */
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

export interface LifeAreasService {
  list(ctx: Ctx): LifeAreaList;
  create(ctx: Ctx, input: LifeAreaCreateInput): LifeArea;
  update(ctx: Ctx, id: string, input: LifeAreaUpdateInput): LifeArea;
  delete(ctx: Ctx, id: string): void;
}

export function createLifeAreasService(core: Core): LifeAreasService {
  const { db } = core;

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
      const rows = db
        .select()
        .from(lifeAreas)
        .where(scoped(lifeAreas, ctx.userId))
        .orderBy(asc(lifeAreas.position), asc(lifeAreas.createdAt), asc(lifeAreas.id))
        .all();
      return { items: rows.map(toLifeArea) };
    },

    create(ctx, input) {
      const id = newId();
      const now = ctx.now();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'life_area', entityId: id, summary: 'Área criada' },
        () => {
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
      core.mutate(
        ctx,
        { action: 'delete', entityType: 'life_area', entityId: id, summary: 'Área excluída' },
        () => {
          find(ctx, id);
          db.update(lifeAreas)
            .set(softDelete(ctx.now()))
            .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, id)))
            .run();
        },
      );
    },
  };
}
