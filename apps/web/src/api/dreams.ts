import {
  dreamCopyInputSchema,
  dreamCreateInputSchema,
  dreamDetailSchema,
  dreamFromTravelInputSchema,
  dreamImageInputSchema,
  dreamImpactSchema,
  dreamLinkInputSchema,
  dreamLinksSchema,
  dreamListSchema,
  dreamOrderInputSchema,
  dreamRealizeInputSchema,
  dreamRealizedTimelineSchema,
  dreamTodaySchema,
  dreamTransformInputSchema,
  dreamTravelCandidatesSchema,
  dreamUpdateInputSchema,
  okSchema,
  type Dream,
  type DreamBoardRef,
  type DreamCopyInput,
  type DreamCreateInput,
  type DreamDetail,
  type DreamFromTravelInput,
  type DreamHorizonKind,
  type DreamImageInput,
  type DreamImpact,
  type DreamLink,
  type DreamLinkInput,
  type DreamLinks,
  type DreamList,
  type DreamListQuery,
  type DreamRealizeInput,
  type DreamRealizedTimeline,
  type DreamSort,
  type DreamStatus,
  type DreamToday,
  type DreamTransformInput,
  type DreamTravelCandidates,
  type DreamUpdateInput,
} from '@cupula/contracts';
import { apiRequest } from './client.ts';

const encode = encodeURIComponent;

export const DREAMS_PAGE_SIZE = 50;

export interface DreamsRequest {
  readonly status?: DreamStatus;
  readonly areaId?: string;
  readonly tagId?: string;
  readonly horizon?: DreamHorizonKind;
  readonly boardId?: DreamListQuery['boardId'];
  readonly cupolaId?: string;
  readonly q?: string;
  readonly sort?: DreamSort;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface DreamRealizedRequest {
  readonly cupolaId?: string;
  readonly areaId?: string;
}

export const listDreams = (query: DreamsRequest = {}, signal?: AbortSignal): Promise<DreamList> =>
  apiRequest({
    path: '/dreams',
    query: {
      status: query.status,
      areaId: query.areaId,
      tagId: query.tagId,
      horizon: query.horizon,
      boardId: query.boardId,
      cupolaId: query.cupolaId,
      q: query.q,
      sort: query.sort ?? 'position',
      cursor: query.cursor,
      limit: query.limit ?? DREAMS_PAGE_SIZE,
    },
    schema: dreamListSchema,
    ...(signal ? { signal } : {}),
  });

export const getDreamToday = (signal?: AbortSignal): Promise<DreamToday> =>
  apiRequest({
    path: '/dreams/today',
    schema: dreamTodaySchema,
    ...(signal ? { signal } : {}),
  });

export const listRealizedDreams = (
  query: DreamRealizedRequest = {},
  signal?: AbortSignal,
): Promise<DreamRealizedTimeline> =>
  apiRequest({
    path: '/dreams/realized',
    query: {
      cupolaId: query.cupolaId,
      areaId: query.areaId,
    },
    schema: dreamRealizedTimelineSchema,
    ...(signal ? { signal } : {}),
  });

export const reorderDreams = (ids: readonly string[]): Promise<{ ok: true }> =>
  apiRequest({
    method: 'PUT',
    path: '/dreams/order',
    body: dreamOrderInputSchema.parse({ ids }),
    schema: okSchema,
  });

export const visitDreams = (): Promise<{ ok: true }> =>
  apiRequest({
    method: 'POST',
    path: '/dreams/visit',
    schema: okSchema,
  });

export const getDream = (id: string, signal?: AbortSignal): Promise<DreamDetail> =>
  apiRequest({
    path: `/dreams/${encode(id)}`,
    schema: dreamDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const createDream = (input: DreamCreateInput): Promise<DreamDetail> =>
  apiRequest({
    method: 'POST',
    path: '/dreams',
    body: dreamCreateInputSchema.parse(input),
    schema: dreamDetailSchema,
  });

export const updateDream = (id: string, input: DreamUpdateInput): Promise<DreamDetail> =>
  apiRequest({
    method: 'PATCH',
    path: `/dreams/${encode(id)}`,
    body: dreamUpdateInputSchema.parse(input),
    schema: dreamDetailSchema,
  });

export const deleteDream = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/dreams/${encode(id)}`,
    schema: okSchema,
  });

export const getDreamImpact = (id: string, signal?: AbortSignal): Promise<DreamImpact> =>
  apiRequest({
    path: `/dreams/${encode(id)}/impact`,
    schema: dreamImpactSchema,
    ...(signal ? { signal } : {}),
  });

export const setDreamImage = (id: string, input: DreamImageInput): Promise<DreamDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/dreams/${encode(id)}/image`,
    body: dreamImageInputSchema.parse(input),
    schema: dreamDetailSchema,
  });

export const realizeDream = (id: string, input: DreamRealizeInput): Promise<DreamDetail> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/${encode(id)}/realize`,
    body: dreamRealizeInputSchema.parse(input),
    schema: dreamDetailSchema,
  });

export const unrealizeDream = (id: string): Promise<DreamDetail> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/${encode(id)}/unrealize`,
    schema: dreamDetailSchema,
  });

export const copyDream = (id: string, input: DreamCopyInput): Promise<DreamDetail> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/${encode(id)}/copy`,
    body: dreamCopyInputSchema.parse(input),
    schema: dreamDetailSchema,
  });

export const listDreamLinks = (id: string, signal?: AbortSignal): Promise<DreamLinks> =>
  apiRequest({
    path: `/dreams/${encode(id)}/links`,
    schema: dreamLinksSchema,
    ...(signal ? { signal } : {}),
  });

export const transformDream = (id: string, input: DreamTransformInput): Promise<DreamDetail> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/${encode(id)}/transform`,
    body: dreamTransformInputSchema.parse(input),
    schema: dreamDetailSchema,
  });

export const linkDream = (id: string, input: DreamLinkInput): Promise<DreamDetail> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/${encode(id)}/links`,
    body: dreamLinkInputSchema.parse(input),
    schema: dreamDetailSchema,
  });

export const unlinkDream = (id: string, linkId: string): Promise<DreamDetail> =>
  apiRequest({
    method: 'DELETE',
    path: `/dreams/${encode(id)}/links/${encode(linkId)}`,
    schema: dreamDetailSchema,
  });

export const dismissDreamSuggestion = (id: string, linkId: string): Promise<DreamDetail> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/${encode(id)}/links/${encode(linkId)}/dismiss`,
    schema: dreamDetailSchema,
  });

export const getDreamTravelCandidates = (
  boardId: string,
  signal?: AbortSignal,
): Promise<DreamTravelCandidates> =>
  apiRequest({
    path: `/dreams/boards/${encode(boardId)}/travel-candidates`,
    schema: dreamTravelCandidatesSchema,
    ...(signal ? { signal } : {}),
  });

export const createDreamFromTravel = (
  boardId: string,
  input: DreamFromTravelInput,
): Promise<DreamDetail> =>
  apiRequest({
    method: 'POST',
    path: `/dreams/boards/${encode(boardId)}/from-travel`,
    body: dreamFromTravelInputSchema.parse(input),
    schema: dreamDetailSchema,
  });

export type {
  Dream,
  DreamBoardRef,
  DreamDetail,
  DreamLink,
  DreamLinks,
  DreamList,
  DreamRealizedTimeline,
  DreamToday,
  DreamTravelCandidates,
};
