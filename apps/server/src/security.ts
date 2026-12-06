import { randomUUID } from 'node:crypto';
import type { Context, MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { routePath } from 'hono/route';
import {
  FINANCE_IMPORT_MAX_BYTES,
  LIMITS,
  MAX_FILE_BYTES,
  MCP_LIMITS,
  PEOPLE_IMPORT_MAX_BYTES,
  PERSON_PHOTO_MAX_BYTES,
} from '@cupula/contracts';
import { PayloadTooLargeError } from '@cupula/domain';
import type { Logger } from '@cupula/domain';
import { canonicalHost, canonicalOrigin, LEGACY_HOSTNAMES, LOOPBACK_HOST } from './config.ts';
import { API_PREFIX, GOOGLE_CALLBACK_PATH, isApiPath, MCP_PATH } from './env.ts';
import type { AppEnv } from './env.ts';
import { refused, unsupportedMediaType } from './errors.ts';

type Middleware = MiddlewareHandler<AppEnv>;

export const MAX_JSON_BYTES = 1024 * 1024;
export const MAX_UPLOAD_BODY_BYTES = MAX_FILE_BYTES + 1024 * 1024;
export const MAX_FINANCE_IMPORT_BODY_BYTES = FINANCE_IMPORT_MAX_BYTES + 1024 * 1024;
export const MAX_PEOPLE_IMPORT_BODY_BYTES = PEOPLE_IMPORT_MAX_BYTES + 1024 * 1024;
export const MAX_PERSON_PHOTO_BODY_BYTES = PERSON_PHOTO_MAX_BYTES + 1024 * 1024;
export const MAX_TRAVEL_PHOTO_BODY_BYTES = LIMITS.travelPhotoUploadMaxBytes + 1024 * 1024;
export const MAX_TRAVEL_RESERVATION_FILE_BODY_BYTES = MAX_FILE_BYTES + 1024 * 1024;
export const MAX_DREAM_IMAGE_BODY_BYTES =
  LIMITS.dreamImageMaxBytes + LIMITS.dreamThumbMaxBytes + 1024 * 1024;

export const CALENDAR_STYLE_HASH = 'sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=';

export const CALENDAR_STYLE_HASHES = [CALENDAR_STYLE_HASH] as const;

export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; worker-src 'self'; " +
  `style-src 'self' ${CALENDAR_STYLE_HASHES.map((hash) => `'${hash}'`).join(' ')}; ` +
  "style-src-attr 'unsafe-inline'; " +
  "img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; " +
  "base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const PERMISSIONS_POLICY = [
  'accelerometer',
  'autoplay',
  'bluetooth',
  'browsing-topics',
  'camera',
  'display-capture',
  'encrypted-media',
  'geolocation',
  'gyroscope',
  'hid',
  'idle-detection',
  'magnetometer',
  'microphone',
  'midi',
  'payment',
  'screen-wake-lock',
  'serial',
  'usb',
  'xr-spatial-tracking',
]
  .map((feature) => `${feature}=()`)
  .join(', ');

const KNOWN_METHODS = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const SAFE_METHODS = new Set(['GET', 'HEAD']);
const JSON_CONTENT_TYPE = /^application\/json\s*(;.*)?$/i;
const MULTIPART_CONTENT_TYPE = /^multipart\/form-data\s*;/i;

export function isUploadRequest(method: string, pathname: string): boolean {
  return method === 'POST' && pathname === `${API_PREFIX}/files`;
}

export function isFinanceImportPreviewRequest(method: string, pathname: string): boolean {
  return method === 'POST' && pathname === `${API_PREFIX}/finance/imports/preview`;
}

export function isPeopleImportPreviewRequest(method: string, pathname: string): boolean {
  return method === 'POST' && pathname === `${API_PREFIX}/people/imports/preview`;
}

const PERSON_PHOTO_PATH = new RegExp(`^${API_PREFIX}/people/[^/]+/photo$`, 'u');

export function isPersonPhotoRequest(method: string, pathname: string): boolean {
  return method === 'PUT' && PERSON_PHOTO_PATH.test(pathname);
}

const TRAVEL_PHOTO_PATH = new RegExp(`^${API_PREFIX}/travel/trips/[^/]+/photos$`, 'u');
const DREAM_IMAGE_PATH = new RegExp(`^${API_PREFIX}/dreams/images$`, 'u');
const TRAVEL_RESERVATION_FILE_PATH = new RegExp(
  `^${API_PREFIX}/travel/trips/[^/]+/reservations/[^/]+/files$`,
  'u',
);

export function isTravelPhotoRequest(method: string, pathname: string): boolean {
  return method === 'POST' && TRAVEL_PHOTO_PATH.test(pathname);
}

