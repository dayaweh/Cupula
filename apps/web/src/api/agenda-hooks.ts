import {
  TASK_VIEWS,
  type AgendaFeed,
  type AgendaSourceId,
  type CalendarCreateInput,
  type CalendarUpdateInput,
  type EventCreateInput,
  type EventList,
  type EventMoveInput,
  type EventScopeQuery,
  type EventUpdateInput,
  type EventWriteResult,
  type RoutineCheckInput,
  type RoutineCreateInput,
  type RoutineDayStatus,
  type RoutineDetail,
  type RoutineStepsInput,
  type RoutineUpdateInput,
  type TaskCompleteInput,
  type TaskCompleteResult,
  type TaskCreateInput,
  type TaskDetail,
  type TaskFromChecklistInput,
  type TaskList,
  type TaskMoveInput,
  type TaskSummary,
  type TaskUpdateInput,
} from '@cupula/contracts';
import {
  keepPreviousData,
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import * as agendaApi from './agenda.ts';
import * as calendarApi from './calendar.ts';
import * as routinesApi from './routines.ts';
import * as tasksApi from './tasks.ts';
import type { EventListRequest } from './calendar.ts';
import type { TaskListRequest } from './tasks.ts';

/**
 * Hooks da agenda: feed, calendários, eventos, tarefas e rotinas (contrato da fase 2, 5.7).
 *
 * Regra de cache: não existe invalidação global. Cada mutação invalida só o que mudou:
 * - **mover um evento** invalida a janela visível (`['agenda', from, to]`) e o detalhe do evento
 *   (`['events', id]`), nada mais (5.7);
 * - **concluir uma tarefa** invalida as views de tarefa **e** a agenda do dia, porque a tarefa
 *   aparece nas duas (5.7);
 * - o feed é uma consulta infinita por janela: trocar de período mantém os itens anteriores na
 *   tela (`keepPreviousData`) enquanto o intervalo novo chega (7.5).
 *
 * Este arquivo é o único lugar com React: `calendar.ts`, `tasks.ts`, `routines.ts` e `agenda.ts`
 * são clientes puros.
 */

/** Tamanho de página do feed e das listas por cursor; o teto do servidor é 100. */
export const AGENDA_PAGE_SIZE = 100;

/** Intervalo visível na grade, em milissegundos UTC. */
export interface AgendaWindow {
  readonly from: number;
  readonly to: number;
}

const FIRST_PAGE: string | undefined = undefined;

/** Fontes na chave de cache: fora de ordem seria uma chave por permutação, então ordena. */
function sourcesKey(sources: readonly AgendaSourceId[] | undefined): string | null {
  return sources === undefined || sources.length === 0 ? null : [...sources].sort().join(',');
}

export const agendaKeys = {
  /** `['agenda', from, to, sources]`: uma chave por janela visível (5.7). */
  feed: (window: AgendaWindow, sources?: readonly AgendaSourceId[]) =>
    ['agenda', window.from, window.to, sourcesKey(sources)] as const,
  /** Prefixo de todas as janelas carregadas. */
  feeds: ['agenda'] as const,
  /** Fora do prefixo de feeds de propósito: a identidade das fontes quase nunca muda. */
  sources: ['agenda-sources'] as const,
  calendars: ['calendars'] as const,
  /**
   * `['events', id]`: detalhe da série, separado das listas. A regra de cache da 5.7 escreve
   * `['event', id]`; vale a lista de chaves da mesma seção, que usa o plural como as listas.
   */
  event: (id: string) => ['events', id] as const,
  eventList: (query: EventListRequest) =>
    ['events', 'list', query.from, query.to, query.calendarId ?? null] as const,
  /** Prefixo de todas as listas de evento. */
  eventLists: ['events', 'list'] as const,
  /** `['tasks', view, ...]`: uma chave por view e filtros (5.7). */
  tasks: (query: TaskListRequest) =>
    [
      'tasks',
      query.view,
      query.date ?? null,
      query.tagId ?? null,
      query.pageId ?? null,
      query.parentId ?? null,
    ] as const,
  tasksToday: (date: string | null) => ['tasks', 'today-block', date] as const,
  task: (id: string) => ['tasks', 'item', id] as const,
  /** Prefixo de tudo que é tarefa. */
  tasksAll: ['tasks'] as const,
  /** `['routines']`: a lista curta com passos; o dia e o detalhe ficam abaixo dela (5.7). */
  routines: ['routines'] as const,
  routine: (id: string) => ['routines', id] as const,
  routineDay: (date: string | null) => ['routines', 'day', date] as const,
  routineDays: ['routines', 'day'] as const,
  activity: ['activity'] as const,
  search: ['search'] as const,
  /**
   * Prefixo de Projetos (fase 6, 5.8): a escrita de tarefa muda o progresso e os contadores
   * do projeto, então invalida o quadro, a lista, o detalhe e a Agenda do projeto de uma vez.
   */
  projects: ['projects'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

/**
 * Janelas do feed afetadas por uma escrita: só a informada, ou todas as carregadas quando quem
 * chamou não sabe qual é (criar um evento pode cair fora da janela aberta).
 */
function feedKeys(window: AgendaWindow | undefined): QueryKey[] {
  return window === undefined ? [agendaKeys.feeds] : [['agenda', window.from, window.to]];
}

/** As cinco views de tarefa e o bloco de Hoje, sem tocar no resto do cache. */
function taskViewKeys(): QueryKey[] {
  return [...TASK_VIEWS.map((view): QueryKey => ['tasks', view]), ['tasks', 'today-block']];
}

/** Escritas de tarefa mexem nas listas e na agenda do dia (a tarefa aparece nas duas). */
function taskWriteKeys(window: AgendaWindow | undefined, id?: string): QueryKey[] {
  return [
    ...taskViewKeys(),
    ...(id === undefined ? [] : [agendaKeys.task(id)]),
    // O progresso e os contadores do projeto são derivados das tarefas (fase 6, 5.8).
    agendaKeys.projects,
    ...feedKeys(window),
  ];
}

/* ------------------------------------------------------------------------------------------------
 * Feed e fontes (seção 5.1)
 * ---------------------------------------------------------------------------------------------- */

/** Feed da janela visível: um item por ocorrência de evento, tarefa, rotina e lembrete. */
export function useAgendaFeed(
  window: AgendaWindow,
  sources?: readonly AgendaSourceId[],
  enabled = true,
) {
  return useInfiniteQuery({
    queryKey: agendaKeys.feed(window, sources),
    queryFn: ({ pageParam, signal }) =>
      agendaApi.getAgendaFeed(
        {
          from: window.from,
          to: window.to,
          limit: AGENDA_PAGE_SIZE,
          ...(sources === undefined || sources.length === 0 ? {} : { sources: [...sources] }),
          ...(pageParam === undefined ? {} : { cursor: pageParam }),
        },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // A grade anterior fica na tela enquanto o período novo carrega (7.5).
    placeholderData: keepPreviousData,
    enabled: enabled && window.to > window.from,
  });
}

/** Identidade visual das fontes, para a legenda da grade e a barra lateral. */
export function useAgendaSources() {
  return useQuery({
    queryKey: agendaKeys.sources,
    queryFn: ({ signal }) => agendaApi.getAgendaSources(signal),
    staleTime: Infinity,
  });
}

/** Todos os itens do feed de uma vez: atalho para a Início e a visão de agenda. */
export function selectAgendaItems(data: { pages: readonly AgendaFeed[] } | undefined) {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

/** Itens das listas de evento já carregadas, na ordem das páginas. */
export function selectEventItems(data: { pages: readonly EventList[] } | undefined) {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

/** Itens das listas de tarefa já carregadas, na ordem das páginas. */
export function selectTaskItems(data: { pages: readonly TaskList[] } | undefined) {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

/* ------------------------------------------------------------------------------------------------
 * Calendários (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

export function useCalendars() {
  return useQuery({
    queryKey: agendaKeys.calendars,
    queryFn: ({ signal }) => calendarApi.listCalendars(signal),
  });
}

export function useCreateCalendar() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CalendarCreateInput) => calendarApi.createCalendar(input),
    onSuccess: () => invalidate(client, [agendaKeys.calendars, agendaKeys.activity]),
  });
}

export interface UpdateCalendarVariables {
  readonly id: string;
  readonly input: CalendarUpdateInput;
}

/** Cor e visibilidade mudam os chips da grade: as janelas do feed também são refeitas. */
export function useUpdateCalendar() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateCalendarVariables) => calendarApi.updateCalendar(id, input),
    onSuccess: () =>
      invalidate(client, [agendaKeys.calendars, agendaKeys.feeds, agendaKeys.activity]),
  });
}

export function useDeleteCalendar() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => calendarApi.deleteCalendar(id),
    onSuccess: () => invalidate(client, [agendaKeys.calendars, agendaKeys.activity]),
  });
}

