import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { googleStatusSchema } from '@cupula/contracts';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { GOOGLE_CALLBACK_PATH } from '../env.ts';
import { API, call, cleanup, ORIGIN, PORT, readJson, signedIn, text } from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

/**
 * Callback do OAuth (contrato da fase 3, 2.2, 5.1, 6.2 e 9.3 C2; teste S18 em
 * `security.test.ts`).
 *
 * O navegador volta do Google em `127.0.0.1:<porta>`: a rota é pública (o cookie `__Host-` de
 * `cupula.localhost` não viaja para lá) e resolve o usuário pelo `state` de uso único. Toda
 * resposta é `303` com **um código fechado** na query da tela de Configurações: nunca JSON,
 * nunca HTML com dado, nunca o `code`, o `state` ou o `error_description` do Google.
 *
 * O Google é o servidor falso (B0) apontado pelas variáveis do processo: nenhum socket sai do
 * loopback e nenhum teste chama o Google de verdade (6.9).
 */

const PRIMARY = 'ana@example.com';
const LOOPBACK = `127.0.0.1:${PORT}`;
const SETTINGS = `${ORIGIN}/configuracoes/integracoes`;

let fake: GoogleFakeServer;
const savedEnv = new Map<string, string | undefined>();

function setEnv(name: string, value: string): void {
  if (!savedEnv.has(name)) {
    savedEnv.set(name, process.env[name]);
  }
  process.env[name] = value;
}

/** Credenciais e endpoints do falso, como o `main.ts` faria com um `.env` de teste (2.2/6.9). */
function useFakeGoogle(): void {
  setEnv('CUPULA_E2E', '1');
  setEnv('CUPULA_GOOGLE_TEST_ENDPOINTS', fake.url);
  setEnv('GOOGLE_CLIENT_ID', FAKE_GOOGLE_CLIENT_ID);
  setEnv('GOOGLE_CLIENT_SECRET', FAKE_GOOGLE_CLIENT_SECRET); // scan-secrets: allow (valor fictício do servidor falso)
}

beforeEach(async () => {
  fake = await startGoogleFakeServer();
  fake.addCalendar({ id: PRIMARY, summary: 'Ana', primary: true, backgroundColor: '#1e88e5' });
  useFakeGoogle();
});

afterEach(async () => {
  cleanup();
  await fake.close();
  for (const [name, value] of savedEnv) {
    if (value === undefined) {
      Reflect.deleteProperty(process.env, name);
    } else {
      process.env[name] = value;
    }
  }
  savedEnv.clear();
});

/**
 * Começa o fluxo de verdade: `POST /connect` gera `state`/PKCE no servidor, o falso valida o
 * `code_challenge` e devolve `code` + `state` no `Location`. É o mesmo caminho do navegador,
 * só que o "Google" é local.
 */
async function beginConnect(signed: Signed): Promise<{ code: string; state: string }> {
  const started = await call(signed.app, `${API}/integrations/google/connect`, {
    method: 'POST',
    cookie: signed.cookie,
  });
  expect(started.status).toBe(200);
  const { authorizationUrl } = await readJson(started);

  const authorization = await fetch(text(authorizationUrl), { redirect: 'manual' });
  expect(authorization.status).toBe(302);
  const location = authorization.headers.get('location');
  if (location === null) {
    throw new Error('o servidor falso não devolveu o Location do callback.');
  }
  const target = new URL(location);
  const code = target.searchParams.get('code');
  const state = target.searchParams.get('state');
  if (code === null || state === null) {
    throw new Error('o servidor falso não devolveu code e state.');
  }
  return { code, state };
}

/** Chamada como o navegador voltando do Google: `Host` de loopback e **sem** cookie. */
function hitCallback(
  signed: Signed,
  query = '',
  headers: Readonly<Record<string, string | null>> = {},
): Promise<Response> {
  return call(signed.app, `${GOOGLE_CALLBACK_PATH}${query}`, {
    headers: { Host: LOOPBACK, ...headers },
  });
}

function expectRedirect(response: Response, result: string): void {
  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe(`${SETTINGS}?google=${result}`);
  // Nada de corpo: a tela inteira vem de `/configuracoes/integracoes` e de `GET …/status`.
  expect(response.headers.get('content-type')).toBeNull();
}

