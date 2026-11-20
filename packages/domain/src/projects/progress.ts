import type { ProjectProgress, ProjectStatusKind, TaskStatus } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

export interface ProjectProgressTask {
  readonly status: TaskStatus;
  readonly parentId: string | null;
  readonly rrule: string | null;
  readonly deletedAt?: number | null;
}

function isFirstLevelAlive(task: ProjectProgressTask): boolean {
  return task.parentId === null && (task.deletedAt ?? null) === null;
}

export interface ProjectTaskCounts {
  readonly open: number;
  readonly done: number;
  readonly cancelled: number;
  readonly recurring: number;
}

export function projectCounts(tasks: readonly ProjectProgressTask[]): ProjectTaskCounts {
  const result = { open: 0, done: 0, cancelled: 0, recurring: 0 };
  for (const task of tasks) {
    if (!isFirstLevelAlive(task)) {
      continue;
    }
    if (task.rrule !== null) {
      result.recurring += 1;
    }
    if (task.status === 'open') {
      result.open += 1;
    } else if (task.status === 'done') {
      result.done += 1;
    } else {
      result.cancelled += 1;
    }
  }
  return result;
}

function countableTasks(tasks: readonly ProjectProgressTask[]): ProjectProgressTask[] {
  return tasks.filter(
    (task) => isFirstLevelAlive(task) && task.status !== 'cancelled' && task.rrule === null,
  );
}

export function isOverdue(dueDay: string | null, kind: ProjectStatusKind, today: string): boolean {
  if (dueDay === null) {
    return false;
  }
  return dueDay < today && kind !== 'done' && kind !== 'cancelled';
}

function assertManualProgress(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  if (!Number.isSafeInteger(value) || value < 0 || value > 100) {
    throw new ValidationError('Progresso manual inválido.');
  }
  return value;
}

export function projectProgress(
  tasks: readonly ProjectProgressTask[],
  manualProgress: number | null,
): ProjectProgress {
  const manual = assertManualProgress(manualProgress);
  const countable = countableTasks(tasks);
  const total = countable.length;
  if (total === 0) {
    if (manual === null) {
      return { percent: 0, mode: 'empty', done: 0, total: 0 };
    }
    return { percent: manual, mode: 'manual', done: 0, total: 0 };
  }
  const done = countable.filter((task) => task.status === 'done').length;
  return {
    percent: Math.round((done / total) * 100),
    mode: 'tasks',
    done,
    total,
  };
}
