import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { LIMITS } from '@cupula/contracts';
import type {
  CupolaRole,
  EventDetail,
  EventList,
  PersonRef,
  TaskCompleteInput,
  TaskCompleteResult,
  TaskCreateInput,
  TaskDetail,
  TaskFromChecklistInput,
  TaskLinkPageInput,
  TaskList,
  TaskListQuery,
  TaskMoveInput,
  TaskPriority,
  TaskSummary,
  TaskTimeBlockInput,
  TaskToday,
  TaskUpdateInput,
  TaskView,
} from '@cupula/contracts';
import {
  events,
  lifeAreas,
  newId,
  pageContents,
  pages,
  people,
  projects,
  scoped,
  softDelete,
  taggings,
  tagNameKey,
  TASK_UNDATED_DUE_KEY,
  tasks,
  taskCompletions,
  taskFocus,
  taskPeople,
  touch,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject, Task as TaskRow } from '@cupula/db';
import { addDays, dayStartMs, formatDay, parseDay } from '../calendar-time.ts';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import { defaultRecurrenceLimits, nextAfter, parseAndCanonicalize } from '../recurrence.ts';
import type { NextSeriesInput, Occurrence } from '../recurrence.ts';
import {
  createValues as createEventValues,
  findEventRow,
  toEventDetail,
  toEventSummary,
} from './events-occurrences.ts';
import { createRemindersService } from './reminders.ts';
import { userTimeZone } from './settings.ts';
import {
  assertBlockWindowFor,
  assertLocalCalendar,
  assertMilestoneOfProject,
  blockOccurrenceFor,
  cupolaRoleOf,
  localCalendarForBlock,
  resolveProjectAccess,
} from './task-blocks.ts';
import { createTagsService } from './tags.ts';

const MAX_TASKS_PER_USER = LIMITS.tasks;

const MAX_SUBTASKS = LIMITS.subtasksPerTask;

const MAX_PROJECT_TASKS = LIMITS.projectTasks;
const PROJECT_LIMIT_MESSAGE = `Um projeto tem no máximo ${String(LIMITS.projectTasks)} tarefas.`;

const MAX_TASK_PEOPLE = LIMITS.taskPeople;
const TASK_PEOPLE_LIMIT_MESSAGE = `Uma tarefa tem no máximo ${String(LIMITS.taskPeople)} pessoas.`;

const UNDATED_DUE_KEY = TASK_UNDATED_DUE_KEY;

const TODAY_BLOCK_LIMIT = 50;

const MISSING_MESSAGE = 'Tarefa não encontrada.';
const PAGE_MESSAGE = 'Nota não encontrada.';
const LIFE_AREA_MESSAGE = 'Área da vida não encontrada.';
const PERSON_MESSAGE = 'Pessoa não encontrada.';
const SUBTASK_DEPTH_MESSAGE = 'Uma subtarefa não pode ter subtarefas.';
const SUBTASK_PROJECT_MESSAGE = 'Uma subtarefa não entra em projeto.';
const MILESTONE_WITHOUT_PROJECT_MESSAGE = 'Marco só existe com projeto.';
const DESTINATION_OWNER_MESSAGE = 'O dono da tarefa não participa da cúpula de destino.';

export const TASK_MOVE_TYPE = 'task_move';

function taskRowAnyOwner(db: CupulaDatabase, id: string): TaskRow | undefined {
  return db.select().from(tasks).where(eq(tasks.id, id)).get();
}

export interface TaskGroup {
  readonly parentId: string | null;
  readonly projectId: string | null;
  readonly milestoneId: string | null;
}

export function taskGroupOf(row: {
  readonly parentId: string | null;
  readonly projectId: string | null;
  readonly milestoneId: string | null;
}): TaskGroup {
  return { parentId: row.parentId, projectId: row.projectId, milestoneId: row.milestoneId };
}

function sameGroup(left: TaskGroup, right: TaskGroup): boolean {
  return (
    left.parentId === right.parentId &&
    left.projectId === right.projectId &&
    left.milestoneId === right.milestoneId
  );
}

function groupCondition(group: TaskGroup, userId: string): readonly SQL[] {
  const conditions: SQL[] = [
    group.parentId === null ? isNull(tasks.parentId) : eq(tasks.parentId, group.parentId),
    group.projectId === null ? isNull(tasks.projectId) : eq(tasks.projectId, group.projectId),
    group.milestoneId === null
      ? isNull(tasks.milestoneId)
      : eq(tasks.milestoneId, group.milestoneId),
  ];
  if (group.projectId === null) {
    conditions.push(eq(tasks.userId, userId));
  }
  return conditions;
}

function siblingRows(
  db: CupulaDatabase,
  userId: string,
  group: TaskGroup,
  excludeId?: string,
): TaskRow[] {
  return db
    .select()
    .from(tasks)
    .where(
      and(
        ...groupCondition(group, userId),
        isNull(tasks.deletedAt),
        excludeId === undefined ? undefined : ne(tasks.id, excludeId),
      ),
    )
    .orderBy(asc(tasks.position), asc(tasks.id))
    .all();
}

