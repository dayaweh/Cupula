import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as focusApi from './focus.ts';

export const focusKeys = {
  all: ['focus'] as const,
  list: (weekStart?: string) => ['focus', 'list', weekStart ?? null] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

export function useFocus(weekStart?: string, enabled = true) {
  return useQuery({
    queryKey: focusKeys.list(weekStart),
    queryFn: ({ signal }) => focusApi.listFocus(weekStart, signal),
    enabled,
  });
}

export interface MarkFocusVariables {
  readonly taskId: string;
  readonly weekStart: string;
}

export function useMarkFocus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, weekStart }: MarkFocusVariables) =>
      focusApi.markTaskFocus(taskId, { weekStart }),
    onSuccess: () => invalidate(client, [focusKeys.all, agendaKeys.tasksAll]),
  });
}

export function useUnmarkFocus() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ taskId, weekStart }: MarkFocusVariables) =>
      focusApi.unmarkTaskFocus(taskId, weekStart),
    onSuccess: () => invalidate(client, [focusKeys.all, agendaKeys.tasksAll]),
  });
}