export function isTravelReservationFileRequest(method: string, pathname: string): boolean {
  return method === 'POST' && TRAVEL_RESERVATION_FILE_PATH.test(pathname);
}

export function isDreamImageRequest(method: string, pathname: string): boolean {
  return method === 'POST' && DREAM_IMAGE_PATH.test(pathname);
}

function isMultipartRequest(method: string, pathname: string): boolean {
  return (
    isUploadRequest(method, pathname) ||
    isFinanceImportPreviewRequest(method, pathname) ||
    isPeopleImportPreviewRequest(method, pathname) ||
    isPersonPhotoRequest(method, pathname) ||
    isTravelPhotoRequest(method, pathname) ||
    isTravelReservationFileRequest(method, pathname) ||
    isDreamImageRequest(method, pathname)
  );
}

export function requestLog(logger: Logger): Middleware {
  return async (c, next) => {
    const requestId = randomUUID();
    const startedAt = performance.now();
    c.set('requestId', requestId);
    c.set('session', undefined);
    await next();
    c.res.headers.set('X-Request-Id', requestId);
    logger.info('http', {
      method: KNOWN_METHODS.has(c.req.method) ? c.req.method : 'OTHER',
      route: routePath(c),
      status: c.res.status,
      durationMs: Math.round(performance.now() - startedAt),
      requestId,
    });
  };
}

export function securityHeaders(): Middleware {
  return async (c, next) => {
    await next();
    const { headers } = c.res;
    if (!headers.has('Content-Security-Policy')) {
      headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    }
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    headers.set('Permissions-Policy', PERMISSIONS_POLICY);
    if (!headers.has('X-Frame-Options')) {
      headers.set('X-Frame-Options', 'DENY');
    }
    if (isApiPath(c.req.path) && !headers.has('Cache-Control')) {
      headers.set('Cache-Control', 'no-store');
    }
  };
}

function legacyHosts(port: number): Set<string> {
  const hosts = new Set<string>();
  for (const name of LEGACY_HOSTNAMES) {
    hosts.add(`${name}:${port}`);
    if (port === 80) {
      hosts.add(name);
    }
  }
  return hosts;
}

function isDocumentNavigation(c: Context<AppEnv>): boolean {
  return (
    SAFE_METHODS.has(c.req.method) &&
    !isApiPath(c.req.path) &&
    c.req.header('sec-fetch-mode')?.toLowerCase() === 'navigate' &&
    c.req.header('sec-fetch-dest')?.toLowerCase() === 'document'
  );
}

function loopbackHosts(port: number): Set<string> {
  const hosts = new Set<string>([`${LOOPBACK_HOST}:${port}`]);
  if (port === 80) {
    hosts.add(LOOPBACK_HOST);
  }
  return hosts;
}

export function isGoogleCallbackRequest(c: Context<AppEnv>, port: number): boolean {
  return (
    c.req.method === 'GET' &&
    c.req.path === GOOGLE_CALLBACK_PATH &&
    loopbackHosts(port).has(c.req.header('host')?.toLowerCase() ?? '')
  );
}

const OAUTH_DISCOVERY_PREFIX = '/.well-known/oauth-';

export function hostAllowlist(port: number): Middleware {
  const canonical = canonicalHost(port);
  const legacy = legacyHosts(port);
  const origin = canonicalOrigin(port);
  const mcpHosts = new Set([canonical, ...loopbackHosts(port)]);
  return async (c, next) => {
    const host = c.req.header('host')?.toLowerCase();
    if (c.req.path === MCP_PATH || c.req.path.startsWith(OAUTH_DISCOVERY_PREFIX)) {
      if (host !== undefined && mcpHosts.has(host)) {
        await next();
        return;
      }
      throw refused();
    }
    if (host === canonical) {
      await next();
      return;
    }
    if (isGoogleCallbackRequest(c, port)) {
      await next();
      return;
    }
    if (host !== undefined && legacy.has(host)) {
      if (SAFE_METHODS.has(c.req.method) && !isApiPath(c.req.path)) {
        const requested = new URL(c.req.url);
        const target = new URL(origin);
        target.pathname = requested.pathname;
        target.search = requested.search;
        c.header('Cache-Control', 'no-store');
        return c.redirect(target.href, 308);
      }
    }
    throw refused();
  };
}

