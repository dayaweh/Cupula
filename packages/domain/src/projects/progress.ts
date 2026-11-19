import type { ProjectProgress, ProjectStatusKind, TaskStatus } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

/**
 * Progresso do projeto (contrato da fase 6, seção 2.5).
 *
 * Módulo **puro**: não lê banco nem relógio. O serviço entrega as tarefas de primeiro
 * nível do projeto, vivas, e o `manual_progress` gravado; a regra de contagem é só a
 * desta seção e a tela nunca recalcula nada.
 *
 * - tarefas contáveis = primeiro nível, vivas, status diferente de `cancelled` e sem
 *   `rrule` (cancelada, subtarefa e recorrente ficam fora do numerador e do denominador);
 * - percentual = `round(feitas / total × 100)`, ou o manual quando não há contável;
 * - modo `tasks` com tarefa contável, `manual` com valor manual e nenhuma contável,
 *   `empty` sem tarefa contável e sem manual.
 */

/** O mínimo que a contagem precisa de uma tarefa (2.5). */
export interface ProjectProgressTask {
  readonly status: TaskStatus;
  readonly parentId: string | null;
  readonly rrule: string | null;
  /** A linha excluída logicamente nunca conta; o serviço já lê só as vivas. */
  readonly deletedAt?: number | null;
}

/** Tarefa de primeiro nível e viva: subtarefa e linha apagada não são unidade do projeto. */
function isFirstLevelAlive(task: ProjectProgressTask): boolean {
  return task.parentId === null && (task.deletedAt ?? null) === null;
}

/** Contadores do card (2.5): abertas (inclusive recorrentes), concluídas, canceladas e recorrentes. */
export interface ProjectTaskCounts {
  readonly open: number;
  readonly done: number;
  readonly cancelled: number;
  readonly recurring: number;
}

/**
 * Contadores da 2.5, sobre as tarefas de primeiro nível vivas. Recorrente é contada à
 * parte, em qualquer status: o selo existe para mostrar que ela não entra no progresso.
 */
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

/**
 * Tarefas contáveis da 2.5: primeiro nível, vivas, não canceladas e sem recorrência.
 */
function countableTasks(tasks: readonly ProjectProgressTask[]): ProjectProgressTask[] {
  return tasks.filter(
    (task) => isFirstLevelAlive(task) && task.status !== 'cancelled' && task.rrule === null,
  );
}

/**
 * Atraso derivado no servidor (2.5): `due_day < hoje` e status fora de `done`/`cancelled`.
 * O fuso já foi aplicado por quem chamou, que entrega o dia local de hoje.
 */
export function isOverdue(dueDay: string | null, kind: ProjectStatusKind, today: string): boolean {
  if (dueDay === null) {
    return false;
  }
  return dueDay < today && kind !== 'done' && kind !== 'cancelled';
}

/** `manual_progress` gravado: inteiro de 0 a 100 ou nulo (2.5). */
function assertManualProgress(value: number | null): number | null {
  if (value === null) {
    return null;
  }
  if (!Number.isSafeInteger(value) || value < 0 || value > 100) {
    throw new ValidationError('Progresso manual inválido.');
  }
  return value;
}

/** Progresso de saída do projeto (2.5): a tela só mostra o que veio daqui. */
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
