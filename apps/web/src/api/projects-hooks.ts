import type {
  ProjectAreaInput,
  ProjectCreateInput,
  ProjectMilestoneCreateInput,
  ProjectMilestoneUpdateInput,
  ProjectStatusCreateInput,
  ProjectStatusUpdateInput,
  ProjectUpdateInput,
  TaskTimeBlockInput,
} from '@cupula/contracts';
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import { goalsKeys } from './goals-hooks.ts';
import { queryKeys } from './hooks.ts';
import { notesKeys } from './notes-hooks.ts';
import * as projectsApi from './projects.ts';
import type {
  ProjectAgendaWindow,
  ProjectListRequest,
  ProjectTaskListRequest,
} from './projects.ts';

/**
 * Hooks de Projetos (contrato da fase 6, seções 5.2 a 5.4 e 5.8).
 *
 * Chaves: `['projects']`, `['projects', cupolaId, view, filtros]`, `['projects', id]`,
 * `['projects', id, 'tasks']`, `['projects', id, 'agenda', from, to]`,
 * `['projects', 'overview']` e `['project-statuses', cupolaId]`.
 *
 * Invalidação da 5.8: escrita de projeto/status refaz quadro, lista, overview e busca;
 * escrita de tarefa (inclusive o bloco de tempo) refaz `['projects']`, o detalhe,
 * `['agenda']`, `['goals']` e `['search']`; mudar a área refaz `['projects']` e
 * `['life-areas']`. Editar a nota é da pista do editor (D7) e refaz `['notes']` também.
 */

export const projectsKeys = {
  /** Prefixo de tudo que é projeto (5.8). */
  all: ['projects'] as const,
  board: (query: ProjectListRequest) =>
    ['projects', query.cupolaId ?? null, 'board', ...filtersKey(query)] as const,
  list: (query: ProjectListRequest) =>
    ['projects', query.cupolaId ?? null, 'list', ...filtersKey(query)] as const,
  archive: (query: ProjectListRequest) =>
    ['projects', query.cupolaId ?? null, 'archive', ...filtersKey(query)] as const,
  detail: (id: string) => ['projects', id] as const,
  tasks: (id: string) => ['projects', id, 'tasks'] as const,
  agenda: (id: string, window: ProjectAgendaWindow) =>
    ['projects', id, 'agenda', window.from, window.to] as const,
  overview: ['projects', 'overview'] as const,
  /** `GET /projects/tasks`: a visão "Tarefas", por filtro e cursor (5.8). */
  taskItems: (query: ProjectTaskListRequest) =>
    [
      'projects',
      'tasks',
      query.cupolaId ?? null,
      query.projectId ?? null,
      query.statusKind ?? null,
      query.areaId ?? null,
      query.due ?? null,
      query.cursor ?? null,
      query.limit ?? projectsApi.PROJECT_TASK_PAGE_SIZE,
    ] as const,
  /**
   * Visão "Tarefas" em páginas encadeadas: a chave não leva o cursor, que vive no
   * `pageParam`; "carregar mais" só anexa a página seguinte (2.10 e 5.3).
   */
  taskItemsInfinite: (query: ProjectTaskListRequest) =>
    [
      'projects',
      'tasks',
      'infinite',
      query.cupolaId ?? null,
      query.projectId ?? null,
      query.statusKind ?? null,
      query.areaId ?? null,
      query.due ?? null,
      query.limit ?? projectsApi.PROJECT_TASK_PAGE_SIZE,
    ] as const,
  /** `['project-statuses', cupolaId]` (5.8). */
  statuses: (cupolaId?: string) => ['project-statuses', cupolaId ?? null] as const,
  /** Prefixo de todas as listas de status. */
  statusesAll: ['project-statuses'] as const,
} as const;

function filtersKey(query: ProjectListRequest): readonly (string | null)[] {
  return [query.statusKind ?? null, query.areaId ?? null, query.due ?? null, query.q ?? null];
}

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/**
 * Escrita de projeto, marco ou status: `['projects']` cobre quadro, lista, arquivo, detalhe,
 * tarefas, agenda e overview; o feed e a busca mudam junto (prazo, marco e nome).
 */
function projectWriteKeys(): QueryKey[] {
  return [projectsKeys.all, agendaKeys.feeds, agendaKeys.search];
}

/** Escrita de tarefa (bloco de tempo incluso): o progresso do projeto e a meta mudam. */
function taskWriteKeys(): QueryKey[] {
  return [projectsKeys.all, agendaKeys.feeds, agendaKeys.search, goalsKeys.all];
}

