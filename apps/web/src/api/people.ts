import {
  PEOPLE_SORTS,
  PERSON_MENTION_TARGETS_LIMIT,
  eventSummarySchema,
  peopleListSchema,
  peopleOverviewSchema,
  personBirthdayMonthSchema,
  personDateListSchema,
  personDetailSchema,
  personImpactSchema,
  personInteractionListSchema,
  personMentionTargetSchema,
  personNotesListSchema,
  personTaskPageSchema,
  personInteractionSchema,
  personDateSchema,
  personDeleteResultSchema,
  peopleImportBatchSchema,
  peopleImportPreviewSchema,
  pageContentConflictDetailsSchema,
  errorEnvelopeSchema,
  okSchema,
  type PeopleList,
  type PeopleOverview,
  type PeopleImportBatch,
  type PeopleImportCommitInput,
  type PeopleImportPreview,
  type PersonBirthdayMonth,
  type PersonCadenceFilter,
  type PersonCadenceInput,
  type PersonCreateInput,
  type PersonDate,
  type PersonDateInput,
  type PersonDateList,
  type PersonDateUpdateInput,
  type PersonDeleteResult,
  type PersonDetail,
  type PersonImpact,
  type PersonInteraction,
  type PersonInteractionCreateInput,
  type PersonInteractionList,
  type PersonInteractionUpdateInput,
  type PersonMentionTarget,
  type PersonNoteInput,
  type PersonNotesList,
  type PersonSort,
  type PersonSnoozeInput,
  type PersonTaskPage,
  type PersonUpdateInput,
  type EventSummary,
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

export const PEOPLE_PAGE_SIZE = 50;
export const PERSON_COLLECTION_PAGE_SIZE = 50;

const mentionTargetListSchema = z.object({
  items: z.array(personMentionTargetSchema).max(PERSON_MENTION_TARGETS_LIMIT),
});

const personEventListSchema = z.object({
  items: z.array(eventSummarySchema),
});

export interface PeopleListRequest {
  readonly q?: string;
  readonly circleId?: string;
  readonly tagId?: string;
  readonly areaId?: string;
  readonly cadence?: PersonCadenceFilter;
  readonly sort?: PersonSort;
  readonly cursor?: string;
  readonly limit?: number;
}

export interface PersonCollectionRequest {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface PersonTasksRequest {
  readonly status?: 'open' | 'all';
  readonly cursor?: string;
  readonly limit?: number;
}

export interface PersonEventsWindow {
  readonly from: number;
  readonly to: number;
}

export interface PersonNotesRequest {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface PersonMentionTargetList {
  readonly items: PersonMentionTarget[];
}

export interface PersonEventList {
  readonly items: EventSummary[];
}

export const listPeople = (
  query: PeopleListRequest = {},
  signal?: AbortSignal,
): Promise<PeopleList> =>
  apiRequest({
    path: '/people',
    query: {
      q: query.q,
      circleId: query.circleId,
      tagId: query.tagId,
      areaId: query.areaId,
      cadence: query.cadence,
      sort: query.sort ?? PEOPLE_SORTS[0],
      cursor: query.cursor,
      limit: query.limit ?? PEOPLE_PAGE_SIZE,
    },
    schema: peopleListSchema,
    ...(signal ? { signal } : {}),
  });

export const getPerson = (id: string, signal?: AbortSignal): Promise<PersonDetail> =>
  apiRequest({
    path: `/people/${encode(id)}`,
    schema: personDetailSchema,
    ...(signal ? { signal } : {}),
  });

export const getPeopleOverview = (signal?: AbortSignal): Promise<PeopleOverview> =>
  apiRequest({
    path: '/people/overview',
    schema: peopleOverviewSchema,
    ...(signal ? { signal } : {}),
  });

export const listToContact = (signal?: AbortSignal): Promise<PeopleList> =>
  apiRequest({
    path: '/people/to-contact',
    schema: peopleListSchema,
    ...(signal ? { signal } : {}),
  });

export const listBirthdays = (month: number, signal?: AbortSignal): Promise<PersonBirthdayMonth> =>
  apiRequest({
    path: '/people/birthdays',
    query: { month },
    schema: personBirthdayMonthSchema,
    ...(signal ? { signal } : {}),
  });

export const listMentionTargets = (
  term: string,
  limit: number = PERSON_MENTION_TARGETS_LIMIT,
  signal?: AbortSignal,
): Promise<PersonMentionTargetList> =>
  apiRequest({
    path: '/people/mention-targets',
    query: { q: term, limit },
    schema: mentionTargetListSchema,
    ...(signal ? { signal } : {}),
  });

export const getPersonImpact = (id: string, signal?: AbortSignal): Promise<PersonImpact> =>
  apiRequest({
    path: `/people/${encode(id)}/impact`,
    schema: personImpactSchema,
    ...(signal ? { signal } : {}),
  });

export const listPersonInteractions = (
  id: string,
  query: PersonCollectionRequest = {},
  signal?: AbortSignal,
): Promise<PersonInteractionList> =>
  apiRequest({
    path: `/people/${encode(id)}/interactions`,
    query: { cursor: query.cursor, limit: query.limit ?? PERSON_COLLECTION_PAGE_SIZE },
    schema: personInteractionListSchema,
    ...(signal ? { signal } : {}),
  });

export const listPersonDates = (id: string, signal?: AbortSignal): Promise<PersonDateList> =>
  apiRequest({
    path: `/people/${encode(id)}/dates`,
    schema: personDateListSchema,
    ...(signal ? { signal } : {}),
  });

export const listPersonTasks = (
  id: string,
  query: PersonTasksRequest = {},
  signal?: AbortSignal,
): Promise<PersonTaskPage> =>
  apiRequest({
    path: `/people/${encode(id)}/tasks`,
    query: {
      status: query.status ?? 'all',
      cursor: query.cursor,
      limit: query.limit ?? PERSON_COLLECTION_PAGE_SIZE,
    },
    schema: personTaskPageSchema,
    ...(signal ? { signal } : {}),
  });

export const listPersonEvents = (
  id: string,
  window: PersonEventsWindow,
  signal?: AbortSignal,
): Promise<PersonEventList> =>
  apiRequest({
    path: `/people/${encode(id)}/events`,
    query: { from: window.from, to: window.to },
    schema: personEventListSchema,
    ...(signal ? { signal } : {}),
  });

export const listPersonNotes = (
  id: string,
  query: PersonNotesRequest = {},
  signal?: AbortSignal,
): Promise<PersonNotesList> =>
  apiRequest({
    path: `/people/${encode(id)}/notes`,
    query: { cursor: query.cursor, limit: query.limit ?? PERSON_COLLECTION_PAGE_SIZE },
    schema: personNotesListSchema,
    ...(signal ? { signal } : {}),
  });

export const PERSON_ENTITY = 'person' as const;

export interface PersonConflictOptions {
  readonly personId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  readonly cause: ApiError;
}

export class PersonConflictError extends Error {
  readonly entity: typeof PERSON_ENTITY = PERSON_ENTITY;
  readonly personId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: PersonConflictOptions) {
    super(t('errors.saveFailed'), { cause: options.cause });
    this.name = 'PersonConflictError';
    this.personId = options.personId;
    this.currentRevision = options.currentRevision;
    this.updatedAt = options.updatedAt;
    this.cause = options.cause;
  }
}

export function isPersonConflict(error: unknown): error is PersonConflictError {
  return error instanceof PersonConflictError;
}

function personConflict(id: string, error: unknown): PersonConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  const details = pageContentConflictDetailsSchema.safeParse(error.details);
  if (!details.success) return null;
  return new PersonConflictError({
    personId: id,
    currentRevision: details.data.currentRevision,
    updatedAt: details.data.updatedAt,
    cause: error,
  });
}

async function writePerson<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = personConflict(id, error);
    throw conflict ?? error;
  }
}

