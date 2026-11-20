import {
  eventDetailSchema,
  pageContentConflictDetailsSchema,
  projectAgendaSchema,
  projectBoardSchema,
  projectDeleteResultSchema,
  projectDetailSchema,
  projectListSchema,
  projectOverviewSchema,
  projectStatusListSchema,
  projectStatusSchema,
  projectTaskPageSchema,
  projectTasksSchema,
  type EventDetail,
  type ProjectAgenda,
  type ProjectAreaInput,
  type ProjectBoard,
  type ProjectCreateInput,
  type ProjectDeleteResult,
  type ProjectDetail,
  type ProjectDueFilter,
  type ProjectList,
  type ProjectMilestoneCreateInput,
  type ProjectMilestoneUpdateInput,
  type ProjectOverview,
  type ProjectStatus,
  type ProjectStatusCreateInput,
  type ProjectStatusKind,
  type ProjectStatusList,
  type ProjectStatusUpdateInput,
  type ProjectTaskPage,
  type ProjectTasks,
  type ProjectUpdateInput,
  type TaskTimeBlockInput,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { apiRequest, isApiError, type ApiError } from './client.ts';

const encode = encodeURIComponent;

export const PROJECT_ENTITY = 'project' as const;

export const PROJECT_TASK_PAGE_SIZE = 50;

export interface ProjectConflictOptions {
  readonly projectId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class ProjectConflictError extends Error {
  readonly entity: typeof PROJECT_ENTITY = PROJECT_ENTITY;
  readonly projectId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: ProjectConflictOptions) {
    super(t('errors.saveFailed'), { cause: options.cause });
    this.name = 'ProjectConflictError';
    this.projectId = options.projectId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export function isProjectConflict(error: unknown): error is ProjectConflictError {
  return error instanceof ProjectConflictError;
}

function projectConflict(id: string, error: unknown): ProjectConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = pageContentConflictDetailsSchema.safeParse(error.details);
  if (!details.success) return null;
  return new ProjectConflictError({
    projectId: id,
    currentRevision: details.data.currentRevision,
    updatedAt: details.data.updatedAt,
    cause: error,
  });
}

async function writeProject<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = projectConflict(id, error);
    throw conflict ?? error;
  }
}

export interface ProjectListRequest {
  readonly cupolaId?: string;
  readonly statusKind?: ProjectStatusKind;
  readonly areaId?: string;
  readonly due?: ProjectDueFilter;
  readonly q?: string;
}

function listQuery(query: ProjectListRequest): Record<string, string | undefined> {
  return {
    cupolaId: query.cupolaId,
    statusKind: query.statusKind,
    areaId: query.areaId,
    due: query.due,
    q: query.q,
  };
}

export const getProjectBoard = (
  query: ProjectListRequest = {},
  signal?: AbortSignal,
): Promise<ProjectBoard> =>
  apiRequest({
    path: '/projects',
    query: { ...listQuery(query), view: 'board' },
    schema: projectBoardSchema,
    ...(signal ? { signal } : {}),
  });

export const getProjectList = (
  query: ProjectListRequest = {},
  signal?: AbortSignal,
): Promise<ProjectList> =>
  apiRequest({
    path: '/projects',
    query: { ...listQuery(query), view: 'list' },
    schema: projectListSchema,
    ...(signal ? { signal } : {}),
  });

export const getProjectArchive = (
  query: ProjectListRequest = {},
  signal?: AbortSignal,
): Promise<ProjectList> =>
  apiRequest({
    path: '/projects',
    query: { ...listQuery(query), view: 'archive' },
    schema: projectListSchema,
    ...(signal ? { signal } : {}),
  });

