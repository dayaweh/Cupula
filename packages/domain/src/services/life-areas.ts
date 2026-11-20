import { and, asc, desc, eq, isNotNull, isNull, max, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  LifeArea,
  LifeAreaCreateInput,
  LifeAreaList,
  LifeAreaOrderInput,
  LifeAreaUpdateInput,
} from '@cupula/contracts';
import {
  goals,
  habits,
  lifeAreas,
  newId,
  projectMemberAreas,
  projects,
  scoped,
  softDelete,
  touch,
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

/* ------------------------------------------------------------------------------------------------
 * Exclusão com desligamento de hábitos e metas (I7)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Tipo de atividade da exclusão de área (contrato da fase 4, seção 4.5 e teste I7): o retrato
 * leva a área **e** os hábitos e metas que apontavam para ela. Apagar uma área não apaga o
 * hábito nem a meta — eles ficam "sem área" (2.7). `life_wheel_scores` não entra no retrato:
 * o histórico da Roda fica como está e lê o nome da área excluída logicamente.
 */
export const LIFE_AREA_DELETE_TYPE = 'life_area_delete';

/** Par projeto/área que a exclusão desliga — só as linhas do **próprio** usuário (4.7). */
type ProjectAreaPair = {
  readonly projectId: string;
  readonly lifeAreaId: string;
};

interface LifeAreaDeleteSnapshot {
  readonly areaId: string;
  readonly habitIds: readonly string[];
  readonly goalIds: readonly string[];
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

/**
 * Retrato do antes e do depois da exclusão. As linhas apontadas são lidas pelo `life_area_id`,
 * **inclusive as excluídas logicamente**, para o retrato ser o mesmo antes e depois (o
 * desfazer compara o atual com o `after`) e para a volta saber quem religar.
 */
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
  // A área do projeto é por membro (2.2): o retrato leva só os pares do **dono da área**.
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
  return { areaId, habitIds, goalIds, projectAreas, deleted: row.deletedAt !== null };
}

function readLifeAreaDeleteSnapshot(snapshot: JsonObject): LifeAreaDeleteSnapshot {
  const { areaId, habitIds, goalIds, deleted } = snapshot;
  const projectAreas = readProjectAreaPairs(snapshot['projectAreas'] ?? []);
  if (
    typeof areaId !== 'string' ||
    typeof deleted !== 'boolean' ||
    !isStringArray(habitIds) ||
    !isStringArray(goalIds) ||
    projectAreas === null
  ) {
    throw new ValidationError('Retrato da área inválida.');
  }
  return { areaId, habitIds, goalIds, projectAreas, deleted };
}

/**
 * Aplica o estado do retrato: excluída, a área sai e hábitos/metas ficam sem área; viva, a
 * área volta e os itens listados são religados **só se ainda estiverem sem área**, para não
 * sobrescrever uma área escolhida depois da exclusão. `life_wheel_scores` nunca é tocado.
 *
 * A `revision` de cada hábito e meta sobe junto (REV-4-10): o vínculo mudou de fato, e uma
 * aba com o formulário aberto precisa ver `409` em vez de reenviar a área morta e receber
 * `404` — e o front invalida as listas pela revisão, como em `unlinkPageItems`.
 */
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
    // O projeto conta na área de cada membro (2.2): a exclusão limpa só as linhas do dono
    // da área. A linha some (lógica) e a área dos outros membros fica intacta (I7).
    db.update(projectMemberAreas)
      .set({ lifeAreaId: null, ...softDelete(now) })
      .where(
        and(
          eq(projectMemberAreas.userId, userId),
          eq(projectMemberAreas.lifeAreaId, snapshot.areaId),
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
  for (const pair of snapshot.projectAreas) {
    // Linha viva que ficou sem área volta a apontar para ela; uma escolha feita depois da
    // exclusão não é sobrescrita (mesma regra de hábito e meta).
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
    // Sem linha viva, a que a exclusão apagou é ressuscitada; se ela não existir mais, o
    // par nasce de novo.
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

/** Desfazer da exclusão: devolve a área, os hábitos e as metas (I7). */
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
  /**
   * Aplica a ordem inteira em uma transação, com uma só entrada de atividade. A lista
   * precisa ter exatamente as áreas vivas do usuário, sem repetição.
   */
  reorder(ctx: Ctx, input: LifeAreaOrderInput): LifeAreaList;
}

export function createLifeAreasService(core: Core): LifeAreasService {
  const { db } = core;

  // O desfazer da exclusão nasce com o serviço, como em `createTasksService`: quem liga o
  // serviço não registra de novo. O guarda evita o erro de tipo repetido na reconstrução.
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
      // Uma entrada só: área, hábitos e metas mudam na mesma transação, e o desfazer devolve
      // os três (I7). A Roda da Vida fica intocada — o histórico guarda o id da área.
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
            { areaId: id, habitIds: [], goalIds: [], projectAreas: [], deleted: true },
            now,
          );
        },
      );
    },
  };
}
