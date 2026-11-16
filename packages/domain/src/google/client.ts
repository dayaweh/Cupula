import { GOOGLE_LIMITS, googleCalendarIdSchema } from '@cupula/contracts';
import type { GoogleErrorCode } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import { GOOGLE_ENDPOINTS } from './endpoints.ts';
import type { GoogleEndpoints } from './endpoints.ts';
import { GoogleApiError, classifyGoogleError } from './errors.ts';

/**
 * Cliente HTTP do Google Calendar (contrato da fase 3, 2.4, 4.1, 6.3, 6.5 e S20/S21).
 *
 * Um módulo só, com `fetch` nativo e nada de SDK:
 *
 * - **Sem redirecionamento** (`redirect: 'error'`): se o Google responder `302`, a chamada
 *   falha; não seguimos para host nenhum.
 * - **`AbortSignal.timeout(8 000)`** combinado com o `AbortSignal` do job, para o
 *   desligamento não deixar chamada pendurada.
 * - **Sem token na URL**: `Authorization: Bearer` é cabeçalho e o corpo nunca entra em log.
 * - **Corpo limitado**: 1 MiB na resposta normal, 64 KiB no JSON de erro. Acima disso é
 *   `network` e a rodada acaba.
 * - **Ids validados** antes de entrar no caminho (`googleCalendarIdSchema`) e ainda
 *   `encodeURIComponent`; `/`, `..`, `?` e `#` nunca passam.
 * - **Log só com `{ status, code, attempt }`** (6.4): nem corpo, nem cabeçalho, nem token.
 *
 * O cliente é uma fábrica (`createGoogleCalendarClient`) para o servidor falso entrar nos
 * testes sem tocar em produção.
 */

const MAX_RESPONSE_BYTES = 1_024 * 1_024;
const MAX_ERROR_BYTES = 64 * 1_024;
const DEFAULT_TIMEOUT_MS = GOOGLE_LIMITS.requestTimeoutMs;
const GOOGLE_EVENT_TYPES = 'default';
const MAX_CALENDAR_LIST_PAGES = 2;
const MAX_INSTANCE_PAGE_SIZE = 2_500;
const DEFAULT_INSTANCE_PAGE_SIZE = 250;
const GOOGLE_ERROR_REASON = /^[A-Za-z0-9_.-]{1,64}$/u;
const PRINTABLE_ETAG = /^[\x20-\x7e]{1,128}$/u;
/**
 * Campos que a puxada realmente usa (SEG-3-02). Sem `fields`, o Google devolve o recurso
 * inteiro (convidados, `conferenceData`, anexos) e 2 500 itens ricos passam do teto de 1 MiB
 * do cliente — a página nunca é aceita e o calendário fica sem sincronizar. O adaptador ignora
 * tudo o que não está nesta lista, então pedir menos não perde nada.
 */
export const EVENT_LIST_FIELDS =
  'items(id,etag,updated,status,eventType,summary,description,location,hangoutLink,start,end,recurrence,recurringEventId,originalStartTime,reminders,iCalUID,extendedProperties),nextPageToken,nextSyncToken';

/** Campos que o logger do cliente pode ver (6.4). */
export interface GoogleClientLog {
  readonly status: number | null;
  readonly code: GoogleErrorCode;
  readonly attempt: number;
}

export interface GoogleClientLogger {
  readonly warn: (entry: GoogleClientLog) => void;
}

export interface GoogleHttpDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly logger?: GoogleClientLogger | undefined;
  readonly timeoutMs?: number | undefined;
}

/** `start`/`end` como o Google devolve: `date` (dia inteiro) ou `dateTime` + `timeZone`. */
export interface RemoteEventTime {
  readonly date?: string | undefined;
  readonly dateTime?: string | undefined;
  readonly timeZone?: string | undefined;
}

export interface RemoteEventReminder {
  readonly method: string;
  readonly minutes: number;
}

export interface RemoteEventReminders {
  readonly useDefault: boolean;
  readonly overrides: readonly RemoteEventReminder[];
}

