import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCupula } from '@cupula/domain';
import type { CupulaOptions, Logger, Vault } from '@cupula/domain';
import { createApp } from './app.ts';
import type { App } from './env.ts';
import { SESSION_COOKIE } from './session.ts';

export const PORT = 4317;
export const ORIGIN = `http://cupula.localhost:${PORT}`;
export const HOST = `cupula.localhost:${PORT}`;
export const PASSWORD = 'senha mestra de teste';
export const WRONG_PASSWORD = 'senha errada de teste';
export const API = '/api/v1';

/** SOMENTE PARA TESTES: o mínimo que o Argon2 aceita, para cada senha não levar meio segundo. */
const TEST_KDF: NonNullable<CupulaOptions['testKdf']> = {
  memoryKiB: 8,
  iterations: 1,
  parallelism: 1,
};

export interface LogLine {
  readonly level: string;
  readonly message: string;
  readonly fields: Readonly<Record<string, string | number | boolean>>;
}

export interface Harness {
  readonly dataDir: string;
  readonly vault: Vault;
  readonly app: App;
  readonly logs: LogLine[];
}

const dirs: string[] = [];
const vaults: Vault[] = [];

export function tempDir(prefix = 'cupula-server-'): string {
  const dir = mkdtempSync(path.join(tmpdir(), prefix));
  dirs.push(dir);
  return dir;
}

export function cleanup(): void {
  for (const vault of vaults.splice(0)) {
    vault.close();
  }
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  }
}

/** Cofre real em pasta temporária e a aplicação por cima, sem abrir porta. */
export function createHarness(options: { dataDir?: string; webDist?: string } = {}): Harness {
  const dataDir = options.dataDir ?? tempDir();
  const logs: LogLine[] = [];
  const capture =
    (level: string): Logger['info'] =>
    (message, fields) => {
      logs.push({ level, message, fields: fields ?? {} });
    };
  const logger: Logger = {
    info: capture('info'),
    warn: capture('warn'),
    error: capture('error'),
  };
  const vault = createCupula({ dataDir, logger, testKdf: TEST_KDF });
  vaults.push(vault);
  const app = createApp({
    vault,
    port: PORT,
    logger,
    version: '9.9.9',
    // Pasta que não existe: os testes de estáticos passam a sua.
    webDist: options.webDist ?? path.join(dataDir, 'sem-front'),
  });
  return { dataDir, vault, app, logs };
}

export type RequestBody = string | Blob | FormData;

export interface CallOptions {
  readonly method?: string;
  /** Vira corpo JSON, com `Content-Type: application/json`. */
  readonly json?: unknown;
  /** Corpo cru; o chamador cuida do `Content-Type`. */
  readonly body?: RequestBody;
  readonly cookie?: string;
  /** `null` remove um cabeçalho padrão. */
  readonly headers?: Readonly<Record<string, string | null>>;
}

/**
 * Chamada como a do navegador na própria origem: `Host` certo e, em método que altera
 * estado, `Origin` e `X-Cupula-Request`. Os testes de segurança tiram ou trocam cada um.
 */
export function call(app: App, target: string, options: CallOptions = {}): Promise<Response> {
  const method = options.method ?? (options.json === undefined ? 'GET' : 'POST');
  const headers = new Headers({ Host: HOST });
  if (method !== 'GET' && method !== 'HEAD') {
    headers.set('Origin', ORIGIN);
    headers.set('X-Cupula-Request', '1');
  }
  if (options.cookie !== undefined) {
    headers.set('Cookie', options.cookie);
  }
  if (options.json !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    if (value === null) {
      headers.delete(name);
    } else {
      headers.set(name, value);
    }
  }
  const body = options.json === undefined ? options.body : JSON.stringify(options.json);
  return Promise.resolve(
    app.request(`http://${HOST}${target}`, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
    }),
  );
}

/** `nome=valor` do cookie de sessão que a resposta definiu. */
export function sessionCookie(response: Response): string {
  const header = response.headers
    .getSetCookie()
    .find((item) => item.startsWith(`${SESSION_COOKIE}=`));
  if (header === undefined) {
    throw new Error('A resposta não definiu o cookie de sessão.');
  }
  return header.split(';')[0] ?? '';
}

export interface Signed extends Harness {
  readonly cookie: string;
}

/** Aplicação já configurada, com uma sessão aberta. */
export async function signedIn(options: { webDist?: string } = {}): Promise<Signed> {
  const harness = createHarness(options);
  const response = await call(harness.app, `${API}/auth/setup`, { json: { password: PASSWORD } });
  if (response.status !== 200) {
    throw new Error(`O setup de teste falhou com status ${response.status}.`);
  }
  return { ...harness, cookie: sessionCookie(response) };
}

interface ErrorBody {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: Record<string, unknown>;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function readJson(response: Response): Promise<Record<string, unknown>> {
  const parsed: unknown = await response.json();
  if (!isRecord(parsed)) {
    throw new Error('A resposta não é um objeto JSON.');
  }
  return parsed;
}

export async function readError(response: Response): Promise<ErrorBody['error']> {
  const body = await readJson(response);
  const { error } = body;
  if (!isRecord(error) || typeof error.code !== 'string' || typeof error.message !== 'string') {
    throw new Error('A resposta não está no envelope de erro.');
  }
  return {
    code: error.code,
    message: error.message,
    ...(isRecord(error.details) ? { details: error.details } : {}),
  };
}

/** Lista `items` de uma resposta, com cada item como objeto. */
export async function readItems(response: Response): Promise<Record<string, unknown>[]> {
  const { items } = await readJson(response);
  if (!Array.isArray(items)) {
    throw new Error('A resposta não tem a lista items.');
  }
  return items.filter(isRecord);
}

export function text(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Esperava um texto.');
  }
  return value;
}
