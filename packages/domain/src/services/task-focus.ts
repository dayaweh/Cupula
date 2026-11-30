import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type { Focus, FocusList } from '@cupula/contracts';
import { cupolaMembers, newId, projects, scoped, taskFocus, tasks, touch } from '@cupula/db';
import type { CupulaDatabase, Task } from '@cupula/db';
import { addDays, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { DomainError, NotFoundError, ValidationError } from '../errors.ts';
import { focusSnapshot } from '../entities.ts';
import { weekRange } from '../today/week.ts';
import { toTaskSummary } from './tasks.ts';

export class FocusLimitError extends DomainError {
  readonly code = 'focus_limit';
  constructor() {
    super(`Uma semana tem no máximo ${String(LIMITS.focusPerWeek)} tarefas em foco.`);
  }
}

export class FocusTaskClosedError extends DomainError {
  readonly code = 'focus_task_closed';
  constructor() {
    super('Só uma tarefa aberta entra no foco da semana.');
  }
}

export interface TaskFocusService {
  list(ctx: Ctx, weekStart: string): FocusList;
  mark(ctx: Ctx, taskId: string, weekStart: string): Focus;
  unmark(ctx: Ctx, taskId: string, weekStart: string): void;
  carryOver(ctx: Ctx, weekStart: string, taskIds: readonly string[]): FocusList;
}

const MISSING_TASK_MESSAGE = 'Tarefa não encontrada.';

function assertWeekStart(weekStart: string): void {
  parseDay(weekStart);
  try {
    weekRange(weekStart);
  } catch {
    throw new ValidationError('A semana começa numa segunda-feira.');
  }
}

function readableTasks(db: CupulaDatabase, userId: string): SQL {
  return or(
    eq(tasks.userId, userId),
    inArray(
      tasks.projectId,
      db
        .select({ id: projects.id })
        .from(projects)
        .innerJoin(
          cupolaMembers,
          and(
            eq(cupolaMembers.cupolaId, projects.cupolaId),
            eq(cupolaMembers.userId, userId),
            isNull(cupolaMembers.deletedAt),
          ),
        )
        .where(isNull(projects.deletedAt)),
    ),
  ) as SQL;
}

function readableTaskOrThrow(db: CupulaDatabase, userId: string, taskId: string): Task {
  const row = db
    .select()
    .from(tasks)
    .where(and(isNull(tasks.deletedAt), readableTasks(db, userId), eq(tasks.id, taskId)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(MISSING_TASK_MESSAGE);
  }
  return row;
}

export interface FocusWeekInput {
  readonly weekStart: string;
  readonly taskIds: readonly string[];
  readonly requireOpen?: boolean;
}

export function applyFocusWeek(core: Core, ctx: Ctx, input: FocusWeekInput): void {
  const { db } = core;
  const desired = [...new Set(input.taskIds)];
  if (desired.length > LIMITS.focusPerWeek) {
    throw new FocusLimitError();
  }
  const existing = db
    .select()
    .from(taskFocus)
    .where(and(scoped(taskFocus, ctx.userId), eq(taskFocus.weekStart, input.weekStart)))
    .orderBy(asc(taskFocus.createdAt), asc(taskFocus.id))
    .all();
  const keep = new Set(desired);
  const now = ctx.now();
  for (const row of existing) {
    if (!keep.has(row.taskId)) {
      db.update(taskFocus)
        .set({ deletedAt: now, updatedAt: now })
        .where(and(eq(taskFocus.userId, ctx.userId), eq(taskFocus.id, row.id)))
        .run();
    }
  }
  const present = new Set(existing.map((row) => row.taskId));
  for (const taskId of desired) {
    const task = readableTaskOrThrow(db, ctx.userId, taskId);
    if (input.requireOpen === true && task.status !== 'open') {
      throw new FocusTaskClosedError();
    }
    if (present.has(taskId)) {
      continue;
    }
    db.insert(taskFocus)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        taskId,
        weekStart: input.weekStart,
      })
      .run();
  }
}

