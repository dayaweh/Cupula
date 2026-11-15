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

/**
 * Cliente de Calendário: calendários locais e eventos (contrato da fase 2, seções 5.2 e 5.7).
 *
 * Uma função por rota, no mesmo padrão de `notes.ts`: entradas e saídas vêm de
 * `@cupula/contracts`, toda resposta passa pelo schema antes de chegar às telas e as consultas
 * aceitam `AbortSignal` para o React Query cancelar ao desmontar.
 *
 * O conflito de revisão (2.8) é um só para evento, tarefa e rotina — mesma forma de `details`,
 * mesma barra na tela. A classe base mora aqui, junto do primeiro recurso que a usa, e
 * `tasks.ts`/`routines.ts` reaproveitam `revisionConflict`.
 *
 * Este arquivo não conhece React: as chaves de cache e o React Query ficam em
 * `agenda-hooks.ts`.
 */

const encode = encodeURIComponent;

/**
 * `GET /events` com `limit` opcional: o padrão de 50 é do servidor, e a tela só informa o
 * tamanho quando quer paginar de outro jeito. O resto da consulta é o tipo do contrato.
 */
export type EventListRequest = Omit<EventListQuery, 'limit'> & { readonly limit?: number };

/** `GET /events/:id`: a série e as exceções da janela pedida (`from`/`to`) ou de uma ocorrência. */
export interface GetEventOptions {
  readonly occurrence?: number;
  readonly from?: number;
  readonly to?: number;
}

/* ------------------------------------------------------------------------------------------------
 * Conflito de revisão (seção 2.8)
 * ---------------------------------------------------------------------------------------------- */

/** Recurso que sobe `revision` a cada alteração efetiva (2.8). */
export const REVISION_ENTITIES = ['event', 'task', 'routine'] as const;
export type RevisionEntity = (typeof REVISION_ENTITIES)[number];

export interface RevisionConflictOptions {
  readonly entity: RevisionEntity;
  /** Id do item que mudou em outra aba. */
  readonly entityId: string;
  /** Revisão atual no servidor; é a `baseRevision` de um novo envio "manter a minha". */
  readonly currentRevision: number;
  /** Instante da última gravação efetiva no servidor. */
  readonly updatedAt: number;
  readonly cause: ApiError;
}

/**
 * `409` de revisão otimista (2.8), comum a evento, tarefa e rotina.
 *
 * O envelope traz `details: { currentRevision, updatedAt }`; a barra de conflito usa os dois
 * números direto, sem nova leitura. Um `409` sem `details` **não** vira conflito inventado:
 * sobe o `ApiError` original, como em `notes.ts`.
 */
export class RevisionConflictError extends Error {
  readonly entity: RevisionEntity;
  readonly entityId: string;
  readonly currentRevision: number;
  readonly updatedAt: number;
  override readonly cause: ApiError;

  constructor(options: RevisionConflictOptions) {
    // Texto genérico de propósito: quem explica o conflito é a barra, com os números acima.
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

/** `409` de uma escrita em evento (`PATCH`, `move` e `DELETE`), nomeado pelo contrato da 5.7. */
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

/**
 * Traduz o `409 conflict` de uma escrita em conflito de revisão; qualquer outro erro
 * (ou um `409` sem `details`) volta como veio.
 */
export function revisionConflict(
  entity: RevisionEntity,
  entityId: string,
  error: unknown,
): RevisionConflictError | null {
  if (!isApiError(error) || error.status !== 409) return null;
  // Mesma forma de `details` do `409` de conteúdo da fase 1: um envelope, uma leitura.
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

/** Toda escrita de evento mapeia o `409` de revisão para `EventConflictError`. */
async function writeEvent<T>(id: string, request: () => Promise<T>): Promise<T> {
  try {
    return await request();
  } catch (error) {
    const conflict = revisionConflict('event', id, error);
    throw conflict ?? error;
  }
}

/* ------------------------------------------------------------------------------------------------
 * Calendários (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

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

/** Recusa com `409` quando o calendário ainda tem evento (4.2): a contagem volta em `events`. */
export const deleteCalendar = (id: string): Promise<{ ok: true; events: number }> =>
  apiRequest({
    method: 'DELETE',
    path: `/calendars/${encode(id)}`,
    schema: calendarDeleteResultSchema,
  });

/** `PUT /calendars/order`: a lista inteira, na nova ordem (mesmo padrão das áreas da vida). */
export const reorderCalendars = (orderedIds: readonly string[]): Promise<CalendarList> =>
  apiRequest({
    method: 'PUT',
    path: '/calendars/order',
    body: { ids: [...orderedIds] },
    schema: calendarListSchema,
  });

/* ------------------------------------------------------------------------------------------------
 * Eventos (seção 5.2)
 * ---------------------------------------------------------------------------------------------- */

/** `GET /events`: resumos da série por faixa, opcionalmente por calendário. */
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

/**
 * `PATCH /events/:id` com `baseRevision` e escopo (2.8 e 2.10).
 *
 * `409` vira `EventConflictError` com `currentRevision`; em `scope=following` o resultado traz
 * `split` e as duas séries precisam ser recarregadas.
 */
export const updateEvent = (id: string, input: EventUpdateInput): Promise<EventWriteResult> =>
  writeEvent(id, () =>
    apiRequest({
      method: 'PATCH',
      path: `/events/${encode(id)}`,
      body: input,
      schema: eventWriteResultSchema,
    }),
  );

/** Arrastar e redimensionar: `update` de início/fim com a duração preservada pelo servidor. */
export const moveEvent = (id: string, input: EventMoveInput): Promise<EventWriteResult> =>
  writeEvent(id, () =>
    apiRequest({
      method: 'POST',
      path: `/events/${encode(id)}/move`,
      body: input,
      schema: eventWriteResultSchema,
    }),
  );

/** `POST /events/:id/duplicate`: a ocorrência vira um evento único, sem regra nem exceções. */
export const duplicateEvent = (id: string, input: EventDuplicateInput): Promise<EventDetail> =>
  apiRequest({
    method: 'POST',
    path: `/events/${encode(id)}/duplicate`,
    body: input,
    schema: eventDetailSchema,
  });

/** `DELETE /events/:id`: escopo explícito (`this` exige `occurrence`, `all` ignora). */
export const deleteEvent = (id: string, query: EventScopeQuery): Promise<EventWriteResult> =>
  writeEvent(id, () =>
    apiRequest({
      method: 'DELETE',
      path: `/events/${encode(id)}`,
      query: { scope: query.scope, occurrence: query.occurrence },
      schema: eventWriteResultSchema,
    }),
  );

/** `PUT /events/:id/reminders`: lista vazia remove todos os avisos do evento. */
export const setEventReminders = (id: string, input: EventRemindersInput): Promise<EventDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/events/${encode(id)}/reminders`,
    body: input,
    schema: eventDetailSchema,
  });

/** `PUT /events/:id/page`: liga (ou desliga, com `null`) a nota do evento (2.13). */
export const linkEventPage = (id: string, input: EventLinkPageInput): Promise<EventDetail> =>
  apiRequest({
    method: 'PUT',
    path: `/events/${encode(id)}/page`,
    body: input,
    schema: eventDetailSchema,
  });