export function useReorderCalendars() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => calendarApi.reorderCalendars(orderedIds),
    onSuccess: () => invalidate(client, [agendaKeys.calendars, agendaKeys.activity]),
  });
}

/* ------------------------------------------------------------------------------------------------
 * Eventos (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /events`: resumos da série por faixa, para a lista lateral e a busca de conflito. */
export function useEvents(query: EventListRequest, enabled = true) {
  return useInfiniteQuery({
    queryKey: agendaKeys.eventList(query),
    queryFn: ({ pageParam, signal }) =>
      calendarApi.listEvents(
        pageParam === undefined ? query : { ...query, cursor: pageParam },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Detalhe da série com as exceções da janela (ou de uma ocorrência só). */
export function useEvent(id: string, options: calendarApi.GetEventOptions = {}) {
  return useQuery({
    queryKey: agendaKeys.event(id),
    queryFn: ({ signal }) => calendarApi.getEvent(id, options, signal),
    enabled: id.length > 0,
  });
}

export interface CreateEventVariables {
  readonly input: EventCreateInput;
  /** Janela aberta na grade; sem ela, todas as janelas carregadas são refeitas. */
  readonly window?: AgendaWindow;
}

export function useCreateEvent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ input }: CreateEventVariables) => calendarApi.createEvent(input),
    onSuccess: (_event, variables) =>
      invalidate(client, [
        ...feedKeys(variables.window),
        agendaKeys.eventLists,
        agendaKeys.activity,
        agendaKeys.search,
      ]),
  });
}

