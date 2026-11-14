import { existsSync } from 'node:fs';
import path from 'node:path';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AuthenticatedSession, Clock, Ctx, Vault } from '@cupula/domain';
import { UnauthorizedError } from '@cupula/domain';
import { REPO_ROOT } from './config.ts';

/** Arquivo `.env` da raiz do projeto. */
export const PROJECT_ENV_FILE = path.join(REPO_ROOT, '.env');

/**
 * Lê o `.env` da raiz, se existir, antes de a configuração ser lida. Usa o
 * `process.loadEnvFile` do Node (sem dependência nova). Variável já definida no ambiente
 * do terminal tem prioridade e não é sobrescrita. Nenhum valor é registrado em log.
 *
 * Devolve `true` quando o arquivo foi lido e `false` quando ele não existe.
 */
export function loadProjectEnv(file: string = PROJECT_ENV_FILE): boolean {
  if (!existsSync(file)) {
    return false;
  }
  process.loadEnvFile(file);
  return true;
}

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
