import { describe, expect, it } from 'vitest';
import type { GoogleCalendar, GoogleConflict, GoogleStatus } from './index.ts';
import {
  agendaOccurrenceMetaSchema,
  agendaOccurrenceSchema,
  GOOGLE_ACCESS_ROLES,
  GOOGLE_ACCOUNT_STATUSES,
  GOOGLE_CONFLICT_REASONS,
  GOOGLE_CONFLICT_WINNERS,
  GOOGLE_ERROR_CODES,
  GOOGLE_LIMITS,
  GOOGLE_SCOPES,
  GOOGLE_SYNC_OUTCOMES,
  googleAccountStatusSchema,
  googleAccessRoleSchema,
  googleCallbackQuerySchema,
  googleCalendarChoiceSchema,
  googleCalendarIdSchema,
  googleCalendarListSchema,
  googleCalendarSchema,
  googleCalendarsInputSchema,
  googleConflictListSchema,
  googleConflictReasonSchema,
  googleConflictSchema,
  googleConflictWinnerSchema,
  googleConnectResultSchema,
  googleDisconnectInputSchema,
  googleDisconnectResultSchema,
  googleErrorCodeSchema,
  googleEventIdSchema,
  googleScopeSchema,
  googleStatusSchema,
  googleSyncOutcomeSchema,
  googleSyncResultSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';
const FROM = Date.UTC(2026, 10, 1);

function calendarItem(index: number): GoogleCalendar {
  return {
    googleCalendarId: `cal-${String(index)}@group.calendar.google.com`,
    summary: `Calendário ${String(index)}`,
    accessRole: 'owner',
    isPrimary: index === 0,
    selectable: true,
    isSelected: index < 2,
    palette: 'blue',
    localCalendarId: index === 0 ? ID : null,
  };
}

function conflict(index: number): GoogleConflict {
  return {
    id: ID,
    calendarId: OTHER_ID,
    eventId: ID,
    googleEventId: `evt-${String(index)}@google.com`,
    localUpdatedAt: FROM,
    remoteUpdatedAt: FROM + 1_000,
    winner: 'remote',
    reason: 'both_changed',
    fields: ['title', 'start'],
    resolvedAt: FROM + 2_000,
  };
}

const status: GoogleStatus = {
  configured: true,
  connected: true,
  status: 'connected',
  accountEmail: 'dono@example.com',
  connectedAt: FROM,
  scopes: [...GOOGLE_SCOPES],
  lastSyncAt: FROM + 60_000,
  lastSyncResult: 'ok',
  error: null,
  calendars: { total: 3, selected: 2, readOnly: 1 },
  pendingPushes: 0,
  unsupportedSeries: 0,
  nextPollAt: FROM + GOOGLE_LIMITS.pollIntervalMs,
};

describe('google — escopos (2.1)', () => {
  it('pede exatamente dois escopos, nesta ordem', () => {
    expect(GOOGLE_SCOPES).toEqual([
      'https://www.googleapis.com/auth/calendar.events.owned',
      'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
    ]);
    expect(GOOGLE_SCOPES).toHaveLength(2);
    for (const scope of GOOGLE_SCOPES) {
      expect(googleScopeSchema.safeParse(scope).success).toBe(true);
    }
  });

  it('um terceiro escopo falha', () => {
    expect(googleScopeSchema.safeParse('https://www.googleapis.com/auth/calendar').success).toBe(
      false,
    );
    expect(
      googleScopeSchema.safeParse('https://www.googleapis.com/auth/calendar.events').success,
    ).toBe(false);
    expect(googleScopeSchema.safeParse('openid').success).toBe(false);
    expect(googleScopeSchema.safeParse('email').success).toBe(false);
    expect(googleScopeSchema.safeParse('profile').success).toBe(false);
    expect(googleScopeSchema.safeParse('').success).toBe(false);
  });
});

describe('google — tetos (5.2)', () => {
  it('os números são os do contrato, congelados', () => {
    expect(GOOGLE_LIMITS).toEqual({
      accounts: 1,
      calendarsPerAccount: 250,
      calendarsSelected: 20,
      remotePageSize: 2_500,
      fullSyncPages: 40,
      fullSyncItems: 100_000,
      requestTimeoutMs: 8_000,
      runBudgetMs: 90_000,
      calendarBudgetMs: 20_000,
      outboxBatch: 25,
      pollIntervalMs: 300_000,
      manualSyncGapMs: 10_000,
      oauthStateTtlMs: 600_000,
      conflictsKept: 500,
      unsupportedSeries: 20,
      mirrorOccurrences: 50,
      mirrorDaysBack: 7,
      mirrorDaysAhead: 120,
      scanBatch: 300,
    });
    expect(Object.isFrozen(GOOGLE_LIMITS)).toBe(true);
  });
});

describe('google — listas fechadas', () => {
  it('erros, estados, resultados e papéis são as listas do contrato', () => {
    expect(GOOGLE_ERROR_CODES).toEqual([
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
    ]);
    expect(GOOGLE_ACCOUNT_STATUSES).toEqual(['disconnected', 'connected', 'reconnect_required']);
    expect(GOOGLE_SYNC_OUTCOMES).toEqual(['ok', 'partial', 'error']);
    expect(GOOGLE_ACCESS_ROLES).toEqual([
      'owner',
      'writer',
      'reader',
      'freeBusyReader',
      'writerWithoutPrivateAccess',
    ]);
    expect(GOOGLE_CONFLICT_WINNERS).toEqual(['local', 'remote']);
    expect(GOOGLE_CONFLICT_REASONS).toEqual([
      'both_changed',
      'precondition_failed',
      'remote_deleted',
      'tie',
    ]);
  });

  it('cada schema de lista recusa valor fora dela', () => {
    expect(googleErrorCodeSchema.safeParse('rate_limit').success).toBe(false);
    expect(googleErrorCodeSchema.safeParse('').success).toBe(false);
    expect(googleAccountStatusSchema.safeParse('expired').success).toBe(false);
    expect(googleSyncOutcomeSchema.safeParse('failed').success).toBe(false);
    expect(googleAccessRoleSchema.safeParse('admin').success).toBe(false);
    expect(googleConflictWinnerSchema.safeParse('tie').success).toBe(false);
    expect(googleConflictReasonSchema.safeParse('expired').success).toBe(false);
  });
});

describe('google — ids e URL da autorização (6.3)', () => {
  it('aceita id de calendário e de instância do Google e recusa o resto', () => {
    expect(googleCalendarIdSchema.safeParse('dono@example.com').success).toBe(true);
    expect(googleCalendarIdSchema.safeParse('abc-123_@group.calendar.google.com').success).toBe(
      true,
    );
    expect(googleEventIdSchema.safeParse('série_20261116T120000Z').success).toBe(false);
    expect(googleEventIdSchema.safeParse('abc_20261116T120000Z').success).toBe(true);
    for (const value of ['', 'a/b', '../x', 'a?b', 'a#b', 'a b', 'a\nb', 'ação', 'a'.repeat(321)]) {
      expect(googleCalendarIdSchema.safeParse(value).success).toBe(false);
    }
  });

  it('a URL de autorização é https, absoluta e curta', () => {
    const valid = {
      authorizationUrl:
        'https://accounts.google.com/o/oauth2/v2/auth?client_id=x&state=y&code_challenge=z',
      expiresAt: FROM,
    };
    expect(googleConnectResultSchema.safeParse(valid).success).toBe(true);
    expect(
      googleConnectResultSchema.safeParse({ ...valid, authorizationUrl: 'http://google.com' })
        .success,
    ).toBe(false);
    expect(
      googleConnectResultSchema.safeParse({ ...valid, authorizationUrl: 'javascript:alert(1)' })
        .success,
    ).toBe(false);
    expect(
      googleConnectResultSchema.safeParse({
        ...valid,
        authorizationUrl: 'https://user:senha@accounts.google.com/x',
      }).success,
    ).toBe(false);
    expect(
      googleConnectResultSchema.safeParse({
        ...valid,
        authorizationUrl: `https://accounts.google.com/${'a'.repeat(2_048)}`,
      }).success,
    ).toBe(false);
  });
});

describe('google — status (5.2)', () => {
  it('valida a forma completa do status', () => {
    expect(googleStatusSchema.safeParse(status).success).toBe(true);
    expect(
      googleStatusSchema.safeParse({ ...status, error: { code: 'network', at: FROM } }).success,
    ).toBe(true);
    expect(
      googleStatusSchema.safeParse({ ...status, nextPollAt: null, lastSyncResult: null }).success,
    ).toBe(true);
  });

  it('não tem nenhum campo de token (S19)', () => {
    expect(Object.keys(googleStatusSchema.shape).filter((key) => /token/i.test(key))).toEqual([]);
    const parsed = googleStatusSchema.parse({
      ...status,
      refreshToken: 'segredo-refresh',
      accessToken: 'segredo-access',
      tokenScopes: ['segredo-escopo'],
    });
    expect('refreshToken' in parsed).toBe(false);
    expect('accessToken' in parsed).toBe(false);
    expect('tokenScopes' in parsed).toBe(false);
    expect(JSON.stringify(parsed)).not.toContain('segredo');
  });

  it('recusa estado e resultado fora da lista e e-mail acima do teto', () => {
    expect(googleStatusSchema.safeParse({ ...status, status: 'expired' }).success).toBe(false);
    expect(googleStatusSchema.safeParse({ ...status, lastSyncResult: 'failed' }).success).toBe(
      false,
    );
    expect(
      googleStatusSchema.safeParse({ ...status, accountEmail: `${'a'.repeat(320)}@x.com` }).success,
    ).toBe(false);
    expect(googleStatusSchema.safeParse({ ...status, accountEmail: 'a'.repeat(320) }).success).toBe(
      true,
    );
  });

  it('recusa escopo acima de 200 e mais de cinco escopos concedidos', () => {
    expect(googleStatusSchema.safeParse({ ...status, scopes: ['a'.repeat(201)] }).success).toBe(
      false,
    );
    expect(
      googleStatusSchema.safeParse({ ...status, scopes: Array.from({ length: 6 }, () => 's') })
        .success,
    ).toBe(false);
  });

  it('os contadores de calendário, fila e espelho respeitam os tetos', () => {
    expect(
      googleStatusSchema.safeParse({
        ...status,
        calendars: { total: 251, selected: 0, readOnly: 0 },
      }).success,
    ).toBe(false);
    expect(
      googleStatusSchema.safeParse({
        ...status,
        calendars: { total: 25, selected: 21, readOnly: 0 },
      }).success,
    ).toBe(false);
    expect(
      googleStatusSchema.safeParse({
        ...status,
        calendars: { total: 0, selected: 0, readOnly: 251 },
      }).success,
    ).toBe(false);
    expect(googleStatusSchema.safeParse({ ...status, pendingPushes: -1 }).success).toBe(false);
    expect(
      googleStatusSchema.safeParse({
        ...status,
        unsupportedSeries: GOOGLE_LIMITS.unsupportedSeries + 1,
      }).success,
    ).toBe(false);
    expect(googleStatusSchema.safeParse({ ...status, connectedAt: -1 }).success).toBe(false);
  });
});

describe('google — calendários (2.9 e 5.1)', () => {
  it('o calendário remoto tem forma fechada e nome até 200', () => {
    const item = calendarItem(0);
    expect(googleCalendarSchema.safeParse(item).success).toBe(true);
    expect(googleCalendarSchema.safeParse({ ...item, accessRole: 'admin' }).success).toBe(false);
    expect(googleCalendarSchema.safeParse({ ...item, palette: '#1f6feb' }).success).toBe(false);
    expect(googleCalendarSchema.safeParse({ ...item, summary: 'a'.repeat(200) }).success).toBe(
      true,
    );
    expect(googleCalendarSchema.safeParse({ ...item, summary: 'a'.repeat(201) }).success).toBe(
      false,
    );
    expect(googleCalendarSchema.safeParse({ ...item, localCalendarId: 'x' }).success).toBe(false);
  });

  it('a lista de calendários cabe 250 itens e recusa o 251º', () => {
    const fill = (count: number) =>
      Array.from({ length: count }, (_, index) => calendarItem(index));
    expect(googleCalendarListSchema.safeParse({ items: fill(250) }).success).toBe(true);
    expect(googleCalendarListSchema.safeParse({ items: fill(251) }).success).toBe(false);
  });

  it('a escolha é estrita e recusa campo extra, paleta e id inválidos', () => {
    expect(
      googleCalendarChoiceSchema.safeParse({
        googleCalendarId: 'dono@example.com',
        isSelected: true,
      }).success,
    ).toBe(true);
    expect(
      googleCalendarChoiceSchema.safeParse({
        googleCalendarId: 'dono@example.com',
        isSelected: false,
        palette: 'amber',
      }).success,
    ).toBe(true);
    expect(
      googleCalendarChoiceSchema.safeParse({
        googleCalendarId: 'dono@example.com',
        isSelected: true,
        summary: 'extra',
      }).success,
    ).toBe(false);
    expect(
      googleCalendarChoiceSchema.safeParse({ googleCalendarId: 'a/b', isSelected: true }).success,
    ).toBe(false);
    expect(
      googleCalendarChoiceSchema.safeParse({
        googleCalendarId: 'dono@example.com',
        isSelected: true,
        palette: 'black',
      }).success,
    ).toBe(false);
    expect(
      googleCalendarChoiceSchema.safeParse({ googleCalendarId: 'dono@example.com' }).success,
    ).toBe(false);
  });

  it('a entrada do PUT é a lista inteira, estrita e sem repetição', () => {
    const items = [
      { googleCalendarId: 'dono@example.com', isSelected: true },
      { googleCalendarId: 'feriados@example.com', isSelected: false, palette: 'teal' },
    ];
    expect(googleCalendarsInputSchema.safeParse({ items }).success).toBe(true);
    expect(googleCalendarsInputSchema.safeParse({ items: [] }).success).toBe(false);
    expect(
      googleCalendarsInputSchema.safeParse({
        items: [items[0], items[0]],
      }).success,
    ).toBe(false);
    expect(googleCalendarsInputSchema.safeParse({ items, accountId: ID }).success).toBe(false);
    const tooMany = Array.from({ length: 251 }, (_, index) => ({
      googleCalendarId: calendarItem(index).googleCalendarId,
      isSelected: false,
    }));
    expect(googleCalendarsInputSchema.safeParse({ items: tooMany }).success).toBe(false);
  });
});

describe('google — sincronização (4.2 e 5.1)', () => {
  it('os contadores são inteiros não negativos', () => {
    const result = { pulled: 12, pushed: 3, conflicts: 1, skipped: 0, errors: 0 };
    expect(googleSyncResultSchema.safeParse(result).success).toBe(true);
    expect(googleSyncResultSchema.safeParse({ ...result, pulled: -1 }).success).toBe(false);
    expect(googleSyncResultSchema.safeParse({ ...result, pushed: 1.5 }).success).toBe(false);
    expect(googleSyncResultSchema.safeParse({ pulled: 1 }).success).toBe(false);
  });

  it('desconectar exige keepEvents explícito e recusa campo extra', () => {
    expect(googleDisconnectInputSchema.safeParse({ keepEvents: true }).success).toBe(true);
    expect(googleDisconnectInputSchema.safeParse({ keepEvents: false }).success).toBe(true);
    expect(googleDisconnectInputSchema.safeParse({}).success).toBe(false);
    expect(googleDisconnectInputSchema.safeParse({ keepEvents: 'sim' }).success).toBe(false);
    expect(googleDisconnectInputSchema.safeParse({ keepEvents: true, revoke: true }).success).toBe(
      false,
    );
  });

  it('o resultado da desconexão informa revogação, contagem e o que ficou', () => {
    expect(
      googleDisconnectResultSchema.safeParse({ revoked: true, events: 0, kept: true }).success,
    ).toBe(true);
    expect(
      googleDisconnectResultSchema.safeParse({ revoked: false, events: 412, kept: false }).success,
    ).toBe(true);
    expect(
      googleDisconnectResultSchema.safeParse({ revoked: true, events: -1, kept: true }).success,
    ).toBe(false);
    expect(googleDisconnectResultSchema.safeParse({ revoked: true, events: 0 }).success).toBe(
      false,
    );
  });
});

describe('google — conflitos (2.6)', () => {
  it('valida a forma e recusa vencedor ou motivo fora da lista', () => {
    expect(googleConflictSchema.safeParse(conflict(0)).success).toBe(true);
    expect(googleConflictSchema.safeParse({ ...conflict(0), winner: 'google' }).success).toBe(
      false,
    );
    expect(googleConflictSchema.safeParse({ ...conflict(0), reason: 'tiebreaker' }).success).toBe(
      false,
    );
    expect(googleConflictSchema.safeParse({ ...conflict(0), googleEventId: null }).success).toBe(
      true,
    );
  });

  it('guarda só nomes de campo: no máximo 24, cada um até 40', () => {
    const fields = Array.from({ length: 24 }, () => 'a'.repeat(40));
    expect(googleConflictSchema.safeParse({ ...conflict(0), fields }).success).toBe(true);
    expect(
      googleConflictSchema.safeParse({ ...conflict(0), fields: [...fields, 'x'] }).success,
    ).toBe(false);
    expect(
      googleConflictSchema.safeParse({ ...conflict(0), fields: ['a'.repeat(41)] }).success,
    ).toBe(false);
    expect(googleConflictSchema.safeParse({ ...conflict(0), fields: [''] }).success).toBe(false);
  });

  it('a lista de conflitos cabe 50 itens e recusa o 51º', () => {
    const fill = (count: number) => Array.from({ length: count }, (_, index) => conflict(index));
    expect(googleConflictListSchema.safeParse({ items: fill(50) }).success).toBe(true);
    expect(googleConflictListSchema.safeParse({ items: fill(51) }).success).toBe(false);
  });
});

describe('google — callback (5.1)', () => {
  it('aceita as formas do Google e descarta os parâmetros extras', () => {
    expect(googleCallbackQuerySchema.safeParse({}).success).toBe(true);
    expect(googleCallbackQuerySchema.safeParse({ code: 'código', state: 'estado' }).success).toBe(
      true,
    );
    expect(googleCallbackQuerySchema.safeParse({ error: 'access_denied' }).success).toBe(true);
    const parsed = googleCallbackQuerySchema.parse({
      code: 'abc',
      state: 'xyz',
      scope: 'https://www.googleapis.com/auth/calendar.events.owned',
      authuser: '0',
      iss: 'https://accounts.google.com',
    });
    expect(parsed).toEqual({ code: 'abc', state: 'xyz' });
  });

  it('respeita os tetos de cada parâmetro', () => {
    expect(googleCallbackQuerySchema.safeParse({ code: 'a'.repeat(512) }).success).toBe(true);
    expect(googleCallbackQuerySchema.safeParse({ code: 'a'.repeat(513) }).success).toBe(false);
    expect(googleCallbackQuerySchema.safeParse({ state: 'a'.repeat(200) }).success).toBe(true);
    expect(googleCallbackQuerySchema.safeParse({ state: 'a'.repeat(201) }).success).toBe(false);
    expect(googleCallbackQuerySchema.safeParse({ error: 'a'.repeat(100) }).success).toBe(true);
    expect(googleCallbackQuerySchema.safeParse({ error: 'a'.repeat(101) }).success).toBe(false);
    expect(
      googleCallbackQuerySchema.safeParse({ error_description: 'a'.repeat(2_000) }).success,
    ).toBe(true);
    expect(
      googleCallbackQuerySchema.safeParse({ error_description: 'a'.repeat(2_001) }).success,
    ).toBe(false);
  });
});

describe('meta.origin no feed da agenda (5.2)', () => {
  const occurrence = {
    kind: 'event',
    id: ID,
    occurrenceAt: FROM,
    title: 'Reunião',
    start: FROM,
    end: FROM + 3_600_000,
    allDay: false,
    timeZone: 'America/Sao_Paulo',
    palette: 'blue',
    icon: 'calendar-days',
    sourceId: ID,
    navigable: true,
    meta: {
      eventId: ID,
      calendarId: ID,
      origin: 'google',
    },
  };

  it('aceita origin google e local, e recusa valor desconhecido', () => {
    expect(agendaOccurrenceSchema.safeParse(occurrence).success).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        meta: { ...occurrence.meta, origin: 'local' },
      }).success,
    ).toBe(true);
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        meta: { ...occurrence.meta, origin: 'outro' },
      }).success,
    ).toBe(false);
  });

  it('continua opcional: o feed da fase 2 sem origin segue válido', () => {
    expect(agendaOccurrenceMetaSchema.safeParse({ eventId: ID, calendarId: ID }).success).toBe(
      true,
    );
    expect(
      agendaOccurrenceSchema.safeParse({
        ...occurrence,
        meta: { eventId: ID, calendarId: ID },
      }).success,
    ).toBe(true);
    expect(agendaOccurrenceMetaSchema.safeParse({ taskId: ID, status: 'open' }).success).toBe(true);
  });
});