export const createPerson = (input: PersonCreateInput): Promise<PersonDetail> =>
  apiRequest({ method: 'POST', path: '/people', body: input, schema: personDetailSchema });

export const updatePerson = (id: string, input: PersonUpdateInput): Promise<PersonDetail> =>
  writePerson(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/people/${encode(id)}`,
      body: input,
      schema: personDetailSchema,
    }),
  );

export const deletePerson = (id: string): Promise<PersonDeleteResult> =>
  apiRequest({
    method: 'DELETE',
    path: `/people/${encode(id)}`,
    schema: personDeleteResultSchema,
  });

export const markPersonContacted = (id: string): Promise<PersonDetail> =>
  writePerson(id, () =>
    apiRequest({
      method: 'POST',
      path: `/people/${encode(id)}/contact`,
      schema: personDetailSchema,
    }),
  );

export const snoozePerson = (id: string, input: PersonSnoozeInput): Promise<PersonDetail> =>
  writePerson(id, () =>
    apiRequest({
      method: 'POST',
      path: `/people/${encode(id)}/snooze`,
      body: input,
      schema: personDetailSchema,
    }),
  );

export const setPersonCadence = (id: string, input: PersonCadenceInput): Promise<PersonDetail> =>
  writePerson(id, () =>
    apiRequest({
      method: 'PUT',
      path: `/people/${encode(id)}/cadence`,
      body: input,
      schema: personDetailSchema,
    }),
  );

export const linkPersonNote = (id: string, input: PersonNoteInput): Promise<PersonDetail> =>
  writePerson(id, () =>
    apiRequest({
      method: 'PUT',
      path: `/people/${encode(id)}/note`,
      body: input,
      schema: personDetailSchema,
    }),
  );

export const addPersonInteraction = (
  id: string,
  input: PersonInteractionCreateInput,
): Promise<PersonInteraction> =>
  apiRequest({
    method: 'POST',
    path: `/people/${encode(id)}/interactions`,
    body: input,
    schema: personInteractionSchema,
  });

export const updatePersonInteraction = (
  id: string,
  interactionId: string,
  input: PersonInteractionUpdateInput,
): Promise<PersonInteraction> =>
  writePerson(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/people/${encode(id)}/interactions/${encode(interactionId)}`,
      body: input,
      schema: personInteractionSchema,
    }),
  );

