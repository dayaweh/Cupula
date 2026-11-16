import { GOOGLE_SCOPES } from '@cupula/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  FAKE_GOOGLE_REDIRECT_URI,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { ValidationError } from '../errors.ts';
import { GoogleApiError } from './errors.ts';
import { buildAuthorizationUrl, exchangeCode, refreshAccessToken, revokeToken } from './oauth.ts';
import type { TokenSet } from './oauth.ts';

/**
 * OAuth com PKCE contra o servidor falso (contrato da fase 3, 2.2, 6.1, 6.2 e S20).
 * O servidor falso confere o PKCE de verdade, então estes testes provam o fluxo.
 */

const VERIFIER = 'v'.repeat(43);
const OTHER_VERIFIER = 'w'.repeat(43);
const CLIENT_ID = 'cliente-de-teste-123';
const STATE = 's'.repeat(43);
const CHALLENGE = 'c'.repeat(43);

let fake: GoogleFakeServer;

beforeEach(async () => {
  fake = await startGoogleFakeServer();
  fake.addCalendar({ id: 'cal-1', summary: 'Pessoal', primary: true });
});

afterEach(async () => {
  await fake.close();
});

async function exchange(verifier = VERIFIER): Promise<TokenSet> {
  const code = fake.authorize({ codeVerifier: verifier, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
  return exchangeCode({
    code,
    codeVerifier: verifier,
    redirectUri: FAKE_GOOGLE_REDIRECT_URI,
    clientId: FAKE_GOOGLE_CLIENT_ID,
    clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
    endpoints: fake.endpoints,
    now: () => fake.now(),
  });
}

function authorizationUrl(
  overrides: Partial<Parameters<typeof buildAuthorizationUrl>[0]> = {},
): URL {
  return new URL(
    buildAuthorizationUrl({
      clientId: CLIENT_ID,
      redirectUri: FAKE_GOOGLE_REDIRECT_URI,
      state: STATE,
      codeChallenge: CHALLENGE,
      ...overrides,
    }),
  );
}

describe('buildAuthorizationUrl (2.2 e 6.1)', () => {
  it('monta a URL do Google com os dois escopos, PKCE S256 e offline/consent', () => {
    const url = authorizationUrl();
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.pathname).toBe('/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(FAKE_GOOGLE_REDIRECT_URI);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe(GOOGLE_SCOPES.join(' '));
    expect(url.searchParams.get('scope')?.split(' ')).toHaveLength(2);
    expect(url.searchParams.get('code_challenge')).toBe(CHALLENGE);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('state')).toBe(STATE);
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
  });

  it('pedir um terceiro escopo falha', () => {
    expect(() =>
      authorizationUrl({
        scopes: [GOOGLE_SCOPES[0], GOOGLE_SCOPES[1], 'https://www.googleapis.com/auth/calendar'],
      }),
    ).toThrow(ValidationError);
    expect(() => authorizationUrl({ scopes: [GOOGLE_SCOPES[0]] })).toThrow(ValidationError);
  });

  it('redirect_uri fora de loopback falha (Google só aceita loopback em app local)', () => {
    expect(() => authorizationUrl({ redirectUri: 'https://cupula.example/callback' })).toThrow(
      /loopback/u,
    );
    expect(() => authorizationUrl({ redirectUri: 'http://10.0.0.1:4317/callback' })).toThrow(
      /loopback/u,
    );
  });

  it('state, challenge e client_id fora do formato falham', () => {
    expect(() => authorizationUrl({ state: 'curto' })).toThrow(ValidationError);
    expect(() => authorizationUrl({ codeChallenge: 'curto' })).toThrow(ValidationError);
    expect(() => authorizationUrl({ clientId: 'com espaço' })).toThrow(ValidationError);
  });
});

describe('exchangeCode (2.2, passo 4)', () => {
  it('troca código + verifier por tokens', async () => {
    const tokens = await exchange();
    expect(tokens.accessToken).toBe('test-access-1');
    expect(tokens.refreshToken).toBe('test-refresh-1');
    expect(tokens.tokenType).toBe('Bearer');
    expect(tokens.scopes).toEqual([...GOOGLE_SCOPES]);
    expect(tokens.expiresAt).toBe(fake.now() + 3_600_000);
  });

  it('verifier que não casa com o challenge é recusado (PKCE de verdade)', async () => {
    const code = fake.authorize({ codeVerifier: VERIFIER, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
    await expect(
      exchangeCode({
        code,
        codeVerifier: OTHER_VERIFIER,
        redirectUri: FAKE_GOOGLE_REDIRECT_URI,
        clientId: FAKE_GOOGLE_CLIENT_ID,
        clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
        endpoints: fake.endpoints,
      }),
    ).rejects.toMatchObject({ code: 'revoked', status: 400 });
  });

  it('redirect_uri diferente do usado na autorização é recusado', async () => {
    const code = fake.authorize({ codeVerifier: VERIFIER, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
    await expect(
      exchangeCode({
        code,
        codeVerifier: VERIFIER,
        redirectUri: 'http://127.0.0.1:4318/api/v1/integrations/google/callback',
        clientId: FAKE_GOOGLE_CLIENT_ID,
        clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
        endpoints: fake.endpoints,
      }),
    ).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
  });

  it('código desconhecido vira revoked', async () => {
    await expect(
      exchangeCode({
        code: 'code_inexistente',
        codeVerifier: VERIFIER,
        redirectUri: FAKE_GOOGLE_REDIRECT_URI,
        clientId: FAKE_GOOGLE_CLIENT_ID,
        clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
        endpoints: fake.endpoints,
      }),
    ).rejects.toMatchObject({ code: 'revoked' });
  });

  it('verifier fora do formato falha antes de qualquer requisição', async () => {
    fake.clearRequests();
    await expect(
      exchangeCode({
        code: 'code_1',
        codeVerifier: 'curto',
        redirectUri: FAKE_GOOGLE_REDIRECT_URI,
        clientId: FAKE_GOOGLE_CLIENT_ID,
        clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
        endpoints: fake.endpoints,
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(fake.countRequests()).toBe(0);
  });

  it('REV-3-22: token da resposta fora do teto/formato vira server_error', async () => {
    const code = fake.authorize({ codeVerifier: VERIFIER, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
    const response = (body: unknown): typeof fetch => {
      return () =>
        Promise.resolve(
          new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          }),
        );
    };
    const oversized = response({ access_token: 'a'.repeat(4_096), expires_in: 3_600 });
    await expect(
      exchangeCode({
        code,
        codeVerifier: VERIFIER,
        redirectUri: FAKE_GOOGLE_REDIRECT_URI,
        clientId: FAKE_GOOGLE_CLIENT_ID,
        clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
        endpoints: fake.endpoints,
        fetch: oversized,
      }),
    ).rejects.toBeInstanceOf(GoogleApiError);
    const withControl = response({ access_token: 'abc\u0000def', expires_in: 3_600 });
    await expect(
      exchangeCode({
        code,
        codeVerifier: VERIFIER,
        redirectUri: FAKE_GOOGLE_REDIRECT_URI,
        clientId: FAKE_GOOGLE_CLIENT_ID,
        clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
        endpoints: fake.endpoints,
        fetch: withControl,
      }),
    ).rejects.toBeInstanceOf(GoogleApiError);
  });
});

describe('refreshAccessToken (2.3 e 4.3)', () => {
  it('renova o access token sem devolver refresh', async () => {
    const first = await exchange();
    if (first.refreshToken === null) {
      throw new Error('esperava refresh token');
    }
    const refreshed = await refreshAccessToken({
      refreshToken: first.refreshToken,
      clientId: FAKE_GOOGLE_CLIENT_ID,
      clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
      endpoints: fake.endpoints,
      now: () => fake.now(),
    });
    expect(refreshed.accessToken).not.toBe(first.accessToken);
    expect(refreshed.accessToken).toBe('test-access-2');
    expect(refreshed.expiresAt).toBe(fake.now() + 3_600_000);
  });

  it('refresh revogado vira revoked (precisa reconectar)', async () => {
    const first = await exchange();
    fake.invalidateRefreshToken();
    await expect(
      refreshAccessToken({
        refreshToken: first.refreshToken ?? '',
        clientId: FAKE_GOOGLE_CLIENT_ID,
        clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
        endpoints: fake.endpoints,
      }),
    ).rejects.toMatchObject({ code: 'revoked', status: 400 });
  });
});

describe('revokeToken (2.11)', () => {
  it('revoga o token no Google e devolve true', async () => {
    const tokens = await exchange();
    if (tokens.refreshToken === null) {
      throw new Error('esperava refresh token');
    }
    await expect(
      revokeToken({ token: tokens.refreshToken, endpoints: fake.endpoints }),
    ).resolves.toBe(true);
    expect(fake.revokedTokens).toContain(tokens.refreshToken);
    expect(fake.getTokens().refresh).toEqual([]);
  });

  it('token desconhecido devolve false sem lançar', async () => {
    await expect(
      revokeToken({ token: 'token-que-nao-existe', endpoints: fake.endpoints }),
    ).resolves.toBe(false);
  });

  it('falha do Google devolve false e mantém o token local', async () => {
    const tokens = await exchange();
    if (tokens.refreshToken === null) {
      throw new Error('esperava refresh token');
    }
    fake.failNext({ status: 500 });
    await expect(
      revokeToken({ token: tokens.refreshToken, endpoints: fake.endpoints }),
    ).resolves.toBe(false);
    expect(fake.getTokens().refresh).toContain(tokens.refreshToken);
  });
});
