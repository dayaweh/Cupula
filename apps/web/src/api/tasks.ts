import {
  taskCompleteResultSchema,
  taskDeleteResultSchema,
  taskDetailSchema,
  taskListSchema,
  taskSummarySchema,
  taskTodaySchema,
  type TaskCompleteInput,
  type TaskCompleteResult,
  type TaskCreateInput,
  type TaskDetail,
  type TaskFromChecklistInput,
  type TaskLinkPageInput,
  type TaskList,
  type TaskListQuery,
  type TaskMoveInput,
  type TaskSummary,
  type TaskToday,
  type TaskUpdateInput,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';
import { isRevisionConflict, revisionConflict, type RevisionConflictError } from './calendar.ts';

/**
 * Cliente de Tarefas (contrato da fase 2, seções 5.3 e 5.7).
 *
 * Uma função por rota, no mesmo padrão de `notes.ts`. Toda escrita leva `baseRevision` e o
 * `409` de revisão (2.8) vira `RevisionConflictError` com `entity: 'task'`; a classe e o
 * mapeamento moram em `calendar.ts`, porque o conflito é o mesmo para evento, tarefa e rotina.
 */

const encode = encodeURIComponent;

/**
 * `GET /tasks` com `limit` opcional: o padrão de 50 é do servidor. As views (`today`,
 * `upcoming`, `overdue`, `no_date`, `all`) vêm do contrato, com `date` para o dia local.
 */
export type TaskListRequest = Omit<TaskListQuery, 'limit'> & { readonly limit?: number };

export function isTaskConflict(error: unknown): error is RevisionConflictError {
  return isRevisionConflict(error) && error.entity === 'task';
}

/** Toda escrita de tarefa mapeia o `409` de revisão, como as de evento. */
async function writeTask<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = revisionConflict('task', id, error);
    throw conflict ?? error;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Consultas (seção 5.3)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /tasks`: uma view com filtros (tag, nota, subtarefa) e cursor. */
export const listTasks = (query: TaskListRequest, signal?: AbortSignal): Promise<TaskList> =>
  apiRequest({
    path: '/tasks',
    query: {
      view: query.view,
      date: query.date,
      tagId: query.tagId,
      pageId: query.pageId,
      parentId: query.parentId,
      cursor: query.cursor,
      limit: query.limit,
    },
    schema: taskListSchema,
    ...(signal ? { signal } : {}),
  });

/**
 * `GET /tasks/today`: os dois blocos da tela, cada um com teto de 50. A Início mostra
 * `today` e `overdue` juntos; a tarefa atrasada **não** é duplicada em Hoje (2.4).
 */
export const listTodayTasks = (date?: string, signal?: AbortSignal): Promise<TaskToday> =>
  apiRequest({
    path: '/tasks/today',
    query: { date },
    schema: taskTodaySchema,
    ...(signal ? { signal } : {}),
  });

export const getTask = (id: string, signal?: AbortSignal): Promise<TaskDetail> =>
  apiRequest({
    path: `/tasks/${encode(id)}`,
    schema: taskDetailSchema,
    ...(signal ? { signal } : {}),
  });

/* ------------------------------------------------------------------------------------------------
 * Escritas (seção 5.3)
 * ---------------------------------------------------------------------------------------------- */

export const createTask = (input: TaskCreateInput): Promise<TaskDetail> =>
  apiRequest({ method: 'POST', path: '/tasks', body: input, schema: taskDetailSchema });

export const updateTask = (id: string, input: TaskUpdateInput): Promise<TaskDetail> =>
  writeTask(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/tasks/${encode(id)}`,
      body: input,
      schema: taskDetailSchema,
    }),
  );

/**
 * `POST /tasks/:id/complete`: grava o histórico e, em tarefa com `rrule`, rola a data e
 * devolve `next`; sem regra, fecha com `status = 'done'` (2.4).
 */
export const completeTask = (id: string, input: TaskCompleteInput): Promise<TaskCompleteResult> =>
  writeTask(id, () =>
    apiRequest({
      method: 'POST',
      path: `/tasks/${encode(id)}/complete`,
      body: input,
      schema: taskCompleteResultSchema,
    }),
  );

export const reopenTask = (id: string, input: TaskCompleteInput): Promise<TaskDetail> =>
  writeTask(id, () =>
    apiRequest({
      method: 'POST',
      path: `/tasks/${encode(id)}/reopen`,
      body: input,
      schema: taskDetailSchema,
    }),
  );

/** `POST /tasks/:id/move`: reordena antes de `beforeId` (nulo = para o fim). */
export const moveTask = (id: string, input: TaskMoveInput): Promise<TaskSummary> =>
  writeTask(id, () =>
    apiRequest({
      method: 'POST',
      path: `/tasks/${encode(id)}/move`,
      body: input,
      schema: taskSummarySchema,
    }),
  );

/** `PUT /tasks/:id/page`: liga (ou desliga, com `null`) a nota da tarefa (2.13). */
export const linkTaskPage = (id: string, input: TaskLinkPageInput): Promise<TaskDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/tasks/${encode(id)}/page`,
    body: input,
    schema: taskDetailSchema,
  });

/** `POST /tasks/from-checklist`: item de checklist da nota vira tarefa ligada a ela (2.13). */
export const createTaskFromChecklist = (input: TaskFromChecklistInput): Promise<TaskDetail> =>
  apiRequest({
    method: 'POST',
    path: '/tasks/from-checklist',
    body: input,
    schema: taskDetailSchema,
  });

export const deleteTask = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/tasks/${encode(id)}`,
    schema: taskDeleteResultSchema,
  });
