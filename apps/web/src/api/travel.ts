import {
  errorEnvelopeSchema,
  idSchema,
  okSchema,
  travelChecklistApplyInputSchema,
  travelChecklistCreateInputSchema,
  travelChecklistItemCreateInputSchema,
  travelChecklistItemSchema,
  travelChecklistItemUpdateInputSchema,
  travelChecklistListSchema,
  travelChecklistSchema,
  travelChecklistTemplateCreateInputSchema,
  travelChecklistTemplateListSchema,
  travelChecklistTemplateSchema,
  travelChecklistTemplateUpdateInputSchema,
  travelChecklistUpdateInputSchema,
  travelCompanionInputSchema,
  travelCompanionSchema,
  travelItineraryItemCreateInputSchema,
  travelItineraryItemSchema,
  travelItineraryItemUpdateInputSchema,
  travelItineraryMoveInputSchema,
  travelItinerarySchema,
  travelMapDataSchema,
  travelOverviewSchema,
  travelPhotoListSchema,
  travelPhotoOrderInputSchema,
  travelPhotoSchema,
  travelPhotoUpdateInputSchema,
  travelPlaceCreateInputSchema,
  travelPlaceListSchema,
  travelPlaceSchema,
  travelPlaceTimelineSchema,
  travelPlaceTripInputSchema,
  travelPlaceUpdateInputSchema,
  travelPlaceVisitInputSchema,
  travelReservationCreateInputSchema,
  travelReservationListSchema,
  travelReservationPaidAccountInputSchema,
  travelReservationSchema,
  travelReservationUpdateInputSchema,
  travelTripAccountInputSchema,
  travelTripAreaInputSchema,
  travelTripCoverInputSchema,
  travelTripCreateInputSchema,
  travelTripDetailSchema,
  travelTripGoalInputSchema,
  travelTripImpactSchema,
  travelTripListSchema,
  travelTripOrderInputSchema,
  travelTripRefSchema,
  travelTripUpdateInputSchema,
  type TravelBudgetCategory,
  type TravelChecklist,
  type TravelChecklistApplyInput,
  type TravelChecklistCreateInput,
  type TravelChecklistItem,
  type TravelChecklistItemCreateInput,
  type TravelChecklistItemUpdateInput,
  type TravelChecklistList,
  type TravelChecklistTemplate,
  type TravelChecklistTemplateCreateInput,
  type TravelChecklistTemplateList,
  type TravelChecklistTemplateUpdateInput,
  type TravelChecklistUpdateInput,
  type TravelCompanion,
  type TravelCompanionInput,
  type TravelItinerary,
  type TravelItineraryItem,
  type TravelItineraryItemCreateInput,
  type TravelItineraryItemUpdateInput,
  type TravelItineraryMoveInput,
  type TravelMapData,
  type TravelOverview,
  type TravelPhoto,
  type TravelPhotoList,
  type TravelPhotoUpdateInput,
  type TravelPlace,
  type TravelPlaceCreateInput,
  type TravelPlaceKind,
  type TravelPlaceList,
  type TravelPlaceTimeline,
  type TravelPlaceTripInput,
  type TravelPlaceUpdateInput,
  type TravelPlaceVisitInput,
  type TravelReservation,
  type TravelReservationCreateInput,
  type TravelReservationList,
  type TravelReservationPaidAccountInput,
  type TravelReservationStatus,
  type TravelReservationType,
  type TravelReservationUpdateInput,
  type TravelStop,
  type TravelStatus,
  type TravelTrip,
  type TravelTripAccountInput,
  type TravelTripAreaInput,
  type TravelTripCoverInput,
  type TravelTripCreateInput,
  type TravelTripDetail,
  type TravelTripGoalInput,
  type TravelTripImpact,
  type TravelTripList,
  type TravelTripRef,
  type TravelTripSort,
  type TravelTripUpdateInput,
} from '@cupula/contracts';
import { z } from 'zod';
import { t } from '@cupula/i18n';
import {
  ApiError,
  API_PREFIX,
  REQUEST_HEADER,
  apiRequest,
  isApiError,
  type ResponseSchema,
} from './client.ts';

