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

/**
 * Cliente de Projetos (contrato da fase 6, seções 5.2, 5.3, 5.4 e 5.8).
 *
 * Progresso, contadores, atraso e tipo de status são **saída**: o servidor calcula pela regra
 * da 2.5 e a tela só mostra. O quadro vem com as colunas por status (sem `cancelled`), a
 * lista/arquivo vêm achatados e o card carrega a área do requester.
 *
 * Toda escrita com `baseRevision` traduz o `409` em `ProjectConflictError`, como metas e
 * rotinas. O bloco de tempo é evento local ligado à tarefa (2.7) e vive aqui porque nasce no
 * detalhe do projeto; `POST /events` genérico nunca cria o vínculo.
 */

const encode = encodeURIComponent;

/** Recurso que sobe `revision` a cada alteração efetiva (3.1). */
export const PROJECT_ENTITY = 'project' as const;

/** Página padrão da visão "Tarefas": o mesmo teto de 100 do servidor (6.5). */
export const PROJECT_TASK_PAGE_SIZE = 50;

export interface ProjectConflictOptions {
  readonly projectId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

/** `409` de revisão otimista do projeto. */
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

/* ------------------------------------------------------------------------------------------------
 * Consultas (seções 5.2 e 5.3)
 * ---------------------------------------------------------------------------------------------- */

/** Filtros do quadro, da lista e do arquivo; `cupolaId` ausente vale a pessoal (5.3). */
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

/** `GET /projects?view=board`: colunas por status, sem o cancelado, e a contagem do arquivo. */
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

/** `GET /projects?view=list`: a mesma informação do quadro, achatada. */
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

/** `GET /projects?view=archive`: só os cancelados, com o fechamento (2.3 e 7.3). */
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

/** `GET /projects/:id/tasks`: grupos por marco e "Sem marco" no fim (2.6). */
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

/** `GET /projects/:id/agenda?from=&to=`: marcadores, tarefas e blocos (2.7). */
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

/** `GET /projects/overview`: até três ativos e os próximos prazos/marcos de 30 dias. */
export const getProjectOverview = (signal?: AbortSignal): Promise<ProjectOverview> =>
  apiRequest({
    path: '/projects/overview',
    schema: projectOverviewSchema,
    ...(signal ? { signal } : {}),
  });

/* ------------------------------------------------------------------------------------------------
 * Status por cúpula (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /projects/statuses?cupolaId=`: lista na ordem de `position`. */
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

/** Nome e paleta; o tipo nunca muda (2.3). */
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

/** `DELETE /projects/statuses/:id?moveTo=`: com projeto, o destino é obrigatório (2.3). */
export const deleteProjectStatus = (id: string, moveTo?: string): Promise<ProjectStatusList> =>
  apiRequest({
    method: 'DELETE',
    path: `/projects/statuses/${encode(id)}`,
    query: { moveTo },
    schema: projectStatusListSchema,
  });

/** `PUT /projects/statuses/order`: a lista inteira, numa escrita só (REV-0-06). */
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

/* ------------------------------------------------------------------------------------------------
 * Visão "Tarefas" (seção 5.3)
 * ---------------------------------------------------------------------------------------------- */

export interface ProjectTaskListRequest {
  readonly cupolaId?: string;
  readonly projectId?: string;
  readonly statusKind?: ProjectStatusKind;
  readonly areaId?: string;
  readonly due?: ProjectDueFilter;
  readonly cursor?: string;
  readonly limit?: number;
}

/** `GET /projects/tasks`: página de `TaskSummary` com o projeto do grupo, Avulsas no fim. */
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

/* ------------------------------------------------------------------------------------------------
 * Escritas do projeto (seções 5.3 e 5.4)
 * ---------------------------------------------------------------------------------------------- */

/**
 * `POST /projects` grava a área e a nota do criador junto com o projeto (4.4 e 5.3): o
 * `projectCreateInputSchema` aceita `lifeAreaId`, e a nota vai por `pageId`.
 */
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

/** `PUT /projects/:id/area`: a área do **próprio** membro, qualquer papel (4.4). */
export const setProjectArea = (id: string, input: ProjectAreaInput): Promise<ProjectDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/projects/${encode(id)}/area`,
    body: input,
    schema: projectDetailSchema,
  });

/** Apagar devolve as tarefas para "Avulsas" e a nota a pessoal (2.2). */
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

/** Apagar marco devolve as tarefas dele para "Sem marco" (2.6). */
export const removeProjectMilestone = (id: string, milestoneId: string): Promise<ProjectDetail> =>
  apiRequest({
    method: 'DELETE',
    path: `/projects/${encode(id)}/milestones/${encode(milestoneId)}`,
    schema: projectDetailSchema,
  });

/** `POST /tasks/:id/time-blocks`: bloco local ligado à tarefa, nunca no Google (2.7). */
export const createTimeBlock = (taskId: string, input: TaskTimeBlockInput): Promise<EventDetail> =>
  apiRequest({
    method: 'POST',
    path: `/tasks/${encode(taskId)}/time-blocks`,
    body: input,
    schema: eventDetailSchema,
  });