export function createTaskFocusService(core: Core): TaskFocusService {
  const { db } = core;

  function liveFocus(userId: string, taskId: string, weekStart: string) {
    return db
      .select()
      .from(taskFocus)
      .where(
        and(
          scoped(taskFocus, userId),
          eq(taskFocus.taskId, taskId),
          eq(taskFocus.weekStart, weekStart),
        ),
      )
      .get();
  }

  function findReadableTask(ctx: Ctx, taskId: string): Task {
    return readableTaskOrThrow(db, ctx.userId, taskId);
  }

  function countOf(userId: string, weekStart: string): number {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(taskFocus)
      .where(and(scoped(taskFocus, userId), eq(taskFocus.weekStart, weekStart)))
      .get();
    return row?.n ?? 0;
  }

  function ensureRow(ctx: Ctx, taskId: string, weekStart: string, id = newId()): void {
    if (liveFocus(ctx.userId, taskId, weekStart) !== undefined) {
      return;
    }
    if (countOf(ctx.userId, weekStart) >= LIMITS.focusPerWeek) {
      throw new FocusLimitError();
    }
    const now = ctx.now();
    db.insert(taskFocus)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        taskId,
        weekStart,
      })
      .run();
  }

  function read(ctx: Ctx, weekStart: string): FocusList {
    const rows = db
      .select({ task: tasks, weekStart: taskFocus.weekStart })
      .from(taskFocus)
      .innerJoin(tasks, eq(tasks.id, taskFocus.taskId))
      .where(
        and(
          scoped(taskFocus, ctx.userId),
          eq(taskFocus.weekStart, weekStart),
          isNull(tasks.deletedAt),
          readableTasks(db, ctx.userId),
        ),
      )
      .orderBy(asc(taskFocus.createdAt), asc(taskFocus.id))
      .all();
    const items: Focus[] = rows.map((row) => ({
      ...toTaskSummary(row.task),
      weekStart: row.weekStart,
    }));
    return { items, count: items.length };
  }

  return {
    list(ctx, weekStart) {
      assertWeekStart(weekStart);
      return read(ctx, weekStart);
    },

    mark(ctx, taskId, weekStart) {
      assertWeekStart(weekStart);
      const task = findReadableTask(ctx, taskId);
      if (task.status !== 'open') {
        throw new FocusTaskClosedError();
      }
      if (liveFocus(ctx.userId, taskId, weekStart) !== undefined) {
        return { ...toTaskSummary(task), weekStart };
      }
      if (countOf(ctx.userId, weekStart) >= LIMITS.focusPerWeek) {
        throw new FocusLimitError();
      }
      const id = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'task_focus',
          entityId: id,
          summary: 'Foco da semana marcado',
        },
        () => {
          ensureRow(ctx, taskId, weekStart, id);
          return { ...toTaskSummary(task), weekStart };
        },
      );
    },

    unmark(ctx, taskId, weekStart) {
      assertWeekStart(weekStart);
      const existing = liveFocus(ctx.userId, taskId, weekStart);
      if (existing === undefined) {
        return;
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'task_unfocus',
          entityId: existing.id,
          summary: 'Foco da semana solto',
          snapshot: () => focusSnapshot(db, ctx.userId, existing.id),
        },
        () => {
          db.update(taskFocus)
            .set({ deletedAt: ctx.now(), ...touch(ctx.now()) })
            .where(and(eq(taskFocus.userId, ctx.userId), eq(taskFocus.id, existing.id)))
            .run();
        },
      );
    },

    carryOver(ctx, weekStart, taskIds) {
      assertWeekStart(weekStart);
      const nextWeek = addDays(weekStart, 7);
      const wanted = db
        .select()
        .from(taskFocus)
        .where(
          and(
            scoped(taskFocus, ctx.userId),
            eq(taskFocus.weekStart, weekStart),
            taskIds.length === 0 ? undefined : inArray(taskFocus.taskId, [...new Set(taskIds)]),
          ),
        )
        .orderBy(asc(taskFocus.createdAt), asc(taskFocus.id))
        .all();
      for (const row of wanted) {
        const task = findReadableTask(ctx, row.taskId);
        if (task.status !== 'open') {
          continue;
        }
        core.mutate(
          ctx,
          {
            action: 'create',
            entityType: 'task_focus',
            entityId: newId(),
            summary: 'Foco da semana mantido',
          },
          () => {
            ensureRow(ctx, row.taskId, nextWeek);
          },
        );
      }
      return read(ctx, nextWeek);
    },
  };
}