/** Evento remoto no formato em que o cliente o entrega ao adaptador (`map.ts`). */
export interface RemoteEvent {
  /** Vazio quando o JSON veio sem `id`; o adaptador recusa e conta (6.3). */
  readonly id: string;
  readonly etag: string | null;
  readonly updated: string | null;
  readonly status: string | null;
  readonly eventType: string | null;
  readonly summary: string | null;
  readonly description: string | null;
  readonly location: string | null;
  readonly hangoutLink: string | null;
  readonly start: RemoteEventTime | null;
  readonly end: RemoteEventTime | null;
  readonly recurrence: readonly string[] | null;
  readonly recurringEventId: string | null;
  readonly originalStartTime: RemoteEventTime | null;
  readonly reminders: RemoteEventReminders | null;
  readonly iCalUID: string | null;
  readonly extendedProperties: Readonly<Record<string, string>> | null;
}

/** Calendário do `calendarList` como o cliente o entrega ao serviço de contas. */
export interface RemoteCalendar {
  readonly id: string;
  readonly summary: string;
  readonly accessRole: string;
  readonly primary: boolean;
  readonly backgroundColor: string | null;
  readonly timeZone: string | null;
}

/** Página de `events.list`; `nextSyncToken` só vem na última (2.5). */
export interface RemoteEventPage {
  readonly items: readonly RemoteEvent[];
  readonly nextPageToken: string | null;
  readonly nextSyncToken: string | null;
}

/**
 * Corpo de escrita. `PATCH` mescla: `description`/`location` nulos limpam o campo; campos que
 * não modelamos (`attendees`, `conferenceData`, `attachments`) simplesmente não aparecem.
 */
export interface RemoteEventBody {
  readonly summary: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly start: RemoteEventTime;
  readonly end: RemoteEventTime;
  readonly status: string;
  readonly recurrence?: readonly string[] | undefined;
  readonly reminders?: RemoteEventReminders | undefined;
  readonly iCalUID?: string | undefined;
  readonly extendedProperties?: { readonly private: Readonly<Record<string, string>> } | undefined;
}

export interface ListEventsInput {
  readonly calendarId: string;
  readonly accessToken: string;
  readonly syncToken?: string | null | undefined;
  readonly pageToken?: string | null | undefined;
  /** Adoção por `iCalUID` (2.5); nunca junto de `syncToken`. */
  readonly iCalUid?: string | null | undefined;
  readonly maxResults?: number | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly attempt?: number | undefined;
}

export interface ListInstancesInput {
  readonly calendarId: string;
  readonly eventId: string;
  readonly accessToken: string;
  readonly timeMin?: number | undefined;
  readonly timeMax?: number | undefined;
  readonly maxResults?: number | undefined;
  readonly pageToken?: string | null | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly attempt?: number | undefined;
}

export interface PatchEventInput {
  readonly calendarId: string;
  readonly eventId: string;
  readonly body: RemoteEventBody;
  readonly accessToken: string;
  readonly etag?: string | null | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly attempt?: number | undefined;
}

export interface DeleteEventInput {
  readonly calendarId: string;
  readonly eventId: string;
  readonly accessToken: string;
  readonly etag?: string | null | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly attempt?: number | undefined;
}

/** Opções das chamadas cuja assinatura do contrato 4.1 não carrega `signal`. */
export interface GoogleCallOptions {
  readonly signal?: AbortSignal | undefined;
  readonly attempt?: number | undefined;
}

/** Interface do cliente do contrato 4.1. */
export interface GoogleCalendarClient {
  listCalendars(accessToken: string, signal: AbortSignal): Promise<RemoteCalendar[]>;
  listEvents(input: ListEventsInput): Promise<RemoteEventPage>;
  getEvent(
    calendarId: string,
    eventId: string,
    accessToken: string,
    options?: GoogleCallOptions,
  ): Promise<RemoteEvent | null>;
  insertEvent(
    calendarId: string,
    body: RemoteEventBody,
    accessToken: string,
    options?: GoogleCallOptions,
  ): Promise<RemoteEvent>;
  patchEvent(input: PatchEventInput): Promise<RemoteEvent>;
  deleteEvent(input: DeleteEventInput): Promise<void>;
  listInstances(input: ListInstancesInput): Promise<RemoteEvent[]>;
}

export interface GoogleCalendarClientDeps extends GoogleHttpDeps {
  readonly endpoints?: GoogleEndpoints | undefined;
}

interface JsonResponse {
  readonly status: number;
  readonly json: unknown;
}

