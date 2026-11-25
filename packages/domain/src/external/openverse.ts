import { DREAM_LICENSES, LIMITS } from '@cupula/contracts';
import { DomainError, ValidationError } from '../errors.ts';
import { cleanPlaceTerm, isRecord } from './parse.ts';
import { EXTERNAL_USER_AGENT, ExternalError } from './http.ts';
import type { ImageAsset, ImageSearchClient, ImageSearchItem, ImageSearchPage } from './types.ts';

const HOST = 'api.openverse.org';
const SEARCH_PATH = '/v1/images/';
const MAX_JSON_BYTES = 256 * 1_024;
const MAX_IMAGE_BYTES = LIMITS.dreamImageMaxBytes;
const MAX_TITLE = 200;
const MAX_TEXT = LIMITS.dreamCreditText;
const MAX_VERSION = 10;
const MAX_URL = LIMITS.dreamCreditUrl;
const MAX_FILETYPE = 20;
const PAGE_SIZE = LIMITS.dreamSearchResults;
const MAX_PAGE = LIMITS.dreamSearchPage;
const LICENSES: ReadonlySet<string> = new Set(DREAM_LICENSES);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;
const THUMB_PATH = /^\/v1\/images\/[0-9a-f-]{36}\/thumb\/$/u;

export class OpenverseRateLimitedError extends DomainError {
  readonly code = 'rate_limited';

  constructor() {
    super('O Openverse pediu para tentar de novo em instantes.');
  }
}

export interface OpenverseImageDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly timeoutMs?: number | undefined;
}

interface RawResponse {
  readonly bytes: Buffer;
}

function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const clean = value.replace(/[\u0000-\u001f\u007f-\u009f]/gu, ' ').trim();
  return clean.length === 0 ? null : clean.slice(0, max);
}

function httpsUrl(value: unknown): string | null {
  const clean = text(value, MAX_URL);
  if (clean === null) {
    return null;
  }
  try {
    return new URL(clean).protocol === 'https:' ? clean : null;
  } catch {
    return null;
  }
}

function dimension(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function toItem(value: unknown): ImageSearchItem | null {
  if (!isRecord(value)) {
    return null;
  }
  const id = text(value['id'], 36)?.toLowerCase() ?? '';
  if (!UUID.test(id)) {
    return null;
  }
  const license = text(value['license'], 20)?.toLowerCase() ?? '';
  if (!LICENSES.has(license)) {
    return null;
  }
  if (value['mature'] === true) {
    return null;
  }
  return {
    id,
    title: text(value['title'], MAX_TITLE) ?? '',
    creator: text(value['creator'], MAX_TEXT),
    creatorUrl: httpsUrl(value['creator_url']),
    license,
    licenseVersion: text(value['license_version'], MAX_VERSION),
    licenseUrl: httpsUrl(value['license_url']),
    landingUrl: httpsUrl(value['foreign_landing_url']),
    width: dimension(value['width']),
    height: dimension(value['height']),
    filetype: text(value['filetype'], MAX_FILETYPE)?.toLowerCase() ?? null,
    mature: false,
  };
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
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

function assertPath(path: string): void {
  if (path !== SEARCH_PATH && !THUMB_PATH.test(path)) {
    throw new ValidationError('Endereço externo inválido.');
  }
}

function buildUrl(path: string, query: Readonly<Record<string, string>>): URL {
  const url = new URL(`https://${HOST}${path}`);
  for (const [name, value] of Object.entries(query)) {
    url.searchParams.set(name, value);
  }
  return url;
}

export function createOpenverseImageClient(deps: OpenverseImageDeps = {}): ImageSearchClient {
  async function request(
    path: string,
    query: Readonly<Record<string, string>>,
    maxBytes: number,
    accept: string,
  ): Promise<RawResponse> {
    assertPath(path);
    const timeoutMs = deps.timeoutMs ?? 8_000;
    const fetcher = deps.fetch ?? globalThis.fetch;
    let response: Response;
    try {
      response = await fetcher(buildUrl(path, query), {
        method: 'GET',
        headers: { 'user-agent': EXTERNAL_USER_AGENT, accept },
        redirect: 'error',
        cache: 'no-store',
        credentials: 'omit',
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      throw new ExternalError(isTimeout(error) ? 'timeout' : 'network');
    }
    if (response.status === 429) {
      await response.body?.cancel().catch(() => undefined);
      throw new OpenverseRateLimitedError();
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      throw new ExternalError('network');
    }
    let bytes: Buffer | null;
    try {
      bytes = await readLimited(response, maxBytes);
    } catch (error) {
      throw new ExternalError(isTimeout(error) ? 'timeout' : 'network');
    }
    if (bytes === null) {
      throw new ExternalError('network');
    }
    return { bytes };
  }

  async function search(term: string, page: number): Promise<ImageSearchPage> {
    const query = cleanPlaceTerm(term);
    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
      throw new ValidationError('Página de busca inválida.');
    }
    const response = await request(
      SEARCH_PATH,
      {
        q: query,
        license: DREAM_LICENSES.join(','),
        mature: 'false',
        page_size: String(PAGE_SIZE),
        page: String(page),
      },
      MAX_JSON_BYTES,
      'application/json',
    );
    let payload: unknown;
    try {
      payload = JSON.parse(response.bytes.toString('utf8'));
    } catch {
      throw new ExternalError('network');
    }
    if (!isRecord(payload) || !Array.isArray(payload['results'])) {
      throw new ExternalError('network');
    }
    const items: ImageSearchItem[] = [];
    let rawCount = 0;
    for (const entry of payload['results']) {
      rawCount += 1;
      const item = toItem(entry);
      if (item !== null) {
        items.push(item);
      }
    }
    const pageCount = payload['page_count'];
    const hasMore =
      typeof pageCount === 'number' && Number.isSafeInteger(pageCount)
        ? page < pageCount
        : rawCount >= PAGE_SIZE;
    return { items, page, hasMore };
  }

  async function fetchThumb(id: string, query: Readonly<Record<string, string>>): Promise<Buffer> {
    const response = await request(`${SEARCH_PATH}${id}/thumb/`, query, MAX_IMAGE_BYTES, 'image/*');
    return response.bytes;
  }

  async function thumb(id: string, options: { fullSize?: boolean } = {}): Promise<ImageAsset> {
    const imageId = id.toLowerCase();
    if (!UUID.test(imageId)) {
      throw new ValidationError('Imagem inválida.');
    }
    if (options.fullSize === true) {
      try {
        const bytes = await fetchThumb(imageId, { full_size: 'true' });
        return { bytes, fullSize: true };
      } catch (error) {
        if (error instanceof OpenverseRateLimitedError) {
          throw error;
        }
      }
      const bytes = await fetchThumb(imageId, { compressed: 'false' });
      return { bytes, fullSize: false };
    }
    const bytes = await fetchThumb(imageId, {});
    return { bytes, fullSize: false };
  }

  return { search, thumb };
}
