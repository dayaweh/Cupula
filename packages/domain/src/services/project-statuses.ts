import { and, asc, eq, isNull, max } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  CupolaRole,
  ProjectPalette,
  ProjectStatus,
  ProjectStatusCreateInput,
  ProjectStatusList,
} from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  newId,
  projectMilestones,
  projectStatuses,
  projects,
  seedPersonalCupola,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  Cupola as CupolaRow,
  ProjectStatus as ProjectStatusRow,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, isUniqueViolation, NotFoundError, ValidationError } from '../errors.ts';
import { PROJECT_STATUS_DELETE_TYPE, projectStatusDeleteUndo } from '../entities.ts';
import { closedAtFor } from '../projects/status.ts';
import { assertRole } from '../projects/roles.ts';
import { toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { createRemindersService } from './reminders.ts';

/**
 * `ProjectStatusesService` (contrato da fase 6, seções 2.3, 4.3 e 6.2).
 *
 * Os status são da **cúpula** e o tipo é fixo: renomear e recolorir nunca mudam `kind`, e
 * toda leitura que pergunta "está concluído?", "está ativo?" ou "sai do quadro?" pergunta ao
 * tipo. Criar, editar e reordenar exigem `editor`; apagar exige `owner` porque move projetos
 * de todo mundo. Não-membro recebe **404** (não confirma existência) e membro sem papel para
 * a escrita recebe **403**.
 *
 * Apagar um status com projeto exige `moveTo` da mesma cúpula; os projetos mudam de status e
 * o `closed_at` é recalculado na mesma transação. O retrato do desfazer
 * (`project_status_delete`, registrado em `entities.ts`) devolve o status e o estado de cada
 * projeto; a reordenação tem manipulador próprio neste arquivo, no padrão de
 * `life_area_order` (REV-0-06).
 */

const MISSING_STATUS_MESSAGE = 'Status não encontrado.';
const MISSING_CUPOLA_MESSAGE = 'Cúpula não encontrada.';
const CONFLICT_MESSAGE = 'O status mudou em outra aba. Recarregue antes de salvar.';
const DUPLICATE_MESSAGE = 'Já existe um status com este nome nesta cúpula.';
const LAST_STATUS_MESSAGE = 'A cúpula precisa de ao menos um status.';
const NEEDS_MOVE_MESSAGE = 'Este status tem projetos. Escolha para onde movê-los antes de apagar.';
const SAME_STATUS_MESSAGE = 'O status de destino precisa ser diferente do status apagado.';
const TOO_MANY_MESSAGE = `Uma cúpula tem no máximo ${String(LIMITS.projectStatuses)} status.`;
const NAME_MESSAGE = 'Nome do status inválido.';

/** Tipo de atividade da reordenação: a ordem inteira da cúpula, não um status (2.3 e 3.4). */
export const PROJECT_STATUS_ORDER_TYPE = 'project_status_order';

/* ------------------------------------------------------------------------------------------------
 * Leitura (2.3 e 6.2)
 * ---------------------------------------------------------------------------------------------- */

function liveStatuses(db: CupulaDatabase, cupolaId: string): ProjectStatusRow[] {
  return db
    .select()
    .from(projectStatuses)
    .where(and(eq(projectStatuses.cupolaId, cupolaId), isNull(projectStatuses.deletedAt)))
    .orderBy(asc(projectStatuses.position), asc(projectStatuses.id))
    .all();
}

function toProjectStatus(row: ProjectStatusRow): ProjectStatus {
  return {
    id: row.id,
    cupolaId: row.cupolaId,
    name: row.name,
    kind: row.kind,
    palette: row.palette,
    position: row.position,
    revision: row.revision,
  };
}

/** Papel do membro, com a cúpula pessoal do dono sempre em `owner` (6.2). */
function roleIn(db: CupulaDatabase, ctx: Ctx, cupola: CupolaRow): CupolaRole | undefined {
  const membership = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupola.id),
        eq(cupolaMembers.userId, ctx.userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  if (membership !== undefined) {
    return membership.role;
  }
  return cupola.isPersonal && cupola.userId === ctx.userId ? 'owner' : undefined;
}

/** Ordem inteira gravada numa escrita só; posições que não mudaram ficam como estão. */
function applyOrder(
  db: CupulaDatabase,
  cupolaId: string,
  ids: readonly string[],
  now: number,
): void {
  const positions = new Map(liveStatuses(db, cupolaId).map((row) => [row.id, row.position]));
  ids.forEach((id, position) => {
    if (positions.get(id) !== position) {
      db.update(projectStatuses)
        .set({ position, ...touch(now) })
        .where(and(eq(projectStatuses.cupolaId, cupolaId), eq(projectStatuses.id, id)))
        .run();
    }
  });
}

function readIds(snapshot: { readonly ids?: unknown }): string[] {
  const { ids } = snapshot;
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) {
    throw new ValidationError('Retrato da ordem dos status inválido.');
  }
  return ids;
}

