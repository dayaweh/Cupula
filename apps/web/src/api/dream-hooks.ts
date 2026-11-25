import type {
  DreamCreateInput,
  DreamImageInput,
  DreamLinkInput,
  DreamRealizeInput,
  DreamTransformInput,
  DreamUpdateInput,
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
import * as dreamsApi from './dreams.ts';
import type { DreamRealizedRequest, DreamsRequest } from './dreams.ts';
import * as imagesApi from './dream-images.ts';
import type { DreamAppPhotosRequest, DreamImageUploadRequest } from './dream-images.ts';
import { goalsKeys } from './goals-hooks.ts';
import { projectsKeys } from './projects-hooks.ts';
import { travelKeys } from './travel-hooks.ts';

export const dreamKeys = {
  all: ['dreams'] as const,
  list: (query: DreamsRequest = {}) =>
    [
      'dreams',
      'list',
      {
        status: query.status ?? null,
        areaId: query.areaId ?? null,
        tagId: query.tagId ?? null,
        horizon: query.horizon ?? null,
        boardId: query.boardId ?? null,
        cupolaId: query.cupolaId ?? null,
        q: query.q ?? null,
        sort: query.sort ?? 'position',
      },
    ] as const,
  detail: (id: string) => ['dreams', id] as const,
  today: ['dreams', 'today'] as const,
  realized: (query: DreamRealizedRequest = {}) =>
    [
      'dreams',
      'realized',
      {
        cupolaId: query.cupolaId ?? null,
        areaId: query.areaId ?? null,
      },
    ] as const,
  links: (id: string) => ['dreams', id, 'links'] as const,
  impact: (id: string) => ['dreams', id, 'impact'] as const,
  boards: ['dreams', 'boards'] as const,
  board: (id: string) => ['dreams', 'boards', id] as const,
  openverse: (term: string, page: number) => ['dreams', 'openverse', term, page] as const,
  appPhotos: ['dreams', 'app-photos'] as const,
} as const;

const FIRST_PAGE: string | undefined = undefined;
const OPENVERSE_FIRST_PAGE = 1;

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function dreamWriteKeys(): QueryKey[] {
  return [dreamKeys.all, ['search'], dreamKeys.today];
}

function transformKeys(target: DreamTransformInput['target']): QueryKey[] {
  if (target === 'goal') return [goalsKeys.all];
  if (target === 'project') return [projectsKeys.all];
  return [travelKeys.all];
}

export function useDreams(query: DreamsRequest = {}) {
  return useInfiniteQuery({
    queryKey: dreamKeys.list(query),
    queryFn: ({ pageParam, signal }) =>
      dreamsApi.listDreams(
        pageParam === undefined ? query : { ...query, cursor: pageParam },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useDream(id: string, enabled = true) {
  return useQuery({
    queryKey: dreamKeys.detail(id),
    queryFn: ({ signal }) => dreamsApi.getDream(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useDreamToday(enabled = true) {
  return useQuery({
    queryKey: dreamKeys.today,
    queryFn: ({ signal }) => dreamsApi.getDreamToday(signal),
    enabled,
  });
}

export function useRealizedDreams(query: DreamRealizedRequest = {}, enabled = true) {
  return useQuery({
    queryKey: dreamKeys.realized(query),
    queryFn: ({ signal }) => dreamsApi.listRealizedDreams(query, signal),
    enabled,
  });
}

export function useDreamLinks(id: string, enabled = true) {
  return useQuery({
    queryKey: dreamKeys.links(id),
    queryFn: ({ signal }) => dreamsApi.listDreamLinks(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useDreamImpact(id: string, enabled = true) {
  return useQuery({
    queryKey: dreamKeys.impact(id),
    queryFn: ({ signal }) => dreamsApi.getDreamImpact(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useCreateDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: DreamCreateInput) => dreamsApi.createDream(input),
    onSuccess: (dream) => {
      client.setQueryData(dreamKeys.detail(dream.id), dream);
      return invalidate(client, dreamWriteKeys());
    },
  });
}

export interface UpdateDreamVariables {
  readonly id: string;
  readonly input: DreamUpdateInput;
}

export function useUpdateDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateDreamVariables) => dreamsApi.updateDream(id, input),
    onSuccess: (dream, variables) => {
      client.setQueryData(dreamKeys.detail(variables.id), dream);
      return invalidate(client, dreamWriteKeys());
    },
  });
}

export function useDeleteDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => dreamsApi.deleteDream(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: dreamKeys.detail(id) });
      return invalidate(client, dreamWriteKeys());
    },
  });
}

export function useReorderDreams() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly string[]) => dreamsApi.reorderDreams(ids),
    onSuccess: () => invalidate(client, [dreamKeys.all]),
  });
}

export function useVisitDreams() {
  return useMutation({
    mutationFn: () => dreamsApi.visitDreams(),
  });
}

