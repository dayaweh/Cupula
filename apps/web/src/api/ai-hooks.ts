import type {
  McpActivityKind,
  McpApprovalStatus,
  McpClientCreateInput,
  McpClientPatchInput,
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
import * as aiApi from './ai.ts';
import { queryKeys } from './hooks.ts';

export interface AiActivityFilters {
  readonly clientId?: string;
  readonly kind?: McpActivityKind;
}

export const aiKeys = {
  all: ['ai'] as const,
  clients: ['ai', 'clients'] as const,
  connection: ['ai', 'connection'] as const,
  approvals: (status?: McpApprovalStatus) => ['ai', 'approvals', status ?? 'all'] as const,
  activity: (filters: AiActivityFilters) => ['ai', 'activity', filters] as const,
} as const;

const FIRST_PAGE: string | undefined = undefined;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

const APPROVAL_KEYS: readonly QueryKey[] = [
  ['ai', 'approvals'],
  ['ai', 'activity'],
  queryKeys.notifications,
  queryKeys.activity,
];

export function useAiConnection() {
  return useQuery({
    queryKey: aiKeys.connection,
    queryFn: ({ signal }) => aiApi.getAiConnection(signal),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

export function useAiClients() {
  return useQuery({
    queryKey: aiKeys.clients,
    queryFn: ({ signal }) => aiApi.listAiClients(signal),
  });
}

export function useCreateAiClient() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: McpClientCreateInput) => aiApi.createAiClient(input),
    gcTime: 0,
    onSuccess: () => invalidate(client, [aiKeys.clients, queryKeys.activity]),
  });
}

export function usePatchAiClient() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: McpClientPatchInput }) =>
      aiApi.patchAiClient(id, input),
    gcTime: 0,
    onSuccess: () => invalidate(client, [aiKeys.clients, queryKeys.activity]),
  });
}

export function useRevokeAiClient() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => aiApi.revokeAiClient(id),
    onSuccess: () =>
      invalidate(client, [
        aiKeys.clients,
        ['ai', 'approvals'],
        ['ai', 'activity'],
        queryKeys.activity,
        queryKeys.notifications,
      ]),
  });
}

export const APPROVALS_POLL_MS = 30_000;

export function useAiApprovals(
  status?: McpApprovalStatus,
  options: { readonly poll?: boolean } = {},
) {
  return useQuery({
    queryKey: aiKeys.approvals(status),
    queryFn: ({ signal }) => aiApi.listAiApprovals(status, signal),
    refetchInterval: options.poll === true ? APPROVALS_POLL_MS : false,
    refetchIntervalInBackground: false,
  });
}

export function useApproveAiApproval() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => aiApi.approveAiApproval(id),
    onSettled: () => client.invalidateQueries(),
  });
}

export function useRejectAiApproval() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => aiApi.rejectAiApproval(id),
    onSettled: () => invalidate(client, APPROVAL_KEYS),
  });
}

export function useAiActivity(filters: AiActivityFilters) {
  return useInfiniteQuery({
    queryKey: aiKeys.activity(filters),
    queryFn: ({ pageParam, signal }) =>
      aiApi.listAiActivity(
        {
          ...(filters.clientId === undefined ? {} : { clientId: filters.clientId }),
          ...(filters.kind === undefined ? {} : { kind: filters.kind }),
          ...(pageParam === undefined ? {} : { cursor: pageParam }),
        },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
  });
}