const encode = encodeURIComponent;

export const TRAVEL_TRIPS_PAGE_SIZE = 50;
export const TRAVEL_EXPENSES_PAGE_SIZE = 50;
export const TRAVEL_PLACE_SEARCH_LIMIT = 8;
export const TRAVEL_COMPANIONS_LIMIT = 20;

export const travelTaskLinkSchema = z.object({ taskId: idSchema });
export type TravelTaskLink = z.infer<typeof travelTaskLinkSchema>;

const travelCompanionListSchema = z.object({
  items: z.array(travelCompanionSchema).max(TRAVEL_COMPANIONS_LIMIT),
});

const travelTripRefListSchema = z.object({
  items: z.array(travelTripRefSchema).max(500),
});

const travelPlaceSearchListSchema = z.object({
  items: z.array(travelPlaceSchema).max(TRAVEL_PLACE_SEARCH_LIMIT),
});

export interface TravelTripsRequest {
  readonly status?: TravelStatus;
  readonly cupolaId?: string;
  readonly areaId?: string;
  readonly tagId?: string;
  readonly year?: number;
  readonly q?: string;
  readonly sort?: TravelTripSort;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface TravelReservationsRequest {
  readonly type?: TravelReservationType;
  readonly status?: TravelReservationStatus;
  readonly paid?: boolean;
}

export interface TravelExpensesRequest {
  readonly category?: TravelBudgetCategory;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface TravelPlacesRequest {
  readonly kind?: TravelPlaceKind;
  readonly q?: string;
}

export interface TravelCompanionList {
  readonly items: TravelCompanion[];
}

export interface TravelTripRefList {
  readonly items: TravelTripRef[];
}

export interface TravelPlaceSearchList {
  readonly items: TravelPlace[];
}

export const listTravelTrips = (
  query: TravelTripsRequest = {},
  signal?: AbortSignal,
): Promise<TravelTripList> =>
  apiRequest({
    path: '/travel/trips',
    query: {
      status: query.status,
      cupolaId: query.cupolaId,
      areaId: query.areaId,
      tagId: query.tagId,
      year: query.year,
      q: query.q,
      sort: query.sort ?? 'date',
      cursor: query.cursor,
      limit: query.limit ?? TRAVEL_TRIPS_PAGE_SIZE,
    },
    schema: travelTripListSchema,
    ...(signal ? { signal } : {}),
  });

export const getTravelTrip = (id: string, signal?: AbortSignal): Promise<TravelTripDetail> =>
  apiRequest({
    path: `/travel/trips/${encode(id)}`,
    schema: travelTripDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const getTravelOverview = (signal?: AbortSignal): Promise<TravelOverview> =>
  apiRequest({
    path: '/travel/trips/overview',
    schema: travelOverviewSchema,
    ...(signal ? { signal } : {}),
  });

export const getTravelTripImpact = (id: string, signal?: AbortSignal): Promise<TravelTripImpact> =>
  apiRequest({
    path: `/travel/trips/${encode(id)}/impact`,
    schema: travelTripImpactSchema,
    ...(signal ? { signal } : {}),
  });

export const getTravelMap = (id: string, signal?: AbortSignal): Promise<TravelMapData> =>
  apiRequest({
    path: `/travel/trips/${encode(id)}/map`,
    schema: travelMapDataSchema,
    ...(signal ? { signal } : {}),
  });

export const createTravelTrip = (input: TravelTripCreateInput): Promise<TravelTripDetail> =>
  apiRequest({
    method: 'POST',
    path: '/travel/trips',
    body: travelTripCreateInputSchema.parse(input),
    schema: travelTripDetailSchema,
  });

export const updateTravelTrip = (
  id: string,
  input: TravelTripUpdateInput,
): Promise<TravelTripDetail> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/trips/${encode(id)}`,
    body: travelTripUpdateInputSchema.parse(input),
    schema: travelTripDetailSchema,
  });

export const deleteTravelTrip = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(id)}`,
    schema: okSchema,
  });

export const reorderTravelTrips = (ids: readonly string[]): Promise<{ ok: true }> =>
  apiRequest({
    method: 'PUT',
    path: '/travel/trips/order',
    body: travelTripOrderInputSchema.parse({ ids }),
    schema: okSchema,
  });

export const setTravelTripCover = (
  id: string,
  input: TravelTripCoverInput,
): Promise<TravelTripDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/travel/trips/${encode(id)}/cover`,
    body: travelTripCoverInputSchema.parse(input),
    schema: travelTripDetailSchema,
  });

export const setTravelTripArea = (
  id: string,
  input: TravelTripAreaInput,
): Promise<TravelTripDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/travel/trips/${encode(id)}/area`,
    body: travelTripAreaInputSchema.parse(input),
    schema: travelTripDetailSchema,
  });

