import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  FAKE_GOOGLE_REDIRECT_URI,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { ValidationError } from '../errors.ts';
import { createGoogleCalendarClient, requestGoogleJson } from './client.ts';
import type { GoogleClientLog, RemoteEventBody } from './client.ts';
import { GoogleApiError } from './errors.ts';
import { exchangeCode } from './oauth.ts';

/**
 * Cliente HTTP contra o servidor falso do Google (contrato da fase 3, 2.4, 2.5, 6.5,
 * S20, S21 e S31). Nenhuma requisição sai de 127.0.0.1.
 */

const VERIFIER = 'v'.repeat(43);
const CALENDAR = 'cal-1';
const ZONE = 'America/Sao_Paulo';

let fake: GoogleFakeServer;

beforeEach(async () => {
  fake = await startGoogleFakeServer();
  fake.addCalendar({ id: CALENDAR, summary: 'Pessoal', primary: true });
});

afterEach(async () => {
  await fake.close();
});

async function accessToken(): Promise<string> {
  const code = fake.authorize({
    codeVerifier: VERIFIER,
    redirectUri: FAKE_GOOGLE_REDIRECT_URI,
  });
  const tokens = await exchangeCode({
    code,
    codeVerifier: VERIFIER,
    redirectUri: FAKE_GOOGLE_REDIRECT_URI,
    clientId: FAKE_GOOGLE_CLIENT_ID,
    clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (identificador, não é valor)
    endpoints: fake.endpoints,
    now: () => fake.now(),
  });
  return tokens.accessToken;
}

function client(
  deps: Parameters<typeof createGoogleCalendarClient>[0] = {},
): ReturnType<typeof createGoogleCalendarClient> {
  return createGoogleCalendarClient({ endpoints: fake.endpoints, ...deps });
}

function body(overrides: Partial<RemoteEventBody> = {}): RemoteEventBody {
  return {
    summary: 'Reunião',
    description: null,
    location: null,
    start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: ZONE },
    end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: ZONE },
    status: 'confirmed',
    ...overrides,
  };
}

async function captureError(promise: Promise<unknown>): Promise<GoogleApiError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof GoogleApiError) {
      return error;
    }
    throw error;
  }
  throw new Error('esperava um GoogleApiError');
}