export const removePersonInteraction = (id: string, interactionId: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/people/${encode(id)}/interactions/${encode(interactionId)}`,
    schema: okSchema,
  });

export const addPersonDate = (id: string, input: PersonDateInput): Promise<PersonDate> =>
  apiRequest({
    method: 'POST',
    path: `/people/${encode(id)}/dates`,
    body: input,
    schema: personDateSchema,
  });

export const updatePersonDate = (
  id: string,
  dateId: string,
  input: PersonDateUpdateInput,
): Promise<PersonDate> =>
  writePerson(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/people/${encode(id)}/dates/${encode(dateId)}`,
      body: input,
      schema: personDateSchema,
    }),
  );

export const removePersonDate = (id: string, dateId: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/people/${encode(id)}/dates/${encode(dateId)}`,
    schema: okSchema,
  });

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
  method: 'POST' | 'PUT',
  path: string,
  form: FormData,
  schema: ResponseSchema<T>,
  signal?: AbortSignal,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}${path}`, {
      method,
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

export const uploadPersonPhoto = (
  id: string,
  file: File,
  baseRevision: number,
  signal?: AbortSignal,
): Promise<PersonDetail> => {
  const form = new FormData();
  form.set('file', file, file.name);
  form.set('baseRevision', String(baseRevision));
  return writePerson(id, () =>
    multipartRequest('PUT', `/people/${encode(id)}/photo`, form, personDetailSchema, signal),
  );
};

export const deletePersonPhoto = (id: string, baseRevision: number): Promise<PersonDetail> =>
  writePerson(id, () =>
    apiRequest({
      method: 'DELETE',
      path: `/people/${encode(id)}/photo`,
      query: { baseRevision },
      schema: personDetailSchema,
    }),
  );

export const previewPeopleImport = (
  file: File,
  signal?: AbortSignal,
): Promise<PeopleImportPreview> => {
  const form = new FormData();
  form.set('file', file, file.name);
  return multipartRequest(
    'POST',
    '/people/imports/preview',
    form,
    peopleImportPreviewSchema,
    signal,
  );
};

export const commitPeopleImport = (input: PeopleImportCommitInput): Promise<PeopleImportBatch> =>
  apiRequest({
    method: 'POST',
    path: '/people/imports',
    body: input,
    schema: peopleImportBatchSchema,
  });

export const undoPeopleImport = (id: string): Promise<{ ok: true }> =>
  apiRequest({
    method: 'DELETE',
    path: `/people/imports/${encode(id)}`,
    schema: okSchema,
  });

export interface PeopleVCardExport {
  readonly fileName: string;
  readonly text: string;
}

export interface PeopleExportRequest {
  readonly photos?: boolean;
  readonly circleId?: string;
  readonly tagId?: string;
  readonly areaId?: string;
}

function vcardFileName(header: string | null): string | null {
  if (header === null) return null;
  const extended = /filename\*=UTF-8''([^;]+)/i.exec(header)?.[1];
  if (extended !== undefined) {
    try {
      return decodeURIComponent(extended).trim();
    } catch {
      return null;
    }
  }
  return /filename="([^"]+)"/i.exec(header)?.[1]?.trim() ?? null;
}

export async function exportPeopleVCard(
  query: PeopleExportRequest = {},
  signal?: AbortSignal,
): Promise<PeopleVCardExport> {
  const params = new URLSearchParams();
  params.set('photos', query.photos === false ? '0' : '1');
  if (query.circleId !== undefined) params.set('circleId', query.circleId);
  if (query.tagId !== undefined) params.set('tagId', query.tagId);
  if (query.areaId !== undefined) params.set('areaId', query.areaId);
  const search = params.toString();

  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}/people/export.vcf${search === '' ? '' : `?${search}`}`, {
      headers: { Accept: 'text/vcard' },
      credentials: 'same-origin',
      cache: 'no-store',
      ...(signal ? { signal } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError({ code: 'network_error', message: t('errors.network'), status: 0 });
  }
  if (!response.ok) throw await multipartError(response);
  const contentType = response.headers.get('Content-Type') ?? '';
  if (!contentType.toLowerCase().startsWith('text/')) {
    throw new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return {
    fileName: vcardFileName(response.headers.get('Content-Disposition')) ?? 'pessoas.vcf',
    text: await response.text(),
  };
}
