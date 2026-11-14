import { errorEnvelopeSchema, type ErrorCode } from '@cupula/contracts';
import { t } from '@cupula/i18n';

export const API_PREFIX = '/api/v1';
/** Cabeçalho que o servidor exige em toda alteração (defesa contra CSRF). */
export const REQUEST_HEADER = 'X-Cupula-Request';
/**
 * Marca a requisição automática (consulta periódica): o servidor não a conta como atividade,
 * e o bloqueio por inatividade vale mesmo com a aba aberta.
 */
export const BACKGROUND_HEADER = 'X-Cupula-Background';

/** Códigos do servidor, mais os dois que só existem no cliente. */
export type ApiErrorCode = ErrorCode | 'network_error' | 'invalid_response';

export interface ApiErrorOptions {
  code: ApiErrorCode;
  message: string;
  /** Status HTTP; `0` quando a resposta nem chegou. */
  status: number;
  /** Espera pedida pelo servidor em `Retry-After`, em milissegundos. */
  retryAfterMs?: number | undefined;
  /** `details` do envelope de erro (ex.: `currentRevision` no `409` de conteúdo). */
  details?: Record<string, unknown> | undefined;
}

/** Todo erro de chamada à API chega às telas nesta forma. */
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

/** Erro de rede: o servidor não respondeu. */
export function isNetworkError(error: unknown): boolean {
  return isApiError(error) && error.code === 'network_error';
}

/* ---------- Sinais globais de sessão ---------- */

export type SessionSignal = 'unauthorized' | 'locked';
type SignalListener = (signal: SessionSignal) => void;

const listeners = new Set<SignalListener>();

/** O portão de sessão escuta aqui: `401` leva à entrada, `423` ao desbloqueio. */
export function onSessionSignal(listener: SignalListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit(signal: SessionSignal): void {
  for (const listener of listeners) listener(signal);
}

/* ---------- Requisição ---------- */

/** O que precisamos de um schema: os de `@cupula/contracts` (Zod) servem. */
export interface ResponseSchema<T> {
  safeParse: (data: unknown) => { success: true; data: T } | { success: false };
}

export type QueryValue = string | number | boolean | undefined;

export interface RequestOptions<T> {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  /** Caminho depois de `/api/v1`, começando com barra. */
  path: string;
  query?: Readonly<Record<string, QueryValue>>;
  /** Corpo JSON. Nunca é guardado nem registrado em log pelo cliente. */
  body?: unknown;
  schema: ResponseSchema<T>;
  /**
   * Chamadas de autenticação tratam o próprio `401`/`423` (senha errada, por exemplo)
   * e não disparam o redirecionamento global.
   */
  silent?: boolean;
  /** Requisição feita sem ação da pessoa (atualização automática). */
  background?: boolean;
  signal?: AbortSignal;
}

function buildUrl(path: string, query: RequestOptions<unknown>['query']): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined) params.set(key, String(value));
  }
  const search = params.toString();
  return `${API_PREFIX}${path}${search ? `?${search}` : ''}`;
}

/** `Retry-After` em segundos (a forma que o servidor usa) ou data HTTP. */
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

/**
 * Chamada à API da Cúpula. Mesma origem, cookie de sessão junto, cabeçalho próprio nas
 * alterações, resposta validada pelo schema. Qualquer falha vira `ApiError`.
 */
export async function apiRequest<T>(options: RequestOptions<T>): Promise<T> {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Accept: 'application/json' };
  const init: RequestInit = { method, headers, credentials: 'same-origin', cache: 'no-store' };
  if (method !== 'GET') {
    headers[REQUEST_HEADER] = '1';
    headers['Content-Type'] = 'application/json';
    // POST, PATCH e PUT levam corpo JSON, mesmo vazio; DELETE não leva corpo.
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