export const setTravelTripGoal = (
  id: string,
  input: TravelTripGoalInput,
): Promise<TravelTripDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/travel/trips/${encode(id)}/goal`,
    body: travelTripGoalInputSchema.parse(input),
    schema: travelTripDetailSchema,
  });

export const setTravelTripAccount = (
  id: string,
  input: TravelTripAccountInput,
): Promise<TravelTripDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/travel/trips/${encode(id)}/account`,
    body: travelTripAccountInputSchema.parse(input),
    schema: travelTripDetailSchema,
  });

export const getTravelItinerary = (
  tripId: string,
  signal?: AbortSignal,
): Promise<TravelItinerary> =>
  apiRequest({
    path: `/travel/trips/${encode(tripId)}/itinerary`,
    schema: travelItinerarySchema,
    ...(signal ? { signal } : {}),
  });

export const createTravelItineraryItem = (
  tripId: string,
  input: TravelItineraryItemCreateInput,
): Promise<TravelItineraryItem> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/itinerary`,
    body: travelItineraryItemCreateInputSchema.parse(input),
    schema: travelItineraryItemSchema,
  });

export const updateTravelItineraryItem = (
  tripId: string,
  itemId: string,
  input: TravelItineraryItemUpdateInput,
): Promise<TravelItineraryItem> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/trips/${encode(tripId)}/itinerary/${encode(itemId)}`,
    body: travelItineraryItemUpdateInputSchema.parse(input),
    schema: travelItineraryItemSchema,
  });

export const removeTravelItineraryItem = (tripId: string, itemId: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(tripId)}/itinerary/${encode(itemId)}`,
    schema: okSchema,
  });

export const moveTravelItineraryItem = (
  tripId: string,
  itemId: string,
  input: TravelItineraryMoveInput,
): Promise<TravelItinerary> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/itinerary/${encode(itemId)}/move`,
    body: travelItineraryMoveInputSchema.parse(input),
    schema: travelItinerarySchema,
  });

export const travelItineraryItemToTask = (
  tripId: string,
  itemId: string,
): Promise<TravelTaskLink> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/itinerary/${encode(itemId)}/task`,
    schema: travelTaskLinkSchema,
  });

export const listTravelReservations = (
  tripId: string,
  query: TravelReservationsRequest = {},
  signal?: AbortSignal,
): Promise<TravelReservationList> =>
  apiRequest({
    path: `/travel/trips/${encode(tripId)}/reservations`,
    query: {
      type: query.type,
      status: query.status,
      paid: query.paid === undefined ? undefined : query.paid ? '1' : '0',
    },
    schema: travelReservationListSchema,
    ...(signal ? { signal } : {}),
  });

export const getTravelReservation = (
  tripId: string,
  id: string,
  signal?: AbortSignal,
): Promise<TravelReservation> =>
  apiRequest({
    path: `/travel/trips/${encode(tripId)}/reservations/${encode(id)}`,
    schema: travelReservationSchema,
    ...(signal ? { signal } : {}),
  });

export const createTravelReservation = (
  tripId: string,
  input: TravelReservationCreateInput,
): Promise<TravelReservation> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/reservations`,
    body: travelReservationCreateInputSchema.parse(input),
    schema: travelReservationSchema,
  });

