import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  GOOGLE_ERROR_CODES,
  errorEnvelopeSchema,
  googleDisconnectInputSchema,
  googleStatusSchema,
} from '@cupula/contracts';
import { RateLimitedError } from '@cupula/domain';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { GOOGLE_CALLBACK_PATH } from '../env.ts';
import {
  API,
  call,
  cleanup,
  createHarness,
  PASSWORD,
  readError,
  readItems,
  readJson,
  sessionCookie,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';
import { GOOGLE_CONFLICTS_ROUTE, GOOGLE_SYNC_ROUTE } from './google.ts';

/**
 * Testes HTTP da integração com o Google (contrato da fase 3, seções 5.1, 6.4 e 9.3 C1).
 *
 * A aplicação é a de `createApp`, com as proteções da fase 0 e o serviço real da B2. O Google
 * é o servidor falso (B0) apontado pelas variáveis de ambiente do cofre: nenhum socket sai
 * para a internet. O callback é da C2, então o fluxo é concluído chamando `completeConnect`
 * do serviço com o `code`/`state` que o falso devolveu — a rota em si fica fora deste teste.
 */

const PRIMARY = 'ana@example.com';
const WORK = 'trabalho';
const SHARED = 'equipe';
const HOLIDAYS = 'feriados';
const CALENDAR_IDS = [PRIMARY, WORK, SHARED, HOLIDAYS] as const;

let fake: GoogleFakeServer;
const savedEnv = new Map<string, string | undefined>();

function setEnv(name: string, value: string): void {
  if (!savedEnv.has(name)) {
    savedEnv.set(name, process.env[name]);
  }
  process.env[name] = value;
}

function deleteEnv(name: string): void {
  if (!savedEnv.has(name)) {
    savedEnv.set(name, process.env[name]);
  }
  Reflect.deleteProperty(process.env, name);
}

/** Credenciais e endpoints do falso, como o `main.ts` faria com um `.env` de teste (2.2/6.9). */
function useFakeGoogle(): void {
  setEnv('CUPULA_E2E', '1');
  setEnv('CUPULA_GOOGLE_TEST_ENDPOINTS', fake.url);
  setEnv('GOOGLE_CLIENT_ID', FAKE_GOOGLE_CLIENT_ID);
  setEnv('GOOGLE_CLIENT_SECRET', FAKE_GOOGLE_CLIENT_SECRET); // scan-secrets: allow (valor fictício do servidor falso)
}

/** Servidor sem credencial no ambiente: sobe e responde `configured: false` (2.2). */
function useNoCredentials(): void {
  useFakeGoogle();
  deleteEnv('GOOGLE_CLIENT_ID');
  deleteEnv('GOOGLE_CLIENT_SECRET'); // scan-secrets: allow (identificador, não é valor)
}

beforeEach(async () => {
  fake = await startGoogleFakeServer();
  fake.addCalendar({ id: PRIMARY, summary: 'Ana', primary: true, backgroundColor: '#1e88e5' });
  fake.addCalendar({ id: WORK, summary: 'Trabalho', backgroundColor: '#2e7d32' });
  fake.addCalendar({ id: SHARED, summary: 'Equipe', accessRole: 'writer' });
  fake.addCalendar({ id: HOLIDAYS, summary: 'Feriados', accessRole: 'reader' });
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

function choices(selected: readonly string[]): {
  items: { googleCalendarId: string; isSelected: boolean }[];
} {
  return {
    items: CALENDAR_IDS.map((googleCalendarId) => ({
      googleCalendarId,
      isSelected: selected.includes(googleCalendarId),
    })),
  };
}

/**
 * Conecta de verdade: o `POST /connect` gera `state`/PKCE no servidor, o falso valida o
 * `code_challenge` e devolve o `code` no `Location`, e o serviço troca o código (o callback
 * HTTP é da C2). Nenhuma chamada sai de 127.0.0.1.
 */
async function connect(signed: Signed): Promise<void> {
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
  await expect(signed.vault.services.googleAccounts.completeConnect({ code, state })).resolves.toBe(
    'conectado',
  );
}

describe('status e conexão (2.2)', () => {
  it('sem credencial: sobe, configured=false e o Conectar responde 409 apontando o README', async () => {
    useNoCredentials();
    const signed = await signedIn();

    const status = await call(signed.app, `${API}/integrations/google/status`, {
      cookie: signed.cookie,
    });
    expect(status.status).toBe(200);
    const body = googleStatusSchema.parse(await readJson(status));
    expect(body).toMatchObject({
      configured: false,
      connected: false,
      status: 'disconnected',
      accountEmail: null,
      scopes: [],
      calendars: { total: 0, selected: 0, readOnly: 0 },
    });
    expect(Object.keys(body)).not.toContain('refreshToken');

    const connectResponse = await call(signed.app, `${API}/integrations/google/connect`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(connectResponse.status).toBe(409);
    const error = await readError(connectResponse);
    expect(error.code).toBe('invalid_state');
    expect(error.message).toMatch(/README/u);
  });

  it('conectar devolve a URL do Google e o status fica connected, sem token em resposta', async () => {
    useFakeGoogle();
    const signed = await signedIn();

    const started = await call(signed.app, `${API}/integrations/google/connect`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(started.status).toBe(200);
    const result = await readJson(started);
    const url = new URL(text(result.authorizationUrl));
    expect(url.origin).toBe(fake.url);
    expect(url.searchParams.get('scope')?.split(' ')).toHaveLength(2);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe(
      `http://127.0.0.1:4317${GOOGLE_CALLBACK_PATH}`,
    );

    // O `state` vale 10 min; o serviço conclui pelo `code` que o falso emitiu.
    const authorization = await fetch(url, { redirect: 'manual' });
    const location = authorization.headers.get('location');
    if (location === null) {
      throw new Error('o servidor falso não devolveu o Location do callback.');
    }
    const callback = new URL(location);
    const code = callback.searchParams.get('code') ?? '';
    const state = callback.searchParams.get('state') ?? '';
    await expect(
      signed.vault.services.googleAccounts.completeConnect({ code, state }),
    ).resolves.toBe('conectado');

    const status = await call(signed.app, `${API}/integrations/google/status`, {
      cookie: signed.cookie,
    });
    const raw = await status.clone().text();
    const body = googleStatusSchema.parse(JSON.parse(raw));
    expect(body).toMatchObject({
      configured: true,
      connected: true,
      status: 'connected',
      accountEmail: PRIMARY,
    });
    expect(body.scopes).toHaveLength(2);
    expect(body.connectedAt).toBeTypeOf('number');

    // Nenhum token do falso aparece na resposta (2.3 e S19).
    const tokens = fake.getTokens();
    for (const token of [...tokens.access, ...tokens.refresh]) {
      expect(raw).not.toContain(token);
    }
    expect(raw).not.toMatch(/refresh_token|access_token/u);
  });
});

describe('calendários do Google (2.9)', () => {
  it('lista viva com papel, selectable e paleta; só owner pode ser escolhido', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);

    const response = await call(signed.app, `${API}/integrations/google/calendars`, {
      cookie: signed.cookie,
    });
    expect(response.status).toBe(200);
    const items = await readItems(response);
    expect(items).toHaveLength(4);
    expect(items.find((item) => item.googleCalendarId === PRIMARY)).toMatchObject({
      isPrimary: true,
      selectable: true,
      isSelected: false,
    });
    expect(items.find((item) => item.googleCalendarId === SHARED)).toMatchObject({
      accessRole: 'writer',
      selectable: false,
    });
    expect(items.find((item) => item.googleCalendarId === HOLIDAYS)).toMatchObject({
      accessRole: 'reader',
      selectable: false,
    });
  });

  it('PUT escolhe dois calendários, cria os espelhos locais e o status conta a seleção', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);

    const chosen = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: choices([PRIMARY, WORK]),
    });
    expect(chosen.status).toBe(200);
    const selected = (await readItems(chosen))
      .filter((item) => item.isSelected)
      .map((item) => item.googleCalendarId)
      .sort();
    expect(selected).toEqual([PRIMARY, WORK].sort());

    // Os dois espelhos aparecem na lista de calendários local, com `origin: google` (2.9).
    const calendars = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    const mirrors = calendars.filter((calendar) => calendar.origin === 'google');
    expect(mirrors.map((calendar) => calendar.googleCalendarId).sort()).toEqual(
      [PRIMARY, WORK].sort(),
    );
    // O "Pessoal" da fase 2 continua na lista.
    expect(calendars).toHaveLength(3);

    const status = googleStatusSchema.parse(
      await readJson(
        await call(signed.app, `${API}/integrations/google/status`, { cookie: signed.cookie }),
      ),
    );
    expect(status.calendars).toEqual({ total: 4, selected: 2, readOnly: 2 });
  });

  it('lista incompleta é 400; calendário compartilhado marcado é 400', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);

    const incomplete = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { items: [{ googleCalendarId: PRIMARY, isSelected: true }] },
    });
    expect(incomplete.status).toBe(400);
    expect((await readError(incomplete)).code).toBe('validation_error');

    const shared = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: choices([SHARED]),
    });
    expect(shared.status).toBe(400);
    expect((await readError(shared)).message).toMatch(/compartilhado/u);
  });

  it('falha do Google vira 502 com o código fechado, sem texto do Google (REV-3-09)', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);
    expect(
      (await call(signed.app, `${API}/integrations/google/calendars`, { cookie: signed.cookie }))
        .status,
    ).toBe(200);

    fake.failNext({ status: 500, message: 'detalhe-interno-do-google' });
    const failed = await call(signed.app, `${API}/integrations/google/calendars`, {
      cookie: signed.cookie,
    });
    expect(failed.status).toBe(502);
    const raw = await failed.clone().text();
    const error = await readError(failed);
    // O `code` é o da integração (`GOOGLE_ERROR_CODES`, 5.2), não o genérico `invalid_state`.
    expect(error.code).toBe('server_error');
    expect(error.message).toBe('O Google respondeu com erro.');
    expect(raw).not.toContain('detalhe-interno-do-google');
  });

  it('o 502 guarda a diferença entre esperar e reconectar (5.1)', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);

    fake.failNext({ status: 429, reason: 'rateLimitExceeded' });
    const limited = await call(signed.app, `${API}/integrations/google/calendars`, {
      cookie: signed.cookie,
    });
    expect(limited.status).toBe(502);
    expect((await readError(limited)).code).toBe('rate_limited');

    fake.failNext({ status: 403, reason: 'insufficientPermissions' });
    const forbidden = await call(signed.app, `${API}/integrations/google/calendars`, {
      cookie: signed.cookie,
    });
    expect(forbidden.status).toBe(502);
    expect((await readError(forbidden)).code).toBe('insufficient_permissions');
  });

  it('o envelope de erro aceita os treze códigos do Google (REV-3-09)', () => {
    // Garante que `ERROR_CODES` (contrato) e `GOOGLE_ERROR_CODES` continuam em sincronia:
    // acrescentar um código novo em `google.ts` sem o envelope aceitar quebraria aqui.
    for (const code of GOOGLE_ERROR_CODES) {
      expect(errorEnvelopeSchema.safeParse({ error: { code, message: 'x' } }).success).toBe(true);
    }
  });
});

