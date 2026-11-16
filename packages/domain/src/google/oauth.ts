import { GOOGLE_SCOPES } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';
import { requestGoogleJson } from './client.ts';
import type { GoogleClientLogger } from './client.ts';
import { GOOGLE_ENDPOINTS, isLoopbackHost } from './endpoints.ts';
import type { GoogleEndpoints } from './endpoints.ts';
import { GoogleApiError } from './errors.ts';

/**
 * OAuth 2.0 com PKCE para app local (contrato da fase 3, 2.2, 4.1 e 6.2).
 *
 * O módulo é **puro**: recebe `fetch` e endpoints, não conhece banco, sessão, Hono nem
 * `process.env`. Quem grava o `state`, cifra o verifier e guarda os tokens é o serviço de
 * contas (B2); aqui ficam só a URL de autorização e as três chamadas do Google:
 *
 * - `exchangeCode`: `grant_type=authorization_code` com `code_verifier` e o **mesmo**
 *   `redirect_uri` da autorização;
 * - `refreshAccessToken`: `grant_type=refresh_token`;
 * - `revokeToken`: revogação best effort da desconexão (2.11), que devolve `false` em vez de
 *   derrubar o fluxo.
 *
 * A URL pede exatamente os dois escopos de `GOOGLE_SCOPES`, com `access_type=offline` e
 * `prompt=consent` (2.1 e 6.1). Nenhuma resposta do Google é repassada ao front.
 */

const MAX_TOKEN = 2_048;
const MAX_SCOPE_LENGTH = 200;
const MAX_SCOPES = 5;
const TOKEN_ERROR_BYTES = 64 * 1_024;
const REVOKE_TIMEOUT_MS = 5_000;
const DEFAULT_EXPIRES_IN_SECONDS = 3_600;

const CLIENT_ID_PATTERN = /^[\x21-\x7e]{1,512}$/u;
const VERIFIER_PATTERN = /^[A-Za-z0-9._~-]{43,128}$/u;
const CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/u;
const STATE_PATTERN = /^[A-Za-z0-9._~-]{16,256}$/u;
const CODE_PATTERN = /^[\x21-\x7e]{1,512}$/u;

export interface OAuthDeps {
  readonly fetch?: typeof fetch | undefined;
  readonly logger?: GoogleClientLogger | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface AuthorizationUrlInput {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly state: string;
  readonly codeChallenge: string;
  readonly scopes?: readonly string[] | undefined;
  readonly endpoints?: GoogleEndpoints | undefined;
}

export interface TokenSet {
  readonly accessToken: string;
  readonly refreshToken: string | null;
  readonly expiresAt: number;
  readonly scopes: readonly string[];
  readonly tokenType: string;
}

export interface AccessToken {
  readonly accessToken: string;
  readonly expiresAt: number;
  readonly scopes: readonly string[];
}

export interface ExchangeInput extends OAuthDeps {
  readonly code: string;
  readonly codeVerifier: string;
  readonly redirectUri: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly now?: (() => number) | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly attempt?: number | undefined;
}

export interface RefreshInput extends OAuthDeps {
  readonly refreshToken: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly now?: (() => number) | undefined;
  readonly signal?: AbortSignal | undefined;
  readonly attempt?: number | undefined;
}

export interface RevokeInput extends OAuthDeps {
  readonly token: string;
  readonly endpoints?: GoogleEndpoints | undefined;
  readonly signal?: AbortSignal | undefined;
}

function isLoopbackRedirectUri(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return false;
  }
  return isLoopbackHost(parsed.hostname);
}

function assertRedirectUri(value: string): string {
  if (!isLoopbackRedirectUri(value)) {
    throw new ValidationError('O endereço de retorno do Google precisa ser loopback.');
  }
  return value;
}

function assertClientId(value: string): string {
  if (!CLIENT_ID_PATTERN.test(value)) {
    throw new ValidationError('Credencial do Google inválida.');
  }
  return value;
}

