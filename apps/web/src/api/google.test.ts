import { GOOGLE_LIMITS } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { FAKE_GRANTED_SCOPES, FakeApi } from '../test/fake-api.ts';
import { isApiError } from './client.ts';
import {
  disconnectGoogle,
  getGoogleCalendars,
  getGoogleConflicts,
  getGoogleStatus,
  putGoogleCalendars,
  startGoogleConnect,
  syncGoogleNow,
} from './google.ts';

/** Erro de uma chamada que deveria falhar, sem `as` para calar o tipo. */
async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente do Google: status e conexão', () => {
  it('lê o status desconectado com todos os campos fechados do contrato', async () => {
    const api = new FakeApi().install();

    const status = await getGoogleStatus();
    expect(status).toEqual({
      configured: true,
      connected: false,
      status: 'disconnected',
      accountEmail: null,
      connectedAt: null,
      scopes: [],
      lastSyncAt: null,
      lastSyncResult: null,
      error: null,
      calendars: { total: 0, selected: 0, readOnly: 0 },
      pendingPushes: 0,
      unsupportedSeries: 0,
      nextPollAt: null,
    });
    expect(api.callsTo('GET', '/integrations/google/status')).toHaveLength(1);
  });

  it('devolve a URL do Google e a validade do state, sem tocar no servidor do Google', async () => {
    const api = new FakeApi().install();

    const result = await startGoogleConnect();
    expect(result.authorizationUrl).toMatch(/^https:\/\/accounts\.google\.com\//);
    expect(result.expiresAt).toBe(api.now + GOOGLE_LIMITS.oauthStateTtlMs);

    const call = api.callsTo('POST', '/integrations/google/connect')[0];
    // Nenhum token na URL de autorização (2.2 e 2.3).
    expect(call?.rawBody).toBe('{}');
  });

  it('recusa conectar sem credencial no .env com 409 invalid_state', async () => {
    const api = new FakeApi().install();
    api.google.configured = false;

    const error = await failureOf(startGoogleConnect());
    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) throw new Error('Era para faltar credencial.');
    expect(error.status).toBe(409);
    expect(error.code).toBe('invalid_state');
  });

  it('conecta com os dois escopos e o poll agendado', async () => {
    const api = new FakeApi().install();
    api.connectGoogle('dono@exemplo.com');
    api.addGoogleCalendar('Pessoal', { isPrimary: true });

    const status = await getGoogleStatus();
    expect(status.connected).toBe(true);
    expect(status.status).toBe('connected');
    expect(status.accountEmail).toBe('dono@exemplo.com');
    expect(status.scopes).toEqual([...FAKE_GRANTED_SCOPES]);
    expect(status.nextPollAt).toBe(api.now + GOOGLE_LIMITS.pollIntervalMs);
    expect(status.calendars.total).toBe(1);
  });

  it('aceita http só em loopback na URL de autorização e exige https no resto (QA-3-01)', async () => {
    const api = new FakeApi().install();
    const expiresAt = api.now + GOOGLE_LIMITS.oauthStateTtlMs;
    const approved = (authorizationUrl: string) => {
      api.forced.set('POST /integrations/google/connect', {
        status: 200,
        body: { authorizationUrl, expiresAt },
      });
    };

    // O servidor falso do contrato (6.9) é loopback e serve http; o botão precisa navegar.
    approved('http://127.0.0.1:4599/o/oauth2/v2/auth?client_id=fake&state=s');
    await expect(startGoogleConnect()).resolves.toMatchObject({ expiresAt });
    approved('http://localhost:4599/o/oauth2/v2/auth?client_id=fake&state=s');
    await expect(startGoogleConnect()).resolves.toMatchObject({ expiresAt });
    approved('https://accounts.google.com/o/oauth2/v2/auth?client_id=fake&state=s');
    await expect(startGoogleConnect()).resolves.toMatchObject({ expiresAt });

    // `http` fora do loopback (ou host que só parece loopback) continua recusado no schema.
    for (const authorizationUrl of [
      'http://accounts.google.com/o/oauth2/v2/auth?client_id=fake',
      'http://127.0.0.1.evil.com/o/oauth2/v2/auth?client_id=fake',
      'http://127.0.0.1@evil.com/o/oauth2/v2/auth?client_id=fake',
    ]) {
      approved(authorizationUrl);
      const error = await failureOf(startGoogleConnect());
      expect(isApiError(error)).toBe(true);
      if (!isApiError(error)) throw new Error('Era para recusar a URL de autorização.');
      expect(error.code).toBe('invalid_response');
    }
  });

  it('distingue não configurado, erro de rodada e "precisa reconectar"', async () => {
    const api = new FakeApi().install();
    api.google.configured = false;
    const notConfigured = await getGoogleStatus();
    expect(notConfigured.configured).toBe(false);
    expect(notConfigured.status).toBe('disconnected');

    api.google.configured = true;
    api.connectGoogle();
    api.setGoogleError('network');
    const failed = await getGoogleStatus();
    expect(failed.connected).toBe(true);
    expect(failed.error?.code).toBe('network');
    expect(failed.lastSyncResult).toBe('error');

    api.requireGoogleReconnect();
    const reconnect = await getGoogleStatus();
    expect(reconnect.connected).toBe(false);
    expect(reconnect.status).toBe('reconnect_required');
    expect(reconnect.error?.code).toBe('unauthorized');

    // Precisa reconectar = rotas de conta recusam até o novo consentimento.
    const calendarsError = await failureOf(getGoogleCalendars());
    expect(isApiError(calendarsError) && calendarsError.status === 409).toBe(true);
  });
});