async function googleStatus(signed: Signed): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/integrations/google/status`, {
    cookie: signed.cookie,
  });
  expect(response.status).toBe(200);
  return readJson(response);
}

describe('GET /integrations/google/callback (2.2, 5.1 e 6.2)', () => {
  it('conecta: 303 para Configurações, sem sessão, e o código do Google não vai na URL', async () => {
    const signed = await signedIn();
    const { code, state } = await beginConnect(signed);

    const response = await hitCallback(
      signed,
      `?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    );
    expectRedirect(response, 'conectado');
    const raw = await response.text();
    expect(raw).toBe('');

    // O `Location` só tem o código fechado: nem `code`, nem `state`, nem o nome do Google.
    const location = new URL(response.headers.get('location') ?? '');
    expect([...location.searchParams.keys()]).toEqual(['google']);
    expect(location.href).not.toContain(code);
    expect(location.href).not.toContain(state);

    const status = googleStatusSchema.parse(await googleStatus(signed));
    expect(status).toMatchObject({
      configured: true,
      connected: true,
      status: 'connected',
      accountEmail: PRIMARY,
    });
    expect(status.scopes).toHaveLength(2);
    expect(JSON.stringify(status)).not.toContain('test-refresh-1');

    // Uso único: repetir o mesmo `state` não fala com o Google de novo (S16 na rota).
    fake.clearRequests();
    const replay = await hitCallback(
      signed,
      `?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    );
    expectRedirect(replay, 'expirado');
    expect(fake.requests).toHaveLength(0);
  });

  it('error=access_denied: 303 recusado, state consumido e error_description hostil não aparece', async () => {
    const signed = await signedIn();
    const { state } = await beginConnect(signed);
    const before = await googleStatus(signed);
    const hostile = '<script>alert(1)</script> permissão negada';
    fake.clearRequests();

    const response = await hitCallback(
      signed,
      `?error=access_denied&error_description=${encodeURIComponent(hostile)}` +
        `&state=${encodeURIComponent(state)}`,
    );
    expectRedirect(response, 'recusado');
    const raw = await response.text();
    const location = response.headers.get('location') ?? '';
    for (const leak of ['script', 'alert', 'permissão', 'access_denied', 'error']) {
      expect(location).not.toContain(leak);
      expect(raw).not.toContain(leak);
    }
    // A conta fica exatamente como estava e nada é enviado ao Google.
    expect(await googleStatus(signed)).toEqual(before);
    expect(fake.requests).toHaveLength(0);

    // O `state` foi consumido, mesmo recusado (S17).
    const replay = await hitCallback(
      signed,
      `?error=access_denied&state=${encodeURIComponent(state)}`,
    );
    expectRedirect(replay, 'expirado');
  });

  it('state desconhecido ou ausente: 303 expirado, sem chamar o Google', async () => {
    const signed = await signedIn();
    fake.clearRequests();

    expectRedirect(await hitCallback(signed, ''), 'expirado');
    expectRedirect(await hitCallback(signed, '?code=codigo&state=nao-existe'), 'expirado');
    expectRedirect(await hitCallback(signed, '?code=codigo'), 'expirado');
    expect(fake.requests).toHaveLength(0);
    expect(await googleStatus(signed)).toMatchObject({ connected: false });
  });

  it('troca do código que falha no Google: 303 erro, código fechado e conta desconectada', async () => {
    const signed = await signedIn();
    const { code, state } = await beginConnect(signed);
    fake.failNext({ status: 400, reason: 'invalid_grant', pathIncludes: '/token' });

    const response = await hitCallback(
      signed,
      `?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    );
    expectRedirect(response, 'erro');
    expect(await response.text()).toBe('');
    expect(await googleStatus(signed)).toMatchObject({
      connected: false,
      status: 'disconnected',
    });
  });

  it('cofre selado: 303 para /entrar?google=fechado, sem tocar no Google', async () => {
    const signed = await signedIn();
    const { code, state } = await beginConnect(signed);
    fake.clearRequests();
    signed.vault.close();

    const response = await hitCallback(
      signed,
      `?code=${encodeURIComponent(code)}&state=${encodeURIComponent(state)}`,
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('location')).toBe(`${ORIGIN}/entrar?google=fechado`);
    expect(response.headers.get('content-type')).toBeNull();
    expect(await response.text()).toBe('');
    expect(fake.requests).toHaveLength(0);
  });

  it('query longa ou duplicada não vira JSON: sempre 303 com código fechado', async () => {
    const signed = await signedIn();
    for (const query of [
      `?code=${'a'.repeat(600)}&state=qualquer`,
      '?code=um&code=dois&state=qualquer',
      '?state=qualquer&state=outro',
    ]) {
      const response = await hitCallback(signed, query);
      expect(response.status).toBe(303);
      expect(response.headers.get('content-type')).toBeNull();
      expect(new URL(response.headers.get('location') ?? '').searchParams.get('google')).toBe(
        'erro',
      );
      expect(await response.text()).toBe('');
    }
  });
});