export const updateTravelReservation = (
  tripId: string,
  id: string,
  input: TravelReservationUpdateInput,
): Promise<TravelReservation> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/trips/${encode(tripId)}/reservations/${encode(id)}`,
    body: travelReservationUpdateInputSchema.parse(input),
    schema: travelReservationSchema,
  });

export const removeTravelReservation = (tripId: string, id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(tripId)}/reservations/${encode(id)}`,
    schema: okSchema,
  });

export const setTravelReservationPaid = (
  tripId: string,
  id: string,
  input: TravelReservationPaidAccountInput,
): Promise<TravelReservation> =>
  apiRequest({
    method: 'PUT',
    path: `/travel/trips/${encode(tripId)}/reservations/${encode(id)}/paid`,
    body: travelReservationPaidAccountInputSchema.parse(input),
    schema: travelReservationSchema,
  });

export const listTravelChecklistTemplates = (
  signal?: AbortSignal,
): Promise<TravelChecklistTemplateList> =>
  apiRequest({
    path: '/travel/checklist-templates',
    schema: travelChecklistTemplateListSchema,
    ...(signal ? { signal } : {}),
  });

export const createTravelChecklistTemplate = (
  input: TravelChecklistTemplateCreateInput,
): Promise<TravelChecklistTemplate> =>
  apiRequest({
    method: 'POST',
    path: '/travel/checklist-templates',
    body: travelChecklistTemplateCreateInputSchema.parse(input),
    schema: travelChecklistTemplateSchema,
  });

export const updateTravelChecklistTemplate = (
  id: string,
  input: TravelChecklistTemplateUpdateInput,
): Promise<TravelChecklistTemplate> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/checklist-templates/${encode(id)}`,
    body: travelChecklistTemplateUpdateInputSchema.parse(input),
    schema: travelChecklistTemplateSchema,
  });

export const removeTravelChecklistTemplate = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/checklist-templates/${encode(id)}`,
    schema: okSchema,
  });

export const listTravelChecklists = (
  tripId: string,
  signal?: AbortSignal,
): Promise<TravelChecklistList> =>
  apiRequest({
    path: `/travel/trips/${encode(tripId)}/checklists`,
    schema: travelChecklistListSchema,
    ...(signal ? { signal } : {}),
  });

export const createTravelChecklist = (
  tripId: string,
  input: TravelChecklistCreateInput,
): Promise<TravelChecklist> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/checklists`,
    body: travelChecklistCreateInputSchema.parse(input),
    schema: travelChecklistSchema,
  });

export const applyTravelChecklistTemplate = (
  tripId: string,
  input: TravelChecklistApplyInput,
): Promise<TravelChecklist> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/checklists/apply`,
    body: travelChecklistApplyInputSchema.parse(input),
    schema: travelChecklistSchema,
  });

export const updateTravelChecklist = (
  tripId: string,
  id: string,
  input: TravelChecklistUpdateInput,
): Promise<TravelChecklist> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/trips/${encode(tripId)}/checklists/${encode(id)}`,
    body: travelChecklistUpdateInputSchema.parse(input),
    schema: travelChecklistSchema,
  });

export const removeTravelChecklist = (tripId: string, id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(tripId)}/checklists/${encode(id)}`,
    schema: okSchema,
  });

export const addTravelChecklistItem = (
  tripId: string,
  checklistId: string,
  input: TravelChecklistItemCreateInput,
): Promise<TravelChecklistItem> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/checklists/${encode(checklistId)}/items`,
    body: travelChecklistItemCreateInputSchema.parse(input),
    schema: travelChecklistItemSchema,
  });

export const updateTravelChecklistItem = (
  tripId: string,
  checklistId: string,
  itemId: string,
  input: TravelChecklistItemUpdateInput,
): Promise<TravelChecklistItem> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/trips/${encode(tripId)}/checklists/${encode(checklistId)}/items/${encode(itemId)}`,
    body: travelChecklistItemUpdateInputSchema.parse(input),
    schema: travelChecklistItemSchema,
  });

