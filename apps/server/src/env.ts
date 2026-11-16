import { existsSync } from 'node:fs';
import path from 'node:path';
import type { OpenAPIHono } from '@hono/zod-openapi';
import type { Context } from 'hono';
import type { AuthenticatedSession, Clock, Ctx, Vault } from '@cupula/domain';
import { UnauthorizedError } from '@cupula/domain';
import { LOOPBACK_HOST, REPO_ROOT } from './config.ts';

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

// ---------------------------------------------------------------------------------------
// Google Calendar (contrato da fase 3, seções 2.2, 4.4 e 6.4)
// ---------------------------------------------------------------------------------------

/** Nome da variável do cliente OAuth; o valor nunca é registrado em log. */
export const GOOGLE_CLIENT_ID_VAR = 'GOOGLE_CLIENT_ID';
/** Nome da variável do segredo do cliente; o valor nunca é registrado em log. */
export const GOOGLE_CLIENT_SECRET_VAR = 'GOOGLE_CLIENT_SECRET'; // scan-secrets: allow (nome da variável, não é valor)
/** Caminho do callback do loopback (2.2, passo 3); a rota em si é da tarefa C2. */
export const GOOGLE_CALLBACK_PATH = '/api/v1/integrations/google/callback';

/** Credenciais do cliente Desktop lidas do `.env`; `null` quando o app não está configurado. */
export interface GoogleClientCredentials {
  readonly clientId: string | null;
  readonly clientSecret: string | null;
}

type Env = Readonly<Record<string, string | undefined>>;

function readSecretVar(env: Env, name: string): string | null {
  const raw = env[name]?.trim() ?? '';
  return raw.length === 0 ? null : raw;
}

/**
 * Lê `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` do ambiente (2.2 e 4.4). O servidor **sobe sem
 * elas**: o resultado vira `configured: false` no status e o botão "Conectar" explica o que
 * falta. Nenhum valor daqui vai para log, resposta ou histórico (6.4).
 */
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