/* ------------------------------------------------------------------------------------------------
 * Consultas (seções 5.2 e 5.3)
 * ---------------------------------------------------------------------------------------------- */

export function useProjectBoard(query: ProjectListRequest = {}) {
  return useQuery({
    queryKey: projectsKeys.board(query),
    queryFn: ({ signal }) => projectsApi.getProjectBoard(query, signal),
  });
}

export function useProjectList(query: ProjectListRequest = {}) {
  return useQuery({
    queryKey: projectsKeys.list(query),
    queryFn: ({ signal }) => projectsApi.getProjectList(query, signal),
  });
}

export function useProjectArchive(query: ProjectListRequest = {}) {
  return useQuery({
    queryKey: projectsKeys.archive(query),
    queryFn: ({ signal }) => projectsApi.getProjectArchive(query, signal),
  });
}

export function useProject(id: string, enabled = true) {
  return useQuery({
    queryKey: projectsKeys.detail(id),
    queryFn: ({ signal }) => projectsApi.getProject(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useProjectTasks(id: string, enabled = true) {
  return useQuery({
    queryKey: projectsKeys.tasks(id),
    queryFn: ({ signal }) => projectsApi.getProjectTasks(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useProjectAgenda(id: string, window: ProjectAgendaWindow, enabled = true) {
  return useQuery({
    queryKey: projectsKeys.agenda(id, window),
    queryFn: ({ signal }) => projectsApi.getProjectAgenda(id, window, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useProjectOverview() {
  return useQuery({
    queryKey: projectsKeys.overview,
    queryFn: ({ signal }) => projectsApi.getProjectOverview(signal),
  });
}

/** `GET /projects/statuses?cupolaId=`: colunas do quadro e opções do editor (5.2). */
export function useProjectStatuses(cupolaId?: string) {
  return useQuery({
    queryKey: projectsKeys.statuses(cupolaId),
    queryFn: ({ signal }) => projectsApi.listProjectStatuses(cupolaId, signal),
  });
}

/** `GET /projects/tasks`: a visão "Tarefas", paginada por cursor (5.3). */
export function useProjectTaskItems(query: ProjectTaskListRequest = {}) {
  return useQuery({
    queryKey: projectsKeys.taskItems(query),
    queryFn: ({ signal }) => projectsApi.listProjectTaskItems(query, signal),
  });
}

/**
 * A mesma visão com "carregar mais" (2.10 e 7.6): cada página pede o `nextCursor` da
 * anterior; trocar qualquer filtro começa da primeira página.
 */
export function useProjectTaskItemsInfinite(query: ProjectTaskListRequest = {}) {
  return useInfiniteQuery({
    queryKey: projectsKeys.taskItemsInfinite(query),
    queryFn: ({ pageParam, signal }) =>
      projectsApi.listProjectTaskItems(
        pageParam === undefined ? query : { ...query, cursor: pageParam },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/* ------------------------------------------------------------------------------------------------
 * Escritas do projeto (seção 5.3)
 * ---------------------------------------------------------------------------------------------- */

export function useCreateProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ProjectCreateInput) => projectsApi.createProject(input),
    onSuccess: (project) => {
      client.setQueryData(projectsKeys.detail(project.id), project);
      return invalidate(client, projectWriteKeys());
    },
  });
}

export interface UpdateProjectVariables {
  readonly id: string;
  readonly input: ProjectUpdateInput;
}

/** O `409` sobe como `ProjectConflictError`; o cache só é tocado no sucesso (5.8). */
export function useUpdateProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateProjectVariables) => projectsApi.updateProject(id, input),
    onSuccess: (project, variables) => {
      client.setQueryData(projectsKeys.detail(variables.id), project);
      const keys: QueryKey[] = projectWriteKeys();
      // Vincular ou desvincular a nota mexe na página e nas listas de Anotações (2.2).
      if (variables.input.pageId !== undefined) {
        keys.push(['pages'], notesKeys.search);
        if (project.pageId !== null) {
          keys.push(notesKeys.page(project.pageId), notesKeys.pageContent(project.pageId));
        }
      }
      return invalidate(client, keys);
    },
  });
}

export interface SetProjectAreaVariables {
  readonly id: string;
  readonly input: ProjectAreaInput;
}

/** A área é do requester: a Roda e os filtros de área são refeitos junto (2.2). */
export function useSetProjectArea() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SetProjectAreaVariables) => projectsApi.setProjectArea(id, input),
    onSuccess: (project, variables) => {
      client.setQueryData(projectsKeys.detail(variables.id), project);
      return invalidate(client, [projectsKeys.all, queryKeys.lifeAreas]);
    },
  });
}

export function useDeleteProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => projectsApi.deleteProject(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: projectsKeys.detail(id), exact: true });
      const keys: QueryKey[] = [...projectWriteKeys(), goalsKeys.all, agendaKeys.activity];
      return invalidate(client, keys);
    },
  });
}