export const removeTravelChecklistItem = (
  tripId: string,
  checklistId: string,
  itemId: string,
): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(tripId)}/checklists/${encode(checklistId)}/items/${encode(itemId)}`,
    schema: okSchema,
  });

export const travelChecklistItemToTask = (
  tripId: string,
  checklistId: string,
  itemId: string,
): Promise<TravelTaskLink> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/checklists/${encode(checklistId)}/items/${encode(itemId)}/task`,
    schema: travelTaskLinkSchema,
  });

export const listTravelPhotos = (tripId: string, signal?: AbortSignal): Promise<TravelPhotoList> =>
  apiRequest({
    path: `/travel/trips/${encode(tripId)}/photos`,
    schema: travelPhotoListSchema,
    ...(signal ? { signal } : {}),
  });

export const updateTravelPhoto = (
  tripId: string,
  photoId: string,
  input: TravelPhotoUpdateInput,
): Promise<TravelPhoto> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/trips/${encode(tripId)}/photos/${encode(photoId)}`,
    body: travelPhotoUpdateInputSchema.parse(input),
    schema: travelPhotoSchema,
  });

export const removeTravelPhoto = (tripId: string, photoId: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(tripId)}/photos/${encode(photoId)}`,
    schema: okSchema,
  });

export const reorderTravelPhotos = (
  tripId: string,
  ids: readonly string[],
): Promise<{ ok: true }> =>
  apiRequest({
    method: 'PUT',
    path: `/travel/trips/${encode(tripId)}/photos/order`,
    body: travelPhotoOrderInputSchema.parse({ ids }),
    schema: okSchema,
  });

export const listTravelPlaces = (
  query: TravelPlacesRequest = {},
  signal?: AbortSignal,
): Promise<TravelPlaceList> =>
  apiRequest({
    path: '/travel/places',
    query: {
      kind: query.kind,
      q: query.q,
    },
    schema: travelPlaceListSchema,
    ...(signal ? { signal } : {}),
  });

export const getTravelPlacesTimeline = (signal?: AbortSignal): Promise<TravelPlaceTimeline> =>
  apiRequest({
    path: '/travel/places/timeline',
    schema: travelPlaceTimelineSchema,
    ...(signal ? { signal } : {}),
  });

export const createTravelPlace = (input: TravelPlaceCreateInput): Promise<TravelPlace> =>
  apiRequest({
    method: 'POST',
    path: '/travel/places',
    body: travelPlaceCreateInputSchema.parse(input),
    schema: travelPlaceSchema,
  });

export const updateTravelPlace = (
  id: string,
  input: TravelPlaceUpdateInput,
): Promise<TravelPlace> =>
  apiRequest({
    method: 'PATCH',
    path: `/travel/places/${encode(id)}`,
    body: travelPlaceUpdateInputSchema.parse(input),
    schema: travelPlaceSchema,
  });