/**
 * Desfazer da reordenação: o retrato é a lista de ids na ordem da tela. Como no desfazer de
 * `life_area_order`, status criado ou apagado depois faz o desfazer recusar em vez de
 * embaralhar a ordem; o `entity_id` é a cúpula, dona da lista.
 */
export const projectStatusOrderUndo: UndoHandler = {
  type: PROJECT_STATUS_ORDER_TYPE,
  snapshot(db, _userId, cupolaId) {
    return { cupolaId, ids: liveStatuses(db, cupolaId).map((row) => row.id) };
  },
  restore(db, _userId, cupolaId, snapshot, now) {
    applyOrder(db, cupolaId, readIds(snapshot), now);
  },
};

/* ------------------------------------------------------------------------------------------------
 * Serviço
 * ---------------------------------------------------------------------------------------------- */

export interface ProjectStatusesService {
  /** `GET /projects/statuses?cupolaId=`: na ordem das colunas; ausente = cúpula pessoal (5.3). */
  list(ctx: Ctx, cupolaId?: string): ProjectStatusList;
  /** Status vivo pelo id, com a cúpula dele; id que o requester não enxerga é 404 (5.2 e 6.2). */
  get(ctx: Ctx, id: string): ProjectStatus;
  create(ctx: Ctx, input: ProjectStatusCreateInput): ProjectStatus;
  /** `PATCH /projects/statuses/:id`: nome e paleta; o tipo **nunca** entra (2.3). */
  update(
    ctx: Ctx,
    id: string,
    baseRevision: number,
    input: { readonly name?: string; readonly palette?: ProjectPalette },
  ): ProjectStatus;
  /** `DELETE /projects/statuses/:id?moveTo=`: `moveTo` é obrigatório com projeto (2.3). */
  remove(ctx: Ctx, id: string, moveTo?: string | null): void;
  /** `PUT /projects/statuses/order`: a ordem inteira numa escrita só (REV-0-06). */
  reorder(ctx: Ctx, cupolaId: string | undefined, ids: readonly string[]): ProjectStatusList;
}

