import type {
  HabitCreateInput,
  HabitToday,
  HabitTodayItem,
  HabitUpdateInput,
  HabitWeekProgress,
} from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as habitsApi from './habits.ts';
import type { HabitStatsRequest } from './habits.ts';
import { goalsKeys } from './goals-hooks.ts';

export const habitsKeys = {
  all: ['habits'] as const,
  lists: ['habits', 'list'] as const,
  list: (includeArchived: boolean) => ['habits', 'list', includeArchived] as const,
  todayAll: ['habits', 'today'] as const,
  today: (day: string) => ['habits', 'today', day] as const,
  details: ['habits', 'item'] as const,
  detail: (id: string) => ['habits', 'item', id] as const,
  statsAll: (id: string) => ['habits', id, 'stats'] as const,
  stats: (id: string, query: HabitStatsRequest) =>
    ['habits', id, 'stats', query.from, query.to, query.bucket ?? 'day'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function habitWriteKeys(id?: string): QueryKey[] {
  return [
    habitsKeys.all,
    ...(id === undefined ? [] : [habitsKeys.detail(id)]),
    agendaKeys.feeds,
    goalsKeys.all,
    agendaKeys.activity,
    agendaKeys.search,
  ];
}

function habitLogKeys(id: string): QueryKey[] {
  return [habitsKeys.todayAll, habitsKeys.statsAll(id), agendaKeys.feeds, goalsKeys.all];
}

export function useHabits(includeArchived = false) {
  return useQuery({
    queryKey: habitsKeys.list(includeArchived),
    queryFn: ({ signal }) => habitsApi.listHabits(includeArchived, signal),
  });
}

export function useHabitToday(day: string) {
  return useQuery({
    queryKey: habitsKeys.today(day),
    queryFn: ({ signal }) => habitsApi.listHabitToday(day, signal),
  });
}

export function useHabit(id: string, enabled = true) {
  return useQuery({
    queryKey: habitsKeys.detail(id),
    queryFn: ({ signal }) => habitsApi.getHabit(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useHabitStats(id: string, query: HabitStatsRequest, enabled = true) {
  return useQuery({
    queryKey: habitsKeys.stats(id, query),
    queryFn: ({ signal }) => habitsApi.getHabitStats(id, query, signal),
    enabled: enabled && id.length > 0,
  });
}

export function isHabitDone(
  kind: HabitTodayItem['kind'],
  target: number | null,
  value: number,
): boolean {
  if (kind === 'check') return value >= 1;
  return target !== null && value >= target;
}

export function shiftWeekProgress(
  week: HabitWeekProgress,
  wasDone: boolean,
  done: boolean,
): HabitWeekProgress {
  if (wasDone === done) return week;
  return { ...week, done: Math.min(7, Math.max(0, week.done + (done ? 1 : -1))) };
}

export function applyHabitValue(today: HabitToday, habitId: string, value: number): HabitToday {
  const items = today.items.map((item) => {
    if (item.habitId !== habitId) return item;
    const done = isHabitDone(item.kind, item.target, value);
    return {
      ...item,
      value,
      done,
      week: shiftWeekProgress(item.week, item.done, done),
    };
  });
  return { ...today, items };
}

export function applyHabitIncrement(today: HabitToday, habitId: string, delta: number): HabitToday {
  const item = today.items.find((entry) => entry.habitId === habitId);
  if (item === undefined) return today;
  return applyHabitValue(today, habitId, Math.max(0, item.value + delta));
}

interface HabitLogSnapshot {
  readonly key: QueryKey;
  readonly previous: HabitToday;
}

interface HabitLogContext {
  readonly snapshots: readonly HabitLogSnapshot[];
}

function snapshotsOfDay(client: QueryClient, day: string): HabitLogSnapshot[] {
  const snapshots: HabitLogSnapshot[] = [];
  for (const [key, data] of client.getQueriesData<HabitToday>({
    queryKey: habitsKeys.todayAll,
  })) {
    if (data !== undefined && data.day === day) snapshots.push({ key, previous: data });
  }
  return snapshots;
}

function useHabitLogMutation<TVariables extends { readonly habitId: string; readonly day: string }>(
  mutationFn: (variables: TVariables) => Promise<unknown>,
  optimistic: (today: HabitToday, variables: TVariables) => HabitToday,
) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    onMutate: async (variables: TVariables): Promise<HabitLogContext> => {
      const key = habitsKeys.today(variables.day);
      await client.cancelQueries({ queryKey: key });
      const snapshots = snapshotsOfDay(client, variables.day);
      for (const snapshot of snapshots) {
        client.setQueryData<HabitToday>(snapshot.key, optimistic(snapshot.previous, variables));
      }
      return { snapshots };
    },
    onError: (
      _error: unknown,
      _variables: TVariables,
      context: HabitLogContext | undefined,
    ): void => {
      for (const snapshot of context?.snapshots ?? []) {
        client.setQueryData(snapshot.key, snapshot.previous);
      }
    },
    onSettled: (_result: unknown, _error: unknown, variables: TVariables): Promise<unknown> =>
      invalidate(client, habitLogKeys(variables.habitId)),
  });
}

export interface SetHabitLogVariables {
  readonly habitId: string;
  readonly day: string;
  readonly value: number;
}

export function useSetHabitLog() {
  return useHabitLogMutation<SetHabitLogVariables>(
    (variables) =>
      habitsApi.setHabitLog(variables.habitId, variables.day, { value: variables.value }),
    (today, variables) => applyHabitValue(today, variables.habitId, variables.value),
  );
}

export interface IncrementHabitLogVariables {
  readonly habitId: string;
  readonly day: string;
  readonly delta: number;
}

export function useIncrementHabitLog() {
  return useHabitLogMutation<IncrementHabitLogVariables>(
    (variables) =>
      habitsApi.incrementHabitLog(variables.habitId, variables.day, {
        delta: variables.delta,
      }),
    (today, variables) => applyHabitIncrement(today, variables.habitId, variables.delta),
  );
}

export interface ClearHabitLogVariables {
  readonly habitId: string;
  readonly day: string;
}

export function useClearHabitLog() {
  return useHabitLogMutation<ClearHabitLogVariables>(
    (variables) => habitsApi.clearHabitLog(variables.habitId, variables.day),
    (today, variables) => applyHabitValue(today, variables.habitId, 0),
  );
}

export function useCreateHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: HabitCreateInput) => habitsApi.createHabit(input),
    onSuccess: (habit) => {
      client.setQueryData(habitsKeys.detail(habit.id), habit);
      return invalidate(client, habitWriteKeys(habit.id));
    },
  });
}