export const removeTravelPlace = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/places/${encode(id)}`,
    schema: okSchema,
  });

export const visitTravelPlace = (id: string, input: TravelPlaceVisitInput): Promise<TravelPlace> =>
  apiRequest({
    method: 'POST',
    path: `/travel/places/${encode(id)}/visit`,
    body: travelPlaceVisitInputSchema.parse(input),
    schema: travelPlaceSchema,
  });

export const wishTravelPlace = (id: string): Promise<TravelPlace> =>
  apiRequest({
    method: 'POST',
    path: `/travel/places/${encode(id)}/wish`,
    schema: travelPlaceSchema,
  });

export const createTripFromTravelPlace = (
  id: string,
  input: TravelPlaceTripInput,
): Promise<TravelTripDetail> =>
  apiRequest({
    method: 'POST',
    path: `/travel/places/${encode(id)}/trip`,
    body: travelPlaceTripInputSchema.parse(input),
    schema: travelTripDetailSchema,
  });

export const searchTravelPlaces = (
  q: string,
  limit: number = TRAVEL_PLACE_SEARCH_LIMIT,
  signal?: AbortSignal,
): Promise<TravelPlaceSearchList> =>
  apiRequest({
    path: '/travel/places/search',
    query: { q, limit },
    schema: travelPlaceSearchListSchema,
    ...(signal ? { signal } : {}),
  });

export const listTravelCompanions = (
  tripId: string,
  signal?: AbortSignal,
): Promise<TravelCompanionList> =>
  apiRequest({
    path: `/travel/trips/${encode(tripId)}/companions`,
    schema: travelCompanionListSchema,
    ...(signal ? { signal } : {}),
  });

export const addTravelCompanion = (
  tripId: string,
  input: TravelCompanionInput,
): Promise<TravelCompanion> =>
  apiRequest({
    method: 'POST',
    path: `/travel/trips/${encode(tripId)}/companions`,
    body: travelCompanionInputSchema.parse(input),
    schema: travelCompanionSchema,
  });

export const removeTravelCompanion = (tripId: string, personId: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(tripId)}/companions/${encode(personId)}`,
    schema: okSchema,
  });

export const listPersonTravelTrips = (
  personId: string,
  signal?: AbortSignal,
): Promise<TravelTripRefList> =>
  apiRequest({
    path: `/people/${encode(personId)}/trips`,
    schema: travelTripRefListSchema,
    ...(signal ? { signal } : {}),
  });

export const isTravelConflict = (error: unknown): boolean =>
  isApiError(error) && error.status === 409;

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

async function multipartError(response: Response): Promise<ApiError> {
  const parsed = errorEnvelopeSchema.safeParse(await readJson(response));
  if (!parsed.success) {
    return new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return new ApiError({
    code: parsed.data.error.code,
    message: parsed.data.error.message,
    status: response.status,
    details: parsed.data.error.details,
  });
}

async function multipartRequest<T>(
  path: string,
  form: FormData,
  schema: ResponseSchema<T>,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method: 'POST',
      body: form,
      headers: { Accept: 'application/json', [REQUEST_HEADER]: '1' },
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError({ code: 'network_error', message: t('errors.network'), status: 0 });
  }
  if (!response.ok) throw await multipartError(response);
  const parsed = schema.safeParse(await readJson(response));
  if (!parsed.success) {
    throw new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return parsed.data;
}

export const uploadTravelPhoto = (
  tripId: string,
  file: File,
  signal?: AbortSignal,
): Promise<TravelPhoto> => {
  const form = new FormData();
  form.set('file', file, file.name);
  return multipartRequest(
    `/travel/trips/${encode(tripId)}/photos`,
    form,
    travelPhotoSchema,
    signal,
  );
};

export const uploadTravelReservationFile = (
  tripId: string,
  reservationId: string,
  file: File,
  signal?: AbortSignal,
): Promise<TravelReservation> => {
  const form = new FormData();
  form.set('file', file, file.name);
  return multipartRequest(
    `/travel/trips/${encode(tripId)}/reservations/${encode(reservationId)}/files`,
    form,
    travelReservationSchema,
    signal,
  );
};

export const removeTravelReservationFile = (
  tripId: string,
  reservationId: string,
  fileId: string,
): Promise<TravelReservation> =>
  apiRequest({
    method: 'DELETE',
    path: `/travel/trips/${encode(tripId)}/reservations/${encode(reservationId)}/files/${encode(fileId)}`,
    schema: travelReservationSchema,
  });

export type {
  TravelChecklist,
  TravelChecklistItem,
  TravelItinerary,
  TravelItineraryItem,
  TravelPhoto,
  TravelPlace,
  TravelReservation,
  TravelStop,
  TravelTrip,
  TravelTripDetail,
};