describe('cliente do Google: calendários remotos', () => {
  it('recusa a lista e a escolha com a conta desconectada', async () => {
    new FakeApi().install();

    const listError = await failureOf(getGoogleCalendars());
    expect(isApiError(listError) && listError.status === 409).toBe(true);

    const putError = await failureOf(putGoogleCalendars({ items: [] }));
    expect(isApiError(putError) && putError.status === 409).toBe(true);
  });

  it('lista a paleta, o papel de acesso e o espelho local de cada calendário', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    api.addGoogleCalendar('Pessoal', { isPrimary: true, palette: 'green' });
    api.addGoogleCalendar('Trabalho');
    api.addGoogleCalendar('Aniversários', { accessRole: 'reader', palette: 'amber' });

    const list = await getGoogleCalendars();
    expect(list.items.map((item) => item.summary)).toEqual(['Pessoal', 'Trabalho', 'Aniversários']);
    expect(list.items[0]?.palette).toBe('green');
    expect(list.items.map((item) => item.selectable)).toEqual([true, true, false]);
    expect(list.items.every((item) => item.localCalendarId === null)).toBe(true);
    expect((await getGoogleStatus()).calendars.readOnly).toBe(1);
  });

  it('grava a escolha inteira e liga o calendário-espelho uma vez só', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    api.addGoogleCalendar('Pessoal');
    api.addGoogleCalendar('Trabalho');

    const first = await putGoogleCalendars({
      items: [
        { googleCalendarId: 'cal-1', isSelected: true, palette: 'violet' },
        { googleCalendarId: 'cal-2', isSelected: false },
      ],
    });
    expect(first.items[0]?.isSelected).toBe(true);
    expect(first.items[0]?.palette).toBe('violet');
    expect(first.items[0]?.localCalendarId).not.toBeNull();
    expect(first.items[1]?.isSelected).toBe(false);
    expect((await getGoogleStatus()).calendars.selected).toBe(1);

    // Reenviar a mesma escolha não troca o id do espelho (2.9).
    const mirrorId = first.items[0]?.localCalendarId;
    const again = await putGoogleCalendars({
      items: [
        { googleCalendarId: 'cal-1', isSelected: true },
        { googleCalendarId: 'cal-2', isSelected: true },
      ],
    });
    expect(again.items[0]?.localCalendarId).toBe(mirrorId);
    expect(again.items[1]?.localCalendarId).not.toBeNull();
  });

  it('recusa conjunto incompleto, calendário repetido e compartilhado marcado', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    api.addGoogleCalendar('Pessoal');
    api.addGoogleCalendar('Compartilhado', { accessRole: 'writer' });

    const partial = await failureOf(
      putGoogleCalendars({ items: [{ googleCalendarId: 'cal-1', isSelected: true }] }),
    );
    expect(isApiError(partial) && partial.status === 400).toBe(true);

    const repeated = await failureOf(
      putGoogleCalendars({
        items: [
          { googleCalendarId: 'cal-1', isSelected: true },
          { googleCalendarId: 'cal-1', isSelected: false },
        ],
      }),
    );
    expect(isApiError(repeated) && repeated.status === 400).toBe(true);

    const shared = await failureOf(
      putGoogleCalendars({
        items: [
          { googleCalendarId: 'cal-1', isSelected: false },
          { googleCalendarId: 'cal-2', isSelected: true },
        ],
      }),
    );
    expect(isApiError(shared) && shared.status === 400).toBe(true);
    // Nada foi gravado pela tentativa recusada.
    expect((await getGoogleStatus()).calendars.selected).toBe(0);
  });
});

