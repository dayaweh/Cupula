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

const encode = encodeURIComponent;

export type TaskListRequest = Omit<TaskListQuery, 'limit'> & { readonly limit?: number };

export function isTaskConflict(error: unknown): error is RevisionConflictError {
  return isRevisionConflict(error) && error.entity === 'task';
}

async function writeTask<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = revisionConflict('task', id, error);
    throw conflict ?? error;
  }
}

export const listTasks = (query: TaskListRequest, signal?: AbortSignal): Promise<TaskList> =>
  apiRequest({
    path: '/tasks',
    query: {
      view: query.view,
      date: query.date,
      tagId: query.tagId,
      pageId: query.pageId,
      parentId: query.parentId,
      focusWeek: query.focusWeek,
      q: query.q,
      cursor: query.cursor,
      limit: query.limit,
    },
    schema: taskListSchema,
    ...(signal ? { signal } : {}),
  });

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

export const moveTask = (id: string, input: TaskMoveInput): Promise<TaskSummary> =>
  writeTask(id, () =>
    apiRequest({
      method: 'POST',
      path: `/tasks/${encode(id)}/move`,
      body: input,
      schema: taskSummarySchema,
    }),
  );

export const linkTaskPage = (id: string, input: TaskLinkPageInput): Promise<TaskDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/tasks/${encode(id)}/page`,
    body: input,
    schema: taskDetailSchema,
  });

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
