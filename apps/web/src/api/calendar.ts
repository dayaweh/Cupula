import {
  calendarDeleteResultSchema,
  calendarListSchema,
  calendarSchema,
  eventDetailSchema,
  eventListSchema,
  eventWriteResultSchema,
  pageContentConflictDetailsSchema,
  type CalendarCreateInput,
  type CalendarList,
  type CalendarSummary,
  type CalendarUpdateInput,
  type EventCreateInput,
  type EventDetail,
  type EventDuplicateInput,
  type EventLinkPageInput,
  type EventList,
  type EventListQuery,
  type EventMoveInput,
  type EventRemindersInput,
  type EventScopeQuery,
  type EventUpdateInput,
  type EventWriteResult,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { apiRequest, isApiError, type ApiError } from './client.ts';

const encode = encodeURIComponent;

export type EventListRequest = Omit<EventListQuery, 'limit'> & { readonly limit?: number };

export interface GetEventOptions {
  readonly occurrence?: number;
  readonly from?: number;
  readonly to?: number;
}

export const REVISION_ENTITIES = ['event', 'task', 'routine'] as const;
export type RevisionEntity = (typeof REVISION_ENTITIES)[number];

export interface RevisionConflictOptions {
  readonly entity: RevisionEntity;
  readonly entityId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class RevisionConflictError extends Error {
  readonly entity: RevisionEntity;
  readonly entityId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: RevisionConflictOptions) {
    super(t('errors.saveFailed'), { cause: options.cause });
    this.name = 'RevisionConflictError';
    this.entity = options.entity;
    this.entityId = options.entityId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export interface EventConflictOptions {
  readonly eventId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class EventConflictError extends RevisionConflictError {
  readonly eventId: string;

  constructor(options: EventConflictOptions) {
    super({
      entity: 'event',
      entityId: options.eventId,
      currentRevision: options.currentRevision,
      updatedAt: options.updatedAt,
      cause: options.cause,
    });
    this.name = 'EventConflictError';
    this.eventId = options.eventId;
  }
}

export function isRevisionConflict(error: unknown): error is RevisionConflictError {
  return error instanceof RevisionConflictError;
}

export function isEventConflict(error: unknown): error is EventConflictError {
  return error instanceof EventConflictError;
}

export function revisionConflict(
  entity: RevisionEntity,
  entityId: string,
  error: unknown,
): RevisionConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = pageContentConflictDetailsSchema.safeParse(error.details);
  if (!details.success) return null;
  const options = {
    currentRevision: details.data.currentRevision,
    updatedAt: details.data.updatedAt,
    cause: error,
  };
  return entity === 'event'
    ? new EventConflictError({ eventId: entityId, ...options })
    : new RevisionConflictError({ entity, entityId, ...options });
}

async function writeEvent<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = revisionConflict('event', id, error);
    throw conflict ?? error;
  }
}

export const listCalendars = (signal?: AbortSignal): Promise<CalendarList> =>
  apiRequest({
    path: '/calendars',
    schema: calendarListSchema,
    ...(signal ? { signal } : {}),
  });

export const createCalendar = (input: CalendarCreateInput): Promise<CalendarSummary> =>
  apiRequest({ method: 'POST', path: '/calendars', body: input, schema: calendarSchema });

export const updateCalendar = (id: string, input: CalendarUpdateInput): Promise<CalendarSummary> =>
  apiRequest({
    method: 'PATCH',
    path: `/calendars/${encode(id)}`,
    body: input,
    schema: calendarSchema,
  });

export const deleteCalendar = (id: string): Promise<{ ok: true; events: number }> =>
  apiRequest({
    method: 'DELETE',
    path: `/calendars/${encode(id)}`,
    schema: calendarDeleteResultSchema,
  });

export const reorderCalendars = (orderedIds: readonly string[]): Promise<CalendarList> =>
  apiRequest({
    method: 'PUT',
    path: '/calendars/order',
    body: { ids: [...orderedIds] },
    schema: calendarListSchema,
  });

export const listEvents = (query: EventListRequest, signal?: AbortSignal): Promise<EventList> =>
  apiRequest({
    path: '/events',
    query: {
      from: query.from,
      to: query.to,
      calendarId: query.calendarId,
      cursor: query.cursor,
      limit: query.limit,
    },
    schema: eventListSchema,
    ...(signal ? { signal } : {}),
  });

export const createEvent = (input: EventCreateInput): Promise<EventDetail> =>
  apiRequest({ method: 'POST', path: '/events', body: input, schema: eventDetailSchema });

export const getEvent = (
  id: string,
  options: GetEventOptions = {},
  signal?: AbortSignal,
): Promise<EventDetail> =>
  apiRequest({
    path: `/events/${encode(id)}`,
    query: {
      occurrence: options.occurrence,
      from: options.from,
      to: options.to,
    },
    schema: eventDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const updateEvent = (id: string, input: EventUpdateInput): Promise<EventWriteResult> =>
  writeEvent(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/events/${encode(id)}`,
      body: input,
      schema: eventWriteResultSchema,
    }),
  );

export const moveEvent = (id: string, input: EventMoveInput): Promise<EventWriteResult> =>
  writeEvent(id, () =>
    apiRequest({
      method: 'POST',
      path: `/events/${encode(id)}/move`,
      body: input,
      schema: eventWriteResultSchema,
    }),
  );

export const duplicateEvent = (id: string, input: EventDuplicateInput): Promise<EventDetail> =>
  apiRequest({
    method: 'POST',
    path: `/events/${encode(id)}/duplicate`,
    body: input,
    schema: eventDetailSchema,
  });

export const deleteEvent = (id: string, query: EventScopeQuery): Promise<EventWriteResult> =>
  writeEvent(id, () =>
    apiRequest({
      method: 'DELETE',
      path: `/events/${encode(id)}`,
      query: { scope: query.scope, occurrence: query.occurrence },
      schema: eventWriteResultSchema,
    }),
  );

export const setEventReminders = (id: string, input: EventRemindersInput): Promise<EventDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/events/${encode(id)}/reminders`,
    body: input,
    schema: eventDetailSchema,
  });

export const linkEventPage = (id: string, input: EventLinkPageInput): Promise<EventDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/events/${encode(id)}/page`,
    body: input,
    schema: eventDetailSchema,
  });