interface JsonRequest {
  readonly url: string;
  readonly method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: string | undefined;
  readonly accessToken?: string | null | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly attempt?: number | undefined;
  readonly maxBytes?: number | undefined;
  /**
   * `410 Gone` de um item (`events.get/patch/delete`, `instances`) significa "o evento não
   * existe mais"; só em `events.list` ele fala do `syncToken` (REV-3-04). Com esta opção a
   * classificação vira `not_found` em vez de `sync_token_expired`.
   */
  readonly goneMeansDeleted?: boolean | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringField(source: Record<string, unknown>, key: string): string | null {
  const value = source[key];
  return typeof value === 'string' ? value : null;
}

function booleanField(source: Record<string, unknown>, key: string): boolean | null {
  const value = source[key];
  return typeof value === 'boolean' ? value : null;
}

function numberField(source: Record<string, unknown>, key: string): number | null {
  const value = source[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function arrayField(source: Record<string, unknown>, key: string): unknown[] {
  const value = source[key];
  return Array.isArray(value) ? value : [];
}

/** Nome curto e seguro para o `reason` de uma resposta de erro. */
function safeReason(value: string | null): string | null {
  if (value === null || !GOOGLE_ERROR_REASON.test(value)) {
    return null;
  }
  return value;
}

function errorReasonOf(json: unknown): string | null {
  if (!isRecord(json)) {
    return null;
  }
  const error = json['error'];
  if (typeof error === 'string') {
    return safeReason(error);
  }
  if (!isRecord(error)) {
    return null;
  }
  const errors = error['errors'];
  if (Array.isArray(errors)) {
    for (const item of errors) {
      if (isRecord(item)) {
        const reason = stringField(item, 'reason');
        if (reason !== null) {
          return safeReason(reason);
        }
      }
    }
  }
  return safeReason(stringField(error, 'status'));
}

function retryAfterMsOf(response: Response): number | null {
  const header = response.headers.get('retry-after');
  if (header === null) {
    return null;
  }
  const seconds = Number.parseInt(header, 10);
  if (!Number.isInteger(seconds) || seconds < 0) {
    return null;
  }
  return seconds * 1_000;
}

function isByteStream(value: unknown): value is ReadableStream<Uint8Array> {
  return value instanceof ReadableStream;
}

async function readLimitedText(response: Response, maxBytes: number): Promise<string | null> {
  const body: unknown = response.body;
  if (body === null) {
    return '';
  }
  if (!isByteStream(body)) {
    return '';
  }
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseJson(text: string): unknown {
  if (text.trim().length === 0) {
    return null;
  }
  const value: unknown = JSON.parse(text);
  return value;
}

function logFailure(
  deps: GoogleHttpDeps,
  code: GoogleErrorCode,
  status: number | null,
  attempt: number,
): void {
  deps.logger?.warn({ status, code, attempt });
}

/**
 * Requisição JSON de baixo nível. Exportada porque o fluxo OAuth (`oauth.ts`) usa o mesmo
 * cliente, o mesmo timeout, o mesmo limite de corpo e o mesmo logger — sem duplicar defesa.
 */
export async function requestGoogleJson(
  deps: GoogleHttpDeps,
  request: JsonRequest,
): Promise<JsonResponse> {
  const attempt = request.attempt ?? 1;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal =
    request.signal === undefined ? timeoutSignal : AbortSignal.any([timeoutSignal, request.signal]);
  const headers: Record<string, string> = { accept: 'application/json' };
  for (const [key, value] of Object.entries(request.headers ?? {})) {
    headers[key.toLowerCase()] = value;
  }
  if (request.body !== undefined) {
    headers['content-type'] = headers['content-type'] ?? 'application/json';
  }
  const accessToken = request.accessToken ?? null;
  if (accessToken !== null && accessToken.length > 0) {
    headers['authorization'] = `Bearer ${accessToken}`;
  }
  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    signal,
  };
  if (request.body !== undefined) {
    init.body = request.body;
  }

  const fetcher = deps.fetch ?? fetch;
  let response: Response;
  try {
    response = await fetcher(request.url, init);
  } catch (error) {
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    const code: GoogleErrorCode = timedOut ? 'timeout' : 'network';
    logFailure(deps, code, null, attempt);
    throw new GoogleApiError(code, { status: null, reason: null });
  }

  const maxBytes = response.ok ? (request.maxBytes ?? MAX_RESPONSE_BYTES) : MAX_ERROR_BYTES;
  let text: string | null;
  try {
    text = await readLimitedText(response, maxBytes);
  } catch {
    logFailure(deps, 'network', response.status, attempt);
    throw new GoogleApiError('network', { status: response.status, reason: null });
  }
  if (text === null) {
    // Corpo acima do teto: não há como confiar no conteúdo; a rodada termina (S21).
    logFailure(deps, 'network', response.status, attempt);
    throw new GoogleApiError('network', { status: response.status, reason: null });
  }

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = parseJson(text);
    } catch {
      body = null;
    }
    const reason = errorReasonOf(body);
    const code =
      response.status === 410 && request.goneMeansDeleted === true
        ? 'not_found'
        : classifyGoogleError(response.status, reason);
    logFailure(deps, code, response.status, attempt);
    throw new GoogleApiError(code, {
      status: response.status,
      reason,
      retryAfterMs: retryAfterMsOf(response),
    });
  }

  try {
    return { status: response.status, json: parseJson(text) };
  } catch {
    logFailure(deps, 'server_error', response.status, attempt);
    throw new GoogleApiError('server_error', { status: response.status, reason: null });
  }
}

function requireId(value: string): string {
  if (!googleCalendarIdSchema.safeParse(value).success) {
    throw new ValidationError('Identificador do Google inválido.');
  }
  return value;
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new GoogleApiError('server_error', { status: null, reason: null });
  }
  return value;
}