describe('client: leitura (2.4 e 2.5)', () => {
  it('lista calendários com papel, cor e fuso', async () => {
    const token = await accessToken();
    const calendars = await client().listCalendars(token, new AbortController().signal);
    expect(calendars).toHaveLength(1);
    expect(calendars[0]).toMatchObject({
      id: CALENDAR,
      summary: 'Pessoal',
      accessRole: 'owner',
      primary: true,
      backgroundColor: '#039be5',
      timeZone: ZONE,
    });
  });

  it('pagina eventos e devolve nextSyncToken só na última página', async () => {
    const token = await accessToken();
    for (const title of ['um', 'dois', 'três']) {
      fake.addEvent(CALENDAR, {
        summary: title,
        start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: ZONE },
        end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: ZONE },
      });
    }
    const google = client();
    const first = await google.listEvents({
      calendarId: CALENDAR,
      accessToken: token,
      maxResults: 2,
    });
    expect(first.items).toHaveLength(2);
    expect(first.nextPageToken).toBe('page.2');
    expect(first.nextSyncToken).toBeNull();
    if (first.nextPageToken === null) {
      throw new Error('esperava próxima página');
    }
    const second = await google.listEvents({
      calendarId: CALENDAR,
      accessToken: token,
      maxResults: 2,
      pageToken: first.nextPageToken,
    });
    expect(second.items).toHaveLength(1);
    expect(second.nextPageToken).toBeNull();
    expect(second.nextSyncToken).not.toBeNull();
  });

  it('manda o conjunto congelado de parâmetros (2.5)', async () => {
    const token = await accessToken();
    fake.clearRequests();
    await client().listEvents({ calendarId: CALENDAR, accessToken: token });
    const request = fake.requests.find((entry) => entry.path.endsWith('/events'));
    expect(request?.query['showDeleted']).toBe('true');
    expect(request?.query['singleEvents']).toBe('false');
    expect(request?.query['eventTypes']).toBe('default');
    expect(request?.query['maxResults']).toBe('2500');
    expect(request?.query['syncToken']).toBeUndefined();
  });

  it('SEG-3-02: projeta só os campos modelados e não estoura o teto de corpo', async () => {
    const token = await accessToken();
    fake.clearRequests();
    await client().listEvents({ calendarId: CALENDAR, accessToken: token });
    const request = fake.requests.find((entry) => entry.path.endsWith('/events'));
    const fields = request?.query['fields'] ?? '';
    expect(fields).toContain('summary');
    expect(fields).toContain('recurrence');
    expect(fields).toContain('extendedProperties');
    expect(fields).not.toContain('attendees');
    expect(fields).not.toContain('conferenceData');

    // Um corpo "rico" sem projeção passa do teto de 1 MiB e vira `network`; com `fields` a
    // resposta é a projetada. O teste prova que o pedido é projetado (antes não era).
    let projected = false;
    const richFetch: typeof fetch = (input) => {
      const url = input instanceof Request ? input.url : input.toString();
      projected = new URL(url).searchParams.has('fields');
      const payload = projected
        ? { items: [], nextSyncToken: 'token.1' }
        : { items: [{ description: 'x'.repeat(1_200_000) }], nextSyncToken: 'token.1' };
      return Promise.resolve(
        new Response(JSON.stringify(payload), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    };
    const google = createGoogleCalendarClient({ endpoints: fake.endpoints, fetch: richFetch });
    const page = await google.listEvents({ calendarId: CALENDAR, accessToken: token });
    expect(projected).toBe(true);
    expect(page.items).toHaveLength(0);
  });

  it('incremental devolve só o que mudou; 410 vira sync_token_expired', async () => {
    const token = await accessToken();
    const google = client();
    const initial = await google.listEvents({ calendarId: CALENDAR, accessToken: token });
    if (initial.nextSyncToken === null) {
      throw new Error('esperava nextSyncToken');
    }
    fake.addEvent(CALENDAR, {
      summary: 'novo',
      start: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: ZONE },
      end: { dateTime: '2026-11-17T10:00:00-03:00', timeZone: ZONE },
    });
    const incremental = await google.listEvents({
      calendarId: CALENDAR,
      accessToken: token,
      syncToken: initial.nextSyncToken,
    });
    expect(incremental.items.map((item) => item.summary)).toEqual(['novo']);

    fake.expireSyncToken(CALENDAR);
    const error = await captureError(
      google.listEvents({
        calendarId: CALENDAR,
        accessToken: token,
        syncToken: initial.nextSyncToken,
      }),
    );
    expect(error.code).toBe('sync_token_expired');
    expect(error.status).toBe(410);
  });

  it('não mistura syncToken com iCalUID', async () => {
    const token = await accessToken();
    fake.clearRequests();
    await expect(
      client().listEvents({
        calendarId: CALENDAR,
        accessToken: token,
        syncToken: 'x',
        iCalUid: 'y',
      }),
    ).rejects.toBeInstanceOf(ValidationError);
    expect(fake.countRequests()).toBe(0);
  });

  it('getEvent devolve nulo para evento que não existe', async () => {
    const token = await accessToken();
    await expect(client().getEvent(CALENDAR, 'nao_existe', token)).resolves.toBeNull();
    const created = fake.addEvent(CALENDAR, {
      summary: 'existe',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: ZONE },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: ZONE },
    });
    const found = await client().getEvent(CALENDAR, created.id, token);
    expect(found?.id).toBe(created.id);
  });
});

