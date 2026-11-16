import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FAKE_GOOGLE_ACCESS_TOKEN,
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  FAKE_GOOGLE_DEFAULT_NOW,
  FAKE_GOOGLE_REDIRECT_URI,
  FAKE_GOOGLE_REFRESH_TOKEN,
  FAKE_GOOGLE_SCOPES,
  startGoogleFakeServer,
} from './google-fake-server.ts';
import type { GoogleFakeServer } from './google-fake-server.ts';
import type { FakeEventInput } from './google-fake-server.ts';

/**
 * Contrato executável do servidor falso (fase 3, 6.9). Cada teste aqui é o que as pistas B, C e F
 * podem assumir: OAuth com PKCE conferido, `syncToken`/`410`/`412`/`409 duplicate` injetáveis e
 * `updated` saindo do relógio injetado. Nenhuma requisição sai de 127.0.0.1.
 */

const VERIFIER = 'v'.repeat(43);
const OTHER_VERIFIER = 'w'.repeat(43);
const CALENDAR = 'cal-1';

let fake: GoogleFakeServer;

beforeEach(async () => {
  fake = await startGoogleFakeServer();
  fake.addCalendar({ id: CALENDAR, summary: 'Pessoal', primary: true });
});

afterEach(async () => {
  await fake.close();
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function field(source: unknown, key: string): unknown {
  if (!isRecord(source)) throw new Error(`esperava um objeto JSON com o campo ${key}`);
  return source[key];
}

function itemsOf(source: unknown): unknown[] {
  const items = field(source, 'items');
  if (!Array.isArray(items)) throw new Error('esperava uma lista em `items`');
  return items;
}

function errorReason(source: unknown): unknown {
  const errors = field(field(source, 'error'), 'errors');
  if (!Array.isArray(errors)) return undefined;
  return field(errors[0], 'reason');
}

async function json(response: Response): Promise<unknown> {
  const value: unknown = await response.json();
  return value;
}

function formBody(params: Record<string, string>): string {
  return new URLSearchParams(params).toString();
}

async function exchangeToken(params: Record<string, string>): Promise<Response> {
  return fetch(`${fake.url}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: formBody(params),
  });
}

interface Connected {
  access: string;
  refresh: string;
}

async function connect(): Promise<Connected> {
  const code = fake.authorize({ codeVerifier: VERIFIER, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
  const response = await exchangeToken({
    grant_type: 'authorization_code',
    code,
    code_verifier: VERIFIER,
    redirect_uri: FAKE_GOOGLE_REDIRECT_URI,
    client_id: FAKE_GOOGLE_CLIENT_ID,
    client_secret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (constante do servidor falso)
  });
  expect(response.status).toBe(200);
  const body = await json(response);
  const access = field(body, 'access_token');
  const refresh = field(body, 'refresh_token');
  if (typeof access !== 'string' || typeof refresh !== 'string') {
    throw new Error('resposta de token sem access_token/refresh_token');
  }
  return { access, refresh };
}

async function callApi(path: string, access: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('authorization', `Bearer ${access}`);
  return fetch(`${fake.url}${path}`, { ...init, headers });
}

function eventsPath(calendarId = CALENDAR): string {
  return `/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
}

async function insertEvent(
  access: string,
  body: Record<string, unknown>,
  calendarId = CALENDAR,
): Promise<Response> {
  return callApi(eventsPath(calendarId), access, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function timedEvent(summary: string): FakeEventInput {
  return {
    summary,
    start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
  };
}

describe('servidor falso: subida e superfície', () => {
  it('sobe em 127.0.0.1 numa porta escolhida pelo SO e publica endpoints do contrato', () => {
    expect(fake.port).toBeGreaterThan(0);
    expect(fake.url).toBe(`http://127.0.0.1:${String(fake.port)}`);
    expect(fake.endpoints).toEqual({
      auth: `${fake.url}/o/oauth2/v2/auth`,
      token: `${fake.url}/token`,
      revoke: `${fake.url}/revoke`,
      api: `${fake.url}/calendar/v3`,
    });
  });

  it('exige Bearer e responde 401 sem token ou com token expirado', async () => {
    const semToken = await fetch(`${fake.url}/calendar/v3/users/me/calendarList`);
    expect(semToken.status).toBe(401);
    expect(errorReason(await json(semToken))).toBe('authError');

    fake.setAccessTokenTtl(1_000);
    const { access } = await connect();
    fake.advance(1_001);
    const expirado = await callApi('/calendar/v3/users/me/calendarList', access);
    expect(expirado.status).toBe(401);

    fake.expireAccessToken();
    const revogado = await callApi('/calendar/v3/users/me/calendarList', access);
    expect(revogado.status).toBe(401);
  });
});

describe('servidor falso: OAuth com PKCE', () => {
  it('authorize devolve 302 com code e state, e a troca devolve tokens fixos', async () => {
    const authorizationUrl = new URL(`${fake.url}/o/oauth2/v2/auth`);
    authorizationUrl.searchParams.set('client_id', FAKE_GOOGLE_CLIENT_ID);
    authorizationUrl.searchParams.set('redirect_uri', FAKE_GOOGLE_REDIRECT_URI);
    authorizationUrl.searchParams.set('response_type', 'code');
    authorizationUrl.searchParams.set('scope', FAKE_GOOGLE_SCOPES);
    authorizationUrl.searchParams.set('code_challenge', fake.codeChallenge(VERIFIER));
    authorizationUrl.searchParams.set('code_challenge_method', 'S256');
    authorizationUrl.searchParams.set('state', 'state-da-fixture');

    const authorize = await fetch(authorizationUrl, { redirect: 'manual' });
    expect(authorize.status).toBe(302);
    const location = authorize.headers.get('location');
    expect(location).not.toBeNull();
    if (location === null) throw new Error('authorize sem Location');
    const redirected = new URL(location);
    expect(`${redirected.origin}${redirected.pathname}`).toBe(FAKE_GOOGLE_REDIRECT_URI);
    expect(redirected.searchParams.get('state')).toBe('state-da-fixture');
    const code = redirected.searchParams.get('code');
    expect(code).toBe('code_1');

    const response = await exchangeToken({
      grant_type: 'authorization_code',
      code: code ?? '',
      code_verifier: VERIFIER,
      redirect_uri: FAKE_GOOGLE_REDIRECT_URI,
      client_id: FAKE_GOOGLE_CLIENT_ID,
      client_secret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (constante do servidor falso)
    });
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({
      access_token: FAKE_GOOGLE_ACCESS_TOKEN,
      refresh_token: FAKE_GOOGLE_REFRESH_TOKEN,
      expires_in: 3_600,
      token_type: 'Bearer',
      scope: FAKE_GOOGLE_SCOPES,
    });
    expect(fake.getTokens()).toEqual({
      access: [FAKE_GOOGLE_ACCESS_TOKEN],
      refresh: [FAKE_GOOGLE_REFRESH_TOKEN],
    });
  });

  it('recusa code_verifier que não casa com o challenge (PKCE conferido de verdade)', async () => {
    const code = fake.authorize({ codeVerifier: VERIFIER, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
    const response = await exchangeToken({
      grant_type: 'authorization_code',
      code,
      code_verifier: OTHER_VERIFIER,
      redirect_uri: FAKE_GOOGLE_REDIRECT_URI,
      client_id: FAKE_GOOGLE_CLIENT_ID,
      client_secret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (constante do servidor falso)
    });
    expect(response.status).toBe(400);
    expect(await json(response)).toMatchObject({ error: 'invalid_grant' });
  });

  it('recusa redirect_uri diferente do usado na autorização', async () => {
    const code = fake.authorize({ codeVerifier: VERIFIER, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
    const response = await exchangeToken({
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      redirect_uri: 'http://127.0.0.1:4317/outro-caminho',
      client_id: FAKE_GOOGLE_CLIENT_ID,
      client_secret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (constante do servidor falso)
    });
    expect(response.status).toBe(400);
    expect(await json(response)).toMatchObject({ error: 'redirect_uri_mismatch' });
  });

  it('usa o code uma vez só e expira com o relógio injetado', async () => {
    const code = fake.authorize({ codeVerifier: VERIFIER, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
    const params = {
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      redirect_uri: FAKE_GOOGLE_REDIRECT_URI,
      client_id: FAKE_GOOGLE_CLIENT_ID,
      client_secret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (constante do servidor falso)
    };
    expect((await exchangeToken(params)).status).toBe(200);
    const repetido = await exchangeToken(params);
    expect(repetido.status).toBe(400);
    expect(await json(repetido)).toMatchObject({ error: 'invalid_grant' });

    const expirado = fake.authorize({
      codeVerifier: VERIFIER,
      redirectUri: FAKE_GOOGLE_REDIRECT_URI,
    });
    fake.advance(600_001);
    const response = await exchangeToken({ ...params, code: expirado });
    expect(response.status).toBe(400);
    expect(await json(response)).toMatchObject({ error: 'invalid_grant' });
  });

  it('renova o access token pelo refresh_token e recusa refresh desconhecido', async () => {
    const { refresh } = await connect();
    const renovado = await exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: refresh,
      client_id: FAKE_GOOGLE_CLIENT_ID,
    });
    expect(renovado.status).toBe(200);
    const body = await json(renovado);
    expect(body).toMatchObject({ access_token: 'test-access-2', token_type: 'Bearer' });
    expect(body).not.toHaveProperty('refresh_token');

    fake.invalidateRefreshToken();
    const invalido = await exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: refresh,
      client_id: FAKE_GOOGLE_CLIENT_ID,
    });
    expect(invalido.status).toBe(400);
    expect(await json(invalido)).toMatchObject({ error: 'invalid_grant' });
  });

  it('revoga todos os tokens no /revoke e devolve 400 para token desconhecido', async () => {
    const { access, refresh } = await connect();
    const revoke = await fetch(`${fake.url}/revoke?token=${encodeURIComponent(refresh)}`, {
      method: 'POST',
    });
    expect(revoke.status).toBe(200);
    expect(fake.revokedTokens).toEqual([refresh]);
    expect(fake.getTokens()).toEqual({ access: [], refresh: [] });
    expect((await callApi('/calendar/v3/users/me/calendarList', access)).status).toBe(401);

    const repetido = await fetch(`${fake.url}/revoke?token=${encodeURIComponent(refresh)}`, {
      method: 'POST',
    });
    expect(repetido.status).toBe(400);
    expect(await json(repetido)).toMatchObject({ error: 'invalid_token' });
  });

  it('simula consentimento negado e redirect_uri não-loopback', async () => {
    fake.setConsent('denied');
    const negado = new URL(`${fake.url}/o/oauth2/v2/auth`);
    negado.searchParams.set('client_id', FAKE_GOOGLE_CLIENT_ID);
    negado.searchParams.set('redirect_uri', FAKE_GOOGLE_REDIRECT_URI);
    negado.searchParams.set('response_type', 'code');
    negado.searchParams.set('code_challenge', fake.codeChallenge(VERIFIER));
    negado.searchParams.set('code_challenge_method', 'S256');
    negado.searchParams.set('state', 'state-negado');
    const response = await fetch(negado, { redirect: 'manual' });
    expect(response.status).toBe(302);
    const location = response.headers.get('location');
    if (location === null) throw new Error('sem Location');
    const redirected = new URL(location);
    expect(redirected.searchParams.get('error')).toBe('access_denied');
    expect(redirected.searchParams.get('state')).toBe('state-negado');
    expect(redirected.searchParams.get('code')).toBeNull();

    const hostil = new URL(`${fake.url}/o/oauth2/v2/auth`);
    hostil.searchParams.set('client_id', FAKE_GOOGLE_CLIENT_ID);
    hostil.searchParams.set('redirect_uri', 'https://exemplo.invalido/callback');
    hostil.searchParams.set('response_type', 'code');
    hostil.searchParams.set('code_challenge', fake.codeChallenge(VERIFIER));
    hostil.searchParams.set('code_challenge_method', 'S256');
    const recusado = await fetch(hostil, { redirect: 'manual' });
    expect(recusado.status).toBe(400);
  });

  it('recusa client_id desconhecido na troca de token', async () => {
    const code = fake.authorize({ codeVerifier: VERIFIER, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
    const response = await exchangeToken({
      grant_type: 'authorization_code',
      code,
      code_verifier: VERIFIER,
      redirect_uri: FAKE_GOOGLE_REDIRECT_URI,
      client_id: 'outro-cliente',
    });
    expect(response.status).toBe(401);
    expect(await json(response)).toMatchObject({ error: 'invalid_client' });
  });
});

describe('servidor falso: calendarList', () => {
  it('lista calendários com paginação e permissões do fixture', async () => {
    const { access } = await connect();
    fake.addCalendar({ id: 'cal-2', summary: 'Trabalho' });
    fake.addCalendar({ id: 'cal-3', summary: 'Compartilhado', accessRole: 'reader' });

    const primeira = await callApi('/calendar/v3/users/me/calendarList?maxResults=2', access);
    expect(primeira.status).toBe(200);
    const corpo = await json(primeira);
    expect(itemsOf(corpo)).toHaveLength(2);
    expect(field(corpo, 'nextPageToken')).toBe('page.2');

    const segunda = await callApi(
      `/calendar/v3/users/me/calendarList?maxResults=2&pageToken=page.2`,
      access,
    );
    const pagina = await json(segunda);
    expect(itemsOf(pagina)).toHaveLength(1);
    expect(field(itemsOf(pagina)[0], 'accessRole')).toBe('reader');
    expect(field(pagina, 'nextPageToken')).toBeUndefined();
  });

  it('404 para calendário inexistente', async () => {
    const { access } = await connect();
    const response = await callApi(eventsPath('nao-existe'), access);
    expect(response.status).toBe(404);
    expect(errorReason(await json(response))).toBe('notFound');
  });
});

describe('servidor falso: eventos por HTTP', () => {
  it('insert devolve id, etag e updated do relógio injetado', async () => {
    const { access } = await connect();
    const response = await insertEvent(access, timedEvent('Reunião'));
    expect(response.status).toBe(200);
    const body = await json(response);
    expect(body).toMatchObject({
      id: 'evt_1',
      etag: '"r1"',
      status: 'confirmed',
      summary: 'Reunião',
      eventType: 'default',
      sequence: 0,
      created: new Date(FAKE_GOOGLE_DEFAULT_NOW + 1_000).toISOString(),
      updated: new Date(FAKE_GOOGLE_DEFAULT_NOW + 1_000).toISOString(),
    });
  });

  it('recusa iCalUID repetido com 409 duplicate e acha o existente por iCalUID', async () => {
    const { access } = await connect();
    const primeiro = await insertEvent(access, {
      ...timedEvent('Primeiro'),
      iCalUID: 'local-1@cupula.local',
    });
    expect(primeiro.status).toBe(200);

    const duplicado = await insertEvent(access, {
      ...timedEvent('Duplicado'),
      iCalUID: 'local-1@cupula.local',
    });
    expect(duplicado.status).toBe(409);
    expect(errorReason(await json(duplicado))).toBe('duplicate');

    const busca = await callApi(`${eventsPath()}?iCalUID=local-1%40cupula.local`, access);
    expect(busca.status).toBe(200);
    const corpo = await json(busca);
    expect(itemsOf(corpo)).toHaveLength(1);
    expect(field(itemsOf(corpo)[0], 'id')).toBe('evt_1');
    expect(field(corpo, 'nextSyncToken')).toBeUndefined();
  });

  it('PATCH mescla campos, preserva o que não foi enviado e substitui arrays', async () => {
    const { access } = await connect();
    const criado = await json(
      await insertEvent(access, {
        ...timedEvent('Original'),
        attendees: [{ email: 'convidado@exemplo.com' }],
        recurrence: ['RRULE:FREQ=DAILY'],
      }),
    );
    const etag = field(criado, 'etag');
    if (typeof etag !== 'string') throw new Error('insert sem etag');

    const resposta = await callApi(`${eventsPath()}/evt_1`, access, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'if-match': etag },
      body: JSON.stringify({
        summary: 'Alterado',
        recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
      }),
    });
    expect(resposta.status).toBe(200);
    const alterado = await json(resposta);
    expect(alterado).toMatchObject({
      summary: 'Alterado',
      sequence: 1,
      etag: '"r2"',
      recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'],
    });
    expect(field(alterado, 'attendees')).toEqual([{ email: 'convidado@exemplo.com' }]);
    expect(field(alterado, 'updated')).toBe(
      new Date(FAKE_GOOGLE_DEFAULT_NOW + 2_000).toISOString(),
    );
  });

  it('412 quando o If-Match não bate, sem alterar o recurso', async () => {
    const { access } = await connect();
    await insertEvent(access, timedEvent('Original'));
    const resposta = await callApi(`${eventsPath()}/evt_1`, access, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'if-match': '"r99"' },
      body: JSON.stringify({ summary: 'Não deve entrar' }),
    });
    expect(resposta.status).toBe(412);
    expect(errorReason(await json(resposta))).toBe('conditionNotMet');

    const deleteErrado = await callApi(`${eventsPath()}/evt_1`, access, {
      method: 'DELETE',
      headers: { 'if-match': '"r99"' },
    });
    expect(deleteErrado.status).toBe(412);

    const atual = fake.getEvent(CALENDAR, 'evt_1');
    expect(atual?.summary).toBe('Original');
  });

  it('DELETE devolve 204, depois 410, e a listagem traz o tombstone truncado', async () => {
    const { access } = await connect();
    await insertEvent(access, timedEvent('Some'));
    const apagado = await callApi(`${eventsPath()}/evt_1`, access, { method: 'DELETE' });
    expect(apagado.status).toBe(204);

    const busca = await callApi(`${eventsPath()}/evt_1`, access);
    expect(busca.status).toBe(410);
    expect(errorReason(await json(busca))).toBe('deleted');
    expect((await callApi(`${eventsPath()}/evt_1`, access, { method: 'DELETE' })).status).toBe(410);

    const semTombstone = await callApi(eventsPath(), access);
    expect(itemsOf(await json(semTombstone))).toHaveLength(0);

    const comTombstone = await callApi(`${eventsPath()}?showDeleted=true`, access);
    const corpo = await json(comTombstone);
    expect(itemsOf(corpo)).toEqual([{ id: 'evt_1', status: 'cancelled' }]);
  });

  it('GET de evento vivo devolve o recurso completo', async () => {
    const { access } = await connect();
    await insertEvent(access, timedEvent('Consultar'));
    const response = await callApi(`${eventsPath()}/evt_1`, access);
    expect(response.status).toBe(200);
    expect(await json(response)).toMatchObject({ id: 'evt_1', summary: 'Consultar' });
  });

  it('aceita PATCH na instância da série pelo id do Google', async () => {
    const { access } = await connect();
    const serie = fake.addSeries(CALENDAR, {
      ...timedEvent('Série'),
      recurrence: ['RRULE:FREQ=DAILY;COUNT=3'],
    });
    const instancia = fake.addException(CALENDAR, serie.id, {
      originalStartTime: {
        dateTime: '2026-11-17T09:00:00-03:00',
        timeZone: 'America/Sao_Paulo',
      },
      status: 'confirmed',
      summary: 'Ocorrência alterada',
    });
    expect(instancia.id).toBe('evt_1_20261117T120000Z');

    const resposta = await callApi(`${eventsPath()}/${encodeURIComponent(instancia.id)}`, access, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', 'if-match': instancia.etag },
      body: JSON.stringify({ summary: 'Editada no Google' }),
    });
    expect(resposta.status).toBe(200);
    expect(await json(resposta)).toMatchObject({ summary: 'Editada no Google' });
  });
});

describe('servidor falso: syncToken, 410 e paginação', () => {
  it('incremental devolve só o que mudou e o nextSyncToken só na última página', async () => {
    const { access } = await connect();
    const frozen = 'showDeleted=true&singleEvents=false&eventTypes=default&maxResults=2';

    const inicial = await json(await callApi(`${eventsPath()}?${frozen}`, access));
    const syncTokenInicial = field(inicial, 'nextSyncToken');
    expect(typeof syncTokenInicial).toBe('string');

    for (let index = 0; index < 5; index += 1) {
      await insertEvent(access, timedEvent(`Evento ${String(index)}`));
    }

    const primeiraPagina = await callApi(
      `${eventsPath()}?${frozen}&syncToken=${encodeURIComponent(String(syncTokenInicial))}`,
      access,
    );
    const pagina1 = await json(primeiraPagina);
    expect(itemsOf(pagina1)).toHaveLength(2);
    expect(field(pagina1, 'nextPageToken')).toBe('page.2');
    expect(field(pagina1, 'nextSyncToken')).toBeUndefined();

    const segundaPagina = await json(
      await callApi(
        `${eventsPath()}?${frozen}&syncToken=${encodeURIComponent(String(syncTokenInicial))}&pageToken=page.2`,
        access,
      ),
    );
    expect(itemsOf(segundaPagina)).toHaveLength(2);
    expect(field(segundaPagina, 'nextSyncToken')).toBeUndefined();

    const ultimaPagina = await json(
      await callApi(
        `${eventsPath()}?${frozen}&syncToken=${encodeURIComponent(String(syncTokenInicial))}&pageToken=page.4`,
        access,
      ),
    );
    expect(itemsOf(ultimaPagina)).toHaveLength(1);
    const novoSyncToken = field(ultimaPagina, 'nextSyncToken');
    expect(typeof novoSyncToken).toBe('string');

    const semMudanca = await json(
      await callApi(
        `${eventsPath()}?${frozen}&syncToken=${encodeURIComponent(String(novoSyncToken))}`,
        access,
      ),
    );
    expect(itemsOf(semMudanca)).toHaveLength(0);
  });

  it('410 depois de expireSyncToken, e a completa seguinte gera token utilizável', async () => {
    const { access } = await connect();
    const frozen = 'showDeleted=true&singleEvents=false&eventTypes=default&maxResults=2500';
    const inicial = await json(await callApi(`${eventsPath()}?${frozen}`, access));
    const token = field(inicial, 'nextSyncToken');
    await insertEvent(access, timedEvent('Depois do token'));

    fake.expireSyncToken(CALENDAR);
    const expirado = await callApi(
      `${eventsPath()}?${frozen}&syncToken=${encodeURIComponent(String(token))}`,
      access,
    );
    expect(expirado.status).toBe(410);
    expect(errorReason(await json(expirado))).toBe('fullSyncRequired');

    const completa = await json(await callApi(`${eventsPath()}?${frozen}`, access));
    const tokenNovo = field(completa, 'nextSyncToken');
    expect(itemsOf(completa)).toHaveLength(1);
    const incremento = await callApi(
      `${eventsPath()}?${frozen}&syncToken=${encodeURIComponent(String(tokenNovo))}`,
      access,
    );
    expect(incremento.status).toBe(200);
    expect(itemsOf(await json(incremento))).toHaveLength(0);
  });

  it('devolve 410 para syncToken malformado', async () => {
    const { access } = await connect();
    const response = await callApi(`${eventsPath()}?syncToken=lixo`, access);
    expect(response.status).toBe(410);
    expect(errorReason(await json(response))).toBe('fullSyncRequired');
  });

  it('exige os mesmos parâmetros da sincronização inicial', async () => {
    const { access } = await connect();
    const inicial = await json(
      await callApi(`${eventsPath()}?showDeleted=true&eventTypes=default&maxResults=250`, access),
    );
    const token = field(inicial, 'nextSyncToken');
    const diferente = await callApi(
      `${eventsPath()}?showDeleted=true&eventTypes=default&maxResults=100&syncToken=${encodeURIComponent(String(token))}`,
      access,
    );
    expect(diferente.status).toBe(400);
    expect(errorReason(await json(diferente))).toBe('invalid');

    const proibido = await callApi(
      `${eventsPath()}?showDeleted=true&eventTypes=default&maxResults=250&timeMin=2026-11-16T00:00:00Z&syncToken=${encodeURIComponent(String(token))}`,
      access,
    );
    expect(proibido.status).toBe(400);
  });

  it('recusa singleEvents=true (a expansão é do domínio)', async () => {
    const { access } = await connect();
    const response = await callApi(`${eventsPath()}?singleEvents=true`, access);
    expect(response.status).toBe(400);
    expect(errorReason(await json(response))).toBe('invalid');
  });

  it('filtra por eventTypes e mantém o default quando não pedido', async () => {
    const { access } = await connect();
    await insertEvent(access, timedEvent('Normal'));
    await insertEvent(access, { ...timedEvent('Aniversário'), eventType: 'birthday' });
    const somenteDefault = await json(await callApi(`${eventsPath()}?eventTypes=default`, access));
    expect(itemsOf(somenteDefault)).toHaveLength(1);
    expect(field(itemsOf(somenteDefault)[0], 'summary')).toBe('Normal');
  });

  it('lista instâncias da série por fixture (sem expandir RRULE)', async () => {
    const { access } = await connect();
    const serie = fake.addSeries(CALENDAR, {
      ...timedEvent('Série'),
      recurrence: ['RRULE:FREQ=DAILY;COUNT=2'],
    });
    const cancelada = fake.addException(CALENDAR, serie.id, {
      originalStartTime: {
        dateTime: '2026-11-17T09:00:00-03:00',
        timeZone: 'America/Sao_Paulo',
      },
    });
    const alterada = fake.addException(CALENDAR, serie.id, {
      originalStartTime: {
        dateTime: '2026-11-18T09:00:00-03:00',
        timeZone: 'America/Sao_Paulo',
      },
      status: 'confirmed',
      summary: 'Alterada',
    });
    expect(cancelada.status).toBe('cancelled');
    expect(alterada.status).toBe('confirmed');

    const visiveis = await json(await callApi(`${eventsPath()}/${serie.id}/instances`, access));
    expect(itemsOf(visiveis)).toHaveLength(1);

    const todas = await json(
      await callApi(`${eventsPath()}/${serie.id}/instances?showDeleted=true`, access),
    );
    expect(itemsOf(todas)).toHaveLength(2);
    expect(field(itemsOf(todas)[0], 'recurringEventId')).toBe(serie.id);
  });

  it('move o evento e deixa tombstone na origem', async () => {
    const { access } = await connect();
    fake.addCalendar({ id: 'cal-destino', summary: 'Destino' });
    await insertEvent(access, timedEvent('Mudar de calendário'));
    const movimento = await callApi(`${eventsPath()}/evt_1/move?destination=cal-destino`, access, {
      method: 'POST',
    });
    expect(movimento.status).toBe(200);
    expect(await json(movimento)).toMatchObject({ id: 'evt_1', etag: '"r1"' });

    const origem = await json(await callApi(`${eventsPath()}?showDeleted=true`, access));
    expect(itemsOf(origem)).toEqual([{ id: 'evt_1', status: 'cancelled' }]);
    const destino = await json(await callApi(eventsPath('cal-destino'), access));
    expect(itemsOf(destino)).toHaveLength(1);
  });
});

describe('servidor falso: injeção de falha e relógio', () => {
  it('injeta 403 rateLimitExceeded, 500 e condiciona por caminho', async () => {
    const { access } = await connect();

    fake.failNext({ status: 403, reason: 'rateLimitExceeded' });
    const limitado = await callApi('/calendar/v3/users/me/calendarList', access);
    expect(limitado.status).toBe(403);
    expect(errorReason(await json(limitado))).toBe('rateLimitExceeded');
    expect((await callApi('/calendar/v3/users/me/calendarList', access)).status).toBe(200);

    fake.failNext({ status: 500, times: 2 });
    expect((await callApi('/calendar/v3/users/me/calendarList', access)).status).toBe(500);
    expect((await callApi('/calendar/v3/users/me/calendarList', access)).status).toBe(500);
    expect((await callApi('/calendar/v3/users/me/calendarList', access)).status).toBe(200);

    fake.failNext({ status: 403, reason: 'quotaExceeded', pathIncludes: '/events' });
    expect((await callApi('/calendar/v3/users/me/calendarList', access)).status).toBe(200);
    const restrito = await callApi(eventsPath(), access);
    expect(restrito.status).toBe(403);
    expect(errorReason(await json(restrito))).toBe('quotaExceeded');
  });

  it('injeta invalid_grant no /token com o formato de erro do OAuth', async () => {
    fake.failNext({ status: 400, reason: 'invalid_grant', pathIncludes: '/token' });
    const response = await exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: 'test-refresh-desconhecido',
      client_id: FAKE_GOOGLE_CLIENT_ID,
    });
    expect(response.status).toBe(400);
    expect(await json(response)).toMatchObject({ error: 'invalid_grant' });
  });

  it('serve corpo cru gigante para o teste de carga (S21)', async () => {
    const { access } = await connect();
    const hostil = 'x'.repeat(2 * 1024 * 1024);
    fake.failNext({ status: 200, body: hostil });
    const response = await callApi('/calendar/v3/users/me/calendarList', access);
    expect(response.status).toBe(200);
    expect((await response.text()).length).toBe(hostil.length);
  });

  it('atrasa a próxima requisição com delay(ms)', async () => {
    const { access } = await connect();
    fake.delay(60);
    const startedAt = Date.now();
    const response = await callApi('/calendar/v3/users/me/calendarList', access);
    expect(response.status).toBe(200);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(40);
  });

  it('updated e created saem do relógio injetado, nunca do relógio real', async () => {
    const { access } = await connect();
    const criado = await json(await insertEvent(access, timedEvent('Relógio')));
    const created = field(criado, 'created');
    const updated = field(criado, 'updated');
    expect(created).toBe(new Date(FAKE_GOOGLE_DEFAULT_NOW + 1_000).toISOString());
    expect(updated).toBe(created);

    fake.setNow(FAKE_GOOGLE_DEFAULT_NOW + 60_000);
    const alterado = await json(
      await callApi(`${eventsPath()}/evt_1`, access, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ summary: 'Avançado' }),
      }),
    );
    expect(field(alterado, 'created')).toBe(created);
    expect(field(alterado, 'updated')).toBe(
      new Date(FAKE_GOOGLE_DEFAULT_NOW + 61_000).toISOString(),
    );
  });

  it('reset limpa fixtures, tokens, falhas e log', async () => {
    await connect();
    fake.failNext({ status: 500 });
    expect(fake.requests.length).toBeGreaterThan(0);
    fake.reset();
    expect(fake.listCalendars()).toEqual([]);
    expect(fake.getTokens()).toEqual({ access: [], refresh: [] });
    expect(fake.requests).toEqual([]);
    expect(fake.now()).toBe(FAKE_GOOGLE_DEFAULT_NOW);
  });

  it('registra o log de requisições sem esconder método, query e corpo', async () => {
    const { access } = await connect();
    await insertEvent(access, timedEvent('Log'));
    const writes = fake.requests.filter((request) => request.method === 'POST');
    expect(writes).toHaveLength(2);
    expect(writes[0]?.path).toBe('/token');
    expect(writes[1]?.path).toBe(eventsPath());
    expect(writes[1]?.headers['authorization']).toBe(`Bearer ${access}`);
    expect(writes[1]?.body).toContain('Log');
    expect(fake.countRequests({ method: 'POST', pathIncludes: '/events' })).toBe(1);
  });
});

describe('servidor falso: OAuth com escopos do contrato', () => {
  it('devolve exatamente os dois escopos concedidos', async () => {
    const { access } = await connect();
    expect(fake.getTokens().access).toEqual([access]);
    const response = await exchangeToken({
      grant_type: 'refresh_token',
      refresh_token: FAKE_GOOGLE_REFRESH_TOKEN,
      client_id: FAKE_GOOGLE_CLIENT_ID,
    });
    expect(field(await json(response), 'scope')).toBe(FAKE_GOOGLE_SCOPES);
  });
});
