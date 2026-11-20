import type {
  GoalCheckinInput,
  GoalCreateInput,
  GoalMilestoneCreateInput,
  GoalMilestoneUpdateInput,
  GoalUpdateInput,
} from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as goalsApi from './goals.ts';
import type { GoalListRequest } from './goals.ts';

export const goalsKeys = {
  all: ['goals'] as const,
  lists: ['goals', 'list'] as const,
  list: (query: GoalListRequest) =>
    ['goals', 'list', query.status ?? null, query.includeArchived === true] as const,
  details: ['goals', 'item'] as const,
  detail: (id: string) => ['goals', 'item', id] as const,
  progress: (id: string) => ['goals', id, 'progress'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function goalWriteKeys(id?: string): QueryKey[] {
  return [
    goalsKeys.all,
    ...(id === undefined ? [] : [goalsKeys.detail(id), goalsKeys.progress(id)]),
    agendaKeys.activity,
    agendaKeys.search,
  ];
}

export function useGoals(query: GoalListRequest = {}) {
  return useQuery({
    queryKey: goalsKeys.list(query),
    queryFn: ({ signal }) => goalsApi.listGoals(query, signal),
  });
}

export function useGoal(id: string, enabled = true) {
  return useQuery({
    queryKey: goalsKeys.detail(id),
    queryFn: ({ signal }) => goalsApi.getGoal(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useGoalProgress(id: string, enabled = true) {
  return useQuery({
    queryKey: goalsKeys.progress(id),
    queryFn: ({ signal }) => goalsApi.getGoalProgress(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useCreateGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: GoalCreateInput) => goalsApi.createGoal(input),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export interface UpdateGoalVariables {
  readonly id: string;
  readonly input: GoalUpdateInput;
}

export function useUpdateGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateGoalVariables) => goalsApi.updateGoal(id, input),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(variables.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export function useArchiveGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.archiveGoal(id),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export function useUnarchiveGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.unarchiveGoal(id),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export function useCompleteGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.completeGoal(id),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export function useReopenGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.reopenGoal(id),
    onSuccess: (goal) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(goal.id));
    },
  });
}

export function useReorderGoals() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => goalsApi.reorderGoals(orderedIds),
    onSuccess: () => invalidate(client, [goalsKeys.lists, agendaKeys.activity]),
  });
}

export function useDeleteGoal() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => goalsApi.deleteGoal(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: goalsKeys.detail(id), exact: true });
      client.removeQueries({ queryKey: goalsKeys.progress(id), exact: true });
      return invalidate(client, [goalsKeys.all, agendaKeys.activity, agendaKeys.search]);
    },
  });
}

export interface AddGoalCheckinVariables {
  readonly id: string;
  readonly input: GoalCheckinInput;
}

export function useAddGoalCheckin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AddGoalCheckinVariables) => goalsApi.addGoalCheckin(id, input),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface RemoveGoalCheckinVariables {
  readonly id: string;
  readonly checkinId: string;
}

export function useRemoveGoalCheckin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, checkinId }: RemoveGoalCheckinVariables) =>
      goalsApi.removeGoalCheckin(id, checkinId),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface AddGoalMilestoneVariables {
  readonly id: string;
  readonly input: GoalMilestoneCreateInput;
}

export function useAddGoalMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AddGoalMilestoneVariables) => goalsApi.addGoalMilestone(id, input),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface UpdateGoalMilestoneVariables {
  readonly id: string;
  readonly milestoneId: string;
  readonly input: GoalMilestoneUpdateInput;
}

export function useUpdateGoalMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, milestoneId, input }: UpdateGoalMilestoneVariables) =>
      goalsApi.updateGoalMilestone(id, milestoneId, input),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface RemoveGoalMilestoneVariables {
  readonly id: string;
  readonly milestoneId: string;
}

export function useRemoveGoalMilestone() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, milestoneId }: RemoveGoalMilestoneVariables) =>
      goalsApi.removeGoalMilestone(id, milestoneId),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(goal.id), goal);
      return invalidate(client, goalWriteKeys(variables.id));
    },
  });
}

export interface ReorderGoalMilestonesVariables {
  readonly id: string;
  readonly orderedIds: readonly string[];
}

export function useReorderGoalMilestones() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, orderedIds }: ReorderGoalMilestonesVariables) =>
      goalsApi.reorderGoalMilestones(id, orderedIds),
    onSuccess: (goal, variables) => {
      client.setQueryData(goalsKeys.detail(variables.id), goal);
      return invalidate(client, [goalsKeys.all, agendaKeys.activity]);
    },
  });
}