export interface UpdateEventVariables {
  readonly id: string;
  readonly input: EventUpdateInput;
  readonly window?: AgendaWindow;
}

/**
 * Editar a série. Em `scope=following` o servidor divide a série e devolve `split`: as duas
 * séries são refeitas, mais a janela visível.
 */
export function useUpdateEvent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateEventVariables): Promise<EventWriteResult> =>
      calendarApi.updateEvent(id, input),
    onSuccess: (result, variables) => {
      const keys: QueryKey[] = [
        ...feedKeys(variables.window),
        agendaKeys.event(variables.id),
        agendaKeys.eventLists,
        agendaKeys.activity,
        agendaKeys.search,
      ];
      if (result.split !== null) {
        keys.push(
          agendaKeys.event(result.split.oldEventId),
          agendaKeys.event(result.split.newEventId),
        );
      }
      return invalidate(client, keys);
    },
  });
}

export interface MoveEventVariables {
  readonly id: string;
  readonly input: EventMoveInput;
  /** Janela visível na grade: é a **única** janela refeita (5.7). */
  readonly window?: AgendaWindow;
}

/**
 * Arrastar ou redimensionar (2.8 e 5.7). Não há texto digitado a perder: o `409` sobe como
 * `EventConflictError` e o cache não é tocado, para a grade recarregar do servidor.
 */
export function useMoveEvent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: MoveEventVariables) => calendarApi.moveEvent(id, input),
    onSuccess: (_result, variables) =>
      invalidate(client, [...feedKeys(variables.window), agendaKeys.event(variables.id)]),
  });
}

export interface DuplicateEventVariables {
  readonly id: string;
  /** Instante da ocorrência que vira evento único. */
  readonly occurrence: number;
  readonly window?: AgendaWindow;
}

export function useDuplicateEvent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, occurrence }: DuplicateEventVariables) =>
      calendarApi.duplicateEvent(id, { occurrence }),
    onSuccess: (_event, variables) =>
      invalidate(client, [
        ...feedKeys(variables.window),
        agendaKeys.eventLists,
        agendaKeys.activity,
      ]),
  });
}

export interface DeleteEventVariables {
  readonly id: string;
  readonly query: EventScopeQuery;
  readonly window?: AgendaWindow;
}

/** Apagar "só este", "este e os próximos" ou "todos" (2.10), com a janela refeita. */
export function useDeleteEvent() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, query }: DeleteEventVariables) => calendarApi.deleteEvent(id, query),
    onSuccess: (result, variables) => {
      client.removeQueries({ queryKey: agendaKeys.event(variables.id), exact: true });
      const keys: QueryKey[] = [
        ...feedKeys(variables.window),
        agendaKeys.eventLists,
        agendaKeys.activity,
        agendaKeys.search,
      ];
      if (result.split !== null) keys.push(agendaKeys.event(result.split.newEventId));
      return invalidate(client, keys);
    },
  });
}