describe('cliente do Google: sincronização', () => {
  it('recusa sincronizar desconectado', async () => {
    new FakeApi().install();
    const error = await failureOf(syncGoogleNow());
    expect(isApiError(error) && error.status === 409).toBe(true);
  });

  it('devolve os contadores e atualiza o status da mesma conta', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    api.google.pendingPushes = 3;
    api.google.nextSync = { pulled: 2, pushed: 3, conflicts: 1, skipped: 0, errors: 0 };

    const result = await syncGoogleNow();
    expect(result).toEqual({ pulled: 2, pushed: 3, conflicts: 1, skipped: 0, errors: 0 });

    const status = await getGoogleStatus();
    expect(status.pendingPushes).toBe(0);
    expect(status.lastSyncAt).toBe(api.now);
    expect(status.lastSyncResult).toBe('ok');
    expect(status.nextPollAt).toBe(api.now + GOOGLE_LIMITS.pollIntervalMs);
  });

  it('marca a rodada parcial quando sobra fila e a rodada com erro', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    api.google.pendingPushes = 30;
    api.google.nextSync = { pulled: 0, pushed: 25, conflicts: 0, skipped: 0, errors: 0 };

    await syncGoogleNow();
    expect((await getGoogleStatus()).lastSyncResult).toBe('partial');

    api.now += GOOGLE_LIMITS.manualSyncGapMs;
    api.google.nextSync = { pulled: 0, pushed: 0, conflicts: 0, skipped: 0, errors: 1 };
    await syncGoogleNow();
    const status = await getGoogleStatus();
    expect(status.lastSyncResult).toBe('error');
  });

  it('a rajada de "sincronizar agora" responde 429 com retryAfterMs', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    await syncGoogleNow();

    const error = await failureOf(syncGoogleNow());
    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) throw new Error('Era para respeitar a trava de 10 s.');
    expect(error.status).toBe(429);
    expect(error.retryAfterMs).toBe(GOOGLE_LIMITS.manualSyncGapMs);
    expect(error.details?.['retryAfterMs']).toBe(GOOGLE_LIMITS.manualSyncGapMs);

    // Passada a janela, a rodada roda de novo (2.5).
    api.now += GOOGLE_LIMITS.manualSyncGapMs;
    await expect(syncGoogleNow()).resolves.toMatchObject({ pulled: 0 });
  });

  it('fica pendente enquanto a rodada está em andamento (estado "sincronizando")', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    const release = api.holdGoogleSync();

    let settled = false;
    const running = syncGoogleNow().finally(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);

    release();
    await expect(running).resolves.toMatchObject({ pushed: 0 });
    expect(settled).toBe(true);
  });
});

describe('cliente do Google: desconexão', () => {
  it('mantém os eventos por padrão e zera o que é da conta', async () => {
    const api = new FakeApi().install();
    api.connectGoogle('dono@exemplo.com');

    const result = await disconnectGoogle({ keepEvents: true });
    expect(result).toEqual({ revoked: true, events: 0, kept: true });

    const status = await getGoogleStatus();
    expect(status.status).toBe('disconnected');
    expect(status.connected).toBe(false);
    expect(status.accountEmail).toBeNull();
    expect(status.scopes).toEqual([]);
    expect(status.nextPollAt).toBeNull();
  });

  it('avisa quando o revoke falhou e recusa desconectar de novo', async () => {
    const api = new FakeApi().install();
    api.connectGoogle();
    api.google.revokeAllowed = false;

    const result = await disconnectGoogle({ keepEvents: false });
    expect(result.revoked).toBe(false);
    expect(result.kept).toBe(false);

    const error = await failureOf(disconnectGoogle({ keepEvents: true }));
    expect(isApiError(error) && error.status === 409).toBe(true);
  });
});

describe('cliente do Google: conflitos', () => {
  it('lista os conflitos do mais recente e corta no limite', async () => {
    const api = new FakeApi().install();
    const calendar = api.addCalendar('Pessoal');
    const event = api.addEvent({ calendarId: calendar.id, title: 'Reunião' });
    api.addGoogleConflict({
      calendarId: calendar.id,
      eventId: event.id,
      winner: 'remote',
      reason: 'both_changed',
      fields: ['title', 'start'],
    });
    api.addGoogleConflict({ calendarId: calendar.id, eventId: event.id, winner: 'local' });

    const all = await getGoogleConflicts();
    expect(all.items).toHaveLength(2);
    expect(all.items[0]?.winner).toBe('local');
    expect(all.items[1]?.fields).toEqual(['title', 'start']);

    const limited = await getGoogleConflicts(1);
    expect(limited.items).toHaveLength(1);
    expect(api.callsTo('GET', '/integrations/google/conflicts')[1]?.query.get('limit')).toBe('1');
  });

  it('valida a resposta pelo schema e recusa envelope fora do contrato', async () => {
    const api = new FakeApi().install();
    api.forced.set('GET /integrations/google/status', {
      status: 200,
      body: { connected: 'sim', status: 'connected' },
    });

    const error = await failureOf(getGoogleStatus());
    expect(isApiError(error)).toBe(true);
    if (!isApiError(error)) throw new Error('Era para recusar a resposta inválida.');
    expect(error.code).toBe('invalid_response');
  });
});