export function originCheck(port: number): Middleware {
  const allowed = canonicalOrigin(port);
  return async (c, next) => {
    const origin = c.req.header('origin');
    if (c.req.path === MCP_PATH) {
      if (origin !== undefined && origin !== allowed) {
        throw refused();
      }
      await next();
      return;
    }
    if (origin !== undefined && origin !== allowed) {
      throw refused();
    }
    if (c.req.method === 'OPTIONS') {
      throw refused();
    }
    const site = c.req.header('sec-fetch-site')?.toLowerCase();
    const trusted = site === undefined || site === 'same-origin' || site === 'none';
    if (!trusted && !isDocumentNavigation(c) && !isGoogleCallbackRequest(c, port)) {
      throw refused();
    }
    await next();
  };
}

export function csrfGuard(): Middleware {
  return async (c, next) => {
    if (c.req.path === MCP_PATH) {
      await next();
      return;
    }
    if (!SAFE_METHODS.has(c.req.method)) {
      if (c.req.header('x-cupula-request') !== '1' || c.req.header('origin') === undefined) {
        throw refused();
      }
    }
    await next();
  };
}

export function bodyLimits(): Middleware {
  const json = bodyLimit({
    maxSize: MAX_JSON_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('O corpo da requisição passa do limite de 1 MiB.');
    },
  });
  const upload = bodyLimit({
    maxSize: MAX_UPLOAD_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('O arquivo passa do limite de 50 MiB.');
    },
  });
  const importPreview = bodyLimit({
    maxSize: MAX_FINANCE_IMPORT_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('O arquivo passa do limite de 5 MB.');
    },
  });
  const peopleImportPreview = bodyLimit({
    maxSize: MAX_PEOPLE_IMPORT_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('O arquivo passa do limite de 10 MiB.');
    },
  });
  const personPhoto = bodyLimit({
    maxSize: MAX_PERSON_PHOTO_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('A foto passa do limite de 5 MiB.');
    },
  });
  const travelPhoto = bodyLimit({
    maxSize: MAX_TRAVEL_PHOTO_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('A foto passa do limite de 10 MiB.');
    },
  });
  const travelReservationFile = bodyLimit({
    maxSize: MAX_TRAVEL_RESERVATION_FILE_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('O arquivo passa do limite de 50 MiB.');
    },
  });
  const dreamImage = bodyLimit({
    maxSize: MAX_DREAM_IMAGE_BODY_BYTES,
    onError: () => {
      throw new PayloadTooLargeError('As imagens passam do limite de 15 MiB.');
    },
  });
  const mcp = bodyLimit({
    maxSize: MCP_LIMITS.maxBodyBytes,
    onError: () => {
      throw new PayloadTooLargeError('O corpo da requisição passa do limite de 256 KiB.');
    },
  });
  return (c, next) => {
    const { method, path } = c.req;
    if (path === MCP_PATH) {
      return mcp(c, next);
    }
    if (isUploadRequest(method, path)) {
      return upload(c, next);
    }
    if (isFinanceImportPreviewRequest(method, path)) {
      return importPreview(c, next);
    }
    if (isPeopleImportPreviewRequest(method, path)) {
      return peopleImportPreview(c, next);
    }
    if (isPersonPhotoRequest(method, path)) {
      return personPhoto(c, next);
    }
    if (isTravelPhotoRequest(method, path)) {
      return travelPhoto(c, next);
    }
    if (isTravelReservationFileRequest(method, path)) {
      return travelReservationFile(c, next);
    }
    if (isDreamImageRequest(method, path)) {
      return dreamImage(c, next);
    }
    return json(c, next);
  };
}

function declaresBody(headers: Headers): boolean {
  if (headers.has('transfer-encoding')) {
    return true;
  }
  const length = headers.get('content-length');
  return length !== null && length !== '0';
}

export function contentTypeGuard(): Middleware {
  return async (c, next) => {
    const { method } = c.req;
    if (c.req.path === MCP_PATH) {
      if (method === 'POST') {
        const contentType = c.req.header('content-type');
        const accept = c.req.header('accept') ?? '';
        if (contentType === undefined || !JSON_CONTENT_TYPE.test(contentType)) {
          throw unsupportedMediaType('application/json');
        }
        if (!accept.includes('application/json')) {
          throw unsupportedMediaType('application/json, text/event-stream');
        }
      }
      await next();
      return;
    }
    if (isApiPath(c.req.path) && !SAFE_METHODS.has(method)) {
      const contentType = c.req.header('content-type');
      if (isMultipartRequest(method, c.req.path)) {
        if (contentType === undefined || !MULTIPART_CONTENT_TYPE.test(contentType)) {
          throw unsupportedMediaType('multipart/form-data');
        }
      } else if (contentType !== undefined) {
        if (!JSON_CONTENT_TYPE.test(contentType)) {
          throw unsupportedMediaType('application/json');
        }
      } else if (declaresBody(c.req.raw.headers)) {
        throw unsupportedMediaType('application/json');
      }
    }
    await next();
  };
}
