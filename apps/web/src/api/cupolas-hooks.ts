import type {
  CupolaCreateInput,
  CupolaMemberRoleInput,
  CupolaRenameInput,
} from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { agendaKeys } from './agenda-hooks.ts';
import * as cupolasApi from './cupolas.ts';
import { projectsKeys } from './projects-hooks.ts';

export const cupolasKeys = {
  all: ['cupolas'] as const,
  detail: (id: string) => ['cupolas', id] as const,
  members: (id: string) => ['cupolas', id, 'members'] as const,
} as const;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function cupolaStructureKeys(): QueryKey[] {
  return [cupolasKeys.all, projectsKeys.all, projectsKeys.statusesAll, agendaKeys.search];
}

export function useCupolas() {
  return useQuery({
    queryKey: cupolasKeys.all,
    queryFn: ({ signal }) => cupolasApi.listCupolas(signal),
  });
}

export function useCupola(id: string, enabled = true) {
  return useQuery({
    queryKey: cupolasKeys.detail(id),
    queryFn: ({ signal }) => cupolasApi.getCupola(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useCupolaMembers(id: string, enabled = true) {
  return useQuery({
    queryKey: cupolasKeys.members(id),
    queryFn: ({ signal }) => cupolasApi.listCupolaMembers(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useCreateCupola() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: CupolaCreateInput) => cupolasApi.createCupola(input),
    onSuccess: (cupola) => {
      client.setQueryData(cupolasKeys.detail(cupola.id), cupola);
      return invalidate(client, cupolaStructureKeys());
    },
  });
}

export function useRenameCupola() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { readonly id: string; readonly input: CupolaRenameInput }) =>
      cupolasApi.renameCupola(id, input),
    onSuccess: (cupola, variables) => {
      client.setQueryData(cupolasKeys.detail(variables.id), cupola);
      return invalidate(client, [cupolasKeys.all, projectsKeys.all, agendaKeys.search]);
    },
  });
}

export function useDeleteCupola() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => cupolasApi.deleteCupola(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: cupolasKeys.detail(id), exact: true });
      client.removeQueries({ queryKey: cupolasKeys.members(id), exact: true });
      return invalidate(client, cupolaStructureKeys());
    },
  });
}

export interface SetCupolaMemberRoleVariables {
  readonly id: string;
  readonly userId: string;
  readonly input: CupolaMemberRoleInput;
}

export function useSetCupolaMemberRole() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, userId, input }: SetCupolaMemberRoleVariables) =>
      cupolasApi.setCupolaMemberRole(id, userId, input),
    onSuccess: (_member, variables) =>
      invalidate(client, [cupolasKeys.members(variables.id), cupolasKeys.detail(variables.id)]),
  });
}

export function useRemoveCupolaMember() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, userId }: { readonly id: string; readonly userId: string }) =>
      cupolasApi.removeCupolaMember(id, userId),
    onSuccess: () =>
      invalidate(client, [cupolasKeys.all, projectsKeys.all, agendaKeys.feeds, agendaKeys.search]),
  });
}
