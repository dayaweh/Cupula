import { errorEnvelopeSchema, type ErrorCode } from '@cupula/contracts';
import { t } from '@cupula/i18n';

export const API_PREFIX = '/api/v1';
export const REQUEST_HEADER = 'X-Cupula-Request';
export const BACKGROUND_HEADER = 'X-Cupula-Background';

export type ApiErrorCode = ErrorCode | 'network_error' | 'invalid_response';

export interface ApiErrorOptions {
  code: ApiErrorCode;
  message: string;
  status: number;
  retryAfterMs?: number | undefined;
  details?: Record<string, unknown> | undefined;
}

export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly retryAfterMs: number | undefined;
  readonly details: Record<string, unknown> | undefined;

  constructor(options: ApiErrorOptions) {
    super(options.message);
    this.name = 'ApiError';
    this.code = options.code;
    this.status = options.status;
    this.retryAfterMs = options.retryAfterMs;
    this.details = options.details;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export function isNetworkError(error: unknown): boolean {
  return isApiError(error) && error.code === 'network_error';
}

export type SessionSignal = 'unauthorized' | 'locked';
type SignalListener = (signal: SessionSignal) => void;

const listeners = new Set<SignalListener>();

export function onSessionSignal(listener: SignalListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(signal: SessionSignal): void {
  for (const listener of listeners) listener(signal);
}

export interface ResponseSchema<T> {
  safeParse: (data: unknown) => { success: true; data: T } | { success: false };
}

export type QueryValue = string | number | boolean | undefined;

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  query?: Readonly<Record<string, QueryValue>>;
  body?: unknown;
  schema: ResponseSchema<T>;
  silent?: boolean;
  background?: boolean;
  signal?: AbortSignal;
  emptyAsNull?: boolean;
}

export interface EmptyAsNullOptions<T> extends RequestOptions<T> {
  emptyAsNull: true;
}

function buildUrl(path: string, query: RequestOptions<unknown>['query']): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.set(key, String(value));
  }
  const search = params.toString();
  return `${API_PREFIX}${path}${search ? `?${search}` : ''}`;
}

function parseRetryAfter(header: string | null, now: number): number | undefined {
  if (header === null) return undefined;
  const text = header.trim();
  if (/^\d+$/.test(text)) return Number(text) * 1000;
  const date = Date.parse(text);
  return Number.isNaN(date) ? undefined : Math.max(0, date - now);
}

async function readJson(response: Response): Promise<unknown> {
  try {
    const data: unknown = await response.json();
    return data;
  } catch {
    return undefined;
  }
}

async function toApiError(response: Response): Promise<ApiError> {
  const parsed = errorEnvelopeSchema.safeParse(await readJson(response));
  const retryAfterMs = parseRetryAfter(response.headers.get('Retry-After'), Date.now());
  if (!parsed.success) {
    return new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
      retryAfterMs,
    });
  }
  return new ApiError({
    code: parsed.data.error.code,
    message: parsed.data.error.message,
    status: response.status,
    retryAfterMs,
    details: parsed.data.error.details,
  });
}

export function apiRequest<T>(options: EmptyAsNullOptions<T>): Promise<T | null>;
export function apiRequest<T>(options: RequestOptions<T>): Promise<T>;
export async function apiRequest<T>(
  options: RequestOptions<T> | EmptyAsNullOptions<T>,
): Promise<T | null> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  const init: RequestInit = { method, headers, credentials: 'same-origin', cache: 'no-store' };
  if (method !== 'GET') {
    headers[REQUEST_HEADER] = '1';
    headers['Content-Type'] = 'application/json';
    if (method !== 'DELETE') init.body = JSON.stringify(options.body ?? {});
  }
  if (options.background === true) headers[BACKGROUND_HEADER] = '1';
  if (options.signal) init.signal = options.signal;

  let response: Response;
  try {
    response = await fetch(buildUrl(options.path, options.query), init);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError({ code: 'network_error', message: t('errors.network'), status: 0 });
  }

  if (!response.ok) {
    const error = await toApiError(response);
    if (options.silent !== true) {
      if (error.status === 401) emit('unauthorized');
      if (error.status === 423) emit('locked');
    }
    throw error;
  }

  if (response.status === 204 && options.emptyAsNull === true) return null;

  const parsed = options.schema.safeParse(await readJson(response));
  if (!parsed.success) {
    throw new ApiError({
      code: 'invalid_response',
      message: t('errors.invalidResponse'),
      status: response.status,
    });
  }
  return parsed.data;
}
