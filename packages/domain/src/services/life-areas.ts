import { and, asc, eq, max } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  LifeArea,
  LifeAreaCreateInput,
  LifeAreaList,
  LifeAreaOrderInput,
  LifeAreaUpdateInput,
} from '@cupula/contracts';
import { lifeAreas, newId, scoped, softDelete, touch } from '@cupula/db';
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

/** Tipo da entrada de log da reordenação: a ordem inteira, não uma área. */
export const LIFE_AREA_ORDER_TYPE = 'life_area_order';

function liveAreasInOrder(db: CupulaDatabase, userId: string): LifeAreaRow[] {
  return db
    .select()
    .from(lifeAreas)
    .where(scoped(lifeAreas, userId))
    .orderBy(asc(lifeAreas.position), asc(lifeAreas.createdAt), asc(lifeAreas.id))
    .all();
}

/** Grava `position = índice` nas áreas cuja posição mudou. */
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

/**
 * Desfazer da reordenação: o retrato é a lista de ids das áreas vivas na ordem da tela.
 * Como o desfazer exige que o retrato atual seja igual ao `after`, área criada, excluída
 * ou movida depois faz o desfazer recusar em vez de embaralhar a ordem.
 */
export const lifeAreaOrderUndo: UndoHandler = {
  type: LIFE_AREA_ORDER_TYPE,
  snapshot(db, userId) {
    return { ids: liveAreasInOrder(db, userId).map((row) => row.id) };
  },
  restore(db, userId, _entityId, snapshot, now) {
    applyOrder(db, userId, readIds(snapshot), now);
  },
};

export interface LifeAreasService {
  list(ctx: Ctx): LifeAreaList;
  create(ctx: Ctx, input: LifeAreaCreateInput): LifeArea;
  update(ctx: Ctx, id: string, input: LifeAreaUpdateInput): LifeArea;
  delete(ctx: Ctx, id: string): void;
  /**
   * Aplica a ordem inteira em uma transação, com uma só entrada de atividade. A lista
   * precisa ter exatamente as áreas vivas do usuário, sem repetição.
   */
  reorder(ctx: Ctx, input: LifeAreaOrderInput): LifeAreaList;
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
      return { items: liveAreasInOrder(db, ctx.userId).map(toLifeArea) };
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
