import {
  dreamBoardBackgroundInputSchema,
  dreamBoardCreateInputSchema,
  dreamBoardDeleteResultSchema,
  dreamBoardDetailSchema,
  dreamBoardItemCreateInputSchema,
  dreamBoardItemSchema,
  dreamBoardItemUpdateInputSchema,
  dreamBoardListSchema,
  dreamBoardOrderInputSchema,
  dreamBoardUpdateInputSchema,
  dreamLayoutInputSchema,
  dreamMosaicMoveInputSchema,
  okSchema,
  type DreamBoard,
  type DreamBoardBackgroundInput,
  type DreamBoardCreateInput,
  type DreamBoardDeleteResult,
  type DreamBoardDetail,
  type DreamBoardItem,
  type DreamBoardItemCreateInput,
  type DreamBoardItemUpdateInput,
  type DreamBoardList,
  type DreamBoardUpdateInput,
  type DreamLayoutInput,
  type DreamMosaicMoveInput,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export interface DreamBoardsRequest {
  readonly cupolaId?: string;
}

export const listDreamBoards = (
  query: DreamBoardsRequest = {},
  signal?: AbortSignal,
): Promise<DreamBoardList> =>
  apiRequest({
    path: '/dreams/boards',
    query: { cupolaId: query.cupolaId },
    schema: dreamBoardListSchema,
    ...(signal ? { signal } : {}),
  });

export const createDreamBoard = (input: DreamBoardCreateInput): Promise<DreamBoardDetail> =>
  apiRequest({
    method: 'POST',
    path: '/dreams/boards',
    body: dreamBoardCreateInputSchema.parse(input),
    schema: dreamBoardDetailSchema,
  });

export const reorderDreamBoards = (ids: readonly string[]): Promise<{ ok: true }> =>
  apiRequest({
    method: 'PUT',
    path: '/dreams/boards/order',
    body: dreamBoardOrderInputSchema.parse({ ids }),
    schema: okSchema,
  });

export const getDreamBoard = (id: string, signal?: AbortSignal): Promise<DreamBoardDetail> =>
  apiRequest({
    path: `/dreams/boards/${encode(id)}`,
    schema: dreamBoardDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const updateDreamBoard = (
  id: string,
  input: DreamBoardUpdateInput,
): Promise<DreamBoardDetail> =>
  apiRequest({
    method: 'PATCH',
    path: `/dreams/boards/${encode(id)}`,
    body: dreamBoardUpdateInputSchema.parse(input),
    schema: dreamBoardDetailSchema,
  });

export const deleteDreamBoard = (id: string): Promise<DreamBoardDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/dreams/boards/${encode(id)}`,
    schema: dreamBoardDeleteResultSchema,
  });

export const setDreamBoardMain = (id: string): Promise<DreamBoardDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/dreams/boards/${encode(id)}/main`,
    schema: dreamBoardDetailSchema,
  });

export const setDreamBoardBackground = (
  id: string,
  input: DreamBoardBackgroundInput,
): Promise<DreamBoardDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/dreams/boards/${encode(id)}/background`,
    body: dreamBoardBackgroundInputSchema.parse(input),
    schema: dreamBoardDetailSchema,
  });

export const addDreamBoardItem = (
  id: string,
  input: DreamBoardItemCreateInput,
): Promise<DreamBoardItem> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/boards/${encode(id)}/items`,
    body: dreamBoardItemCreateInputSchema.parse(input),
    schema: dreamBoardItemSchema,
  });

export const updateDreamBoardItem = (
  id: string,
  itemId: string,
  input: DreamBoardItemUpdateInput,
): Promise<DreamBoardItem> =>
  apiRequest({
    method: 'PATCH',
    path: `/dreams/boards/${encode(id)}/items/${encode(itemId)}`,
    body: dreamBoardItemUpdateInputSchema.parse(input),
    schema: dreamBoardItemSchema,
  });

export const removeDreamBoardItem = (id: string, itemId: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/dreams/boards/${encode(id)}/items/${encode(itemId)}`,
    schema: okSchema,
  });

export const saveDreamBoardLayout = (
  id: string,
  input: DreamLayoutInput,
): Promise<DreamBoardDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/dreams/boards/${encode(id)}/layout`,
    body: dreamLayoutInputSchema.parse(input),
    schema: dreamBoardDetailSchema,
  });

export const moveDreamBoardItemMosaic = (
  id: string,
  itemId: string,
  input: DreamMosaicMoveInput,
): Promise<DreamBoardDetail> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/boards/${encode(id)}/items/${encode(itemId)}/mosaic-move`,
    body: dreamMosaicMoveInputSchema.parse(input),
    schema: dreamBoardDetailSchema,
  });

export type {
  DreamBoard,
  DreamBoardDeleteResult,
  DreamBoardDetail,
  DreamBoardItem,
  DreamBoardList,
};
