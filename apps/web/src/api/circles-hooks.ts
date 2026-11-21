import type { CircleCreateInput, CircleUpdateInput } from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import * as circlesApi from './circles.ts';

export const circlesKeys = {
  all: ['circles'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function circleWriteKeys(): QueryKey[] {
  return [circlesKeys.all, ['people']];
}

export function useCircles() {
  return useQuery({
    queryKey: circlesKeys.all,
    queryFn: ({ signal }) => circlesApi.listCircles(signal),
  });
}

export function useCreateCircle() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CircleCreateInput) => circlesApi.createCircle(input),
    onSuccess: () => invalidate(client, circleWriteKeys()),
  });
}

export interface UpdateCircleVariables {
  readonly id: string;
  readonly input: CircleUpdateInput;
}

export function useUpdateCircle() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateCircleVariables) => circlesApi.updateCircle(id, input),
    onSuccess: () => invalidate(client, circleWriteKeys()),
  });
}

export function useDeleteCircle() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => circlesApi.deleteCircle(id),
    onSuccess: () => invalidate(client, circleWriteKeys()),
  });
}

export function useReorderCircles() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (orderedIds: readonly string[]) => circlesApi.reorderCircles(orderedIds),
    onSuccess: () => invalidate(client, circleWriteKeys()),
  });
}
