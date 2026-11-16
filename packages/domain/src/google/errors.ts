import type { GoogleErrorCode } from '@cupula/contracts';

/**
 * Erro da integração com o Google (contrato da fase 3, 4.3, 5.2 e 6.4).
 *
 * O erro carrega **só** o código fechado, o status HTTP e o `reason` curto do Google. Nunca a
 * mensagem do Google, nunca o corpo da resposta, nunca o token: a tela traduz o código e o
 * job grava o código em `last_error_code`. `redactToken` é a segunda linha de defesa.
 */

/** Dados que o erro pode carregar sem segredo. */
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

/** Erro de uma chamada ao Google, com o código fechado que a tela traduz. */
export class GoogleApiError extends Error {
  readonly code: GoogleErrorCode;
  /** Status HTTP; nulo quando a falha aconteceu antes da resposta (rede, timeout). */
  readonly status: number | null;
  /** `reason` curto do Google (`rateLimitExceeded`, `duplicate`…), ou nulo. */
  readonly reason: string | null;
  /** `Retry-After` em ms, quando o Google mandou. */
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

/** `reason` seguro: só letras, números, `_`, `.` e `-`, com teto. Qualquer outra coisa vira nulo. */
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

/**
 * Código fechado a partir do status HTTP e do `reason` do Google (2.5, 4.3 e 6.7).
 *
 * Transitórios que o chamador deve recuar: `rate_limited`, `network`, `timeout`,
 * `server_error`. Conta: `unauthorized`, `insufficient_permissions`, `revoked`. Item:
 * `invalid_request`, `not_found`. Sincronização: `sync_token_expired` (410).
 */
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

/** Falha que vale nova tentativa com recuo (2.5 e 6.7). */
export function isTransientGoogleError(code: GoogleErrorCode): boolean {
  return (
    code === 'rate_limited' || code === 'network' || code === 'timeout' || code === 'server_error'
  );
}

const BASE_RETRY_MS = 5_000;
const MAX_RETRY_MS = 15 * 60 * 1_000;

/**
 * Espera antes da próxima tentativa: `5 s × 2^(tentativas−1)`, teto de 15 min e jitter de
 * ±20% (2.5 e 6.7). `attempt` é 1 na primeira falha; valor menor é tratado como 1.
 */
export function googleRetryDelayMs(attempt: number, random: () => number = Math.random): number {
  const failures = Number.isFinite(attempt) ? Math.max(1, Math.floor(attempt)) : 1;
  const exponential = BASE_RETRY_MS * 2 ** (failures - 1);
  const jitter = 0.8 + random() * 0.4;
  return Math.round(Math.min(MAX_RETRY_MS, exponential * jitter));
}

/** Nome curto usado na descrição do módulo no contrato 4.1 (`classify(status, reason)`). */
export const classify = classifyGoogleError;
