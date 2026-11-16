import { describe, expect, it } from 'vitest';
import {
  GoogleApiError,
  classifyGoogleError,
  googleRetryDelayMs,
  isTransientGoogleError,
} from './errors.ts';

/**
 * Classificação de erro e recuo (contrato da fase 3, 2.5, 4.3, 6.4 e 6.7).
 */

describe('classifyGoogleError (4.3 e 6.7)', () => {
  it('classifica status e reason do Google nos códigos fechados', () => {
    expect(classifyGoogleError(401)).toBe('unauthorized');
    expect(classifyGoogleError(403, 'insufficientPermissions')).toBe('insufficient_permissions');
    expect(classifyGoogleError(403)).toBe('insufficient_permissions');
    expect(classifyGoogleError(403, 'rateLimitExceeded')).toBe('rate_limited');
    expect(classifyGoogleError(403, 'userRateLimitExceeded')).toBe('rate_limited');
    expect(classifyGoogleError(403, 'quotaExceeded')).toBe('quota');
    expect(classifyGoogleError(404)).toBe('not_found');
    expect(classifyGoogleError(410)).toBe('sync_token_expired');
    expect(classifyGoogleError(408)).toBe('timeout');
    expect(classifyGoogleError(429)).toBe('rate_limited');
    expect(classifyGoogleError(500)).toBe('server_error');
    expect(classifyGoogleError(503)).toBe('server_error');
    expect(classifyGoogleError(400, 'invalid_grant')).toBe('revoked');
    expect(classifyGoogleError(400, 'access_denied')).toBe('revoked');
    expect(classifyGoogleError(400, 'invalid_client')).toBe('unauthorized');
    expect(classifyGoogleError(400, 'invalid')).toBe('invalid_request');
    expect(classifyGoogleError(409, 'duplicate')).toBe('invalid_request');
    expect(classifyGoogleError(null)).toBe('network');
  });

  it('só os erros transitórios pedem nova tentativa', () => {
    const transient = new Set(['rate_limited', 'network', 'timeout', 'server_error']);
    for (const code of [
      'not_configured',
      'unauthorized',
      'insufficient_permissions',
      'not_found',
      'rate_limited',
      'quota',
      'sync_token_expired',
      'invalid_request',
      'network',
      'timeout',
      'revoked',
      'server_error',
      'full_sync_incomplete',
    ] as const) {
      expect(isTransientGoogleError(code)).toBe(transient.has(code));
    }
  });
});

describe('GoogleApiError (6.4)', () => {
  it('carrega código, status e reason sem mensagem do Google', () => {
    const error = new GoogleApiError('rate_limited', {
      status: 429,
      reason: 'rateLimitExceeded',
      retryAfterMs: 1_000,
    });
    expect(error.code).toBe('rate_limited');
    expect(error.status).toBe(429);
    expect(error.reason).toBe('rateLimitExceeded');
    expect(error.retryAfterMs).toBe(1_000);
    expect(error.message).not.toContain('rateLimitExceeded');
    expect(error.name).toBe('GoogleApiError');
  });

  it('campos ausentes viram nulo', () => {
    const error = new GoogleApiError('network');
    expect(error.status).toBeNull();
    expect(error.reason).toBeNull();
    expect(error.retryAfterMs).toBeNull();
  });
});

describe('googleRetryDelayMs (2.5 e 6.7)', () => {
  it('começa em 5 s e dobra a cada tentativa', () => {
    const half = (): number => 0.5;
    expect(googleRetryDelayMs(1, half)).toBe(5_000);
    expect(googleRetryDelayMs(2, half)).toBe(10_000);
    expect(googleRetryDelayMs(3, half)).toBe(20_000);
    expect(googleRetryDelayMs(4, half)).toBe(40_000);
  });

  it('aplica jitter de ±20%', () => {
    expect(googleRetryDelayMs(1, () => 0)).toBe(4_000);
    expect(googleRetryDelayMs(1, () => 1)).toBe(6_000);
  });

  it('tem teto de 15 minutos', () => {
    expect(googleRetryDelayMs(20, () => 0.5)).toBe(15 * 60 * 1_000);
    expect(googleRetryDelayMs(100, () => 0.5)).toBe(15 * 60 * 1_000);
  });

  it('trata tentativa inválida como a primeira', () => {
    expect(googleRetryDelayMs(0, () => 0.5)).toBe(5_000);
    expect(googleRetryDelayMs(-3, () => 0.5)).toBe(5_000);
    expect(googleRetryDelayMs(Number.NaN, () => 0.5)).toBe(5_000);
  });
});