export interface AddProjectMilestoneVariables {
  readonly id: string;
  readonly input: ProjectMilestoneCreateInput;
}

export function useAddProjectMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AddProjectMilestoneVariables) =>
      projectsApi.addProjectMilestone(id, input),
    onSuccess: (project, variables) => {
      client.setQueryData(projectsKeys.detail(variables.id), project);
      return invalidate(client, projectWriteKeys());
    },
  });
}

export interface UpdateProjectMilestoneVariables {
  readonly id: string;
  readonly milestoneId: string;
  readonly input: ProjectMilestoneUpdateInput;
}

export function useUpdateProjectMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, milestoneId, input }: UpdateProjectMilestoneVariables) =>
      projectsApi.updateProjectMilestone(id, milestoneId, input),
    onSuccess: (project, variables) => {
      client.setQueryData(projectsKeys.detail(variables.id), project);
      return invalidate(client, projectWriteKeys());
    },
  });
}

export interface RemoveProjectMilestoneVariables {
  readonly id: string;
  readonly milestoneId: string;
}

/** Apagar marco devolve as tarefas para "Sem marco" (2.6). */
export function useRemoveProjectMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, milestoneId }: RemoveProjectMilestoneVariables) =>
      projectsApi.removeProjectMilestone(id, milestoneId),
    onSuccess: (project, variables) => {
      client.setQueryData(projectsKeys.detail(variables.id), project);
      return invalidate(client, projectWriteKeys());
    },
  });
}

/* ------------------------------------------------------------------------------------------------
 * Status por cúpula (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

export function useCreateProjectStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: ProjectStatusCreateInput) => projectsApi.createProjectStatus(input),
    onSuccess: () => invalidate(client, [projectsKeys.statusesAll, ...projectWriteKeys()]),
  });
}

export interface UpdateProjectStatusVariables {
  readonly id: string;
  readonly cupolaId?: string;
  readonly input: ProjectStatusUpdateInput;
}

export function useUpdateProjectStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateProjectStatusVariables) =>
      projectsApi.updateProjectStatus(id, input),
    onSuccess: () => invalidate(client, [projectsKeys.statusesAll, ...projectWriteKeys()]),
  });
}

export interface DeleteProjectStatusVariables {
  readonly id: string;
  readonly moveTo?: string;
}

/** Com projeto no status, `moveTo` é obrigatório (2.3); o quadro e o arquivo são refeitos. */
export function useDeleteProjectStatus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, moveTo }: DeleteProjectStatusVariables) =>
      projectsApi.deleteProjectStatus(id, moveTo),
    onSuccess: () => invalidate(client, [projectsKeys.statusesAll, ...projectWriteKeys()]),
  });
}

export interface ReorderProjectStatusesVariables {
  readonly orderedIds: readonly string[];
  readonly cupolaId?: string;
}

export function useReorderProjectStatuses() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ orderedIds, cupolaId }: ReorderProjectStatusesVariables) =>
      projectsApi.reorderProjectStatuses(orderedIds, cupolaId),
    onSuccess: () =>
      invalidate(client, [projectsKeys.statusesAll, projectsKeys.all, agendaKeys.activity]),
  });
}

/* ------------------------------------------------------------------------------------------------
 * Bloco de tempo (seção 5.4)
 * ---------------------------------------------------------------------------------------------- */

export interface CreateTimeBlockVariables {
  readonly taskId: string;
  readonly input: TaskTimeBlockInput;
  /** Projeto da tarefa, quando a tela já sabe; refina a invalidação do detalhe (5.8). */
  readonly projectId?: string;
}

/** Criar bloco é escrita de tarefa e de evento: o feed e a Agenda do projeto mudam (2.7). */
export function useCreateTimeBlock() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, input }: CreateTimeBlockVariables) =>
      projectsApi.createTimeBlock(taskId, input),
    onSuccess: (_event, variables) => {
      const keys: QueryKey[] = [...taskWriteKeys(), agendaKeys.eventLists];
      if (variables.projectId !== undefined) keys.push(projectsKeys.detail(variables.projectId));
      return invalidate(client, keys);
    },
  });
}
