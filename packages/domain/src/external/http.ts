import { LIMITS } from '@cupula/contracts';
import { DomainError, ValidationError } from '../errors.ts';

export const EXTERNAL_HOSTS = {
  awesomeapi: 'economia.awesomeapi.com.br',
  frankfurter: 'api.frankfurter.app',
  nominatim: 'nominatim.openstreetmap.org',
  openfreemap: 'tiles.openfreemap.org',
  openmeteo: 'api.open-meteo.com',
  openmeteoGeo: 'geocoding-api.open-meteo.com',
  openverse: 'api.openverse.org',
} as const;

export type ExternalHost = (typeof EXTERNAL_HOSTS)[keyof typeof EXTERNAL_HOSTS];

const HOSTS: ReadonlySet<string> = new Set(Object.values(EXTERNAL_HOSTS));
const PATH_SEGMENT = /^[A-Za-z0-9._~%!$&'()*+,;=:@-]+$/u;
const QUERY_NAME = /^[a-z][a-z0-9_]*$/u;
const MAX_RESPONSE_BYTES = 16 * 1_024 * 1_024;

export const EXTERNAL_USER_AGENT = 'Cupula/0.0 (app local)';

export type ExternalErrorCode = 'network' | 'timeout' | 'rate_limited';

export class ExternalError extends DomainError {
  readonly code: ExternalErrorCode;

  constructor(code: ExternalErrorCode) {
    super(
      code === 'timeout'
        ? 'O serviço externo demorou demais para responder.'
        : code === 'rate_limited'
          ? 'O serviço externo pediu para tentar de novo em instantes.'
          : 'Não foi possível consultar o serviço externo.',
    );
    this.code = code;
  }
}

export interface ExternalHttpDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface ExternalRequest {
  readonly host: ExternalHost;
  readonly path: string;
  readonly query?: Readonly<Record<string, string>> | undefined;
  readonly accept?: string | undefined;
  readonly maxBytes: number;
}

export interface ExternalBytes {
  readonly bytes: Buffer;
  readonly contentType: string | null;
}

export function assertExternalHost(host: string): asserts host is ExternalHost {
  if (!HOSTS.has(host)) {
    throw new ValidationError('Serviço externo não permitido.');
  }
}

function assertPath(path: string): void {
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('?') ||
    path.includes('#') ||
    path.includes('\\')
  ) {
    throw new ValidationError('Endereço externo inválido.');
  }
  if (path === '/') {
    return;
  }
  const segments = path.slice(1).split('/');
  if (segments.length > 1 && segments[segments.length - 1] === '') {
    segments.pop();
  }
  for (const segment of segments) {
    if (
      segment.length === 0 ||
      segment === '.' ||
      segment === '..' ||
      !PATH_SEGMENT.test(segment)
    ) {
      throw new ValidationError('Endereço externo inválido.');
    }
  }
}

function assertRequest(request: ExternalRequest): void {
  assertExternalHost(request.host);
  assertPath(request.path);
  if (!Number.isInteger(request.maxBytes) || request.maxBytes < 1) {
    throw new ValidationError('Tamanho de resposta inválido.');
  }
  if (request.maxBytes > MAX_RESPONSE_BYTES) {
    throw new ValidationError('Tamanho de resposta inválido.');
  }
  for (const [name, value] of Object.entries(request.query ?? {})) {
    if (!QUERY_NAME.test(name) || value.length > 300 || /[\u0000-\u001f\u007f]/u.test(value)) {
      throw new ValidationError('Endereço externo inválido.');
    }
  }
}

function buildUrl(request: ExternalRequest): URL {
  const url = new URL(`https://${request.host}${request.path}`);
  for (const [name, value] of Object.entries(request.query ?? {})) {
    url.searchParams.set(name, value);
  }
  return url;
}

function isByteStream(value: unknown): value is ReadableStream<Uint8Array> {
  return value instanceof ReadableStream;
}

async function readLimited(response: Response, maxBytes: number): Promise<Buffer | null> {
  const body: unknown = response.body;
  if (body === null) {
    return Buffer.alloc(0);
  }
  if (!isByteStream(body)) {
    return Buffer.alloc(0);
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
  return Buffer.concat(chunks);
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

export async function fetchBytes(
  deps: ExternalHttpDeps,
  request: ExternalRequest,
): Promise<ExternalBytes> {
  assertRequest(request);
  const timeoutMs = deps.timeoutMs ?? LIMITS.travelExternalTimeoutMs;
  const url = buildUrl(request);
  const headers: Record<string, string> = {
    'user-agent': EXTERNAL_USER_AGENT,
    accept: request.accept ?? '*/*',
  };
  const init: RequestInit = {
    method: 'GET',
    headers,
    redirect: 'error',
    cache: 'no-store',
    credentials: 'omit',
    signal: AbortSignal.timeout(timeoutMs),
  };
  const fetcher = deps.fetch ?? globalThis.fetch;
  let response: Response;
  try {
    response = await fetcher(url, init);
  } catch (error) {
    throw new ExternalError(isTimeout(error) ? 'timeout' : 'network');
  }
  if (response.status === 429) {
    await response.body?.cancel().catch(() => undefined);
    throw new ExternalError('rate_limited');
  }
  if (!response.ok) {
    throw new ExternalError('network');
  }
  let bytes: Buffer | null;
  try {
    bytes = await readLimited(response, request.maxBytes);
  } catch (error) {
    throw new ExternalError(isTimeout(error) ? 'timeout' : 'network');
  }
  if (bytes === null) {
    throw new ExternalError('network');
  }
  return { bytes, contentType: response.headers.get('content-type') };
}

export async function fetchText(deps: ExternalHttpDeps, request: ExternalRequest): Promise<string> {
  const response = await fetchBytes(deps, request);
  return response.bytes.toString('utf8');
}

export async function fetchJson(
  deps: ExternalHttpDeps,
  request: ExternalRequest,
): Promise<unknown> {
  const text = await fetchText(deps, { ...request, accept: 'application/json' });
  if (text.trim().length === 0) {
    return null;
  }
  try {
    const value: unknown = JSON.parse(text);
    return value;
  } catch {
    throw new ExternalError('network');
  }
}