describe('desconectar (2.11)', () => {
  it('revoga, zera o estado e mantém os eventos por padrão; segundo clique é 409', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);
    await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: choices([PRIMARY, WORK]),
    });

    const response = await call(signed.app, `${API}/integrations/google/disconnect`, {
      method: 'POST',
      cookie: signed.cookie,
      json: googleDisconnectInputSchema.parse({ keepEvents: true }),
    });
    expect(response.status).toBe(200);
    const raw = await response.clone().text();
    const result = await readJson(response);
    expect(result).toEqual({ revoked: true, events: 0, kept: true });
    for (const token of fake.getTokens().refresh) {
      expect(raw).not.toContain(token);
    }

    const status = googleStatusSchema.parse(
      await readJson(
        await call(signed.app, `${API}/integrations/google/status`, { cookie: signed.cookie }),
      ),
    );
    expect(status).toMatchObject({ connected: false, status: 'disconnected', scopes: [] });

    const again = await call(signed.app, `${API}/integrations/google/disconnect`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { keepEvents: true },
    });
    expect(again.status).toBe(409);
  });

  it('desconectado: calendários e escolha respondem 409', async () => {
    useFakeGoogle();
    const signed = await signedIn();

    expect(
      (await call(signed.app, `${API}/integrations/google/calendars`, { cookie: signed.cookie }))
        .status,
    ).toBe(409);
    const put = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: choices([PRIMARY]),
    });
    expect(put.status).toBe(409);
    expect((await readError(put)).message).toMatch(/Conecte o Google/u);
  });
});

