import { describe, expect, it } from 'vitest';
import { GOOGLE_ENDPOINTS, googleEndpointsFromEnv, isLoopbackHost } from './endpoints.ts';

/**
 * Endpoints e SSRF (contrato da fase 3, 6.5 e S20).
 *
 * Em produção os três hosts são constantes. A alternativa do servidor falso só existe com
 * `CUPULA_E2E=1` **e** endereço loopback; qualquer outra combinação é recusada antes de
 * qualquer requisição.
 */

describe('endpoints do Google (6.5)', () => {
  it('produção usa exatamente os hosts do contrato', () => {
    expect(GOOGLE_ENDPOINTS.auth).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(GOOGLE_ENDPOINTS.token).toBe('https://oauth2.googleapis.com/token');
    expect(GOOGLE_ENDPOINTS.revoke).toBe('https://oauth2.googleapis.com/revoke');
    expect(GOOGLE_ENDPOINTS.api).toBe('https://www.googleapis.com/calendar/v3');
    expect(Object.isFrozen(GOOGLE_ENDPOINTS)).toBe(true);
  });

  it('sem variável de teste, devolve a constante de produção', () => {
    expect(googleEndpointsFromEnv({})).toBe(GOOGLE_ENDPOINTS);
    expect(googleEndpointsFromEnv({ CUPULA_E2E: '1' })).toBe(GOOGLE_ENDPOINTS);
  });

  it('S20 — baseUrl alternativa só é aceita com CUPULA_E2E=1 e loopback', () => {
    const endpoints = googleEndpointsFromEnv({
      CUPULA_E2E: '1',
      CUPULA_GOOGLE_TEST_ENDPOINTS: 'http://127.0.0.1:4452/',
    });
    expect(endpoints.auth).toBe('http://127.0.0.1:4452/o/oauth2/v2/auth');
    expect(endpoints.token).toBe('http://127.0.0.1:4452/token');
    expect(endpoints.revoke).toBe('http://127.0.0.1:4452/revoke');
    expect(endpoints.api).toBe('http://127.0.0.1:4452/calendar/v3');
  });

  it('recusa a alternativa sem CUPULA_E2E=1', () => {
    expect(() =>
      googleEndpointsFromEnv({ CUPULA_GOOGLE_TEST_ENDPOINTS: 'http://127.0.0.1:4452' }),
    ).toThrow(/e2e/u);
    expect(() =>
      googleEndpointsFromEnv({
        CUPULA_E2E: '0',
        CUPULA_GOOGLE_TEST_ENDPOINTS: 'http://127.0.0.1:4452',
      }),
    ).toThrow(/e2e/u);
  });

  it('recusa host que não é loopback, mesmo em e2e', () => {
    for (const base of [
      'https://www.googleapis.com',
      'http://example.com:4452',
      'http://127.0.0.1.evil.com',
      'http://10.0.0.1:4452',
    ]) {
      expect(() =>
        googleEndpointsFromEnv({
          CUPULA_E2E: '1',
          CUPULA_GOOGLE_TEST_ENDPOINTS: base,
        }),
      ).toThrow(/loopback/u);
    }
  });

  it('recusa endereço malformado ou com credencial', () => {
    for (const base of ['nao-e-url', 'ftp://127.0.0.1', 'http://usuario:senha@127.0.0.1:1']) {
      expect(() =>
        googleEndpointsFromEnv({
          CUPULA_E2E: '1',
          CUPULA_GOOGLE_TEST_ENDPOINTS: base,
        }),
      ).toThrow();
    }
  });

  it('reconhece só loopback como loopback', () => {
    for (const host of ['127.0.0.1', 'localhost', '::1', '[::1]', 'LOCALHOST']) {
      expect(isLoopbackHost(host)).toBe(true);
    }
    for (const host of ['example.com', '10.0.0.1', '127.0.0.1.evil.com']) {
      expect(isLoopbackHost(host)).toBe(false);
    }
  });
});