describe('client: escrita (2.5 e S31)', () => {
  it('insere e devolve id/etag/updated', async () => {
    const token = await accessToken();
    const created = await client().insertEvent(CALENDAR, body({ summary: 'novo' }), token);
    expect(created.id).not.toBe('');
    expect(created.etag).toBe('"r1"');
    expect(created.summary).toBe('novo');
    expect(created.updated).not.toBeNull();
  });

  it('S31 — iCalUID repetido devolve 409 duplicate', async () => {
    const token = await accessToken();
    const google = client();
    await google.insertEvent(CALENDAR, body({ iCalUID: 'abc@cupula.local' }), token);
    const error = await captureError(
      google.insertEvent(CALENDAR, body({ iCalUID: 'abc@cupula.local' }), token),
    );
    expect(error.status).toBe(409);
    expect(error.reason).toBe('duplicate');
  });

  it('PATCH usa If-Match e 412 quando o etag diverge', async () => {
    const token = await accessToken();
    const google = client();
    const created = await google.insertEvent(CALENDAR, body(), token);
    const patched = await google.patchEvent({
      calendarId: CALENDAR,
      eventId: created.id,
      accessToken: token,
      etag: created.etag,
      body: body({ summary: 'mudou' }),
    });
    expect(patched.summary).toBe('mudou');
    expect(patched.etag).not.toBe(created.etag);
    const error = await captureError(
      google.patchEvent({
        calendarId: CALENDAR,
        eventId: created.id,
        accessToken: token,
        etag: '"r0"',
        body: body({ summary: 'outro' }),
      }),
    );
    expect(error.status).toBe(412);
  });

  it('PATCH preserva attendees, conferenceData e attachments que não enviamos', async () => {
    const token = await accessToken();
    const created = fake.addEvent(CALENDAR, {
      summary: 'com convidados',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: ZONE },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: ZONE },
      attendees: [{ email: 'a@example.com' }],
      attachments: [{ fileUrl: 'https://example.com/a' }],
    });
    await client().patchEvent({
      calendarId: CALENDAR,
      eventId: created.id,
      accessToken: token,
      etag: created.etag,
      body: body({ summary: 'só o título' }),
    });
    const after = fake.getEvent(CALENDAR, created.id);
    expect(after?.attendees).toEqual([{ email: 'a@example.com' }]);
    expect(after?.attachments).toEqual([{ fileUrl: 'https://example.com/a' }]);
  });

  it('envia recurrence e substitui o array inteiro', async () => {
    const token = await accessToken();
    const created = await client().insertEvent(
      CALENDAR,
      body({ recurrence: ['RRULE:FREQ=DAILY'] }),
      token,
    );
    expect(created.recurrence).toEqual(['RRULE:FREQ=DAILY']);
    const patched = await client().patchEvent({
      calendarId: CALENDAR,
      eventId: created.id,
      accessToken: token,
      etag: created.etag,
      body: body({ recurrence: ['RRULE:FREQ=WEEKLY;BYDAY=MO'] }),
    });
    expect(patched.recurrence).toEqual(['RRULE:FREQ=WEEKLY;BYDAY=MO']);
  });

  it('apaga uma vez e o segundo DELETE recebe 410', async () => {
    const token = await accessToken();
    const google = client();
    const created = await google.insertEvent(CALENDAR, body(), token);
    await google.deleteEvent({ calendarId: CALENDAR, eventId: created.id, accessToken: token });
    expect(fake.getEvent(CALENDAR, created.id)).toBeNull();
    const error = await captureError(
      google.deleteEvent({ calendarId: CALENDAR, eventId: created.id, accessToken: token }),
    );
    expect(error.status).toBe(410);
  });

  it('lista instâncias de uma série', async () => {
    const token = await accessToken();
    const series = fake.addSeries(CALENDAR, {
      summary: 'diária',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: ZONE },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: ZONE },
      recurrence: ['RRULE:FREQ=DAILY'],
    });
    const instance = fake.addException(CALENDAR, series.id, {
      originalStartTime: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: ZONE },
      status: 'confirmed',
      start: { dateTime: '2026-11-17T11:00:00-03:00', timeZone: ZONE },
      end: { dateTime: '2026-11-17T12:00:00-03:00', timeZone: ZONE },
      summary: 'remarcada',
    });
    const instances = await client().listInstances({
      calendarId: CALENDAR,
      eventId: series.id,
      accessToken: token,
      timeMin: Date.UTC(2026, 10, 1),
      timeMax: Date.UTC(2026, 11, 1),
    });
    expect(instances.map((item) => item.id)).toEqual([instance.id]);
  });
});

