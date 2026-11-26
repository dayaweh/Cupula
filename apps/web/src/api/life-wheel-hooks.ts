import type { LifeWheelSaveInput, LifeWheelWithDreams } from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as lifeWheelApi from './life-wheel.ts';

export const lifeWheelKeys = {
  all: ['life-wheel'] as const,
  range: (from: string, to: string) => ['life-wheel', 'range', from, to] as const,
  month: (month: string) => ['life-wheel', 'month', month] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

export function useLifeWheel(from: string, to: string, enabled = true) {
  return useQuery({
    queryKey: lifeWheelKeys.range(from, to),
    queryFn: ({ signal }) => lifeWheelApi.listLifeWheel(from, to, signal),
    enabled,
  });
}

export function useLifeWheelMonth(month: string, enabled = true) {
  return useQuery({
    queryKey: lifeWheelKeys.month(month),
    queryFn: ({ signal }) => lifeWheelApi.listLifeWheel(month, month, signal),
    enabled,
  });
}

export interface SaveLifeWheelVariables {
  readonly month: string;
  readonly input: LifeWheelSaveInput;
}

export function useSaveLifeWheel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ month, input }: SaveLifeWheelVariables) =>
      lifeWheelApi.saveLifeWheelMonth(month, input),
    onSuccess: (saved) => {
      client.setQueryData<LifeWheelWithDreams>(lifeWheelKeys.month(saved.month), (current) => ({
        items: [saved],
        dreamCounts: current?.dreamCounts ?? [],
      }));
      return invalidate(client, [lifeWheelKeys.all, agendaKeys.activity]);
    },
  });
}