export const getProject = (id: string, signal?: AbortSignal): Promise<ProjectDetail> =>
  apiRequest({
    path: `/projects/${encode(id)}`,
    schema: projectDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const getProjectTasks = (id: string, signal?: AbortSignal): Promise<ProjectTasks> =>
  apiRequest({
    path: `/projects/${encode(id)}/tasks`,
    schema: projectTasksSchema,
    ...(signal ? { signal } : {}),
  });

export interface ProjectAgendaWindow {
  readonly from: number;
  readonly to: number;
}

export const getProjectAgenda = (
  id: string,
  window: ProjectAgendaWindow,
  signal?: AbortSignal,
): Promise<ProjectAgenda> =>
  apiRequest({
    path: `/projects/${encode(id)}/agenda`,
    query: { from: window.from, to: window.to },
    schema: projectAgendaSchema,
    ...(signal ? { signal } : {}),
  });

export const getProjectOverview = (signal?: AbortSignal): Promise<ProjectOverview> =>
  apiRequest({
    path: '/projects/overview',
    schema: projectOverviewSchema,
    ...(signal ? { signal } : {}),
  });

export const listProjectStatuses = (
  cupolaId?: string,
  signal?: AbortSignal,
): Promise<ProjectStatusList> =>
  apiRequest({
    path: '/projects/statuses',
    query: { cupolaId },
    schema: projectStatusListSchema,
    ...(signal ? { signal } : {}),
  });

export const createProjectStatus = (input: ProjectStatusCreateInput): Promise<ProjectStatus> =>
  apiRequest({
    method: 'POST',
    path: '/projects/statuses',
    body: input,
    schema: projectStatusSchema,
  });

export const updateProjectStatus = (
  id: string,
  input: ProjectStatusUpdateInput,
): Promise<ProjectStatus> =>
  apiRequest({
    method: 'PATCH',
    path: `/projects/statuses/${encode(id)}`,
    body: input,
    schema: projectStatusSchema,
  });

export const deleteProjectStatus = (id: string, moveTo?: string): Promise<ProjectStatusList> =>
  apiRequest({
    method: 'DELETE',
    path: `/projects/statuses/${encode(id)}`,
    query: { moveTo },
    schema: projectStatusListSchema,
  });

export const reorderProjectStatuses = (
  orderedIds: readonly string[],
  cupolaId?: string,
): Promise<ProjectStatusList> =>
  apiRequest({
    method: 'PUT',
    path: '/projects/statuses/order',
    body: { ids: [...orderedIds], ...(cupolaId === undefined ? {} : { cupolaId }) },
    schema: projectStatusListSchema,
  });

export interface ProjectTaskListRequest {
  readonly cupolaId?: string;
  readonly projectId?: string;
  readonly statusKind?: ProjectStatusKind;
  readonly areaId?: string;
  readonly due?: ProjectDueFilter;
  readonly cursor?: string;
  readonly limit?: number;
}

export const listProjectTaskItems = (
  query: ProjectTaskListRequest = {},
  signal?: AbortSignal,
): Promise<ProjectTaskPage> =>
  apiRequest({
    path: '/projects/tasks',
    query: {
      cupolaId: query.cupolaId,
      projectId: query.projectId,
      statusKind: query.statusKind,
      areaId: query.areaId,
      due: query.due,
      cursor: query.cursor,
      limit: query.limit ?? PROJECT_TASK_PAGE_SIZE,
    },
    schema: projectTaskPageSchema,
    ...(signal ? { signal } : {}),
  });

export const createProject = (input: ProjectCreateInput): Promise<ProjectDetail> =>
  apiRequest({ method: 'POST', path: '/projects', body: input, schema: projectDetailSchema });

export const updateProject = (id: string, input: ProjectUpdateInput): Promise<ProjectDetail> =>
  writeProject(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/projects/${encode(id)}`,
      body: input,
      schema: projectDetailSchema,
    }),
  );

export const setProjectArea = (id: string, input: ProjectAreaInput): Promise<ProjectDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/projects/${encode(id)}/area`,
    body: input,
    schema: projectDetailSchema,
  });

export const deleteProject = (id: string): Promise<ProjectDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/projects/${encode(id)}`,
    schema: projectDeleteResultSchema,
  });

export const addProjectMilestone = (
  id: string,
  input: ProjectMilestoneCreateInput,
): Promise<ProjectDetail> =>
  apiRequest({
    method: 'POST',
    path: `/projects/${encode(id)}/milestones`,
    body: input,
    schema: projectDetailSchema,
  });

export const updateProjectMilestone = (
  id: string,
  milestoneId: string,
  input: ProjectMilestoneUpdateInput,
): Promise<ProjectDetail> =>
  writeProject(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/projects/${encode(id)}/milestones/${encode(milestoneId)}`,
      body: input,
      schema: projectDetailSchema,
    }),
  );

export const removeProjectMilestone = (id: string, milestoneId: string): Promise<ProjectDetail> =>
  apiRequest({
    method: 'DELETE',
    path: `/projects/${encode(id)}/milestones/${encode(milestoneId)}`,
    schema: projectDetailSchema,
  });

export const createTimeBlock = (taskId: string, input: TaskTimeBlockInput): Promise<EventDetail> =>
  apiRequest({
    method: 'POST',
    path: `/tasks/${encode(taskId)}/time-blocks`,
    body: input,
    schema: eventDetailSchema,
  });