function readPageSize(value: number | undefined, fallback: number, cap: number): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || value < 1 || value > cap) {
    throw new ValidationError('Tamanho de página inválido.');
  }
  return value;
}

function normalizeEtag(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return PRINTABLE_ETAG.test(value) ? value : null;
}

function toRemoteTime(value: unknown): RemoteEventTime | null {
  if (!isRecord(value)) {
    return null;
  }
  const date = stringField(value, 'date');
  const dateTime = stringField(value, 'dateTime');
  const timeZone = stringField(value, 'timeZone');
  if (date === null && dateTime === null) {
    return null;
  }
  return {
    ...(date === null ? {} : { date }),
    ...(dateTime === null ? {} : { dateTime }),
    ...(timeZone === null ? {} : { timeZone }),
  };
}

function toReminders(value: unknown): RemoteEventReminders | null {
  if (!isRecord(value)) {
    return null;
  }
  const useDefault = booleanField(value, 'useDefault');
  if (useDefault === null) {
    return null;
  }
  const overrides: RemoteEventReminder[] = [];
  for (const item of arrayField(value, 'overrides')) {
    if (!isRecord(item)) {
      continue;
    }
    const method = stringField(item, 'method');
    const minutes = numberField(item, 'minutes');
    if (method !== null && minutes !== null) {
      overrides.push({ method, minutes });
    }
  }
  return { useDefault, overrides };
}

function toRecurrence(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const lines: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') {
      return null;
    }
    lines.push(item);
  }
  return lines;
}

function toExtendedProperties(value: unknown): Record<string, string> | null {
  if (!isRecord(value)) {
    return null;
  }
  const privateProperties = value['private'];
  if (!isRecord(privateProperties)) {
    return null;
  }
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(privateProperties)) {
    if (typeof item === 'string') {
      result[key] = item;
    }
  }
  return Object.keys(result).length === 0 ? null : result;
}

/** Lê um item de evento do JSON; `null` só quando o item não é um objeto. */
export function toRemoteEvent(value: unknown): RemoteEvent | null {
  if (!isRecord(value)) {
    return null;
  }
  return {
    id: stringField(value, 'id') ?? '',
    etag: stringField(value, 'etag'),
    updated: stringField(value, 'updated'),
    status: stringField(value, 'status'),
    eventType: stringField(value, 'eventType'),
    summary: stringField(value, 'summary'),
    description: stringField(value, 'description'),
    location: stringField(value, 'location'),
    hangoutLink: stringField(value, 'hangoutLink'),
    start: toRemoteTime(value['start']),
    end: toRemoteTime(value['end']),
    recurrence: toRecurrence(value['recurrence']),
    recurringEventId: stringField(value, 'recurringEventId'),
    originalStartTime: toRemoteTime(value['originalStartTime']),
    reminders: toReminders(value['reminders']),
    iCalUID: stringField(value, 'iCalUID'),
    extendedProperties: toExtendedProperties(value['extendedProperties']),
  };
}

