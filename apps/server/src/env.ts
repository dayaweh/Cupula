import { existsSync } from 'node:fs';
import path from 'node:path';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AuthenticatedSession, Clock, Ctx, Vault } from '@cupula/domain';
import { UnauthorizedError } from '@cupula/domain';
import { LOOPBACK_HOST, REPO_ROOT } from './config.ts';

export const PROJECT_ENV_FILE = path.join(REPO_ROOT, '.env');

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
    session: AuthenticatedSession | undefined;
  };
}

export type App = OpenAPIHono<AppEnv>;

export interface RouteDeps {
  readonly vault: Vault;
  readonly now: Clock;
  readonly version: string;
  readonly port: number;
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

export function ctxOf(c: Context<AppEnv>, vault: Vault): Ctx {
  return vault.ctx(sessionOf(c), c.get('requestId'));
}

export const GOOGLE_CLIENT_ID_VAR = 'GOOGLE_CLIENT_ID';
export const GOOGLE_CLIENT_SECRET_VAR = 'GOOGLE_CLIENT_SECRET'; // scan-secrets: allow (nome da variável, não é valor)
export const GOOGLE_CALLBACK_PATH = '/api/v1/integrations/google/callback';

export interface GoogleClientCredentials {
  readonly clientId: string | null;
  readonly clientSecret: string | null;
}

type Env = Readonly<Record<string, string | undefined>>;

function readSecretVar(env: Env, name: string): string | null {
  const raw = env[name]?.trim() ?? '';
  return raw.length === 0 ? null : raw;
}

export function googleCredentialsFromEnv(env: Env = process.env): GoogleClientCredentials {
  return {
    clientId: readSecretVar(env, GOOGLE_CLIENT_ID_VAR),
    clientSecret: readSecretVar(env, GOOGLE_CLIENT_SECRET_VAR), // scan-secrets: allow (identificador, não é valor)
  };
}

/**
 * `redirect_uri` do callback: loopback na porta real do servidor (2.2 e 6.2). O Google só
 * aceita IP de loopback para app instalado; o `Location` de volta é montado no host canônico
 * pela C2, nunca com o `Host` recebido.
 */
export function googleRedirectUri(port: number): string {
  return `http://${LOOPBACK_HOST}:${port}${GOOGLE_CALLBACK_PATH}`;
}
