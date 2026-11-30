import {
  AGENDA_LIMITS,
  TASK_VIEWS,
  type AgendaFeed,
  type AgendaOccurrence,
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

export const AGENDA_PAGE_SIZE = 100;

export const AGENDA_GRID_MAX_PAGES = Math.ceil(AGENDA_LIMITS.items / AGENDA_PAGE_SIZE);

export interface AgendaGridFeed {
  readonly items: readonly AgendaOccurrence[];
  readonly truncated: boolean;
}

export interface AgendaWindow {
  readonly from: number;
  readonly to: number;
}

const FIRST_PAGE: string | undefined = undefined;

function sourcesKey(sources: readonly AgendaSourceId[] | undefined): string | null {
  return sources === undefined || sources.length === 0 ? null : [...sources].sort().join(',');
}

export const agendaKeys = {
  feed: (window: AgendaWindow, sources?: readonly AgendaSourceId[]) =>
    ['agenda', window.from, window.to, sourcesKey(sources)] as const,
  gridFeed: (window: AgendaWindow, sources?: readonly AgendaSourceId[]) =>
    ['agenda', window.from, window.to, sourcesKey(sources), 'grid'] as const,
  feeds: ['agenda'] as const,
  sources: ['agenda-sources'] as const,
  calendars: ['calendars'] as const,
  event: (id: string) => ['events', id] as const,
  eventList: (query: EventListRequest) =>
    ['events', 'list', query.from, query.to, query.calendarId ?? null] as const,
  eventLists: ['events', 'list'] as const,
  tasks: (query: TaskListRequest) =>
    [
      'tasks',
      query.view,
      query.date ?? null,
      query.tagId ?? null,
      query.pageId ?? null,
      query.parentId ?? null,
      query.focusWeek ?? null,
      query.q ?? null,
    ] as const,
  tasksToday: (date: string | null) => ['tasks', 'today-block', date] as const,
  task: (id: string) => ['tasks', 'item', id] as const,
  tasksAll: ['tasks'] as const,
  routines: ['routines'] as const,
  routine: (id: string) => ['routines', id] as const,
  routineDay: (date: string | null) => ['routines', 'day', date] as const,
  routineDays: ['routines', 'day'] as const,
  activity: ['activity'] as const,
  search: ['search'] as const,
  projects: ['projects'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function feedKeys(window: AgendaWindow | undefined): QueryKey[] {
  return window === undefined ? [agendaKeys.feeds] : [['agenda', window.from, window.to]];
}

function taskViewKeys(): QueryKey[] {
  return [...TASK_VIEWS.map((view): QueryKey => ['tasks', view]), ['tasks', 'today-block']];
}

function taskWriteKeys(window: AgendaWindow | undefined, id?: string): QueryKey[] {
  return [
    ...taskViewKeys(),
    ...(id === undefined ? [] : [agendaKeys.task(id)]),
    agendaKeys.projects,
    ...feedKeys(window),
  ];
}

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
    placeholderData: keepPreviousData,
    enabled: enabled && window.to > window.from,
  });
}

export function useAgendaGridFeed(
  window: AgendaWindow,
  sources?: readonly AgendaSourceId[],
  enabled = true,
) {
  return useQuery({
    queryKey: agendaKeys.gridFeed(window, sources),
    queryFn: async ({ signal }) => {
      const items: AgendaOccurrence[] = [];
      let truncated = false;
      let cursor: string | undefined;
      for (let page = 0; page < AGENDA_GRID_MAX_PAGES; page += 1) {
        const feed = await agendaApi.getAgendaFeed(
          {
            from: window.from,
            to: window.to,
            limit: AGENDA_PAGE_SIZE,
            ...(sources === undefined || sources.length === 0 ? {} : { sources: [...sources] }),
            ...(cursor === undefined ? {} : { cursor }),
          },
          signal,
        );
        items.push(...feed.items);
        truncated = truncated || feed.truncated;
        if (feed.nextCursor === null) break;
        cursor = feed.nextCursor;
        if (page === AGENDA_GRID_MAX_PAGES - 1) truncated = true;
      }
      return { items, truncated };
    },
    placeholderData: keepPreviousData,
    enabled: enabled && window.to > window.from,
  });
}

export function useAgendaSources() {
  return useQuery({
    queryKey: agendaKeys.sources,
    queryFn: ({ signal }) => agendaApi.getAgendaSources(signal),
    staleTime: Infinity,
  });
}

export function selectAgendaItems(data: { pages: readonly AgendaFeed[] } | undefined) {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

export function selectEventItems(data: { pages: readonly EventList[] } | undefined) {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

export function selectTaskItems(data: { pages: readonly TaskList[] } | undefined) {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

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

export function useEvent(id: string, options: calendarApi.GetEventOptions = {}) {
  return useQuery({
    queryKey: agendaKeys.event(id),
    queryFn: ({ signal }) => calendarApi.getEvent(id, options, signal),
    enabled: id.length > 0,
  });
}

export interface CreateEventVariables {
  readonly input: EventCreateInput;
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
  readonly window?: AgendaWindow;
}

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

export function useSetEventReminders() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, minutes }: { id: string; minutes: readonly number[] }) =>
      calendarApi.setEventReminders(id, { minutes: [...minutes] }),
    onSuccess: (event) => client.setQueryData(agendaKeys.event(event.id), event),
  });
}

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
  readonly window?: AgendaWindow;
}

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

export function useRoutines() {
  return useQuery({
    queryKey: agendaKeys.routines,
    queryFn: ({ signal }) => routinesApi.listRoutines(signal),
  });
}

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