/** Lembretes do evento (2.11): só o detalhe muda; a grade não mostra o aviso. */
export function useSetEventReminders() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, minutes }: { id: string; minutes: readonly number[] }) =>
      calendarApi.setEventReminders(id, { minutes: [...minutes] }),
    onSuccess: (event) => client.setQueryData(agendaKeys.event(event.id), event),
  });
}

/** Liga ou desliga a nota do evento (2.13). */
export function useLinkEventPage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, pageId }: { id: string; pageId: string | null }) =>
      calendarApi.linkEventPage(id, { pageId }),
    onSuccess: (event) => {
      client.setQueryData(agendaKeys.event(event.id), event);
      return invalidate(client, [agendaKeys.feeds, agendaKeys.activity]);
    },
  });
}

/* ------------------------------------------------------------------------------------------------
 * Tarefas (seção 5.3)
 * ---------------------------------------------------------------------------------------------- */

export function useTasks(query: TaskListRequest, enabled = true) {
  return useInfiniteQuery({
    queryKey: agendaKeys.tasks(query),
    queryFn: ({ pageParam, signal }) =>
      tasksApi.listTasks(pageParam === undefined ? query : { ...query, cursor: pageParam }, signal),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Bloco "Hoje" da tela de tarefas e da Início: hoje e atrasadas em uma consulta. */
export function useTodayTasks(date?: string) {
  return useQuery({
    queryKey: agendaKeys.tasksToday(date ?? null),
    queryFn: ({ signal }) => tasksApi.listTodayTasks(date, signal),
  });
}

export function useTask(id: string) {
  return useQuery({
    queryKey: agendaKeys.task(id),
    queryFn: ({ signal }) => tasksApi.getTask(id, signal),
    enabled: id.length > 0,
  });
}

export interface CreateTaskVariables {
  readonly input: TaskCreateInput;
  readonly window?: AgendaWindow;
}

export function useCreateTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ input }: CreateTaskVariables) => tasksApi.createTask(input),
    onSuccess: (_task, variables) =>
      invalidate(client, [
        ...taskWriteKeys(variables.window),
        agendaKeys.activity,
        agendaKeys.search,
      ]),
  });
}

export interface UpdateTaskVariables {
  readonly id: string;
  readonly input: TaskUpdateInput;
  readonly window?: AgendaWindow;
}

export function useUpdateTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateTaskVariables) => tasksApi.updateTask(id, input),
    onSuccess: (task, variables) => {
      client.setQueryData(agendaKeys.task(task.id), task);
      return invalidate(client, taskWriteKeys(variables.window, task.id));
    },
  });
}

export interface CompleteTaskVariables {
  readonly id: string;
  readonly input: TaskCompleteInput;
  /** Agenda do dia aberta; a tarefa aparece nela **e** nas listas (5.7). */
  readonly window?: AgendaWindow;
}

/**
 * Concluir grava o histórico e, em tarefa recorrente, rola a data: a tarefa aparece na lista e
 * na agenda do dia, então as duas são refeitas.
 */
export function useCompleteTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: CompleteTaskVariables): Promise<TaskCompleteResult> =>
      tasksApi.completeTask(id, input),
    onSuccess: (result, variables) => {
      client.setQueryData(agendaKeys.task(result.task.id), result.task);
      return invalidate(client, taskWriteKeys(variables.window, result.task.id));
    },
  });
}

export function useReopenTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: TaskCompleteInput }) =>
      tasksApi.reopenTask(id, input),
    onSuccess: (task: TaskDetail) => {
      client.setQueryData(agendaKeys.task(task.id), task);
      return invalidate(client, taskWriteKeys(undefined, task.id));
    },
  });
}

export interface MoveTaskVariables {
  readonly id: string;
  readonly input: TaskMoveInput;
  readonly window?: AgendaWindow;
}

/** Reordenar muda a posição dentro da lista: as views são refeitas, a agenda não. */
export function useMoveTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: MoveTaskVariables) => tasksApi.moveTask(id, input),
    onSuccess: (task: TaskSummary) => {
      const cached = client.getQueryData<TaskDetail>(agendaKeys.task(task.id));
      if (cached !== undefined) {
        client.setQueryData(agendaKeys.task(task.id), { ...cached, ...task });
      }
      return invalidate(client, [...taskViewKeys(), agendaKeys.projects]);
    },
  });
}

/** Liga ou desliga a nota da tarefa (2.13). */
export function useLinkTaskPage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, pageId }: { id: string; pageId: string | null }) =>
      tasksApi.linkTaskPage(id, { pageId }),
    onSuccess: (task) => {
      client.setQueryData(agendaKeys.task(task.id), task);
      return invalidate(client, [agendaKeys.tasksAll, agendaKeys.projects, agendaKeys.activity]);
    },
  });
}

