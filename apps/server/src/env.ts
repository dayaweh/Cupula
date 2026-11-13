import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AuthenticatedSession, Clock, Ctx, Vault } from '@cupula/domain';
import { UnauthorizedError } from '@cupula/domain';

export interface AppEnv {
  Variables: {
    requestId: string;
    /** Preenchida pelo middleware de sessão nas rotas protegidas. */
    session: AuthenticatedSession | undefined;
  };
}

export type App = OpenAPIHono<AppEnv>;

export interface RouteDeps {
  readonly vault: Vault;
  readonly now: Clock;
  readonly version: string;
}

export const API_PREFIX = '/api/v1';

export function isApiPath(pathname: string): boolean {
  return pathname === '/api' || pathname.startsWith('/api/');
}

export function sessionOf(c: Context<AppEnv>): AuthenticatedSession {
  const session = c.get('session');
  if (session === undefined) {
    throw new UnauthorizedError();
  }
  return session;
}

/** Contexto de domínio da requisição: usuário da sessão e id da requisição. */
export function ctxOf(c: Context<AppEnv>, vault: Vault): Ctx {
  return vault.ctx(sessionOf(c), c.get('requestId'));
}