function toRemoteCalendar(value: unknown): RemoteCalendar | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = stringField(value, 'id');
  if (id === null || id.length === 0) {
    return null;
  }
  return {
    id,
    summary: stringField(value, 'summary') ?? '',
    accessRole: stringField(value, 'accessRole') ?? '',
    primary: booleanField(value, 'primary') ?? false,
    backgroundColor: stringField(value, 'backgroundColor'),
    timeZone: stringField(value, 'timeZone'),
  };
}

function toEventPage(json: unknown): RemoteEventPage {
  const record = requireRecord(json);
  const items: RemoteEvent[] = [];
  for (const item of arrayField(record, 'items')) {
    const event = toRemoteEvent(item);
    if (event !== null) {
      items.push(event);
    }
  }
  return {
    items,
    nextPageToken: stringField(record, 'nextPageToken'),
    nextSyncToken: stringField(record, 'nextSyncToken'),
  };
}

function googleErrorIs(error: unknown, status: number): boolean {
  return error instanceof GoogleApiError && error.status === status;
}

/**
 * Cria o cliente com os endpoints e a implementação de `fetch` injetáveis.
 * Produção chama `createGoogleCalendarClient()` e usa `GOOGLE_ENDPOINTS`.
 */
export function createGoogleCalendarClient(
  deps: GoogleCalendarClientDeps = {},
): GoogleCalendarClient {
  const endpoints = deps.endpoints ?? GOOGLE_ENDPOINTS;

  function eventsUrl(calendarId: string, suffix = ''): URL {
    return new URL(
      `${endpoints.api}/calendars/${encodeURIComponent(requireId(calendarId))}/events${suffix}`,
    );
  }

  function eventUrl(calendarId: string, eventId: string): URL {
    return eventsUrl(calendarId, `/${encodeURIComponent(requireId(eventId))}`);
  }

  function instancesUrl(calendarId: string, eventId: string): URL {
    return eventsUrl(calendarId, `/${encodeURIComponent(requireId(eventId))}/instances`);
  }

  return {
    async listCalendars(accessToken: string, signal: AbortSignal): Promise<RemoteCalendar[]> {
      const calendars: RemoteCalendar[] = [];
      let pageToken: string | null = null;
      for (let page = 0; page < MAX_CALENDAR_LIST_PAGES; page += 1) {
        const url = new URL(`${endpoints.api}/users/me/calendarList`);
        url.searchParams.set('maxResults', String(GOOGLE_LIMITS.calendarsPerAccount));
        if (pageToken !== null) {
          url.searchParams.set('pageToken', pageToken);
        }
        const { json } = await requestGoogleJson(deps, {
          url: url.toString(),
          method: 'GET',
          accessToken,
          signal,
        });
        const record = requireRecord(json);
        for (const item of arrayField(record, 'items')) {
          const calendar = toRemoteCalendar(item);
          if (calendar !== null) {
            calendars.push(calendar);
          }
        }
        pageToken = stringField(record, 'nextPageToken');
        if (pageToken === null || calendars.length >= GOOGLE_LIMITS.calendarsPerAccount) {
          break;
        }
      }
      return calendars.slice(0, GOOGLE_LIMITS.calendarsPerAccount);
    },

    async listEvents(input: ListEventsInput): Promise<RemoteEventPage> {
      const url = eventsUrl(input.calendarId);
      const syncToken = input.syncToken ?? null;
      const iCalUid = input.iCalUid ?? null;
      if (syncToken !== null && iCalUid !== null) {
        throw new ValidationError('Sincronização incremental não aceita busca por iCalUID.');
      }
      // Conjunto congelado (2.5): o Google exige os mesmos parâmetros em todas as chamadas.
      // `fields` corta convidados/Meet/anexos da resposta (SEG-3-02), sem mudar o que modelamos.
      url.searchParams.set('fields', EVENT_LIST_FIELDS);
      url.searchParams.set('showDeleted', 'true');
      url.searchParams.set('singleEvents', 'false');
      url.searchParams.set('eventTypes', GOOGLE_EVENT_TYPES);
      url.searchParams.set(
        'maxResults',
        String(
          readPageSize(
            input.maxResults,
            GOOGLE_LIMITS.remotePageSize,
            GOOGLE_LIMITS.remotePageSize,
          ),
        ),
      );
      if (syncToken !== null) {
        url.searchParams.set('syncToken', syncToken);
      }
      const pageToken = input.pageToken ?? null;
      if (pageToken !== null) {
        url.searchParams.set('pageToken', pageToken);
      }
      if (iCalUid !== null) {
        url.searchParams.set('iCalUID', iCalUid);
      }
      const { json } = await requestGoogleJson(deps, {
        url: url.toString(),
        method: 'GET',
        accessToken: input.accessToken,
        signal: input.signal,
        attempt: input.attempt,
        // `410` só fala do `syncToken` quando há um; a busca por `iCalUID`, não (REV-3-04).
        goneMeansDeleted: syncToken === null,
      });
      return toEventPage(json);
    },

    async getEvent(
      calendarId: string,
      eventId: string,
      accessToken: string,
      options: GoogleCallOptions = {},
    ): Promise<RemoteEvent | null> {
      try {
        const { json } = await requestGoogleJson(deps, {
          url: eventUrl(calendarId, eventId).toString(),
          method: 'GET',
          accessToken,
          signal: options.signal,
          attempt: options.attempt,
          goneMeansDeleted: true,
        });
        return requireRemoteEvent(json);
      } catch (error) {
        // Sumiu no Google (404) ou foi apagado (410): o chamador resolve como conflito.
        if (googleErrorIs(error, 404) || googleErrorIs(error, 410)) {
          return null;
        }
        throw error;
      }
    },

    async insertEvent(
      calendarId: string,
      body: RemoteEventBody,
      accessToken: string,
      options: GoogleCallOptions = {},
    ): Promise<RemoteEvent> {
      const { json } = await requestGoogleJson(deps, {
        url: eventsUrl(calendarId).toString(),
        method: 'POST',
        accessToken,
        body: JSON.stringify(body),
        signal: options.signal,
        attempt: options.attempt,
      });
      return requireRemoteEvent(json);
    },

    async patchEvent(input: PatchEventInput): Promise<RemoteEvent> {
      const headers: Record<string, string> = {};
      const etag = normalizeEtag(input.etag);
      if (etag !== null) {
        headers['if-match'] = etag;
      }
      const { json } = await requestGoogleJson(deps, {
        url: eventUrl(input.calendarId, input.eventId).toString(),
        method: 'PATCH',
        accessToken: input.accessToken,
        headers,
        body: JSON.stringify(input.body),
        signal: input.signal,
        attempt: input.attempt,
        goneMeansDeleted: true,
      });
      return requireRemoteEvent(json);
    },

    async deleteEvent(input: DeleteEventInput): Promise<void> {
      const headers: Record<string, string> = {};
      const etag = normalizeEtag(input.etag);
      if (etag !== null) {
        headers['if-match'] = etag;
      }
      await requestGoogleJson(deps, {
        url: eventUrl(input.calendarId, input.eventId).toString(),
        method: 'DELETE',
        accessToken: input.accessToken,
        headers,
        signal: input.signal,
        attempt: input.attempt,
        goneMeansDeleted: true,
      });
    },

    async listInstances(input: ListInstancesInput): Promise<RemoteEvent[]> {
      const url = instancesUrl(input.calendarId, input.eventId);
      url.searchParams.set('showDeleted', 'false');
      url.searchParams.set(
        'maxResults',
        String(readPageSize(input.maxResults, DEFAULT_INSTANCE_PAGE_SIZE, MAX_INSTANCE_PAGE_SIZE)),
      );
      if (input.timeMin !== undefined) {
        url.searchParams.set('timeMin', new Date(input.timeMin).toISOString());
      }
      if (input.timeMax !== undefined) {
        url.searchParams.set('timeMax', new Date(input.timeMax).toISOString());
      }
      const pageToken = input.pageToken ?? null;
      if (pageToken !== null) {
        url.searchParams.set('pageToken', pageToken);
      }
      const { json } = await requestGoogleJson(deps, {
        url: url.toString(),
        method: 'GET',
        accessToken: input.accessToken,
        signal: input.signal,
        attempt: input.attempt,
        goneMeansDeleted: true,
      });
      const page = toEventPage(json);
      return [...page.items];
    },
  };
}

function requireRemoteEvent(json: unknown): RemoteEvent {
  const event = toRemoteEvent(json);
  if (event === null || event.id.length === 0) {
    throw new GoogleApiError('server_error', { status: null, reason: null });
  }
  return event;
}
