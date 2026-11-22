import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  CupolaCreateInput,
  CupolaList,
  CupolaMember,
  CupolaMemberList,
  CupolaRole,
  CupolaSummary,
} from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  DEFAULT_PROJECT_STATUSES,
  newId,
  projectMemberAreas,
  projectMilestones,
  projectStatuses,
  projects,
  seedPersonalCupola,
  softDelete,
  tasks,
  touch,
  travelReservations,
  travelTrips,
  users,
} from '@cupula/db';
import type { CupulaDatabase, Cupola as CupolaRow, JsonObject } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { CUPOLA_DELETE_TYPE, CUPOLA_MEMBER_REMOVE_TYPE, cupolaDeleteUndo } from '../entities.ts';
import { assertRole } from '../projects/roles.ts';
import { assertBelowLimit } from '../registry.ts';
import { toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { createRemindersService } from './reminders.ts';

const MISSING_MESSAGE = 'Cúpula não encontrada.';
const CONFLICT_MESSAGE = 'A cúpula mudou em outra aba. Recarregue antes de salvar.';
const TOO_MANY_MESSAGE = `Você já tem ${String(LIMITS.cupolas)} cúpulas.`;
const MEMBER_LIMIT_MESSAGE = `Uma cúpula tem no máximo ${String(LIMITS.cupolaMembers)} membros.`;
const PERSONAL_MEMBER_MESSAGE = 'A cúpula pessoal não aceita membros.';
const PERSONAL_DELETE_MESSAGE = 'A cúpula pessoal não pode ser excluída.';
const PERSONAL_ROLE_MESSAGE = 'O papel do dono na cúpula pessoal não muda.';
const OWNER_REMOVE_MESSAGE = 'O dono da cúpula não pode ser removido.';
const OWNER_DEMOTE_MESSAGE = 'O dono da cúpula não pode ser rebaixado.';
const SINGLE_OWNER_MESSAGE = 'A cúpula tem um dono só.';
const ALREADY_MEMBER_MESSAGE = 'Esta pessoa já participa da cúpula.';
const HAS_PROJECTS_MESSAGE =
  'Esta cúpula tem projetos e não pode ser excluída. Apague ou mova os projetos antes.';
const NAME_MESSAGE = 'Nome da cúpula inválido.';
const INVALID_SNAPSHOT_MESSAGE = 'Retrato da remoção de membro inválido.';

interface MemberRemoveSnapshot {
  readonly membership: JsonObject;
  readonly tasks: readonly {
    readonly id: string;
    readonly projectId: string;
    readonly milestoneId: string | null;
  }[];
  readonly areas: readonly JsonObject[];
}

function cupolaProjectIds(db: CupulaDatabase, cupolaId: string): string[] {
  return db
    .select({ id: projects.id })
    .from(projects)
    .where(eq(projects.cupolaId, cupolaId))
    .all()
    .map((row) => row.id);
}

function memberRemoveSnapshot(db: CupulaDatabase, membershipId: string): JsonObject | null {
  const member = db.select().from(cupolaMembers).where(eq(cupolaMembers.id, membershipId)).get();
  if (member === undefined) {
    return null;
  }
  const projectIds = cupolaProjectIds(db, member.cupolaId);
  const taskLinks =
    projectIds.length === 0
      ? []
      : db
          .select({
            id: tasks.id,
            projectId: tasks.projectId,
            milestoneId: tasks.milestoneId,
          })
          .from(tasks)
          .where(
            and(
              eq(tasks.userId, member.userId),
              inArray(tasks.projectId, projectIds),
              isNull(tasks.deletedAt),
            ),
          )
          .orderBy(asc(tasks.id))
          .all();
  const areas =
    projectIds.length === 0
      ? []
      : db
          .select()
          .from(projectMemberAreas)
          .where(
            and(
              eq(projectMemberAreas.userId, member.userId),
              inArray(projectMemberAreas.projectId, projectIds),
            ),
          )
          .orderBy(asc(projectMemberAreas.id))
          .all();
  return {
    membership: toJsonObject(member),
    tasks: taskLinks.map((row) => ({
      id: row.id,
      projectId: row.projectId ?? '',
      milestoneId: row.milestoneId,
    })),
    areas: areas.map(toJsonObject),
  };
}

function readMemberRemoveSnapshot(snapshot: JsonObject): MemberRemoveSnapshot {
  const membership = snapshot.membership;
  if (membership === null || typeof membership !== 'object' || Array.isArray(membership)) {
    throw new ValidationError(INVALID_SNAPSHOT_MESSAGE);
  }
  const row = membership;
  if (
    typeof row.id !== 'string' ||
    typeof row.userId !== 'string' ||
    typeof row.cupolaId !== 'string' ||
    typeof row.role !== 'string' ||
    typeof row.revision !== 'number'
  ) {
    throw new ValidationError(INVALID_SNAPSHOT_MESSAGE);
  }
  const taskValues = snapshot.tasks;
  if (!Array.isArray(taskValues)) {
    throw new ValidationError(INVALID_SNAPSHOT_MESSAGE);
  }
  const taskLinks = taskValues.map((value) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new ValidationError(INVALID_SNAPSHOT_MESSAGE);
    }
    const task = value;
    const { id, projectId, milestoneId } = task;
    if (
      typeof id !== 'string' ||
      typeof projectId !== 'string' ||
      (milestoneId !== null && milestoneId !== undefined && typeof milestoneId !== 'string')
    ) {
      throw new ValidationError(INVALID_SNAPSHOT_MESSAGE);
    }
    return { id, projectId, milestoneId: milestoneId ?? null };
  });
  const areaValues = snapshot.areas;
  if (!Array.isArray(areaValues)) {
    throw new ValidationError(INVALID_SNAPSHOT_MESSAGE);
  }
  const areas = areaValues.map((value) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      throw new ValidationError(INVALID_SNAPSHOT_MESSAGE);
    }
    const area = value;
    if (typeof area.id !== 'string') {
      throw new ValidationError(INVALID_SNAPSHOT_MESSAGE);
    }
    return area;
  });
  return { membership: row, tasks: taskLinks, areas };
}

