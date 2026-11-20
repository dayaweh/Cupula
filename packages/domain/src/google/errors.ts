import type { GoogleErrorCode } from '@cupula/contracts';

export interface GoogleApiErrorDetails {
  readonly status?: number | null;
  readonly reason?: string | null;
  readonly retryAfterMs?: number | null;
}

const MESSAGES: Readonly<Record<GoogleErrorCode, string>> = Object.freeze({
  not_configured: 'O Google não está configurado neste computador.',
  unauthorized: 'O acesso ao Google expirou. Conecte de novo.',
  insufficient_permissions: 'A conta não deu as permissões necessárias ao Google.',
  not_found: 'O item não existe mais no Google.',
  rate_limited: 'O Google pediu para esperar um pouco.',
  quota: 'A cota do Google acabou por hoje.',
  sync_token_expired: 'O Google pediu uma sincronização completa.',
  invalid_request: 'O Google recusou o pedido.',
  network: 'Sem conexão com o Google.',
  timeout: 'O Google demorou demais para responder.',
  revoked: 'O acesso foi revogado no Google.',
  server_error: 'O Google respondeu com erro.',
  full_sync_incomplete: 'A sincronização completa não terminou.',
});

export class GoogleApiError extends Error {
  readonly code: GoogleErrorCode;
  readonly status: number | null;
  readonly reason: string | null;
  readonly retryAfterMs: number | null;

  constructor(code: GoogleErrorCode, details: GoogleApiErrorDetails = {}) {
    super(MESSAGES[code]);
    this.name = 'GoogleApiError';
    this.code = code;
    this.status = details.status ?? null;
    this.reason = details.reason ?? null;
    this.retryAfterMs = details.retryAfterMs ?? null;
  }
}

export function sanitizeGoogleReason(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return /^[A-Za-z0-9_.-]{1,64}$/u.test(value) ? value : null;
}

const RATE_REASONS: ReadonlySet<string> = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);
const PERMISSION_REASONS: ReadonlySet<string> = new Set([
  'insufficientPermissions',
  'forbidden',
  'insufficientFilePermissions',
]);

export function classifyGoogleError(
  status: number | null,
  reason?: string | null,
): GoogleErrorCode {
  if (status === null) {
    return 'network';
  }
  if (status === 401) {
    return 'unauthorized';
  }
  if (status === 403) {
    if (reason !== null && reason !== undefined) {
      if (RATE_REASONS.has(reason)) {
        return 'rate_limited';
      }
      if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
        return 'quota';
      }
      if (PERMISSION_REASONS.has(reason)) {
        return 'insufficient_permissions';
      }
    }
    return 'insufficient_permissions';
  }
  if (status === 404) {
    return 'not_found';
  }
  if (status === 410) {
    return 'sync_token_expired';
  }
  if (status === 408) {
    return 'timeout';
  }
  if (status === 429) {
    return 'rate_limited';
  }
  if (status >= 500) {
    return 'server_error';
  }
  if (reason === 'invalid_grant' || reason === 'access_denied') {
    return 'revoked';
  }
  if (reason === 'invalid_client' || reason === 'unauthorized_client') {
    return 'unauthorized';
  }
  if (reason !== null && reason !== undefined && RATE_REASONS.has(reason)) {
    return 'rate_limited';
  }
  return 'invalid_request';
}

export function isTransientGoogleError(code: GoogleErrorCode): boolean {
  return (
    code === 'rate_limited' || code === 'network' || code === 'timeout' || code === 'server_error'
  );
}

const BASE_RETRY_MS = 5_000;
const MAX_RETRY_MS = 15 * 60 * 1_000;

export function googleRetryDelayMs(attempt: number, random: () => number = Math.random): number {
  const failures = Number.isFinite(attempt) ? Math.max(1, Math.floor(attempt)) : 1;
  const exponential = BASE_RETRY_MS * 2 ** (failures - 1);
  const jitter = 0.8 + random() * 0.4;
  return Math.round(Math.min(MAX_RETRY_MS, exponential * jitter));
}

export const classify = classifyGoogleError;