describe('S20 — SSRF e ids', () => {
  it('id com /, .. ou ? falha antes de qualquer requisição', async () => {
    const token = await accessToken();
    fake.clearRequests();
    const google = client();
    for (const id of ['../x', 'cal/1', 'cal?x=1', 'cal#x', 'cal 1']) {
      await expect(
        google.listEvents({ calendarId: id, accessToken: token }),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(google.getEvent('cal-1', '../x', token)).rejects.toBeInstanceOf(ValidationError);
    expect(fake.countRequests()).toBe(0);
  });

  it('302 do Google não é seguido', async () => {
    const token = await accessToken();
    fake.failNext({
      status: 302,
      body: '',
      headers: { location: 'https://example.com/roubo' },
    });
    const error = await captureError(client().listCalendars(token, new AbortController().signal));
    expect(error.code).toBe('network');
    expect(fake.countRequests({ method: 'GET' })).toBe(1);
  });

  it('não há token na URL: Authorization vai no cabeçalho', async () => {
    const token = await accessToken();
    fake.clearRequests();
    await client().listCalendars(token, new AbortController().signal);
    const request = fake.requests[0];
    expect(request?.headers['authorization']).toBe(`Bearer ${token}`);
    expect(request?.query['access_token']).toBeUndefined();
  });
});

describe('S21 — carga hostil', () => {
  it('corpo de 2 MiB vira erro network', async () => {
    const token = await accessToken();
    fake.failNext({ status: 200, body: 'x'.repeat(2 * 1024 * 1024) });
    const error = await captureError(client().listCalendars(token, new AbortController().signal));
    expect(error.code).toBe('network');
  });

  it('timeout de 8 s é configurável e vira erro timeout', async () => {
    const token = await accessToken();
    fake.delay(150);
    const error = await captureError(
      client({ timeoutMs: 10 }).listEvents({ calendarId: CALENDAR, accessToken: token }),
    );
    expect(error.code).toBe('timeout');
  });
});

describe('cliente: log e segredo (6.4)', () => {
  it('logger recebe só { status, code, attempt }', async () => {
    const token = await accessToken();
    const entries: GoogleClientLog[] = [];
    const error = await captureError(
      client({
        logger: {
          warn: (entry) => {
            entries.push(entry);
          },
        },
      }).listEvents({ calendarId: 'nao-existe', accessToken: token }),
    );
    expect(error.status).toBe(404);
    expect(entries).toHaveLength(1);
    expect(Object.keys(entries[0] ?? {}).sort()).toEqual(['attempt', 'code', 'status']);
    expect(entries[0]).toEqual({ status: 404, code: 'not_found', attempt: 1 });
  });

  it('mensagem de erro não contém o token', async () => {
    const secret = 'segredo-super-secreto-123456'; // scan-secrets: allow (valor fictício do teste de redação)
    const error = await captureError(
      client().listEvents({ calendarId: CALENDAR, accessToken: secret }),
    );
    expect(error.code).toBe('unauthorized');
    expect(error.message).not.toContain(secret);
    expect(error.message).not.toContain('authError');
  });

  it('requestGoogleJson classifica JSON inválido como server_error', async () => {
    fake.failNext({ status: 200, body: 'isto não é json' });
    const error = await captureError(
      requestGoogleJson(
        {},
        { url: `${fake.url}/calendar/v3/users/me/calendarList`, method: 'GET' },
      ),
    );
    expect(error.code).toBe('server_error');
  });
});
