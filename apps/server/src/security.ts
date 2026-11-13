import { randomUUID } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { routePath } from 'hono/route';
import { MAX_FILE_BYTES } from '@cupula/contracts';
import { PayloadTooLargeError } from '@cupula/domain';
import type { Logger } from '@cupula/domain';
import { API_PREFIX, isApiPath } from './env.ts';
import type { AppEnv } from './env.ts';
import { refused, unsupportedMediaType } from './errors.ts';

type Middleware = MiddlewareHandler<AppEnv>;

export const MAX_JSON_BYTES = 1024 * 1024;
/** Teto do corpo do upload: o arquivo mais a moldura do multipart (limites, cabeçalhos, nome). */
export const MAX_UPLOAD_BODY_BYTES = MAX_FILE_BYTES + 1024 * 1024;

/** CSP do contrato (`docs/arquitetura.md`, "Segurança HTTP"). */
export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; " +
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
const JSON_BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);
const JSON_CONTENT_TYPE = /^application\/json\s*(;.*)?$/i;
const MULTIPART_CONTENT_TYPE = /^multipart\/form-data\s*;/i;

export function isUploadRequest(method: string, pathname: string): boolean {
  return method === 'POST' && pathname === `${API_PREFIX}/files`;
}

/**
 * Id próprio de cada requisição (o do cliente não é aproveitado) e uma linha de log com
 * método, padrão da rota, status e duração. A URL crua, o corpo e os cabeçalhos não entram:
 * a query pode ter o texto da busca, e os cabeçalhos têm o cookie.
 */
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

/**
 * Cabeçalhos de segurança em toda resposta. Fica antes das conferências de Host e Origin
 * na cadeia porque age na volta: assim as recusas e os erros também saem com eles.
 */
export function securityHeaders(): Middleware {
  return async (c, next) => {
    await next();
    const { headers } = c.res;
    // O download de arquivo do usuário define uma CSP mais dura (`sandbox`); essa fica.
    if (!headers.has('Content-Security-Policy')) {
      headers.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    }
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Referrer-Policy', 'no-referrer');
    headers.set('Cross-Origin-Opener-Policy', 'same-origin');
    headers.set('Cross-Origin-Resource-Policy', 'same-origin');
    headers.set('Permissions-Policy', PERMISSIONS_POLICY);
    headers.set('X-Frame-Options', 'DENY');
    if (isApiPath(c.req.path) && !headers.has('Cache-Control')) {
      headers.set('Cache-Control', 'no-store');
    }
  };
}

/** Lista fechada de `Host`: barra DNS rebinding (um domínio de fora apontado para 127.0.0.1). */
export function hostAllowlist(port: number): Middleware {
  const allowed = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  if (port === 80) {
    // Na porta padrão do http o navegador omite a porta.
    allowed.add('127.0.0.1');
    allowed.add('localhost');
  }
  return async (c, next) => {
    const host = c.req.header('host');
    if (host === undefined || !allowed.has(host.toLowerCase())) {
      throw refused();
    }
    await next();
  };
}

/**
 * Sem CORS: `Origin`, quando vem, tem de ser a própria origem, e nenhum cabeçalho
 * `Access-Control-*` é emitido. Preflight é sempre recusado.
 */
export function originCheck(port: number): Middleware {
  const allowed = new Set([`http://127.0.0.1:${port}`, `http://localhost:${port}`]);
  if (port === 80) {
    allowed.add('http://127.0.0.1');
    allowed.add('http://localhost');
  }
  return async (c, next) => {
    const origin = c.req.header('origin');
    if (origin !== undefined && !allowed.has(origin)) {
      throw refused();
    }
    const site = c.req.header('sec-fetch-site')?.toLowerCase();
    if (site === 'cross-site') {
      throw refused();
    }
    // Outra porta de localhost é "same-site" e receberia o cookie mesmo com SameSite=Strict.
    // A API só atende a própria origem (ou navegação direta, `none`).
    if (site === 'same-site' && isApiPath(c.req.path)) {
      throw refused();
    }
    if (c.req.method === 'OPTIONS') {
      throw refused();
    }
    await next();
  };
}

/**
 * CSRF: alteração de estado exige o cabeçalho próprio (um formulário de outro site não
 * consegue mandar) e `Origin` presente; a validade do `Origin` já foi conferida antes.
 */
export function csrfGuard(): Middleware {
  return async (c, next) => {
    if (!SAFE_METHODS.has(c.req.method)) {
      if (c.req.header('x-cupula-request') !== '1' || c.req.header('origin') === undefined) {
        throw refused();
      }
    }
    await next();
  };
}

/**
 * Limite de corpo. Com `Content-Length`, recusa antes de ler; sem ele, a leitura para
 * assim que o limite é ultrapassado.
 */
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
  return (c, next) => (isUploadRequest(c.req.method, c.req.path) ? upload(c, next) : json(c, next));
}

function declaresBody(headers: Headers): boolean {
  if (headers.has('transfer-encoding')) {
    return true;
  }
  const length = headers.get('content-length');
  return length !== null && length !== '0';
}

/**
 * Corpo da API só em JSON (ou multipart no upload). `text/plain` e os tipos de formulário
 * são os que outro site consegue enviar sem preflight; aqui eles nem chegam à rota.
 */
export function contentTypeGuard(): Middleware {
  return async (c, next) => {
    const { method } = c.req;
    if (isApiPath(c.req.path) && JSON_BODY_METHODS.has(method)) {
      const contentType = c.req.header('content-type');
      if (isUploadRequest(method, c.req.path)) {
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