/** Item de checklist da nota vira tarefa ligada a ela (2.13). */
export function useCreateTaskFromChecklist() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: TaskFromChecklistInput) => tasksApi.createTaskFromChecklist(input),
    onSuccess: (task) => {
      client.setQueryData(agendaKeys.task(task.id), task);
      return invalidate(client, [
        ...taskWriteKeys(undefined),
        agendaKeys.activity,
        agendaKeys.search,
      ]);
    },
  });
}

export function useDeleteTask() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => tasksApi.deleteTask(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: agendaKeys.task(id), exact: true });
      return invalidate(client, [
        ...taskWriteKeys(undefined),
        agendaKeys.activity,
        agendaKeys.search,
      ]);
    },
  });
}

/* ------------------------------------------------------------------------------------------------
 * Rotinas (seção 5.4)
 * ---------------------------------------------------------------------------------------------- */

export function useRoutines() {
  return useQuery({
    queryKey: agendaKeys.routines,
    queryFn: ({ signal }) => routinesApi.listRoutines(signal),
  });
}

/** As rotinas ativas de um dia com o estado dos passos (`total`, `checked`, `done`). */
export function useRoutineDay(date?: string) {
  return useQuery({
    queryKey: agendaKeys.routineDay(date ?? null),
    queryFn: ({ signal }) => routinesApi.listRoutineDay(date, signal),
  });
}

export function useRoutine(id: string) {
  return useQuery({
    queryKey: agendaKeys.routine(id),
    queryFn: ({ signal }) => routinesApi.getRoutine(id, signal),
    enabled: id.length > 0,
  });
}

export interface CreateRoutineVariables {
  readonly input: RoutineCreateInput;
  readonly window?: AgendaWindow;
}

export function useCreateRoutine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ input }: CreateRoutineVariables) => routinesApi.createRoutine(input),
    onSuccess: (_routine, variables) =>
      invalidate(client, [
        agendaKeys.routines,
        ...feedKeys(variables.window),
        agendaKeys.activity,
        agendaKeys.search,
      ]),
  });
}

export interface UpdateRoutineVariables {
  readonly id: string;
  readonly input: RoutineUpdateInput;
  readonly window?: AgendaWindow;
}

export function useUpdateRoutine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateRoutineVariables) => routinesApi.updateRoutine(id, input),
    onSuccess: (routine: RoutineDetail, variables) => {
      client.setQueryData(agendaKeys.routine(routine.id), routine);
      return invalidate(client, [
        agendaKeys.routines,
        agendaKeys.routineDays,
        ...feedKeys(variables.window),
        agendaKeys.activity,
      ]);
    },
  });
}

export interface ReplaceRoutineStepsVariables {
  readonly id: string;
  readonly input: RoutineStepsInput;
  readonly window?: AgendaWindow;
}

/** A lista completa de passos, na ordem final; o dia e a grade contam passos. */
export function useReplaceRoutineSteps() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: ReplaceRoutineStepsVariables) =>
      routinesApi.replaceRoutineSteps(id, input),
    onSuccess: (routine: RoutineDetail, variables) => {
      client.setQueryData(agendaKeys.routine(routine.id), routine);
      return invalidate(client, [
        agendaKeys.routines,
        agendaKeys.routineDays,
        ...feedKeys(variables.window),
        agendaKeys.activity,
      ]);
    },
  });
}

export interface CheckRoutineStepVariables {
  readonly id: string;
  readonly input: RoutineCheckInput;
  readonly window?: AgendaWindow;
}

/**
 * Marcar um passo num dia: o dia é refeito e a grade do dia também, porque o item da rotina
 * mostra `checkedSteps`/`totalSteps`.
 */
export function useCheckRoutineStep() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: CheckRoutineStepVariables): Promise<RoutineDayStatus> =>
      routinesApi.checkRoutineStep(id, input),
    onSuccess: (_status, variables) =>
      invalidate(client, [agendaKeys.routineDays, ...feedKeys(variables.window)]),
  });
}

export function useDeleteRoutine() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => routinesApi.deleteRoutine(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: agendaKeys.routine(id), exact: true });
      return invalidate(client, [
        agendaKeys.routines,
        agendaKeys.feeds,
        agendaKeys.activity,
        agendaKeys.search,
      ]);
    },
  });
}