describe('segurança das rotas (6.4 e 6.6)', () => {
  it('sem sessão dá 401 e com a sessão bloqueada dá 423', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    const routes = [
      ['get', `${API}/integrations/google/status`],
      ['post', `${API}/integrations/google/connect`],
      ['get', `${API}/integrations/google/calendars`],
      ['put', `${API}/integrations/google/calendars`],
      ['post', `${API}/integrations/google/disconnect`],
    ] as const;
    for (const [method, target] of routes) {
      expect((await call(signed.app, target, { method: method.toUpperCase() })).status).toBe(401);
    }

    await call(signed.app, `${API}/auth/lock`, { method: 'POST', cookie: signed.cookie });
    expect(
      (await call(signed.app, `${API}/integrations/google/status`, { cookie: signed.cookie }))
        .status,
    ).toBe(423);
  });

  it('corpo fora do contrato é 400, sem falar com o Google', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);
    const before = fake.countRequests();

    const unknownField = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { items: [], extra: true },
    });
    expect(unknownField.status).toBe(400);

    const badId = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { items: [{ googleCalendarId: '../../etc', isSelected: true }] },
    });
    expect(badId.status).toBe(400);
    // `setSelection` não chama o Google: nada novo saiu da máquina.
    expect(fake.countRequests() - before).toBe(0);
  });
});