export interface UpdateHabitVariables {
  readonly id: string;
  readonly input: HabitUpdateInput;
}

export function useUpdateHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateHabitVariables) => habitsApi.updateHabit(id, input),
    onSuccess: (habit, variables) => {
      client.setQueryData(habitsKeys.detail(variables.id), habit);
      return invalidate(client, habitWriteKeys(habit.id));
    },
  });
}

export function useArchiveHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => habitsApi.archiveHabit(id),
    onSuccess: (habit) => {
      client.setQueryData(habitsKeys.detail(habit.id), habit);
      return invalidate(client, habitWriteKeys(habit.id));
    },
  });
}

export function useUnarchiveHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => habitsApi.unarchiveHabit(id),
    onSuccess: (habit) => {
      client.setQueryData(habitsKeys.detail(habit.id), habit);
      return invalidate(client, habitWriteKeys(habit.id));
    },
  });
}

export function useReorderHabits() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => habitsApi.reorderHabits(orderedIds),
    onSuccess: () => invalidate(client, [habitsKeys.lists, agendaKeys.activity]),
  });
}

export function useDeleteHabit() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => habitsApi.deleteHabit(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: habitsKeys.detail(id), exact: true });
      return invalidate(client, habitWriteKeys(id));
    },
  });
}
