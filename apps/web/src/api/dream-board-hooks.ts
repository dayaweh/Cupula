import type {
  DreamBoardBackgroundInput,
  DreamBoardCreateInput,
  DreamBoardItemCreateInput,
  DreamBoardItemUpdateInput,
  DreamBoardUpdateInput,
  DreamLayoutInput,
  DreamMosaicMoveInput,
} from '@cupula/contracts';
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import * as boardsApi from './dream-boards.ts';
import type { DreamBoardsRequest } from './dream-boards.ts';
import { dreamKeys } from './dream-hooks.ts';

function invalidate(client: QueryClient, keys: readonly QueryKey[]): Promise<unknown> {
  return Promise.all(keys.map((queryKey) => client.invalidateQueries({ queryKey })));
}

function boardWriteKeys(id?: string): QueryKey[] {
  return [...(id === undefined ? [] : [dreamKeys.board(id)]), dreamKeys.boards];
}

export function useDreamBoards(query: DreamBoardsRequest = {}, enabled = true) {
  return useQuery({
    queryKey: dreamKeys.boards,
    queryFn: ({ signal }) => boardsApi.listDreamBoards(query, signal),
    enabled,
  });
}

export function useDreamBoard(id: string, enabled = true) {
  return useQuery({
    queryKey: dreamKeys.board(id),
    queryFn: ({ signal }) => boardsApi.getDreamBoard(id, signal),
    enabled: enabled && id.length > 0,
  });
}

export function useCreateDreamBoard() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: DreamBoardCreateInput) => boardsApi.createDreamBoard(input),
    onSuccess: (board) => {
      client.setQueryData(dreamKeys.board(board.id), board);
      return invalidate(client, boardWriteKeys());
    },
  });
}

export interface UpdateDreamBoardVariables {
  readonly id: string;
  readonly input: DreamBoardUpdateInput;
}

export function useUpdateDreamBoard() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: UpdateDreamBoardVariables) => boardsApi.updateDreamBoard(id, input),
    onSuccess: (board, variables) => {
      client.setQueryData(dreamKeys.board(variables.id), board);
      return invalidate(client, [...boardWriteKeys(variables.id), ['search']]);
    },
  });
}

export function useDeleteDreamBoard() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => boardsApi.deleteDreamBoard(id),
    onSuccess: (_result, id) => {
      client.removeQueries({ queryKey: dreamKeys.board(id) });
      return invalidate(client, [...boardWriteKeys(), ['search']]);
    },
  });
}

export function useReorderDreamBoards() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly string[]) => boardsApi.reorderDreamBoards(ids),
    onSuccess: () => invalidate(client, [dreamKeys.boards]),
  });
}

export function useSetDreamBoardMain() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => boardsApi.setDreamBoardMain(id),
    onSuccess: (board, id) => {
      client.setQueryData(dreamKeys.board(id), board);
      return invalidate(client, boardWriteKeys());
    },
  });
}

export interface SetDreamBoardBackgroundVariables {
  readonly id: string;
  readonly input: DreamBoardBackgroundInput;
}

export function useSetDreamBoardBackground() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SetDreamBoardBackgroundVariables) =>
      boardsApi.setDreamBoardBackground(id, input),
    onSuccess: (board, variables) => {
      client.setQueryData(dreamKeys.board(variables.id), board);
      return invalidate(client, boardWriteKeys(variables.id));
    },
  });
}

export interface AddDreamBoardItemVariables {
  readonly id: string;
  readonly input: DreamBoardItemCreateInput;
}

export function useAddDreamBoardItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: AddDreamBoardItemVariables) =>
      boardsApi.addDreamBoardItem(id, input),
    onSuccess: (_item, variables) => invalidate(client, boardWriteKeys(variables.id)),
  });
}

export interface UpdateDreamBoardItemVariables {
  readonly id: string;
  readonly itemId: string;
  readonly input: DreamBoardItemUpdateInput;
}

export function useUpdateDreamBoardItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, itemId, input }: UpdateDreamBoardItemVariables) =>
      boardsApi.updateDreamBoardItem(id, itemId, input),
    onSuccess: (_item, variables) => invalidate(client, boardWriteKeys(variables.id)),
  });
}

export interface RemoveDreamBoardItemVariables {
  readonly id: string;
  readonly itemId: string;
}

export function useRemoveDreamBoardItem() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, itemId }: RemoveDreamBoardItemVariables) =>
      boardsApi.removeDreamBoardItem(id, itemId),
    onSuccess: (_result, variables) => invalidate(client, boardWriteKeys(variables.id)),
  });
}

export interface SaveDreamBoardLayoutVariables {
  readonly id: string;
  readonly input: DreamLayoutInput;
}

export function useSaveDreamBoardLayout() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: SaveDreamBoardLayoutVariables) =>
      boardsApi.saveDreamBoardLayout(id, input),
    onMutate: async ({ id, input }) => {
      const key = dreamKeys.board(id);
      await client.cancelQueries({ queryKey: key });
      const previous = client.getQueryData(key);
      client.setQueryData(
        key,
        (current: Awaited<ReturnType<typeof boardsApi.getDreamBoard>> | undefined) => {
          if (current === undefined) return current;
          const byId = new Map(input.items.map((item) => [item.id, item]));
          return {
            ...current,
            items: current.items.map((item) => {
              const next = byId.get(item.id);
              return next === undefined ? item : { ...item, ...next };
            }),
          };
        },
      );
      return { previous };
    },
    onError: (_error, variables, context) => {
      if (context?.previous !== undefined) {
        client.setQueryData(dreamKeys.board(variables.id), context.previous);
      }
    },
    onSuccess: (board, variables) => {
      client.setQueryData(dreamKeys.board(variables.id), board);
      return invalidate(client, [dreamKeys.board(variables.id)]);
    },
  });
}

export interface MoveDreamBoardItemMosaicVariables {
  readonly id: string;
  readonly itemId: string;
  readonly input: DreamMosaicMoveInput;
}

export function useMoveDreamBoardItemMosaic() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, itemId, input }: MoveDreamBoardItemMosaicVariables) =>
      boardsApi.moveDreamBoardItemMosaic(id, itemId, input),
    onSuccess: (board, variables) => {
      client.setQueryData(dreamKeys.board(variables.id), board);
      return invalidate(client, [dreamKeys.board(variables.id)]);
    },
  });
}