function restoreMemberRemove(
  db: CupulaDatabase,
  snapshot: MemberRemoveSnapshot,
  now: number,
): void {
  const { membership } = snapshot;
  const memberId = membership.id as string;
  const memberUserId = membership.userId as string;
  db.update(cupolaMembers)
    .set({
      deletedAt: null,
      role: membership.role as CupolaRole,
      revision: membership.revision as number,
      ...touch(now),
    })
    .where(eq(cupolaMembers.id, memberId))
    .run();
  for (const task of snapshot.tasks) {
    db.update(tasks)
      .set({
        projectId: task.projectId,
        milestoneId: task.milestoneId,
        revision: sql`${tasks.revision} + 1`,
        ...touch(now),
      })
      .where(and(eq(tasks.id, task.id), eq(tasks.userId, memberUserId), isNull(tasks.deletedAt)))
      .run();
  }
  for (const area of snapshot.areas) {
    db.update(projectMemberAreas)
      .set({
        deletedAt: null,
        lifeAreaId: (area.lifeAreaId as string | null | undefined) ?? null,
        revision: (area.revision as number | undefined) ?? 1,
        ...touch(now),
      })
      .where(eq(projectMemberAreas.id, area.id as string))
      .run();
  }
}

const cupolaMemberRemoveUndo: UndoHandler = {
  type: CUPOLA_MEMBER_REMOVE_TYPE,
  snapshot(db, _userId, entityId) {
    return memberRemoveSnapshot(db, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    restoreMemberRemove(db, readMemberRemoveSnapshot(snapshot), now);
  },
};

function findMembership(
  db: CupulaDatabase,
  cupolaId: string,
  userId: string,
): { id: string; role: CupolaRole; revision: number } | undefined {
  const row = db
    .select({
      id: cupolaMembers.id,
      role: cupolaMembers.role,
      revision: cupolaMembers.revision,
    })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  return row === undefined ? undefined : { id: row.id, role: row.role, revision: row.revision };
}

function countMembers(db: CupulaDatabase, cupolaId: string): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(cupolaMembers)
    .where(and(eq(cupolaMembers.cupolaId, cupolaId), isNull(cupolaMembers.deletedAt)))
    .get();
  return row?.n ?? 0;
}

function countProjects(db: CupulaDatabase, cupolaId: string): number {
  const row = db
    .select({ n: sql<number>`count(*)` })
    .from(projects)
    .where(and(eq(projects.cupolaId, cupolaId), isNull(projects.deletedAt)))
    .get();
  return row?.n ?? 0;
}