export interface SetDreamImageVariables {
  readonly id: string;
  readonly input: DreamImageInput;
}

export function useSetDreamImage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SetDreamImageVariables) => dreamsApi.setDreamImage(id, input),
    onSuccess: (dream, variables) => {
      client.setQueryData(dreamKeys.detail(variables.id), dream);
      return invalidate(client, dreamWriteKeys());
    },
  });
}

export interface RealizeDreamVariables {
  readonly id: string;
  readonly input: DreamRealizeInput;
}

export function useRealizeDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: RealizeDreamVariables) => dreamsApi.realizeDream(id, input),
    onSuccess: (dream, variables) => {
      client.setQueryData(dreamKeys.detail(variables.id), dream);
      return invalidate(client, [...dreamWriteKeys(), dreamKeys.realized()]);
    },
  });
}

export function useUnrealizeDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => dreamsApi.unrealizeDream(id),
    onSuccess: (dream, id) => {
      client.setQueryData(dreamKeys.detail(id), dream);
      return invalidate(client, [...dreamWriteKeys(), dreamKeys.realized()]);
    },
  });
}

export interface CopyDreamVariables {
  readonly id: string;
  readonly cupolaId: string | null;
}

export function useCopyDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, cupolaId }: CopyDreamVariables) => dreamsApi.copyDream(id, { cupolaId }),
    onSuccess: () => invalidate(client, dreamWriteKeys()),
  });
}

export interface TransformDreamVariables {
  readonly id: string;
  readonly input: DreamTransformInput;
}

export function useTransformDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: TransformDreamVariables) => dreamsApi.transformDream(id, input),
    onSuccess: (dream, variables) => {
      client.setQueryData(dreamKeys.detail(variables.id), dream);
      return invalidate(client, [...dreamWriteKeys(), ...transformKeys(variables.input.target)]);
    },
  });
}

export interface LinkDreamVariables {
  readonly id: string;
  readonly input: DreamLinkInput;
}

export function useLinkDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: LinkDreamVariables) => dreamsApi.linkDream(id, input),
    onSuccess: (dream, variables) => {
      client.setQueryData(dreamKeys.detail(variables.id), dream);
      return invalidate(client, dreamWriteKeys());
    },
  });
}

export interface UnlinkDreamVariables {
  readonly id: string;
  readonly linkId: string;
}

export function useUnlinkDream() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, linkId }: UnlinkDreamVariables) => dreamsApi.unlinkDream(id, linkId),
    onSuccess: (dream, variables) => {
      client.setQueryData(dreamKeys.detail(variables.id), dream);
      return invalidate(client, dreamWriteKeys());
    },
  });
}

export interface DismissDreamSuggestionVariables {
  readonly id: string;
  readonly linkId: string;
}

export function useDismissDreamSuggestion() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, linkId }: DismissDreamSuggestionVariables) =>
      dreamsApi.dismissDreamSuggestion(id, linkId),
    onSuccess: (dream, variables) => {
      client.setQueryData(dreamKeys.detail(variables.id), dream);
      return invalidate(client, dreamWriteKeys());
    },
  });
}

export interface DreamFromTravelVariables {
  readonly boardId: string;
  readonly input: Parameters<typeof dreamsApi.createDreamFromTravel>[1];
}

export function useDreamFromTravel() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ boardId, input }: DreamFromTravelVariables) =>
      dreamsApi.createDreamFromTravel(boardId, input),
    onSuccess: (_dream, variables) =>
      invalidate(client, [dreamKeys.all, dreamKeys.board(variables.boardId), ['travel']]),
  });
}

export function useDreamTravelCandidates(boardId: string, enabled = true) {
  return useQuery({
    queryKey: [...dreamKeys.board(boardId), 'travel-candidates'] as const,
    queryFn: ({ signal }) => dreamsApi.getDreamTravelCandidates(boardId, signal),
    enabled: enabled && boardId.length > 0,
  });
}

export function useDreamAppPhotos(query: DreamAppPhotosRequest = {}) {
  return useInfiniteQuery({
    queryKey: dreamKeys.appPhotos,
    queryFn: ({ pageParam, signal }) =>
      imagesApi.listDreamAppPhotos(
        pageParam === undefined ? query : { ...query, cursor: pageParam },
        signal,
      ),
    initialPageParam: FIRST_PAGE,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

export function useDreamImageSearch(term: string, page = OPENVERSE_FIRST_PAGE, enabled = true) {
  return useQuery({
    queryKey: dreamKeys.openverse(term, page),
    queryFn: ({ signal }) => imagesApi.searchDreamImages(term, page, signal),
    enabled: enabled && term.trim().length > 0,
    placeholderData: keepPreviousData,
  });
}

export function useUploadDreamImage() {
  return useMutation({
    mutationFn: (input: DreamImageUploadRequest) => imagesApi.uploadDreamImage(input),
  });
}