function assertCode(value: string): string {
  if (!CODE_PATTERN.test(value)) {
    throw new ValidationError('Código de autorização do Google inválido.');
  }
  return value;
}

function assertVerifier(value: string): string {
  if (!VERIFIER_PATTERN.test(value)) {
    throw new ValidationError('Verificador PKCE inválido.');
  }
  return value;
}

function assertToken(value: string): string {
  if (!CODE_PATTERN.test(value) || value.length > MAX_TOKEN) {
    throw new ValidationError('Token do Google inválido.');
  }
  return value;
}

function chosenScopes(scopes: readonly string[] | undefined): readonly string[] {
  if (scopes === undefined) {
    return GOOGLE_SCOPES;
  }
  if (
    scopes.length !== GOOGLE_SCOPES.length ||
    scopes.some((scope, index) => scope !== GOOGLE_SCOPES[index])
  ) {
    throw new ValidationError('A conexão pede exatamente os dois escopos do contrato.');
  }
  return GOOGLE_SCOPES;
}

/**
 * URL de autorização (2.2, passo 2). A ordem dos parâmetros é fixa e o escopo é a lista
 * fechada — pedir um terceiro escopo falha aqui, antes de qualquer navegação.
 */
export function buildAuthorizationUrl(input: AuthorizationUrlInput): string {
  assertClientId(input.clientId);
  assertRedirectUri(input.redirectUri);
  if (!STATE_PATTERN.test(input.state)) {
    throw new ValidationError('Estado de conexão do Google inválido.');
  }
  if (!CHALLENGE_PATTERN.test(input.codeChallenge)) {
    throw new ValidationError('Desafio PKCE inválido.');
  }
  const endpoints = input.endpoints ?? GOOGLE_ENDPOINTS;
  const scopes = chosenScopes(input.scopes);
  const url = new URL(endpoints.auth);
  url.searchParams.set('client_id', input.clientId);
  url.searchParams.set('redirect_uri', input.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', scopes.join(' '));
  url.searchParams.set('code_challenge', input.codeChallenge);
  url.searchParams.set('code_challenge_method', 'S256');
  url.searchParams.set('state', input.state);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  return url.toString();
}

function scopesOf(value: unknown): string[] {
  if (typeof value !== 'string') {
    return [];
  }
  return value
    .split(' ')
    .map((scope) => scope.trim())
    .filter((scope) => scope.length > 0 && scope.length <= MAX_SCOPE_LENGTH)
    .slice(0, MAX_SCOPES);
}

function requiredString(source: Record<string, unknown>, key: string): string {
  const value = source[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new GoogleApiError('server_error', { status: null, reason: null });
  }
  return value;
}

/** Valor de token da resposta do Google: ASCII imprimível, sem espaço, com teto (REV-3-22). */
const RESPONSE_TOKEN_PATTERN = /^[\x21-\x7e]{1,2048}$/u;

/**
 * Token vindo do `/token` é entrada não confiável (6.3): ele vai para o cabeçalho
 * `Authorization` de todas as chamadas seguintes. Formato fora do teto/do padrão é
 * `server_error` e a conexão **não** grava token inválido (REV-3-22).
 */
function responseToken(source: Record<string, unknown>, key: string): string {
  const value = requiredString(source, key);
  if (!RESPONSE_TOKEN_PATTERN.test(value) || value.length > MAX_TOKEN) {
    throw new GoogleApiError('server_error', { status: null, reason: null });
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTokenSet(json: unknown, now: number): TokenSet {
  if (!isRecord(json)) {
    throw new GoogleApiError('server_error', { status: null, reason: null });
  }
  const accessToken = responseToken(json, 'access_token');
  const expiresIn = json['expires_in'];
  const seconds =
    typeof expiresIn === 'number' && Number.isFinite(expiresIn) && expiresIn > 0
      ? expiresIn
      : DEFAULT_EXPIRES_IN_SECONDS;
  const refreshToken = json['refresh_token'];
  const validRefresh =
    typeof refreshToken === 'string' && refreshToken.length > 0
      ? responseToken(json, 'refresh_token')
      : null;
  const tokenType = json['token_type'];
  return {
    accessToken,
    refreshToken: validRefresh,
    expiresAt: now + seconds * 1_000,
    scopes: scopesOf(json['scope']),
    tokenType: typeof tokenType === 'string' ? tokenType : 'Bearer',
  };
}

async function postForm(
  deps: OAuthDeps,
  url: string,
  params: URLSearchParams,
  attempt: number,
  signal: AbortSignal | undefined,
): Promise<unknown> {
  const request: {
    url: string;
    method: 'POST';
    headers: Record<string, string>;
    body: string;
    signal?: AbortSignal;
    attempt: number;
    maxBytes: number;
  } = {
    url,
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
    attempt,
    maxBytes: TOKEN_ERROR_BYTES,
  };
  if (signal !== undefined) {
    request.signal = signal;
  }
  const { json } = await requestGoogleJson(deps, request);
  return json;
}

/** Troca `code` + `code_verifier` por tokens (2.2, passo 4). */
export async function exchangeCode(input: ExchangeInput): Promise<TokenSet> {
  const clientId = assertClientId(input.clientId);
  const code = assertCode(input.code);
  const codeVerifier = assertVerifier(input.codeVerifier);
  const redirectUri = assertRedirectUri(input.redirectUri);
  assertToken(input.clientSecret);
  const endpoints = input.endpoints ?? GOOGLE_ENDPOINTS;
  const now = input.now ?? Date.now;
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    client_secret: input.clientSecret, // scan-secrets: allow (identificador, não é valor)
    code,
    code_verifier: codeVerifier,
    redirect_uri: redirectUri,
  });
  const json = await postForm(
    depsOf(input),
    endpoints.token,
    body,
    input.attempt ?? 1,
    input.signal,
  );
  return parseTokenSet(json, now());
}

/** Renova o `access_token` a partir do refresh guardado (4.3 e 2.3). */
export async function refreshAccessToken(input: RefreshInput): Promise<AccessToken> {
  const clientId = assertClientId(input.clientId);
  const refreshToken = assertToken(input.refreshToken);
  assertToken(input.clientSecret);
  const endpoints = input.endpoints ?? GOOGLE_ENDPOINTS;
  const now = input.now ?? Date.now;
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    client_secret: input.clientSecret, // scan-secrets: allow (identificador, não é valor)
    refresh_token: refreshToken,
  });
  const json = await postForm(
    depsOf(input),
    endpoints.token,
    body,
    input.attempt ?? 1,
    input.signal,
  );
  const tokens = parseTokenSet(json, now());
  return {
    accessToken: tokens.accessToken,
    expiresAt: tokens.expiresAt,
    scopes: tokens.scopes,
  };
}

/**
 * Revoga o token no Google (2.11). É **best effort**: sucesso ⇒ `true`; qualquer falha
 * (rede, `400 invalid_token`, timeout de 5 s) ⇒ `false`, e a desconexão segue apagando o
 * token local e avisando na tela.
 */
export async function revokeToken(input: RevokeInput): Promise<boolean> {
  const endpoints = input.endpoints ?? GOOGLE_ENDPOINTS;
  const token = assertToken(input.token);
  const body = new URLSearchParams({ token });
  try {
    await requestGoogleJson(
      {
        ...(input.fetch === undefined ? {} : { fetch: input.fetch }),
        ...(input.logger === undefined ? {} : { logger: input.logger }),
        timeoutMs: REVOKE_TIMEOUT_MS,
      },
      {
        url: endpoints.revoke,
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        maxBytes: TOKEN_ERROR_BYTES,
      },
    );
    return true;
  } catch {
    return false;
  }
}

function depsOf(input: OAuthDeps): OAuthDeps {
  return {
    ...(input.fetch === undefined ? {} : { fetch: input.fetch }),
    ...(input.logger === undefined ? {} : { logger: input.logger }),
    ...(input.timeoutMs === undefined ? {} : { timeoutMs: input.timeoutMs }),
  };
}