function toSummary(db: CupulaDatabase, row: CupolaRow, role: CupolaRole): CupolaSummary {
  return {
    id: row.id,
    name: row.name,
    isPersonal: row.isPersonal,
    role,
    memberCount: countMembers(db, row.id),
    projectCount: countProjects(db, row.id),
    revision: row.revision,
  };
}

export interface CupolasService {
  ensurePersonal(ctx: Ctx): CupolaSummary;
  list(ctx: Ctx): CupolaList;
  get(ctx: Ctx, id: string): CupolaSummary;
  create(ctx: Ctx, input: CupolaCreateInput): CupolaSummary;
  rename(ctx: Ctx, id: string, baseRevision: number, name: string): CupolaSummary;
  remove(ctx: Ctx, id: string): void;
  members(ctx: Ctx, id: string): CupolaMemberList;
  setRole(
    ctx: Ctx,
    id: string,
    userId: string,
    role: CupolaRole,
    baseRevision: number,
  ): CupolaMember;
  removeMember(ctx: Ctx, id: string, userId: string): void;
  addMember(ctx: Ctx, cupolaId: string, userId: string, role: CupolaRole): CupolaMember;
}

export function createCupolasService(core: Core): CupolasService {
  const { db } = core;
  const reminders = createRemindersService(core);

  if (core.registry.findUndoHandler(CUPOLA_MEMBER_REMOVE_TYPE) === undefined) {
    core.registry.registerUndoHandler(cupolaMemberRemoveUndo);
  }

  function requireCupola(ctx: Ctx, id: string): { row: CupolaRow; role: CupolaRole } {
    const row = db
      .select()
      .from(cupolas)
      .where(and(eq(cupolas.id, id), isNull(cupolas.deletedAt)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    const membership = findMembership(db, id, ctx.userId);
    const role =
      membership?.role ?? (row.isPersonal && row.userId === ctx.userId ? 'owner' : undefined);
    if (role === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return { row, role };
  }

  function assertName(name: string): string {
    const trimmed = name.trim();
    if (trimmed.length === 0 || trimmed.length > LIMITS.cupolaName || /\p{Cc}/u.test(trimmed)) {
      throw new ValidationError(NAME_MESSAGE);
    }
    return trimmed;
  }

  function insertCupola(options: {
    id: string;
    userId: string;
    name: string;
    isPersonal: boolean;
    now: number;
  }): void {
    const { id, userId, name, isPersonal, now } = options;
    const stamps = { userId, createdAt: now, updatedAt: now };
    db.insert(cupolas)
      .values({ ...stamps, id, name, isPersonal, revision: 1 })
      .run();
    db.insert(cupolaMembers)
      .values({ ...stamps, id: newId(), cupolaId: id, role: 'owner', revision: 1 })
      .run();
    for (const [position, status] of DEFAULT_PROJECT_STATUSES.entries()) {
      db.insert(projectStatuses)
        .values({
          ...stamps,
          id: newId(),
          cupolaId: id,
          name: status.name,
          kind: status.kind,
          palette: status.palette,
          position,
          revision: 1,
        })
        .run();
    }
  }

  function detailOf(ctx: Ctx, id: string): CupolaSummary {
    const { row, role } = requireCupola(ctx, id);
    return toSummary(db, row, role);
  }

  function requireUser(userId: string): string {
    const row = db
      .select({ displayName: users.displayName })
      .from(users)
      .where(eq(users.id, userId))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Pessoa não encontrada.');
    }
    return row.displayName;
  }

  function memberOf(membershipId: string): CupolaMember {
    const row = db
      .select({ member: cupolaMembers, displayName: users.displayName })
      .from(cupolaMembers)
      .innerJoin(users, eq(users.id, cupolaMembers.userId))
      .where(eq(cupolaMembers.id, membershipId))
      .get();
    if (row === undefined) {
      throw new NotFoundError('Membro não encontrado.');
    }
    return {
      userId: row.member.userId,
      displayName: row.displayName,
      role: row.member.role,
      revision: row.member.revision,
    };
  }

  function memberSnapshot(membershipId: string): JsonObject | null {
    const row = db.select().from(cupolaMembers).where(eq(cupolaMembers.id, membershipId)).get();
    return row === undefined ? null : toJsonObject(row);
  }

  function raiseMemberActivity(
    ctx: Ctx,
    membershipId: string,
    summary: string,
    run: () => void,
  ): void {
    core.mutate(
      ctx,
      {
        action: 'create',
        entityType: 'cupola_member',
        entityId: membershipId,
        summary,
        snapshot: () => memberSnapshot(membershipId),
        undoable: false,
      },
      () => {
        run();
      },
    );
  }

  return {
    ensurePersonal(ctx) {
      const id = seedPersonalCupola(core.handle, { userId: ctx.userId, now: ctx.now() });
      return detailOf(ctx, id);
    },

    list(ctx) {
      const rows = db
        .select({ cupola: cupolas, role: cupolaMembers.role })
        .from(cupolas)
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, cupolas.id),
            eq(cupolaMembers.userId, ctx.userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(isNull(cupolas.deletedAt))
        .orderBy(desc(cupolas.isPersonal), asc(cupolas.createdAt), asc(cupolas.id))
        .limit(LIMITS.cupolas)
        .all();
      return { items: rows.map((row) => toSummary(db, row.cupola, row.role)) };
    },

    get(ctx, id) {
      return detailOf(ctx, id);
    },

    create(ctx, input) {
      const id = newId();
      const name = assertName(input.name);
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'cupola', entityId: id, summary: 'Cúpula criada' },
        () => {
          assertBelowLimit(db, cupolas, ctx.userId, LIMITS.cupolas, TOO_MANY_MESSAGE);
          insertCupola({
            id,
            userId: ctx.userId,
            name,
            isPersonal: false,
            now: ctx.now(),
          });
          return detailOf(ctx, id);
        },
      );
    },

    rename(ctx, id, baseRevision, name) {
      const { row, role } = requireCupola(ctx, id);
      assertRole(role, 'owner');
      if (row.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, {
          currentRevision: row.revision,
          updatedAt: row.updatedAt,
        });
      }
      const next = assertName(name);
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'cupola', entityId: id, summary: 'Cúpula renomeada' },
        () => {
          db.update(cupolas)
            .set({ name: next, revision: row.revision + 1, ...touch(ctx.now()) })
            .where(eq(cupolas.id, id))
            .run();
          return detailOf(ctx, id);
        },
      );
    },

    remove(ctx, id) {
      const { row, role } = requireCupola(ctx, id);
      assertRole(role, 'owner');
      if (row.isPersonal) {
        throw new ConflictError(PERSONAL_DELETE_MESSAGE);
      }
      if (countProjects(db, id) > 0) {
        throw new ConflictError(HAS_PROJECTS_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: CUPOLA_DELETE_TYPE,
          entityId: id,
          summary: 'Cúpula excluída',
          snapshot: () => cupolaDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          db.update(cupolaMembers)
            .set(softDelete(now))
            .where(and(eq(cupolaMembers.cupolaId, id), isNull(cupolaMembers.deletedAt)))
            .run();
          db.update(projectStatuses)
            .set(softDelete(now))
            .where(and(eq(projectStatuses.cupolaId, id), isNull(projectStatuses.deletedAt)))
            .run();
          db.update(cupolas).set(softDelete(now)).where(eq(cupolas.id, id)).run();
        },
      );
    },

    members(ctx, id) {
      requireCupola(ctx, id);
      const rows = db
        .select({ member: cupolaMembers, displayName: users.displayName })
        .from(cupolaMembers)
        .innerJoin(users, eq(users.id, cupolaMembers.userId))
        .where(and(eq(cupolaMembers.cupolaId, id), isNull(cupolaMembers.deletedAt)))
        .orderBy(asc(cupolaMembers.createdAt), asc(cupolaMembers.id))
        .all();
      return {
        items: rows.map((row) => ({
          userId: row.member.userId,
          displayName: row.displayName,
          role: row.member.role,
          revision: row.member.revision,
        })),
      };
    },

    setRole(ctx, id, userId, role, baseRevision) {
      const { row, role: mine } = requireCupola(ctx, id);
      assertRole(mine, 'owner');
      if (row.isPersonal) {
        throw new ConflictError(PERSONAL_ROLE_MESSAGE);
      }
      const membership = findMembership(db, id, userId);
      if (membership === undefined) {
        throw new NotFoundError('Membro não encontrado.');
      }
      if (userId === row.userId || membership.role === 'owner') {
        throw new ConflictError(OWNER_DEMOTE_MESSAGE);
      }
      if (role === 'owner') {
        throw new ConflictError(SINGLE_OWNER_MESSAGE);
      }
      if (membership.revision !== baseRevision) {
        throw new ConflictError(CONFLICT_MESSAGE, { currentRevision: membership.revision });
      }
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: 'cupola_member',
          entityId: membership.id,
          summary: 'Papel alterado',
          snapshot: () => memberSnapshot(membership.id),
          undoable: false,
        },
        () => {
          db.update(cupolaMembers)
            .set({ role, revision: membership.revision + 1, ...touch(ctx.now()) })
            .where(eq(cupolaMembers.id, membership.id))
            .run();
          return memberOf(membership.id);
        },
      );
    },

    removeMember(ctx, id, userId) {
      const { row, role } = requireCupola(ctx, id);
      assertRole(role, 'owner');
      if (row.isPersonal) {
        throw new ConflictError(PERSONAL_MEMBER_MESSAGE);
      }
      const membership = findMembership(db, id, userId);
      if (membership === undefined) {
        throw new NotFoundError('Membro não encontrado.');
      }
      if (userId === row.userId || membership.role === 'owner') {
        throw new ConflictError(OWNER_REMOVE_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: CUPOLA_MEMBER_REMOVE_TYPE,
          entityId: membership.id,
          summary: 'Membro removido',
          snapshot: () => cupolaMemberRemoveUndo.snapshot(db, ctx.userId, membership.id),
        },
        () => {
          const now = ctx.now();
          const projectIds = cupolaProjectIds(db, id);
          for (const projectId of projectIds) {
            reminders.clearPendingForUserItem(userId, 'project', projectId);
          }
          if (projectIds.length > 0) {
            const milestones = db
              .select({ id: projectMilestones.id })
              .from(projectMilestones)
              .where(inArray(projectMilestones.projectId, projectIds))
              .all();
            for (const milestone of milestones) {
              reminders.clearPendingForUserItem(userId, 'project_milestone', milestone.id);
            }
          }
          const travelReservationIds = db
            .select({ id: travelReservations.id })
            .from(travelReservations)
            .innerJoin(travelTrips, eq(travelTrips.id, travelReservations.tripId))
            .where(and(eq(travelTrips.cupolaId, id), isNull(travelReservations.deletedAt)))
            .all();
          for (const reservation of travelReservationIds) {
            reminders.clearPendingForUserItem(userId, 'travel_reservation', reservation.id);
          }
          if (projectIds.length > 0) {
            db.update(tasks)
              .set({
                projectId: null,
                milestoneId: null,
                revision: sql`${tasks.revision} + 1`,
                ...touch(now),
              })
              .where(
                and(
                  eq(tasks.userId, userId),
                  inArray(tasks.projectId, projectIds),
                  isNull(tasks.deletedAt),
                ),
              )
              .run();
            db.update(projectMemberAreas)
              .set(softDelete(now))
              .where(
                and(
                  eq(projectMemberAreas.userId, userId),
                  inArray(projectMemberAreas.projectId, projectIds),
                ),
              )
              .run();
          }
          db.update(cupolaMembers)
            .set(softDelete(now))
            .where(eq(cupolaMembers.id, membership.id))
            .run();
        },
      );
    },

    addMember(ctx, cupolaId, userId, role) {
      const { row, role: mine } = requireCupola(ctx, cupolaId);
      assertRole(mine, 'owner');
      if (row.isPersonal) {
        throw new ConflictError(PERSONAL_MEMBER_MESSAGE);
      }
      if (role === 'owner') {
        throw new ConflictError(SINGLE_OWNER_MESSAGE);
      }
      requireUser(userId);
      if (findMembership(db, cupolaId, userId) !== undefined) {
        throw new ConflictError(ALREADY_MEMBER_MESSAGE);
      }
      if (countMembers(db, cupolaId) >= LIMITS.cupolaMembers) {
        throw new ConflictError(MEMBER_LIMIT_MESSAGE);
      }
      const id = newId();
      raiseMemberActivity(ctx, id, 'Membro adicionado', () => {
        const now = ctx.now();
        db.insert(cupolaMembers)
          .values({
            id,
            userId,
            cupolaId,
            createdAt: now,
            updatedAt: now,
            role,
            revision: 1,
          })
          .run();
      });
      return memberOf(id);
    },
  };
}