function closeGap(
  db: CupulaDatabase,
  userId: string,
  group: TaskGroup,
  taskId: string,
  now: number,
): void {
  siblingRows(db, userId, group, taskId).forEach((sibling, index) => {
    if (sibling.position !== index) {
      db.update(tasks)
        .set({ position: index, ...touch(now) })
        .where(eq(tasks.id, sibling.id))
        .run();
    }
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function toTaskSummary(row: TaskRow): TaskSummary {
  return {
    id: row.id,
    title: row.title,
    dueAt: row.dueAt,
    dueDate: row.dueDate,
    priority: row.priority,
    status: row.status,
    completedAt: row.completedAt,
    rrule: row.rrule,
    estimateMinutes: row.estimateMinutes,
    parentId: row.parentId,
    position: row.position,
    pageId: row.pageId,
    lifeAreaId: row.lifeAreaId,
    projectId: row.projectId,
    milestoneId: row.milestoneId,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function priorityWeight(priority: TaskPriority): number {
  switch (priority) {
    case 'high':
      return 3;
    case 'medium':
      return 2;
    case 'low':
      return 1;
    case 'none':
      return 0;
  }
}

function dueKeyOf(dueAt: number | null, dueDate: string | null): number {
  if (dueAt !== null) {
    return dueAt;
  }
  if (dueDate !== null) {
    const day = parseDay(dueDate);
    return Date.UTC(day.year, day.month - 1, day.date);
  }
  return UNDATED_DUE_KEY;
}

interface TaskCursor {
  readonly due: number;
  readonly priority: number;
  readonly position: number;
  readonly id: string;
}

function encodeTaskCursor(cursor: TaskCursor): string {
  return Buffer.from(
    `${cursor.due}.${cursor.priority}.${cursor.position}.${cursor.id}`,
    'utf8',
  ).toString('base64url');
}

function decodeTaskCursor(raw: string): TaskCursor {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const match = /^(\d{1,17})\.(\d)\.(\d{1,16})\.([0-9a-f-]{36})$/.exec(text);
  const due = Number(match?.[1]);
  const priority = Number(match?.[2]);
  const position = Number(match?.[3]);
  const id = match?.[4];
  if (
    id === undefined ||
    !Number.isSafeInteger(due) ||
    !Number.isSafeInteger(priority) ||
    !Number.isSafeInteger(position)
  ) {
    throw new ValidationError('Cursor de paginação inválido.');
  }
  return { due, priority, position, id };
}

function afterTaskCursor(cursor: TaskCursor): SQL {
  return sql`(${tasks.dueKey} > ${cursor.due}
    or (${tasks.dueKey} = ${cursor.due} and ${tasks.priorityRank} < ${cursor.priority})
    or (${tasks.dueKey} = ${cursor.due} and ${tasks.priorityRank} = ${cursor.priority} and ${tasks.position} > ${cursor.position})
    or (${tasks.dueKey} = ${cursor.due} and ${tasks.priorityRank} = ${cursor.priority} and ${tasks.position} = ${cursor.position} and ${tasks.id} > ${cursor.id}))`;
}

function taskOrder(): SQL[] {
  return [asc(tasks.dueKey), desc(tasks.priorityRank), asc(tasks.position), asc(tasks.id)];
}

function viewConditionFor(
  view: TaskView,
  day: string,
  dayStart: number,
  nextStart: number,
): SQL | undefined {
  switch (view) {
    case 'today':
      return or(
        eq(tasks.dueDate, day),
        and(isNotNull(tasks.dueAt), gte(tasks.dueAt, dayStart), lt(tasks.dueAt, nextStart)),
      );
    case 'upcoming':
      return or(
        and(isNotNull(tasks.dueDate), gt(tasks.dueDate, day)),
        and(isNotNull(tasks.dueAt), gte(tasks.dueAt, nextStart)),
      );
    case 'overdue':
      return or(
        and(isNotNull(tasks.dueDate), lt(tasks.dueDate, day)),
        and(isNotNull(tasks.dueAt), lt(tasks.dueAt, dayStart)),
      );
    case 'no_date':
      return and(isNull(tasks.dueAt), isNull(tasks.dueDate));
    case 'all':
      return undefined;
  }
}

const MAX_SEARCH_TERMS = 16;

function taskSearchMatch(text: string): string | null {
  const terms = tagNameKey(text)
    .split(/\s+/u)
    .filter((term) => /[\p{L}\p{N}]/u.test(term))
    .slice(0, MAX_SEARCH_TERMS)
    .map((term) => `"${term.replaceAll('"', '""')}"*`);
  return terms.length === 0 ? null : `title : (${terms.join(' AND ')})`;
}

function assertDuePair(dueAt: number | null, dueDate: string | null): void {
  if (dueAt !== null && dueDate !== null) {
    throw new ValidationError('Informe o prazo com hora ou o dia, não os dois.');
  }
  if (dueAt !== null && (!Number.isSafeInteger(dueAt) || dueAt < 0)) {
    throw new ValidationError('Prazo inválido.');
  }
  if (dueDate !== null) {
    parseDay(dueDate);
  }
}

function dayInUse(now: number, timeZone: string, date: string | undefined): string {
  return date ?? formatDay(now, timeZone);
}

function assertReminderOffset(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  if (!Number.isInteger(value) || value < 0 || value > LIMITS.eventReminderMinutes) {
    throw new ValidationError('Lembrete da tarefa inválido.');
  }
  return value;
}

function documentHasBlock(value: unknown, blockId: string): boolean {
  if (Array.isArray(value)) {
    return value.some((item) => documentHasBlock(item, blockId));
  }
  if (!isRecord(value)) {
    return false;
  }
  const attrs = value['attrs'];
  if (isRecord(attrs) && attrs['blockId'] === blockId) {
    return true;
  }
  return Object.values(value).some((item) => documentHasBlock(item, blockId));
}

export interface TaskMoveSnapshot {
  readonly taskId: string;
  readonly group: TaskGroup;
  readonly siblings: readonly { readonly id: string; readonly position: number }[];
}

function readSiblings(
  snapshot: JsonObject,
): readonly { readonly id: string; readonly position: number }[] {
  const { siblings } = snapshot;
  if (!Array.isArray(siblings)) {
    throw new ValidationError('Retrato da tarefa inválido.');
  }
  return siblings.map((entry) => {
    if (!isRecord(entry)) {
      throw new ValidationError('Retrato da tarefa inválido.');
    }
    const id = entry['id'];
    const position = entry['position'];
    if (
      typeof id !== 'string' ||
      typeof position !== 'number' ||
      !Number.isSafeInteger(position) ||
      position < 0
    ) {
      throw new ValidationError('Retrato da tarefa inválido.');
    }
    return { id, position };
  });
}

function readGroup(snapshot: JsonObject): TaskGroup {
  const group = snapshot['group'];
  if (!isRecord(group)) {
    throw new ValidationError('Retrato da tarefa inválido.');
  }
  const stringOrNull = (value: unknown): string | null => {
    if (value === null || value === undefined) {
      return null;
    }
    if (typeof value !== 'string') {
      throw new ValidationError('Retrato da tarefa inválido.');
    }
    return value;
  };
  return {
    parentId: stringOrNull(group['parentId']),
    projectId: stringOrNull(group['projectId']),
    milestoneId: stringOrNull(group['milestoneId']),
  };
}

function taskMoveSnapshot(db: CupulaDatabase, _userId: string, taskId: string): JsonObject | null {
  const row = taskRowAnyOwner(db, taskId);
  if (row === undefined || row.deletedAt !== null) {
    return null;
  }
  const group = taskGroupOf(row);
  return {
    taskId: row.id,
    group: {
      parentId: group.parentId,
      projectId: group.projectId,
      milestoneId: group.milestoneId,
    },
    siblings: siblingRows(db, _userId, group).map((sibling) => ({
      id: sibling.id,
      position: sibling.position,
    })),
  };
}

export const taskMoveUndo: UndoHandler = {
  type: TASK_MOVE_TYPE,
  snapshot(db, userId, entityId) {
    return taskMoveSnapshot(db, userId, entityId);
  },
  restore(db, userId, _entityId, snapshot, now) {
    const taskId = snapshot['taskId'];
    if (typeof taskId !== 'string') {
      throw new ValidationError('Retrato da tarefa inválido.');
    }
    const current = taskRowAnyOwner(db, taskId);
    if (current !== undefined && current.deletedAt === null) {
      closeGap(db, userId, taskGroupOf(current), taskId, now);
    }
    const siblings = readSiblings(snapshot);
    const mine = siblings.find((sibling) => sibling.id === taskId);
    const group = readGroup(snapshot);
    db.update(tasks)
      .set({
        parentId: group.parentId,
        projectId: group.projectId,
        milestoneId: group.milestoneId,
        position: mine?.position ?? 0,
        ...touch(now),
      })
      .where(eq(tasks.id, taskId))
      .run();
    for (const sibling of siblings) {
      db.update(tasks)
        .set({ position: sibling.position, ...touch(now) })
        .where(eq(tasks.id, sibling.id))
        .run();
    }
  },
};

export const TASK_DELETE_TYPE = 'task_delete';

interface TaskDeleteSnapshot {
  readonly taskId: string;
  readonly childIds: readonly string[];
  readonly blockIds: readonly string[];
  readonly personLinkIds: readonly string[];
}

function taskDeleteSnapshot(
  db: CupulaDatabase,
  _userId: string,
  taskId: string,
): JsonObject | null {
  const row = taskRowAnyOwner(db, taskId);
  if (row === undefined) {
    return null;
  }
  const childIds = db
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.parentId, taskId))
    .orderBy(asc(tasks.id))
    .all()
    .map((child) => child.id);
  const blockIds = db
    .select({ id: events.id })
    .from(events)
    .where(inArray(events.taskId, [taskId, ...childIds]))
    .orderBy(asc(events.id))
    .all()
    .map((block) => block.id);
  const personLinkIds = db
    .select({ id: taskPeople.id })
    .from(taskPeople)
    .where(and(inArray(taskPeople.taskId, [taskId, ...childIds]), isNull(taskPeople.deletedAt)))
    .orderBy(asc(taskPeople.id))
    .all()
    .map((link) => link.id);
  return { taskId, childIds, blockIds, personLinkIds };
}

function readDeleteSnapshot(snapshot: JsonObject): TaskDeleteSnapshot {
  const { taskId, childIds } = snapshot;
  const blockValues = snapshot['blockIds'] ?? [];
  const personLinkValues = snapshot['personLinkIds'] ?? [];
  if (
    typeof taskId !== 'string' ||
    !Array.isArray(childIds) ||
    !childIds.every((id) => typeof id === 'string') ||
    !Array.isArray(blockValues) ||
    !blockValues.every((id) => typeof id === 'string') ||
    !Array.isArray(personLinkValues) ||
    !personLinkValues.every((id) => typeof id === 'string')
  ) {
    throw new ValidationError('Retrato da tarefa inválido.');
  }
  return {
    taskId,
    childIds: childIds.filter((id): id is string => typeof id === 'string'),
    blockIds: blockValues.filter((id): id is string => typeof id === 'string'),
    personLinkIds: personLinkValues.filter((id): id is string => typeof id === 'string'),
  };
}

export const taskDeleteUndo: UndoHandler = {
  type: TASK_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return taskDeleteSnapshot(db, userId, entityId);
  },
  restore(db, userId, _entityId, snapshot, now) {
    const { taskId, childIds, blockIds, personLinkIds } = readDeleteSnapshot(snapshot);
    for (const id of [taskId, ...childIds]) {
      db.update(tasks)
        .set({ deletedAt: null, ...touch(now) })
        .where(eq(tasks.id, id))
        .run();
    }
    for (const id of blockIds) {
      db.update(events)
        .set({ deletedAt: null, ...touch(now) })
        .where(eq(events.id, id))
        .run();
    }
    for (const id of personLinkIds) {
      db.update(taskPeople)
        .set({ deletedAt: null, ...touch(now) })
        .where(eq(taskPeople.id, id))
        .run();
    }
  },
  resync(db, userId, _entityId, snapshot, core) {
    const { taskId, childIds, blockIds } = readDeleteSnapshot(snapshot);
    for (const id of [taskId, ...childIds]) {
      const row = taskRowAnyOwner(db, id);
      core.syncSearch(
        row?.userId ?? userId,
        'task',
        id,
        row === undefined ? null : toJsonObject(row),
      );
    }
    for (const id of blockIds) {
      const row = db.select().from(events).where(eq(events.id, id)).get();
      core.syncSearch(
        row?.userId ?? userId,
        'event',
        id,
        row === undefined ? null : toJsonObject(row),
      );
    }
  },
};

export interface TaskTodayQuery {
  readonly date?: string;
}

export interface TasksService {
  list(ctx: Ctx, query: TaskListQuery): TaskList;
  today(ctx: Ctx, query?: TaskTodayQuery): TaskToday;
  get(ctx: Ctx, id: string): TaskDetail;
  create(ctx: Ctx, input: TaskCreateInput): TaskDetail;
  update(ctx: Ctx, id: string, input: TaskUpdateInput): TaskDetail;
  complete(ctx: Ctx, id: string, input: TaskCompleteInput): TaskCompleteResult;
  reopen(ctx: Ctx, id: string, input: TaskCompleteInput): TaskDetail;
  remove(ctx: Ctx, id: string): void;
  move(ctx: Ctx, id: string, input: TaskMoveInput): TaskSummary;
  createTimeBlock(ctx: Ctx, id: string, input: TaskTimeBlockInput): EventDetail;
  listTimeBlocks(
    ctx: Ctx,
    id: string,
    range: { readonly from: number; readonly to: number },
  ): EventList;
  linkPage(ctx: Ctx, id: string, input: TaskLinkPageInput): TaskDetail;
  createFromChecklist(ctx: Ctx, input: TaskFromChecklistInput): TaskDetail;
}

export function createTasksService(core: Core): TasksService {
  const { db } = core;
  const tags = createTagsService(core);
  const reminders = createRemindersService(core);

  if (core.registry.findUndoHandler(TASK_MOVE_TYPE) === undefined) {
    core.registry.registerUndoHandler(taskMoveUndo);
  }
  if (core.registry.findUndoHandler(TASK_DELETE_TYPE) === undefined) {
    core.registry.registerUndoHandler(taskDeleteUndo);
  }

  function dataCtxOf(ctx: Ctx, ownerId: string): Ctx {
    return ownerId === ctx.userId ? ctx : { ...ctx, userId: ownerId };
  }

  function loadLive(ctx: Ctx, id: string, minimum: CupolaRole): { row: TaskRow; dataCtx: Ctx } {
    const row = taskRowAnyOwner(db, id);
    if (row === undefined || row.deletedAt !== null) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    let projectId = row.projectId;
    if (projectId === null && row.parentId !== null) {
      const parent = taskRowAnyOwner(db, row.parentId);
      projectId = parent?.projectId ?? null;
    }
    if (projectId !== null) {
      resolveProjectAccess(db, ctx.userId, projectId, minimum);
    } else if (row.userId !== ctx.userId) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return { row, dataCtx: dataCtxOf(ctx, row.userId) };
  }

  function assertRevision(row: TaskRow, baseRevision: number): void {
    if (row.revision !== baseRevision) {
      throw new ConflictError('A tarefa mudou em outra aba.', {
        currentRevision: row.revision,
        updatedAt: row.updatedAt,
      });
    }
  }

  function assertPage(ctx: Ctx, pageId: string): void {
    const row = db
      .select({ id: pages.id })
      .from(pages)
      .where(and(scoped(pages, ctx.userId), eq(pages.id, pageId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(PAGE_MESSAGE);
    }
  }

  function assertLifeArea(ctx: Ctx, lifeAreaId: string): void {
    const row = db
      .select({ id: lifeAreas.id })
      .from(lifeAreas)
      .where(and(scoped(lifeAreas, ctx.userId), eq(lifeAreas.id, lifeAreaId)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(LIFE_AREA_MESSAGE);
    }
  }

  function assertPeople(userId: string, personIds: readonly string[]): string[] {
    const wanted = [...new Set(personIds)];
    if (wanted.length > MAX_TASK_PEOPLE) {
      throw new ValidationError(TASK_PEOPLE_LIMIT_MESSAGE);
    }
    if (wanted.length === 0) {
      return wanted;
    }
    const found = db
      .select({ id: people.id })
      .from(people)
      .where(and(scoped(people, userId), inArray(people.id, wanted)))
      .all();
    if (found.length !== wanted.length) {
      throw new NotFoundError(PERSON_MESSAGE);
    }
    return wanted;
  }

  function peopleOf(userId: string, taskId: string): PersonRef[] {
    return db
      .select({
        id: people.id,
        name: people.name,
        nickname: people.nickname,
        photoFileId: people.photoFileId,
      })
      .from(taskPeople)
      .innerJoin(
        people,
        and(
          eq(people.id, taskPeople.personId),
          eq(people.userId, userId),
          isNull(people.deletedAt),
        ),
      )
      .where(
        and(
          eq(taskPeople.userId, userId),
          eq(taskPeople.taskId, taskId),
          isNull(taskPeople.deletedAt),
        ),
      )
      .orderBy(asc(people.name), asc(people.id))
      .all();
  }

  function setTaskPeople(
    userId: string,
    taskId: string,
    personIds: readonly string[],
    now: number,
  ): void {
    const wanted = assertPeople(userId, personIds);
    const current = db
      .select({ id: taskPeople.id, personId: taskPeople.personId })
      .from(taskPeople)
      .where(
        and(
          eq(taskPeople.userId, userId),
          eq(taskPeople.taskId, taskId),
          isNull(taskPeople.deletedAt),
        ),
      )
      .all();
    const kept = new Set(wanted);
    const present = new Set(current.map((link) => link.personId));
    for (const link of current) {
      if (!kept.has(link.personId)) {
        db.update(taskPeople).set(softDelete(now)).where(eq(taskPeople.id, link.id)).run();
      }
    }
    for (const personId of wanted) {
      if (present.has(personId)) {
        continue;
      }
      db.insert(taskPeople)
        .values({
          userId,
          createdAt: now,
          updatedAt: now,
          taskId,
          personId,
          revision: 1,
        })
        .run();
    }
  }

  function childCount(ctx: Ctx, taskId: string): number {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(tasks)
      .where(and(scoped(tasks, ctx.userId), eq(tasks.parentId, taskId)))
      .get();
    return row?.n ?? 0;
  }

  function assertParent(ctx: Ctx, parentId: string): TaskRow {
    const { row: parent } = loadLive(ctx, parentId, 'viewer');
    if (parent.userId !== ctx.userId) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    if (parent.parentId !== null) {
      throw new ValidationError(SUBTASK_DEPTH_MESSAGE);
    }
    if (childCount(ctx, parent.id) >= MAX_SUBTASKS) {
      throw new ConflictError('Limite de subtarefas atingido.');
    }
    return parent;
  }

  function nextPosition(userId: string, group: TaskGroup): number {
    const row = db
      .select({ position: tasks.position })
      .from(tasks)
      .where(and(...groupCondition(group, userId), isNull(tasks.deletedAt)))
      .orderBy(desc(tasks.position))
      .limit(1)
      .get();
    return (row?.position ?? -1) + 1;
  }

  function assertPlacement(ctx: Ctx, placement: TaskGroup): void {
    if (placement.parentId !== null && placement.projectId !== null) {
      throw new ValidationError(SUBTASK_PROJECT_MESSAGE);
    }
    if (placement.parentId !== null && placement.milestoneId !== null) {
      throw new ValidationError(SUBTASK_PROJECT_MESSAGE);
    }
    if (placement.milestoneId !== null && placement.projectId === null) {
      throw new ValidationError(MILESTONE_WITHOUT_PROJECT_MESSAGE);
    }
    if (placement.projectId !== null) {
      resolveProjectAccess(db, ctx.userId, placement.projectId, 'editor');
      if (placement.milestoneId !== null) {
        assertMilestoneOfProject(db, placement.projectId, placement.milestoneId);
      }
    }
  }

  function assertProjectTaskLimit(projectId: string): void {
    const row = db
      .select({ n: sql<number>`count(*)` })
      .from(tasks)
      .where(and(eq(tasks.projectId, projectId), isNull(tasks.deletedAt), isNull(tasks.parentId)))
      .get();
    if ((row?.n ?? 0) >= MAX_PROJECT_TASKS) {
      throw new ConflictError(PROJECT_LIMIT_MESSAGE);
    }
  }

  function refreshManualProgress(now: number, projectIds: readonly string[]): void {
    for (const projectId of new Set(projectIds)) {
      if (projectId.length === 0) {
        continue;
      }
      const row = db
        .select({ n: sql<number>`count(*)` })
        .from(tasks)
        .where(
          and(
            eq(tasks.projectId, projectId),
            isNull(tasks.deletedAt),
            isNull(tasks.parentId),
            ne(tasks.status, 'cancelled'),
            isNull(tasks.rrule),
          ),
        )
        .get();
      if ((row?.n ?? 0) === 0) {
        continue;
      }
      db.update(projects)
        .set({ manualProgress: null, ...touch(now) })
        .where(and(eq(projects.id, projectId), isNotNull(projects.manualProgress)))
        .run();
    }
  }

  function detailOf(ctx: Ctx, row: TaskRow): TaskDetail {
    const dataCtx = dataCtxOf(ctx, row.userId);
    const subtasks = db
      .select()
      .from(tasks)
      .where(and(scoped(tasks, dataCtx.userId), eq(tasks.parentId, row.id)))
      .orderBy(asc(tasks.position), asc(tasks.id))
      .limit(MAX_SUBTASKS)
      .all();
    return {
      ...toTaskSummary(row),
      notes: row.notes,
      reminderOffsetMinutes: row.reminderOffsetMinutes,
      tagIds: tags.listTaggings(dataCtx, { entityType: 'task', entityId: row.id }).tagIds,
      ...(ctx.userId === row.userId ? { people: peopleOf(row.userId, row.id) } : {}),
      subtasks: subtasks.map(toTaskSummary),
    };
  }

  function canonicalRule(ctx: Ctx, rule: string | null): string | null {
    if (rule === null) {
      return null;
    }
    return parseAndCanonicalize(rule, defaultRecurrenceLimits(ctx.now()));
  }

  function seriesOf(row: TaskRow, timeZone: string): NextSeriesInput {
    if (row.dueDate !== null) {
      return {
        startAt: dayStartMs(row.dueDate, timeZone),
        allDay: true,
        timeZone,
        rrule: row.rrule,
      };
    }
    return {
      startAt: row.dueAt ?? 0,
      allDay: false,
      timeZone,
      rrule: row.rrule,
    };
  }

  function recordCompletion(
    ctx: Ctx,
    taskId: string,
    occurrenceAt: number,
    completedAt: number,
  ): void {
    const existing = db
      .select({ id: taskCompletions.id })
      .from(taskCompletions)
      .where(
        and(
          scoped(taskCompletions, ctx.userId),
          eq(taskCompletions.taskId, taskId),
          eq(taskCompletions.occurrenceAt, occurrenceAt),
        ),
      )
      .get();
    if (existing === undefined) {
      db.insert(taskCompletions)
        .values({
          userId: ctx.userId,
          createdAt: completedAt,
          updatedAt: completedAt,
          taskId,
          occurrenceAt,
          completedAt,
        })
        .run();
      return;
    }
    db.update(taskCompletions)
      .set({ completedAt, ...touch(completedAt) })
      .where(and(eq(taskCompletions.userId, ctx.userId), eq(taskCompletions.id, existing.id)))
      .run();
  }

  function nextOccurrence(ctx: Ctx, row: TaskRow, timeZone: string): Occurrence | null {
    if (row.rrule === null) {
      return null;
    }
    return nextAfter(seriesOf(row, timeZone), ctx.now(), defaultRecurrenceLimits(ctx.now()));
  }

  function duePatchOf(
    next: Occurrence,
    allDay: boolean,
    timeZone: string,
  ): { dueAt: number | null; dueDate: string | null } {
    if (allDay) {
      return { dueAt: null, dueDate: formatDay(next.startAt, timeZone) };
    }
    return { dueAt: next.startAt, dueDate: null };
  }

  function insertTask(ctx: Ctx, id: string, input: TaskCreateInput): void {
    assertBelowLimit(db, tasks, ctx.userId, MAX_TASKS_PER_USER, 'Limite de tarefas atingido.');

    const dueAt = input.dueAt ?? null;
    const dueDate = input.dueDate ?? null;
    assertDuePair(dueAt, dueDate);

    const parentId = input.parentId ?? null;
    if (parentId !== null) {
      assertParent(ctx, parentId);
    }
    const placement: TaskGroup = {
      parentId,
      projectId: input.projectId ?? null,
      milestoneId: input.milestoneId ?? null,
    };
    assertPlacement(ctx, placement);
    if (placement.projectId !== null) {
      assertProjectTaskLimit(placement.projectId);
    }
    if (input.pageId !== undefined && input.pageId !== null) {
      assertPage(ctx, input.pageId);
    }
    if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
      assertLifeArea(ctx, input.lifeAreaId);
    }

    const now = ctx.now();
    const priority = input.priority ?? 'none';
    db.insert(tasks)
      .values({
        id,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        title: input.title,
        notes: input.notes ?? null,
        dueAt,
        dueDate,
        dueKey: dueKeyOf(dueAt, dueDate),
        priorityRank: priorityWeight(priority),
        priority,
        rrule: canonicalRule(ctx, input.rrule ?? null),
        reminderOffsetMinutes: assertReminderOffset(input.reminderOffsetMinutes ?? null),
        estimateMinutes: input.estimateMinutes ?? null,
        parentId,
        position: nextPosition(ctx.userId, placement),
        pageId: input.pageId ?? null,
        lifeAreaId: input.lifeAreaId ?? null,
        projectId: placement.projectId,
        milestoneId: placement.milestoneId,
        revision: 1,
      })
      .run();

    if (placement.projectId !== null) {
      refreshManualProgress(now, [placement.projectId]);
    }
    if (input.tagIds !== undefined) {
      tags.setTaggings(ctx, { entityType: 'task', entityId: id, tagIds: input.tagIds });
    }
    if (input.personIds !== undefined) {
      setTaskPeople(ctx.userId, id, input.personIds, now);
    }
  }

  function pageOf(
    ctx: Ctx,
    query: TaskListQuery,
    view: TaskView,
    limit: number,
    date?: string,
  ): TaskList {
    const timeZone = userTimeZone(db, ctx.userId);
    const day = dayInUse(ctx.now(), timeZone, date);
    const dayStart = dayStartMs(day, timeZone);
    const nextStart = dayStartMs(addDays(day, 1), timeZone);

    if (query.parentId !== undefined) {
      loadLive(ctx, query.parentId, 'viewer');
    }
    if (query.pageId !== undefined) {
      assertPage(ctx, query.pageId);
    }

    const viewCondition = viewConditionFor(view, day, dayStart, nextStart);

    const tagCondition =
      query.tagId === undefined
        ? undefined
        : inArray(
            tasks.id,
            db
              .select({ entityId: taggings.entityId })
              .from(taggings)
              .where(
                and(
                  scoped(taggings, ctx.userId),
                  eq(taggings.entityType, 'task'),
                  eq(taggings.tagId, query.tagId),
                ),
              ),
          );

    const focusCondition =
      query.focusWeek === undefined
        ? undefined
        : inArray(
            tasks.id,
            db
              .select({ taskId: taskFocus.taskId })
              .from(taskFocus)
              .where(and(scoped(taskFocus, ctx.userId), eq(taskFocus.weekStart, query.focusWeek))),
          );

    const cursor = query.cursor === undefined ? undefined : decodeTaskCursor(query.cursor);
    const searchMatch = query.q === undefined ? null : taskSearchMatch(query.q);
    const searchCondition =
      searchMatch === null
        ? undefined
        : sql`${tasks.id} in (
            select entity_id from search_fts
            where search_fts match ${searchMatch}
              and entity_type = 'task'
              and user_id = ${ctx.userId}
          )`;
    const rows = db
      .select()
      .from(tasks)
      .where(
        and(
          scoped(tasks, ctx.userId),
          view === 'all' ? undefined : eq(tasks.status, 'open'),
          viewCondition,
          query.parentId === undefined
            ? isNull(tasks.parentId)
            : eq(tasks.parentId, query.parentId),
          query.pageId === undefined ? undefined : eq(tasks.pageId, query.pageId),
          tagCondition,
          focusCondition,
          searchCondition,
          cursor === undefined ? undefined : afterTaskCursor(cursor),
        ),
      )
      .orderBy(...taskOrder())
      .limit(limit + 1)
      .all();

    const pageRows = rows.slice(0, limit);
    const last = pageRows.at(-1);
    return {
      items: pageRows.map(toTaskSummary),
      nextCursor:
        rows.length > limit && last !== undefined
          ? encodeTaskCursor({
              due: last.dueKey,
              priority: last.priorityRank,
              position: last.position,
              id: last.id,
            })
          : null,
    };
  }

  return {
    list(ctx, query) {
      return pageOf(ctx, query, query.view, query.limit, query.date);
    },

    today(ctx, query = {}) {
      const timeZone = userTimeZone(db, ctx.userId);
      if (query.date !== undefined) {
        parseDay(query.date);
      }
      const day = dayInUse(ctx.now(), timeZone, query.date);
      const dayStart = dayStartMs(day, timeZone);
      const nextStart = dayStartMs(addDays(day, 1), timeZone);

      const blockOf = (view: TaskView) =>
        db
          .select()
          .from(tasks)
          .where(
            and(
              scoped(tasks, ctx.userId),
              eq(tasks.status, 'open'),
              viewConditionFor(view, day, dayStart, nextStart),
              isNull(tasks.parentId),
            ),
          )
          .orderBy(...taskOrder())
          .limit(TODAY_BLOCK_LIMIT);

      const rows = db
        .select()
        .from(blockOf('today').as('today_block'))
        .unionAll(db.select().from(blockOf('overdue').as('overdue_block')))
        .all();

      const isToday = (row: TaskRow): boolean =>
        row.dueDate === day ||
        (row.dueAt !== null && row.dueAt >= dayStart && row.dueAt < nextStart);
      const byOrder = (left: TaskRow, right: TaskRow): number =>
        left.dueKey - right.dueKey ||
        right.priorityRank - left.priorityRank ||
        left.position - right.position ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
      return {
        today: rows.filter(isToday).sort(byOrder).slice(0, TODAY_BLOCK_LIMIT).map(toTaskSummary),
        overdue: rows
          .filter((row) => !isToday(row))
          .sort(byOrder)
          .slice(0, TODAY_BLOCK_LIMIT)
          .map(toTaskSummary),
      };
    },

    get(ctx, id) {
      return detailOf(ctx, loadLive(ctx, id, 'viewer').row);
    },

    create(ctx, input) {
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'task', entityId: id, summary: 'Tarefa criada' },
        () => {
          insertTask(ctx, id, input);
          return detailOf(ctx, loadLive(ctx, id, 'viewer').row);
        },
      );
    },

    update(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'task', entityId: id, summary: 'Tarefa alterada' },
        () => {
          const { row, dataCtx } = loadLive(ctx, id, 'editor');
          assertRevision(row, input.baseRevision);
          if (
            row.userId !== ctx.userId &&
            ((input.pageId !== undefined && input.pageId !== row.pageId) ||
              (input.lifeAreaId !== undefined && input.lifeAreaId !== row.lifeAreaId) ||
              input.personIds !== undefined)
          ) {
            throw new NotFoundError(MISSING_MESSAGE);
          }

          let dueAt = row.dueAt;
          let dueDate = row.dueDate;
          if (input.dueAt !== undefined) {
            dueAt = input.dueAt;
            if (dueAt !== null) {
              dueDate = null;
            }
          }
          if (input.dueDate !== undefined) {
            dueDate = input.dueDate;
            if (dueDate !== null) {
              dueAt = null;
            }
          }
          assertDuePair(dueAt, dueDate);

          let parentId = row.parentId;
          if (input.parentId !== undefined && input.parentId !== row.parentId) {
            if (input.parentId === id) {
              throw new ValidationError('A tarefa não pode ser subtarefa dela mesma.');
            }
            if (input.parentId !== null) {
              if (childCount(ctx, id) > 0) {
                throw new ConflictError('Uma tarefa com subtarefas não pode virar subtarefa.');
              }
              assertParent(ctx, input.parentId);
            }
            parentId = input.parentId;
          }

          let projectId = row.projectId;
          let milestoneId = row.milestoneId;
          if (input.projectId !== undefined) {
            if (input.projectId !== row.projectId) {
              projectId = input.projectId;
              milestoneId = input.milestoneId ?? null;
            } else if (input.milestoneId !== undefined) {
              milestoneId = input.milestoneId;
            }
          } else if (input.milestoneId !== undefined) {
            milestoneId = input.milestoneId;
          }
          if (projectId === null) {
            milestoneId = null;
          }
          const placement: TaskGroup = { parentId, projectId, milestoneId };
          assertPlacement(ctx, placement);
          if (projectId !== null && projectId !== row.projectId && row.userId !== ctx.userId) {
            const destination = db
              .select({ cupolaId: projects.cupolaId })
              .from(projects)
              .where(eq(projects.id, projectId))
              .get();
            if (
              destination === undefined ||
              cupolaRoleOf(db, row.userId, destination.cupolaId) === null
            ) {
              throw new ForbiddenError(DESTINATION_OWNER_MESSAGE);
            }
          }
          if (projectId !== null && projectId !== row.projectId) {
            assertProjectTaskLimit(projectId);
          }

          if (input.pageId !== undefined && input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }
          if (input.lifeAreaId !== undefined && input.lifeAreaId !== null) {
            assertLifeArea(ctx, input.lifeAreaId);
          }

          const now = ctx.now();
          const oldGroup = taskGroupOf(row);
          const groupChanged = !sameGroup(oldGroup, placement);
          const position = groupChanged ? nextPosition(dataCtx.userId, placement) : row.position;
          const status = input.status ?? row.status;
          const completedAt =
            input.status === undefined
              ? row.completedAt
              : status === 'done'
                ? (row.completedAt ?? now)
                : null;
          const priority = input.priority ?? row.priority;

          db.update(tasks)
            .set({
              title: input.title ?? row.title,
              notes: input.notes === undefined ? row.notes : input.notes,
              dueAt,
              dueDate,
              dueKey: dueKeyOf(dueAt, dueDate),
              priority,
              priorityRank: priorityWeight(priority),
              status,
              completedAt,
              rrule: input.rrule === undefined ? row.rrule : canonicalRule(ctx, input.rrule),
              reminderOffsetMinutes:
                input.reminderOffsetMinutes === undefined
                  ? row.reminderOffsetMinutes
                  : assertReminderOffset(input.reminderOffsetMinutes),
              estimateMinutes:
                input.estimateMinutes === undefined ? row.estimateMinutes : input.estimateMinutes,
              parentId,
              position,
              projectId,
              milestoneId,
              pageId: input.pageId === undefined ? row.pageId : input.pageId,
              lifeAreaId: input.lifeAreaId === undefined ? row.lifeAreaId : input.lifeAreaId,
              revision: row.revision + 1,
              ...touch(now),
            })
            .where(eq(tasks.id, id))
            .run();

          if (groupChanged) {
            closeGap(db, dataCtx.userId, oldGroup, id, now);
          }
          refreshManualProgress(now, [row.projectId ?? '', projectId ?? '']);

          if (input.tagIds !== undefined) {
            tags.setTaggings(dataCtx, { entityType: 'task', entityId: id, tagIds: input.tagIds });
          }
          if (input.personIds !== undefined) {
            setTaskPeople(dataCtx.userId, id, input.personIds, now);
          }
          reminders.clearPendingForItem(dataCtx, 'task', id);
          return detailOf(ctx, loadLive(ctx, id, 'viewer').row);
        },
      );
    },

    complete(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'task', entityId: id, summary: 'Tarefa concluída' },
        () => {
          const { row, dataCtx } = loadLive(ctx, id, 'editor');
          assertRevision(row, input.baseRevision);
          if (row.status === 'done') {
            throw new ValidationError('A tarefa já está concluída.');
          }
          if (row.status === 'cancelled') {
            throw new ValidationError('A tarefa está cancelada.');
          }

          const now = ctx.now();
          const timeZone = userTimeZone(db, dataCtx.userId);
          const occurrenceAt =
            row.dueAt ?? (row.dueDate === null ? now : dayStartMs(row.dueDate, timeZone));
          recordCompletion(dataCtx, row.id, occurrenceAt, now);

          const hasAnchor = row.dueAt !== null || row.dueDate !== null;
          const next = hasAnchor ? nextOccurrence(ctx, row, timeZone) : null;
          const allDay = row.dueDate !== null;
          const due =
            next === null
              ? { dueAt: row.dueAt, dueDate: row.dueDate }
              : duePatchOf(next, allDay, timeZone);

          db.update(tasks)
            .set(
              next === null
                ? {
                    status: 'done',
                    completedAt: now,
                    dueKey: dueKeyOf(due.dueAt, due.dueDate),
                    revision: row.revision + 1,
                    ...touch(now),
                  }
                : {
                    status: 'open',
                    completedAt: null,
                    ...due,
                    dueKey: dueKeyOf(due.dueAt, due.dueDate),
                    revision: row.revision + 1,
                    ...touch(now),
                  },
            )
            .where(eq(tasks.id, id))
            .run();

          reminders.clearPendingForItem(dataCtx, 'task', id);
          refreshManualProgress(now, [row.projectId ?? '']);

          const updated = loadLive(ctx, id, 'viewer').row;
          return {
            task: detailOf(ctx, updated),
            next: next === null ? null : toTaskSummary(updated),
          };
        },
      );
    },

    reopen(ctx, id, input) {
      const current = loadLive(ctx, id, 'editor');
      assertRevision(current.row, input.baseRevision);
      if (current.row.status === 'open') {
        return detailOf(ctx, current.row);
      }
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'task', entityId: id, summary: 'Tarefa reaberta' },
        () => {
          const { row } = loadLive(ctx, id, 'editor');
          db.update(tasks)
            .set({
              status: 'open',
              completedAt: null,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(tasks.id, id))
            .run();
          refreshManualProgress(ctx.now(), [row.projectId ?? '']);
          return detailOf(ctx, loadLive(ctx, id, 'viewer').row);
        },
      );
    },

    remove(ctx, id) {
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: TASK_DELETE_TYPE,
          entityId: id,
          summary: 'Tarefa excluída',
          snapshot: () => taskDeleteUndo.snapshot(db, ctx.userId, id),
        },
        () => {
          const { row, dataCtx } = loadLive(ctx, id, 'editor');
          const now = ctx.now();
          db.update(tasks).set(softDelete(now)).where(eq(tasks.id, row.id)).run();
          core.syncSearch(dataCtx.userId, 'task', row.id, null);
          reminders.clearPendingForItem(dataCtx, 'task', row.id);
          const children = db
            .select({ id: tasks.id })
            .from(tasks)
            .where(and(scoped(tasks, dataCtx.userId), eq(tasks.parentId, row.id)))
            .all();
          for (const child of children) {
            db.update(tasks).set(softDelete(now)).where(eq(tasks.id, child.id)).run();
            reminders.clearPendingForItem(dataCtx, 'task', child.id);
            core.syncSearch(dataCtx.userId, 'task', child.id, null);
          }
          db.update(taskPeople)
            .set(softDelete(now))
            .where(
              and(
                scoped(taskPeople, dataCtx.userId),
                inArray(taskPeople.taskId, [row.id, ...children.map((c) => c.id)]),
              ),
            )
            .run();
          const blocks = db
            .select({ id: events.id, userId: events.userId })
            .from(events)
            .where(
              and(
                inArray(events.taskId, [row.id, ...children.map((c) => c.id)]),
                isNull(events.deletedAt),
              ),
            )
            .all();
          for (const block of blocks) {
            db.update(events).set(softDelete(now)).where(eq(events.id, block.id)).run();
            core.syncSearch(block.userId, 'event', block.id, null);
          }
          refreshManualProgress(now, [row.projectId ?? '']);
        },
      );
    },

    move(ctx, id, input) {
      return core.mutate(
        ctx,
        {
          action: 'update',
          entityType: TASK_MOVE_TYPE,
          entityId: id,
          summary: 'Tarefa reordenada',
          snapshot: () => taskMoveSnapshot(db, ctx.userId, id),
        },
        () => {
          const { row, dataCtx } = loadLive(ctx, id, 'editor');
          assertRevision(row, input.baseRevision);
          if (input.beforeId === id) {
            throw new ValidationError('A tarefa não pode ir antes dela mesma.');
          }

          const milestoneId = input.milestoneId === undefined ? row.milestoneId : input.milestoneId;
          if (milestoneId !== null && row.projectId === null) {
            throw new ValidationError(MILESTONE_WITHOUT_PROJECT_MESSAGE);
          }
          if (milestoneId !== null && row.projectId !== null) {
            assertMilestoneOfProject(db, row.projectId, milestoneId);
          }
          const target: TaskGroup = { ...taskGroupOf(row), milestoneId };
          const groupChanged = !sameGroup(taskGroupOf(row), target);
          const siblings = siblingRows(db, dataCtx.userId, target, row.id);
          let insertAt = siblings.length;
          if (input.beforeId !== null) {
            const before = loadLive(ctx, input.beforeId, 'viewer');
            if (!sameGroup(taskGroupOf(before.row), target)) {
              throw new ValidationError('As duas tarefas precisam estar na mesma lista.');
            }
            const index = siblings.findIndex((sibling) => sibling.id === input.beforeId);
            if (index < 0) {
              throw new NotFoundError(MISSING_MESSAGE);
            }
            insertAt = index;
          }

          const ordered = siblings.map((sibling) => sibling.id);
          ordered.splice(insertAt, 0, row.id);
          const now = ctx.now();
          ordered.forEach((siblingId, index) => {
            if (siblingId === row.id) {
              db.update(tasks)
                .set({
                  position: index,
                  milestoneId,
                  revision: row.revision + 1,
                  ...touch(now),
                })
                .where(eq(tasks.id, siblingId))
                .run();
              return;
            }
            db.update(tasks)
              .set({ position: index, ...touch(now) })
              .where(eq(tasks.id, siblingId))
              .run();
          });
          if (groupChanged) {
            closeGap(db, dataCtx.userId, taskGroupOf(row), row.id, now);
          }

          return toTaskSummary(loadLive(ctx, id, 'viewer').row);
        },
      );
    },

    createTimeBlock(ctx, id, input) {
      const loaded = loadLive(ctx, id, 'editor');
      const blockId = newId();
      return core.mutate(
        ctx,
        {
          action: 'create',
          entityType: 'event',
          entityId: blockId,
          summary: 'Bloco de tempo criado',
        },
        () => {
          const calendarId = input.calendarId ?? localCalendarForBlock(core, ctx);
          assertLocalCalendar(db, ctx.userId, calendarId);
          const timeZone = userTimeZone(db, ctx.userId);
          assertBlockWindowFor(input.startAt, input.endAt, timeZone);
          const now = ctx.now();
          const values = createEventValues(db, ctx.userId, now, {
            calendarId,
            title: loaded.row.title,
            allDay: false,
            startAt: input.startAt,
            endAt: input.endAt,
            timeZone,
          });
          db.insert(events)
            .values({
              id: blockId,
              userId: ctx.userId,
              createdAt: now,
              updatedAt: now,
              revision: 1,
              origin: 'local',
              taskId: loaded.row.id,
              taskOccurrenceAt: blockOccurrenceFor(loaded.row, timeZone),
              ...values,
            })
            .run();
          return toEventDetail(findEventRow(db, ctx.userId, blockId), []);
        },
      );
    },

    listTimeBlocks(ctx, id, range) {
      loadLive(ctx, id, 'viewer');
      if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || range.to <= range.from) {
        throw new ValidationError('Intervalo da consulta inválido.');
      }
      const rows = db
        .select()
        .from(events)
        .where(
          and(
            eq(events.taskId, id),
            isNull(events.deletedAt),
            lt(events.startAt, range.to),
            gt(events.endAt, range.from),
          ),
        )
        .orderBy(asc(events.startAt), asc(events.id))
        .all();
      return { items: rows.map(toEventSummary), nextCursor: null };
    },

    linkPage(ctx, id, input) {
      return core.mutate(
        ctx,
        { action: 'update', entityType: 'task', entityId: id, summary: 'Nota da tarefa alterada' },
        () => {
          const { row } = loadLive(ctx, id, 'editor');
          if (row.userId !== ctx.userId) {
            throw new NotFoundError(MISSING_MESSAGE);
          }
          if (input.pageId !== null) {
            assertPage(ctx, input.pageId);
          }
          db.update(tasks)
            .set({
              pageId: input.pageId,
              revision: row.revision + 1,
              ...touch(ctx.now()),
            })
            .where(eq(tasks.id, id))
            .run();
          return detailOf(ctx, loadLive(ctx, id, 'viewer').row);
        },
      );
    },

    createFromChecklist(ctx, input) {
      const text = input.text.trim();
      if (text.length === 0) {
        throw new ValidationError('Informe o texto do item.');
      }
      const id = newId();
      return core.mutate(
        ctx,
        { action: 'create', entityType: 'task', entityId: id, summary: 'Tarefa criada' },
        () => {
          assertPage(ctx, input.pageId);
          const content = db
            .select({ json: pageContents.contentJson })
            .from(pageContents)
            .where(and(scoped(pageContents, ctx.userId), eq(pageContents.pageId, input.pageId)))
            .get();
          if (content === undefined) {
            throw new NotFoundError('O conteúdo da nota não foi encontrado.');
          }
          if (!documentHasBlock(content.json, input.blockId)) {
            throw new NotFoundError('Item da nota não encontrado.');
          }
          insertTask(ctx, id, { title: text, pageId: input.pageId });
          return detailOf(ctx, loadLive(ctx, id, 'viewer').row);
        },
      );
    },
  };
}
