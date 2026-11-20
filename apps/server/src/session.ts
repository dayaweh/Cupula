import type { Context, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import { LockedError, UnauthorizedError } from '@cupula/domain';
import type { AuthenticatedSession, Clock, SessionGrant, Vault } from '@cupula/domain';
import { API_PREFIX, GOOGLE_CALLBACK_PATH, isApiPath } from './env.ts';
import type { AppEnv } from './env.ts';

/**
 * O prefixo `__Host-` obriga `Secure`, `Path=/` e ausência de `Domain`: o navegador recusa
 * o cookie se alguém tentar defini-lo de outro jeito ou a partir de outro host.
 */
export const SESSION_COOKIE = '__Host-cupula_session';
export const BACKGROUND_HEADER = 'x-cupula-background';

const PUBLIC_ROUTES = new Set([
  `GET ${API_PREFIX}/status`,
  `POST ${API_PREFIX}/auth/setup`,
  `POST ${API_PREFIX}/auth/login`,
  `GET ${GOOGLE_CALLBACK_PATH}`,
]);

const LOCK_EXEMPT_ROUTES = new Set([
  `GET ${API_PREFIX}/status`,
  `GET ${API_PREFIX}/auth/session`,
  `POST ${API_PREFIX}/auth/unlock`,
  `POST ${API_PREFIX}/auth/logout`,
]);

// `Secure` mesmo em http: `cupula.localhost` é contexto seguro para o navegador, que aceita e
// devolve o cookie ali (conferido no Chrome) e o esconde de páginas http de outros hosts.
// Sem `Domain`, o cookie vale só para o host exato.
const COOKIE_BASE = { httpOnly: true, secure: true, sameSite: 'Strict', path: '/' } as const;

export function setSessionCookie(c: Context, grant: SessionGrant, now: Clock): void {
  const maxAge = Math.max(0, Math.floor((grant.expiresAt - now()) / 1000));
  setCookie(c, SESSION_COOKIE, grant.token, { ...COOKIE_BASE, maxAge });
}

export function clearSessionCookie(c: Context): void {
  setCookie(c, SESSION_COOKIE, '', { ...COOKIE_BASE, maxAge: 0 });
}

export function isBackgroundRequest(c: Context): boolean {
  return c.req.header(BACKGROUND_HEADER) === '1';
}

export function readSession(
  c: Context,
  vault: Vault,
  options: { readonly background?: boolean } = {},
): AuthenticatedSession | undefined {
  const token = getCookie(c, SESSION_COOKIE);
  if (token === undefined || token === '') {
    return undefined;
  }
  try {
    return vault.authenticate(token, {
      activity: !(options.background ?? isBackgroundRequest(c)),
    });
  } catch (error) {
    if (error instanceof UnauthorizedError) {
      return undefined;
    }
    throw error;
  }
}

export function sessionGuard(vault: Vault): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (isApiPath(c.req.path)) {
      // HEAD é atendido pela rota GET correspondente.
      const method = c.req.method === 'HEAD' ? 'GET' : c.req.method;
      const key = `${method} ${c.req.path}`;
      if (!PUBLIC_ROUTES.has(key)) {
        const session = readSession(c, vault);
        if (session === undefined) {
          throw new UnauthorizedError();
        }
        if (session.locked && !LOCK_EXEMPT_ROUTES.has(key)) {
          throw new LockedError();
        }
        c.set('session', session);
      }
    }
    await next();
  };
}