describe('sincronização e calendário espelho (I14 e I21)', () => {
  it('DELETE de calendário do Google responde 409 e manda desmarcar em Integrações (I21)', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);
    await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: choices([PRIMARY]),
    });

    const calendars = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    const mirror = calendars.find((calendar) => calendar.origin === 'google');
    expect(mirror).toBeDefined();
    const removed = await call(signed.app, `${API}/calendars/${text(mirror?.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(409);
    expect((await readError(removed)).message).toMatch(/Desmarque/u);
    // O calendário continua lá: nada foi apagado.
    expect(
      (await readItems(await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }))).map(
        (calendar) => calendar.id,
      ),
    ).toContain(mirror?.id);
  });

  it('erro de sincronização vira aviso no sino com link para Configurações (I14)', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    await connect(signed);
    await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: choices([PRIMARY]),
    });

    fake.failNext({
      status: 500,
      message: 'texto-interno-do-google',
      pathIncludes: '/calendar/v3',
    });
    const sync = await call(signed.app, `${API}/integrations/google/sync`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(sync.status).toBe(200);
    expect(await readJson(sync)).toMatchObject({ pulled: 0, errors: 0 });

    const notifications = await readItems(
      await call(signed.app, `${API}/notifications?unreadOnly=true`, { cookie: signed.cookie }),
    );
    const warning = notifications.find((item) => item.link === '/configuracoes/integracoes');
    expect(warning).toMatchObject({ link: '/configuracoes/integracoes', reminderId: null });
    const raw = JSON.stringify(warning);
    // Nem a mensagem do Google nem token aparecem no aviso (6.4).
    expect(raw).not.toContain('texto-interno-do-google');
    expect(raw).not.toMatch(/refresh_token|access_token/u);
    for (const token of fake.getTokens().refresh) {
      expect(raw).not.toContain(token);
    }

    const status = googleStatusSchema.parse(
      await readJson(
        await call(signed.app, `${API}/integrations/google/status`, { cookie: signed.cookie }),
      ),
    );
    expect(status).toMatchObject({ connected: true, lastSyncResult: 'error' });
    expect(status.error?.code).toBe('server_error');
  });
});

describe('OpenAPI (9.3 C1/B6)', () => {
  it('todas as rotas do Google estão no documento, inclusive callback, sync e conflitos', async () => {
    useFakeGoogle();
    const signed = await signedIn();
    const document = await readJson(
      await call(signed.app, `${API}/openapi.json`, { cookie: signed.cookie }),
    );
    const paths = document.paths;
    if (typeof paths !== 'object' || paths === null) {
      throw new Error('o documento não tem paths.');
    }
    const routes = Object.keys(paths);
    for (const suffix of [
      'callback',
      'status',
      'connect',
      'calendars',
      'disconnect',
      'sync',
      'conflicts',
    ]) {
      expect(routes).toContain(`${API}/integrations/google/${suffix}`);
    }
  });

  it('as rotas do motor estão declaradas com o schema do contrato (inclusive o 429)', () => {
    expect(GOOGLE_SYNC_ROUTE.method).toBe('post');
    expect(GOOGLE_SYNC_ROUTE.path).toBe(`${API}/integrations/google/sync`);
    expect(Object.keys(GOOGLE_SYNC_ROUTE.responses).sort()).toEqual(
      ['200', '409', '429', 'default'].sort(),
    );
    expect(GOOGLE_CONFLICTS_ROUTE.method).toBe('get');
    expect(GOOGLE_CONFLICTS_ROUTE.path).toBe(`${API}/integrations/google/conflicts`);
    expect(Object.keys(GOOGLE_CONFLICTS_ROUTE.responses).sort()).toEqual(['200', 'default']);
  });

  it('o 429 do "sincronizar agora" traz details.retryAfterMs e a rota responde', async () => {
    useFakeGoogle();
    const harness = createHarness();
    const setup = await call(harness.app, `${API}/auth/setup`, { json: { password: PASSWORD } });
    const cookie = sessionCookie(setup);

    // Dublê do motor: a rota já está registrada por `registerGoogleRoutes` no `createApp`.
    const stub = {
      ...harness.vault.services.googleAccounts,
      syncNow() {
        throw new RateLimitedError(5_000);
      },
      conflicts(): { items: [] } {
        return { items: [] };
      },
    };
    Object.assign(harness.vault.services, { googleAccounts: stub });

    const sync = await call(harness.app, `${API}/integrations/google/sync`, {
      method: 'POST',
      cookie,
    });
    expect(sync.status).toBe(429);
    expect(sync.headers.get('retry-after')).toBe('5');
    expect((await readError(sync)).details).toMatchObject({ retryAfterMs: 5_000 });
  });
});