export function createProjectStatusesService(core: Core): ProjectStatusesService {
  const { db } = core;
  const reminders = createRemindersService(core);

  // O desfazer da ordem nasce com o serviço; os cinco retratos de `entities.ts` já existem e
  // nunca são registrados de novo.
  if (core.registry.findUndoHandler(PROJECT_STATUS_ORDER_TYPE) === undefined) {
    core.registry.registerUndoHandler(projectStatusOrderUndo);
  }

  /** Cúpula viva e papel do requester; 404 para não-membro, 403 abaixo do mínimo (6.2). */
  function requireCupola(
    ctx: Ctx,
    cupolaId: string | undefined,
    minimum: CupolaRole,
  ): { row: CupolaRow; role: CupolaRole } {
    // Ausente vale a cúpula pessoal; `seedPersonalCupola` é idempotente e cobre base
    // restaurada sem a linha (2.1).
    const id = cupolaId ?? seedPersonalCupola(core.handle, { userId: ctx.userId, now: ctx.now() });
    const row = db
      .select()
      .from(cupolas)
      .where(and(eq(cupolas.id, id), isNull(cupolas.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
    }
    const role = roleIn(db, ctx, row);
    if (role === undefined) {
      throw new NotFoundError(MISSING_CUPOLA_MESSAGE);
    }
    assertRole(role, minimum);
    return { row, role };
  }

  /**
   * Status vivo pelo id e a cúpula dele. O id de outra cúpula é 404, como qualquer id de
   * status que o requester não enxerga (6.2).
   */
  function requireStatus(
    ctx: Ctx,
    id: string,
    minimum: CupolaRole,
  ): { row: ProjectStatusRow; cupola: CupolaRow } {
    const row = db
      .select()
      .from(projectStatuses)
      .where(and(eq(projectStatuses.id, id), isNull(projectStatuses.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_STATUS_MESSAGE);
    }
    const { row: cupola } = requireCupola(ctx, row.cupolaId, minimum);
    return { row, cupola };
  }

  function assertName(name: string): string {
    const trimmed = name.trim();
    if (
      trimmed.length === 0 ||
      trimmed.length > LIMITS.projectStatusName ||
      /\p{Cc}/u.test(trimmed)
    ) {
      throw new ValidationError(NAME_MESSAGE);
    }
    return trimmed;
  }

  /** Nome único na cúpula sem diferenciar maiúsculas (2.3), com o índice único como rede. */
  function assertUniqueName(cupolaId: string, name: string, selfId?: string): void {
    const duplicate = liveStatuses(db, cupolaId).some(
      (row) =>
        row.id !== selfId && row.name.localeCompare(name, 'pt-BR', { sensitivity: 'accent' }) === 0,
    );
    if (duplicate) {
      throw new ConflictError(DUPLICATE_MESSAGE);
    }
  }

  function snapshotOf(id: string): ReturnType<typeof toJsonObject> | null {
    const row = db.select().from(projectStatuses).where(eq(projectStatuses.id, id)).get();
    return row === undefined ? null : toJsonObject(row);
  }

  function listOf(cupolaId: string): ProjectStatusList {
    return { items: liveStatuses(db, cupolaId).map(toProjectStatus) };
  }

  return {
    list(ctx, cupolaId) {
      const { row } = requireCupola(ctx, cupolaId, 'viewer');
      return listOf(row.id);
    },

    get(ctx, id) {
      const { row } = requireStatus(ctx, id, 'viewer');
      return toProjectStatus(row);
    },

    create(ctx, input) {
      const { row: cupola } = requireCupola(ctx, input.cupolaId, 'editor');
      const name = assertName(input.name);
      const id = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'project_status',
          entityId: id,
          summary: 'Status criado',
          snapshot: () => snapshotOf(id),
        },
        () => {
          assertUniqueName(cupola.id, name);
          if (liveStatuses(db, cupola.id).length >= LIMITS.projectStatuses) {
            throw new ConflictError(TOO_MANY_MESSAGE);
          }
          const last = db
            .select({ value: max(projectStatuses.position) })
            .from(projectStatuses)
            .where(and(eq(projectStatuses.cupolaId, cupola.id), isNull(projectStatuses.deletedAt)))
            .get();
          try {
            db.insert(projectStatuses)
              .values({
                id,
                userId: ctx.userId,
                cupolaId: cupola.id,
                name,
                kind: input.kind,
                palette: input.palette,
                position: (last?.value ?? -1) + 1,
                createdAt: ctx.now(),
                updatedAt: ctx.now(),
              })
              .run();
          } catch (error) {
            if (isUniqueViolation(error)) {
              throw new ConflictError(DUPLICATE_MESSAGE);
            }
            throw error;
          }
          return toProjectStatus(requireRow(id));
        },
      );
    },

    update(ctx, id, baseRevision, input) {
      const { row } = requireStatus(ctx, id, 'editor');
      if (row.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const name = input.name === undefined ? row.name : assertName(input.name);
      const palette = input.palette ?? row.palette;
      if (input.name === undefined && input.palette === undefined) {
        throw new ValidationError('Informe ao menos um campo.');
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'project_status',
          entityId: id,
          summary: 'Status alterado',
          snapshot: () => snapshotOf(id),
        },
        () => {
          assertUniqueName(row.cupolaId, name, id);
          try {
            db.update(projectStatuses)
              .set({ name, palette, revision: row.revision + 1, ...touch(ctx.now()) })
              .where(eq(projectStatuses.id, id))
              .run();
          } catch (error) {
            if (isUniqueViolation(error)) {
              throw new ConflictError(DUPLICATE_MESSAGE);
            }
            throw error;
          }
          return toProjectStatus(requireRow(id));
        },
      );
    },

    remove(ctx, id, moveTo) {
      const { row } = requireStatus(ctx, id, 'owner');
      const siblings = liveStatuses(db, row.cupolaId);
      if (siblings.length <= 1) {
        throw new ConflictError(LAST_STATUS_MESSAGE);
      }
      const moving = db
        .select()
        .from(projects)
        .where(and(eq(projects.statusId, id), isNull(projects.deletedAt)))
        .orderBy(asc(projects.id))
        .all();
      let target: ProjectStatusRow | null = null;
      if (moveTo !== undefined && moveTo !== null) {
        target = siblings.find((status) => status.id === moveTo && status.id !== id) ?? null;
        if (target === null) {
          const other = db
            .select({ cupolaId: projectStatuses.cupolaId })
            .from(projectStatuses)
            .where(and(eq(projectStatuses.id, moveTo), isNull(projectStatuses.deletedAt)))
            .get();
          if (other === undefined || other.cupolaId !== row.cupolaId) {
            throw new NotFoundError(MISSING_STATUS_MESSAGE);
          }
          throw new ValidationError(SAME_STATUS_MESSAGE);
        }
      }
      if (moving.length > 0 && target === null) {
        throw new ConflictError(NEEDS_MOVE_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: PROJECT_STATUS_DELETE_TYPE,
          entityId: id,
          summary: 'Status excluído',
          snapshot: () => projectStatusDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          if (target !== null) {
            for (const project of moving) {
              db.update(projects)
                .set({
                  statusId: target.id,
                  // Entrar em `done`/`cancelled` grava o fechamento; sair, limpa (2.3).
                  closedAt: closedAtFor(target.kind, now, project.closedAt),
                  revision: project.revision + 1,
                  ...touch(now),
                })
                .where(eq(projects.id, project.id))
                .run();
              reminders.clearPendingForItemEverywhere('project', project.id);
              const milestones = db
                .select({ id: projectMilestones.id })
                .from(projectMilestones)
                .where(
                  and(
                    eq(projectMilestones.projectId, project.id),
                    isNull(projectMilestones.deletedAt),
                  ),
                )
                .all();
              for (const milestone of milestones) {
                reminders.clearPendingForItemEverywhere('project_milestone', milestone.id);
              }
            }
          }
          db.update(projectStatuses).set(softDelete(now)).where(eq(projectStatuses.id, id)).run();
        },
      );
    },

    reorder(ctx, cupolaId, ids) {
      const { row: cupola } = requireCupola(ctx, cupolaId, 'editor');
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: PROJECT_STATUS_ORDER_TYPE,
          entityId: cupola.id,
          summary: 'Status reordenados',
          snapshot: () => projectStatusOrderUndo.snapshot(db, ctx.userId, cupola.id),
        },
        () => {
          const live = new Set(liveStatuses(db, cupola.id).map((status) => status.id));
          const given = new Set(ids);
          if (
            ids.length !== given.size ||
            given.size !== live.size ||
            ids.some((id) => !live.has(id))
          ) {
            throw new ValidationError(
              'A nova ordem precisa conter todos os status da cúpula, cada um uma vez só.',
            );
          }
          applyOrder(db, cupola.id, ids, ctx.now());
          return listOf(cupola.id);
        },
      );
    },
  };

  /** Linha viva pelo id, para devolver o estado recém-gravado. */
  function requireRow(id: string): ProjectStatusRow {
    const row = db
      .select()
      .from(projectStatuses)
      .where(and(eq(projectStatuses.id, id), isNull(projectStatuses.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_STATUS_MESSAGE);
    }
    return row;
  }
}
