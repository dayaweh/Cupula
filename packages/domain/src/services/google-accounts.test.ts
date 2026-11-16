import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GOOGLE_LIMITS, googleCalendarListSchema, googleStatusSchema } from '@cupula/contracts';
import type { CalendarPalette, GoogleCalendarsInput } from '@cupula/contracts';
import { openSecret } from '@cupula/crypto';
import {
  activityLog,
  calendarAccountCalendars,
  calendarAccounts,
  calendarOauthStates,
  calendarOutbox,
  calendars,
  events,
  newId,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  FAKE_GOOGLE_REDIRECT_URI,
  FAKE_GOOGLE_REFRESH_TOKEN,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, InvalidStateError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createExporterService, EXPORT_DATA_FILE } from './exporter.ts';
import { createGoogleAccountsService } from './google-accounts.ts';
import type { GoogleAccountsService } from './google-accounts.ts';
import { GOOGLE_SCOPES } from '../google/scopes.ts';

/**
 * `GoogleAccountsService` (contrato da fase 3, tarefa B2 e seções 2.1–2.4, 2.9, 2.11, 4.2,
 * 6.1–6.4). Os testes usam o servidor falso do Google (B0): nenhum socket sai para a
 * internet, e o `code_verifier` é conferido de verdade pelo falso.
 *
 * Cobertura de aceite: S16 (`state`), S17 (parte de domínio), S19 (token fora do claro) e
 * S27 (desconectar), além da escolha de calendários e da religação do espelho local.
 */

const TOKENS_KEY = Buffer.alloc(32, 7);
const PRIMARY = 'ana@example.com';
const WORK = 'trabalho';
const SHARED = 'equipe';
const HOLIDAYS = 'feriados';
const CALENDAR_IDS = [PRIMARY, WORK, SHARED, HOLIDAYS] as const;
const STATE = 's'.repeat(43);

let fake: GoogleFakeServer;
let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let service: GoogleAccountsService;
let logs: string[];

beforeEach(async () => {
  fake = await startGoogleFakeServer();
  fake.addCalendar({
    id: PRIMARY,
    summary: 'Ana',
    primary: true,
    backgroundColor: '#1e88e5',
  });
  fake.addCalendar({ id: WORK, summary: 'Trabalho', backgroundColor: '#2e7d32' });
  fake.addCalendar({
    id: SHARED,
    summary: 'Equipe',
    accessRole: 'writer',
    backgroundColor: '#d50000',
  });
  fake.addCalendar({
    id: HOLIDAYS,
    summary: 'Feriados',
    accessRole: 'reader',
    backgroundColor: '#fbe983',
  });

  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-google-contas')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  logs = [];
  service = createGoogleAccountsService(core, {
    tokensKey: TOKENS_KEY,
    redirectUri: FAKE_GOOGLE_REDIRECT_URI,
    clientId: FAKE_GOOGLE_CLIENT_ID,
    clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (valor fictício do servidor falso)
    endpoints: fake.endpoints,
    now: env.clock.now,
    logger: {
      info: () => undefined,
      warn: (message, fields) => {
        logs.push(`${message} ${JSON.stringify(fields ?? {})}`);
      },
      error: (message, fields) => {
        logs.push(`${message} ${JSON.stringify(fields ?? {})}`);
      },
    },
  });
});

afterEach(async () => {
  handle.close();
  cleanup();
  await fake.close();
});

// ---------------------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------------------

function hashState(state: string): string {
  return createHash('sha256').update(state, 'utf8').digest('hex');
}

interface PendingState {
  readonly state: string;
  readonly verifier: string;
}

function beginConnect(asCtx: Ctx = ctx): PendingState {
  const start = service.beginConnect(asCtx);
  const state = new URL(start.authorizationUrl).searchParams.get('state');
  if (state === null) {
    throw new Error('a URL de autorização saiu sem state');
  }
  const row = handle.db
    .select()
    .from(calendarOauthStates)
    .where(
      and(
        eq(calendarOauthStates.userId, asCtx.userId),
        eq(calendarOauthStates.stateHash, hashState(state)),
      ),
    )
    .get();
  if (row === undefined) {
    throw new Error('o state não foi gravado');
  }
  return {
    state,
    verifier: openSecret(
      TOKENS_KEY,
      { rowId: row.id, field: 'code_verifier' },
      row.codeVerifierCipher,
    ),
  };
}

async function connect(asCtx: Ctx = ctx): Promise<void> {
  const pending = beginConnect(asCtx);
  const code = fake.authorize({
    codeVerifier: pending.verifier,
    redirectUri: FAKE_GOOGLE_REDIRECT_URI,
  });
  await expect(service.completeConnect({ code, state: pending.state })).resolves.toBe('conectado');
}

function choices(
  selected: readonly string[],
  palettes: Partial<Record<string, CalendarPalette>> = {},
): GoogleCalendarsInput {
  return {
    items: CALENDAR_IDS.map((googleCalendarId) => {
      const palette = palettes[googleCalendarId];
      return {
        googleCalendarId,
        isSelected: selected.includes(googleCalendarId),
        ...(palette === undefined ? {} : { palette }),
      };
    }),
  };
}

function accountRow(userId: string = ctx.userId) {
  return handle.db.select().from(calendarAccounts).where(eq(calendarAccounts.userId, userId)).get();
}

function accountCalendarRow(googleCalendarId: string) {
  return handle.db
    .select()
    .from(calendarAccountCalendars)
    .where(eq(calendarAccountCalendars.googleCalendarId, googleCalendarId))
    .get();
}

function mirror(googleCalendarId: string) {
  return handle.db
    .select()
    .from(calendars)
    .where(eq(calendars.googleCalendarId, googleCalendarId))
    .get();
}

function otherUser(): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(users)
    .values({ id, createdAt: now, updatedAt: now, displayName: 'Outra' })
    .run();
  return id;
}

function addEvent(calendarId: string, origin: 'google' | 'local'): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(events)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      calendarId,
      title: 'Reunião',
      startAt: now,
      endAt: now + 3_600_000,
      timeZone: 'America/Sao_Paulo',
      origin,
    })
    .run();
  return id;
}

function addOutboxRow(accountId: string, calendarId: string, eventId: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(calendarOutbox)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      accountId,
      calendarId,
      eventId,
      operation: 'upsert',
      attempts: 0,
      nextAttemptAt: now,
    })
    .run();
  return id;
}

// ---------------------------------------------------------------------------------------
// Conexão
// ---------------------------------------------------------------------------------------

describe('conectar o Google (2.2, 2.3 e 6.2)', () => {
  it('beginConnect grava state com hash, verifier cifrado e URL com os dois escopos', () => {
    const now = env.clock.now();
    const start = service.beginConnect(ctx);
    const url = new URL(start.authorizationUrl);

    expect(start.expiresAt).toBe(now + GOOGLE_LIMITS.oauthStateTtlMs);
    expect(url.origin).toBe(fake.url);
    expect(url.pathname).toBe('/o/oauth2/v2/auth');
    expect(url.searchParams.get('client_id')).toBe(FAKE_GOOGLE_CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(FAKE_GOOGLE_REDIRECT_URI);
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe(GOOGLE_SCOPES.join(' '));
    expect(url.searchParams.get('scope')?.split(' ')).toHaveLength(2);
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    const state = url.searchParams.get('state');
    expect(state).toMatch(/^[A-Za-z0-9._~-]{43}$/u);
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43}$/u);

    const row = handle.db
      .select()
      .from(calendarOauthStates)
      .where(eq(calendarOauthStates.userId, ctx.userId))
      .get();
    if (row === undefined || state === null) {
      throw new Error('esperava a linha de state');
    }
    expect(row.stateHash).toBe(hashState(state));
    expect(row.stateHash).not.toBe(state);
    // O verifier cru não está no banco; o cipher abre só com a subchave e o AAD da linha.
    expect(row.codeVerifierCipher).not.toContain(state);
    const verifier = openSecret(
      TOKENS_KEY,
      { rowId: row.id, field: 'code_verifier' },
      row.codeVerifierCipher,
    );
    expect(verifier).toMatch(/^[A-Za-z0-9._~-]{43}$/u);
    expect(url.searchParams.get('code_challenge')).toBe(
      createHash('sha256').update(verifier).digest('base64url'),
    );
    expect(row.redirectUri).toBe(FAKE_GOOGLE_REDIRECT_URI);
    expect(row.expiresAt).toBe(start.expiresAt);
  });

  it('sem credencial no .env: status configured=false e beginConnect recusa com 409', () => {
    const withoutCredentials = createGoogleAccountsService(core, {
      tokensKey: TOKENS_KEY,
      redirectUri: FAKE_GOOGLE_REDIRECT_URI,
      clientId: null,
      clientSecret: null,
      endpoints: fake.endpoints,
      now: env.clock.now,
    });
    expect(withoutCredentials.status(ctx)).toMatchObject({
      configured: false,
      connected: false,
      status: 'disconnected',
    });
    expect(() => withoutCredentials.beginConnect(ctx)).toThrow(InvalidStateError);
    expect(() => withoutCredentials.beginConnect(ctx)).toThrow(/README/u);
    expect(handle.db.select().from(calendarOauthStates).all()).toEqual([]);
  });

  it('reconectar já conectado gera outro state, sem derrubar a conta', async () => {
    await connect();
    const first = accountRow();
    const second = beginConnect();
    const states = handle.db.select().from(calendarOauthStates).all();
    expect(states.filter((row) => row.deletedAt === null && row.consumedAt === null)).toHaveLength(
      1,
    );
    expect(states.some((row) => row.stateHash === hashState(second.state))).toBe(true);
    expect(accountRow()?.id).toBe(first?.id);
    expect(accountRow()?.status).toBe('connected');
  });

  it('completeConnect conclui sem sessão, guarda só o refresh cifrado e lê a lista', async () => {
    const pending = beginConnect();
    const code = fake.authorize({
      codeVerifier: pending.verifier,
      redirectUri: FAKE_GOOGLE_REDIRECT_URI,
    });
    await expect(service.completeConnect({ code, state: pending.state })).resolves.toBe(
      'conectado',
    );

    const account = accountRow();
    if (account === undefined) {
      throw new Error('esperava a conta conectada');
    }
    expect(account).toMatchObject({
      userId: ctx.userId,
      provider: 'google',
      status: 'connected',
      accountEmail: PRIMARY,
      tokenScopes: GOOGLE_SCOPES.join(' '),
      connectedAt: env.clock.now(),
      revocationPending: false,
    });
    expect(account.refreshTokenCipher).not.toBeNull();
    expect(account.refreshTokenCipher).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
    // Só o refresh: o access token não vai para o disco (2.3).
    expect(JSON.stringify(account)).not.toContain('test-access');

    // O state foi consumido e os demais pendentes saíram.
    const states = handle.db.select().from(calendarOauthStates).all();
    expect(states.every((row) => row.consumedAt !== null)).toBe(true);
    expect(states.every((row) => row.deletedAt !== null)).toBe(true);

    // O `calendarList` foi lido e persistido, sem selecionar nada.
    const rows = handle.db.select().from(calendarAccountCalendars).all();
    expect(rows).toHaveLength(4);
    expect(rows.every((row) => !row.isSelected)).toBe(true);
    expect(rows.find((row) => row.googleCalendarId === PRIMARY)?.isPrimary).toBe(true);
    expect(rows.find((row) => row.googleCalendarId === SHARED)?.accessRole).toBe('writer');
  });

  it('S16: state desconhecido, vazio, expirado ou consumido não troca código nem grava token', async () => {
    fake.clearRequests();
    await expect(service.completeConnect({ code: 'codigo', state: STATE })).resolves.toBe(
      'expirado',
    );
    await expect(service.completeConnect({ code: 'codigo' })).resolves.toBe('expirado');
    expect(fake.countRequests()).toBe(0);
    expect(accountRow()).toBeUndefined();

    const expired = beginConnect();
    env.clock.advance(GOOGLE_LIMITS.oauthStateTtlMs + 1);
    fake.clearRequests();
    await expect(service.completeConnect({ code: 'codigo', state: expired.state })).resolves.toBe(
      'expirado',
    );
    expect(fake.countRequests()).toBe(0);
    expect(accountRow()).toBeUndefined();

    env.clock.advance(-(GOOGLE_LIMITS.oauthStateTtlMs + 1));
    const consumed = beginConnect();
    const code = fake.authorize({
      codeVerifier: consumed.verifier,
      redirectUri: FAKE_GOOGLE_REDIRECT_URI,
    });
    await expect(service.completeConnect({ code, state: consumed.state })).resolves.toBe(
      'conectado',
    );
    fake.clearRequests();
    await expect(service.completeConnect({ code, state: consumed.state })).resolves.toBe(
      'expirado',
    );
    expect(fake.countRequests()).toBe(0);
    expect(accountRow()?.refreshTokenCipher).not.toBeNull();

    // Consumido sem ter sido apagado (a outra chamada chegou primeiro): também expira.
    const raced = beginConnect();
    handle.db
      .update(calendarOauthStates)
      .set({ consumedAt: env.clock.now() })
      .where(eq(calendarOauthStates.stateHash, hashState(raced.state)))
      .run();
    fake.clearRequests();
    await expect(service.completeConnect({ code: 'codigo', state: raced.state })).resolves.toBe(
      'expirado',
    );
    expect(fake.countRequests()).toBe(0);
  });

  it('S17 (domínio): error=access_denied consome o state e não muda a conta', async () => {
    const pending = beginConnect();
    fake.clearRequests();
    await expect(
      service.completeConnect({ state: pending.state, error: 'access_denied' }),
    ).resolves.toBe('recusado');
    expect(fake.countRequests()).toBe(0);
    expect(accountRow()).toBeUndefined();

    const row = handle.db
      .select()
      .from(calendarOauthStates)
      .where(eq(calendarOauthStates.stateHash, hashState(pending.state)))
      .get();
    expect(row?.consumedAt).not.toBeNull();
    expect(service.status(ctx)).toMatchObject({ connected: false, status: 'disconnected' });
  });

  it('escopo que o dono desmarcou no Google deixa a conta em reconnect_required (6.1)', async () => {
    const pending = beginConnect();
    const code = fake.authorize({
      codeVerifier: pending.verifier,
      redirectUri: FAKE_GOOGLE_REDIRECT_URI,
      scopes: GOOGLE_SCOPES[0],
    });
    await expect(service.completeConnect({ code, state: pending.state })).resolves.toBe('erro');

    const account = accountRow();
    expect(account).toMatchObject({
      status: 'reconnect_required',
      lastErrorCode: 'insufficient_permissions',
      tokenScopes: GOOGLE_SCOPES[0],
    });
    const status = googleStatusSchema.parse(service.status(ctx));
    expect(status).toMatchObject({
      connected: false,
      status: 'reconnect_required',
      scopes: [GOOGLE_SCOPES[0]],
      error: { code: 'insufficient_permissions', at: env.clock.now() },
    });
    await expect(service.listCalendars(ctx)).rejects.toBeInstanceOf(ConflictError);
  });

  it('resolve o dono pelo state: a conta nasce para o usuário que começou o fluxo', async () => {
    const otherId = otherUser();
    const otherCtx: Ctx = {
      userId: otherId,
      actor: { type: 'user', id: otherId },
      requestId: 'req-outra',
      now: env.clock.now,
    };
    await connect(otherCtx);
    expect(accountRow(otherId)).toMatchObject({ userId: otherId, status: 'connected' });
    expect(accountRow()).toBeUndefined();
  });

  it('status nunca devolve token e reflete a conexão', async () => {
    const before = googleStatusSchema.parse(service.status(ctx));
    expect(before).toEqual({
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

    await connect();
    const after = googleStatusSchema.parse(service.status(ctx));
    expect(after).toMatchObject({
      configured: true,
      connected: true,
      status: 'connected',
      accountEmail: PRIMARY,
      scopes: [...GOOGLE_SCOPES],
      calendars: { total: 4, selected: 0, readOnly: 2 },
      pendingPushes: 0,
      unsupportedSeries: 0,
      error: null,
    });
    const exposed = JSON.stringify(after);
    expect(exposed).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
    expect(exposed).not.toContain('refreshToken');
    expect(exposed).not.toContain('accessToken');
  });
});

// ---------------------------------------------------------------------------------------
// Lista de calendários
// ---------------------------------------------------------------------------------------

describe('listar calendários (2.9 e 4.2)', () => {
  it('chama o Google, persiste texto puro, papel de acesso e paleta derivada', async () => {
    fake.addCalendar({
      id: 'bidi',
      summary: 'Plano\u202e anual\u0007',
      backgroundColor: '#00897b',
    });
    await connect();
    fake.clearRequests();
    const list = googleCalendarListSchema.parse(await service.listCalendars(ctx));
    expect(fake.countRequests({ method: 'GET', pathIncludes: '/calendarList' })).toBe(1);
    expect(list.items).toHaveLength(5);

    const primary = list.items.find((item) => item.googleCalendarId === PRIMARY);
    expect(primary).toMatchObject({
      summary: 'Ana',
      accessRole: 'owner',
      isPrimary: true,
      selectable: true,
      isSelected: false,
      palette: 'blue',
      localCalendarId: null,
    });
    expect(list.items.find((item) => item.googleCalendarId === WORK)?.palette).toBe('green');
    expect(list.items.find((item) => item.googleCalendarId === SHARED)).toMatchObject({
      accessRole: 'writer',
      selectable: false,
    });
    expect(list.items.find((item) => item.googleCalendarId === HOLIDAYS)).toMatchObject({
      accessRole: 'reader',
      selectable: false,
      palette: 'amber',
    });
    // Texto de fora em texto puro, sem marcas de direção nem controle (SEG-2-04).
    expect(list.items.find((item) => item.googleCalendarId === 'bidi')?.summary).toBe(
      'Plano anual',
    );
    expect(list.items.find((item) => item.googleCalendarId === 'bidi')?.palette).toBe('teal');
  });

  it('renova o access token que o Google não aceita mais e repete a chamada (4.3 e 6.7)', async () => {
    await connect();
    fake.expireAccessToken();
    fake.clearRequests();
    const list = await service.listCalendars(ctx);
    expect(list.items).toHaveLength(4);
    expect(fake.countRequests({ method: 'POST', pathIncludes: '/token' })).toBe(1);
    expect(accountRow()?.status).toBe('connected');
  });

  it('sem conta conectada recusa com 409', async () => {
    await expect(service.listCalendars(ctx)).rejects.toBeInstanceOf(ConflictError);
    await expect(service.listCalendars(ctx)).rejects.toThrow(/Conecte o Google/u);
  });
});

// ---------------------------------------------------------------------------------------
// Escolha e espelho local
// ---------------------------------------------------------------------------------------

describe('escolher calendários e o espelho local (2.9, 2.11 e 2.10)', () => {
  it('cria o calendário-espelho, usa a paleta recebida e devolve a lista completa', async () => {
    await connect();
    await service.listCalendars(ctx);
    const result = googleCalendarListSchema.parse(
      service.setSelection(ctx, choices([PRIMARY, WORK], { [PRIMARY]: 'teal' })),
    );

    const primary = result.items.find((item) => item.googleCalendarId === PRIMARY);
    const work = result.items.find((item) => item.googleCalendarId === WORK);
    if (
      primary?.localCalendarId === null ||
      primary?.localCalendarId === undefined ||
      work?.localCalendarId === null ||
      work?.localCalendarId === undefined
    ) {
      throw new Error('esperava os dois espelhos ligados');
    }
    expect(primary).toMatchObject({ isSelected: true, palette: 'teal' });
    // Sem paleta explícita, a derivada do último `calendarList` manda (verde).
    expect(work).toMatchObject({ isSelected: true, palette: 'green' });

    const ana = mirror(PRIMARY);
    expect(ana).toMatchObject({
      id: primary.localCalendarId,
      name: 'Ana',
      palette: 'teal',
      origin: 'google',
      googleCalendarId: PRIMARY,
      isVisible: true,
      isDefault: false,
      position: 1,
    });
    expect(mirror(WORK)).toMatchObject({ name: 'Trabalho', palette: 'green', isVisible: true });
    expect(accountCalendarRow(PRIMARY)).toMatchObject({
      isSelected: true,
      localCalendarId: primary.localCalendarId,
    });
    expect(service.status(ctx).calendars).toEqual({ total: 4, selected: 2, readOnly: 2 });
  });

  it('desmarcar esconde o espelho, limpa o syncToken e não apaga evento', async () => {
    await connect();
    await service.listCalendars(ctx);
    service.setSelection(ctx, choices([PRIMARY, WORK], { [PRIMARY]: 'teal' }));
    const workMirror = mirror(WORK);
    if (workMirror === undefined) {
      throw new Error('esperava o espelho de Trabalho');
    }
    handle.db
      .update(calendarAccountCalendars)
      .set({ syncToken: 'token-1', syncTokenAt: env.clock.now() })
      .where(eq(calendarAccountCalendars.googleCalendarId, WORK))
      .run();
    const eventId = addEvent(workMirror.id, 'google');

    service.setSelection(ctx, choices([PRIMARY], { [PRIMARY]: 'teal' }));
    expect(accountCalendarRow(WORK)).toMatchObject({
      isSelected: false,
      syncToken: null,
      syncTokenAt: null,
    });
    expect(mirror(WORK)).toMatchObject({ isVisible: false, deletedAt: null });
    const event = handle.db.select().from(events).where(eq(events.id, eventId)).get();
    expect(event?.deletedAt).toBeNull();
  });

  it('remarcar religa o mesmo espelho, limpa o token e força a completa', async () => {
    await connect();
    await service.listCalendars(ctx);
    service.setSelection(ctx, choices([WORK]));
    const first = mirror(WORK)?.id;
    handle.db
      .update(calendars)
      .set({ isVisible: false })
      .where(eq(calendars.googleCalendarId, WORK))
      .run();
    handle.db
      .update(calendarAccountCalendars)
      .set({ isSelected: false, syncToken: 'velho', fullSyncPageToken: 'pagina' })
      .where(eq(calendarAccountCalendars.googleCalendarId, WORK))
      .run();

    const result = service.setSelection(ctx, choices([WORK]));
    const work = result.items.find((item) => item.googleCalendarId === WORK);
    expect(work?.isSelected).toBe(true);
    expect(work?.localCalendarId).toBe(first);
    expect(mirror(WORK)?.isVisible).toBe(true);
    expect(accountCalendarRow(WORK)).toMatchObject({
      isSelected: true,
      syncToken: null,
      fullSyncPageToken: null,
      localCalendarId: first,
    });
    expect(
      handle.db
        .select()
        .from(calendars)
        .all()
        .filter((row) => row.googleCalendarId === WORK),
    ).toHaveLength(1);
  });

  it('calendário compartilhado não pode ser selecionado (escopo mínimo, 2.1)', async () => {
    await connect();
    await service.listCalendars(ctx);
    expect(() => service.setSelection(ctx, choices([SHARED]))).toThrow(ValidationError);
    expect(() => service.setSelection(ctx, choices([SHARED]))).toThrow(/compartilhado/u);
    expect(mirror(SHARED)).toBeUndefined();
    expect(accountCalendarRow(SHARED)?.isSelected).toBe(false);
  });

  it('lista diferente da viva é recusada sem aplicar nada', async () => {
    await connect();
    await service.listCalendars(ctx);
    expect(() =>
      service.setSelection(ctx, {
        items: [{ googleCalendarId: PRIMARY, isSelected: true }],
      }),
    ).toThrow(ValidationError);
    expect(mirror(PRIMARY)).toBeUndefined();
    expect(accountRow()?.status).toBe('connected');
  });

  it('trocar só a cor do espelho atualiza a paleta e deixa registro de calendário', async () => {
    await connect();
    await service.listCalendars(ctx);
    service.setSelection(ctx, choices([PRIMARY], { [PRIMARY]: 'teal' }));
    const result = service.setSelection(ctx, choices([PRIMARY], { [PRIMARY]: 'magenta' }));
    expect(result.items.find((item) => item.googleCalendarId === PRIMARY)?.palette).toBe('magenta');
    expect(mirror(PRIMARY)?.palette).toBe('magenta');
    const entries = handle.db
      .select()
      .from(activityLog)
      .all()
      .filter(
        (row) => row.entityType === 'calendar' && row.summary === 'Cor do calendário alterada',
      );
    expect(entries).toHaveLength(1);
  });

  it('reconectar religa o espelho existente pelo google_calendar_id, sem duplicar', async () => {
    await connect();
    await service.listCalendars(ctx);
    service.setSelection(ctx, choices([PRIMARY], { [PRIMARY]: 'violet' }));
    const localId = mirror(PRIMARY)?.id;
    if (localId === undefined) {
      throw new Error('esperava o espelho');
    }
    // Simula backup importado noutra máquina: o vínculo some, o calendário local fica (2.11).
    handle.db
      .update(calendarAccountCalendars)
      .set({ localCalendarId: null, isSelected: false })
      .where(eq(calendarAccountCalendars.googleCalendarId, PRIMARY))
      .run();
    await service.listCalendars(ctx);
    expect(accountCalendarRow(PRIMARY)).toMatchObject({
      localCalendarId: localId,
      isSelected: true,
    });
    expect(
      handle.db
        .select()
        .from(calendars)
        .all()
        .filter((row) => row.googleCalendarId === PRIMARY),
    ).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------
// Desconectar
// ---------------------------------------------------------------------------------------

describe('desconectar (2.11 e S27)', () => {
  async function connectedWithMirrors(): Promise<{
    accountId: string;
    imported: string[];
    local: string;
  }> {
    await connect();
    await service.listCalendars(ctx);
    service.setSelection(ctx, choices([PRIMARY, WORK]));
    const account = accountRow();
    const ana = mirror(PRIMARY);
    const work = mirror(WORK);
    const personal = handle.db.select().from(calendars).where(eq(calendars.origin, 'local')).get();
    if (
      account === undefined ||
      ana === undefined ||
      work === undefined ||
      personal === undefined
    ) {
      throw new Error('cenário incompleto');
    }
    const imported = [addEvent(ana.id, 'google'), addEvent(work.id, 'google')];
    const local = addEvent(personal.id, 'local');
    addOutboxRow(account.id, ana.id, imported[0] ?? '');
    handle.db
      .update(calendarAccountCalendars)
      .set({ syncToken: 'token-1', syncTokenAt: env.clock.now() })
      .where(eq(calendarAccountCalendars.googleCalendarId, PRIMARY))
      .run();
    return { accountId: account.id, imported, local };
  }

  it('keepEvents padrão: revoga, zera o cipher e mantém os eventos como cópia local', async () => {
    const { accountId, imported, local } = await connectedWithMirrors();
    const result = await service.disconnect(ctx, { keepEvents: true });
    expect(result).toEqual({ revoked: true, events: 2, kept: true });
    expect(fake.revokedTokens).toContain(FAKE_GOOGLE_REFRESH_TOKEN);

    const account = accountRow();
    expect(account).toMatchObject({
      status: 'disconnected',
      refreshTokenCipher: null,
      tokenScopes: null,
      accountEmail: null,
      revocationPending: false,
      nextAttemptAt: null,
    });
    expect(accountCalendarRow(PRIMARY)).toMatchObject({ syncToken: null, syncTokenAt: null });
    const outbox = handle.db.select().from(calendarOutbox).all();
    expect(outbox.every((row) => row.doneAt !== null && row.deletedAt !== null)).toBe(true);
    const states = handle.db.select().from(calendarOauthStates).all();
    expect(states.every((row) => row.deletedAt !== null)).toBe(true);

    for (const id of [...imported, local]) {
      expect(handle.db.select().from(events).where(eq(events.id, id)).get()?.deletedAt).toBeNull();
    }
    expect(mirror(PRIMARY)).toMatchObject({ origin: 'google', isVisible: true });
    const status = googleStatusSchema.parse(service.status(ctx));
    expect(status).toMatchObject({
      connected: false,
      status: 'disconnected',
      accountEmail: null,
      scopes: [],
      pendingPushes: 0,
      calendars: { total: 4, selected: 2, readOnly: 2 },
    });
    expect(JSON.stringify(status)).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
    expect(accountId).toMatch(/^[0-9a-f-]{36}$/u);
  });

  it('keepEvents=false apaga só os importados, com registro não desfazível', async () => {
    const { imported, local } = await connectedWithMirrors();
    const result = await service.disconnect(ctx, { keepEvents: false });
    expect(result).toEqual({ revoked: true, events: 2, kept: false });
    for (const id of imported) {
      expect(
        handle.db.select().from(events).where(eq(events.id, id)).get()?.deletedAt,
      ).not.toBeNull();
    }
    expect(handle.db.select().from(events).where(eq(events.id, local)).get()?.deletedAt).toBeNull();
    const deletions = handle.db
      .select()
      .from(activityLog)
      .all()
      .filter(
        (row) =>
          row.action === 'delete' &&
          row.entityType === 'event' &&
          row.summary === 'Evento importado apagado ao desconectar o Google',
      );
    expect(deletions).toHaveLength(2);
    expect(deletions.every((row) => !row.undoable && row.actorType === 'user')).toBe(true);
  });

  it('falha de revogação é informada e o token local é apagado assim mesmo', async () => {
    await connectedWithMirrors();
    fake.failNext({ status: 500 });
    const result = await service.disconnect(ctx, { keepEvents: true });
    expect(result.revoked).toBe(false);
    expect(accountRow()).toMatchObject({
      status: 'disconnected',
      refreshTokenCipher: null,
      revocationPending: true,
    });
    expect(logs.some((line) => line.includes('Revogação do Google não confirmada'))).toBe(true);
  });

  it('desconectar duas vezes é 409', async () => {
    await connectedWithMirrors();
    await service.disconnect(ctx, { keepEvents: true });
    await expect(service.disconnect(ctx, { keepEvents: true })).rejects.toBeInstanceOf(
      ConflictError,
    );
  });

  it('REV-3-19: a contagem da desconexão só inclui eventos vivos', async () => {
    const { imported } = await connectedWithMirrors();
    const tombstone = imported[0] ?? '';
    const alive = imported[1] ?? '';
    handle.db
      .update(events)
      .set({ deletedAt: env.clock.now() })
      .where(eq(events.id, tombstone))
      .run();

    const result = await service.disconnect(ctx, { keepEvents: false });

    // O importado já excluído não entra em "apagar N eventos importados".
    expect(result.events).toBe(1);
    expect(
      handle.db.select().from(events).where(eq(events.id, alive)).get()?.deletedAt,
    ).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// Token fora do claro (S19)
// ---------------------------------------------------------------------------------------

describe('S19: o token não aparece em claro', () => {
  it('banco, exportação, activity_log, log e status só têm ciphertext', async () => {
    await connect();
    await service.listCalendars(ctx);
    service.setSelection(ctx, choices([PRIMARY]));

    const account = accountRow();
    expect(account?.refreshTokenCipher).toBeDefined();
    expect(account?.refreshTokenCipher).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
    expect(JSON.stringify(account)).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
    expect(JSON.stringify(account)).not.toContain('test-access');

    const exported = await createExporterService(core).exportAll(ctx);
    const data = readFileSync(path.join(exported.path, EXPORT_DATA_FILE), 'utf8');
    expect(data).toContain('refresh_token_cipher');
    expect(data).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
    expect(data).not.toContain('test-access');

    const activities = JSON.stringify(handle.db.select().from(activityLog).all());
    expect(activities).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
    const states = JSON.stringify(handle.db.select().from(calendarOauthStates).all());
    expect(states).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);

    // Uma falha real passa pelo log: só código e status, nunca token.
    fake.failNext({ status: 500, pathIncludes: '/calendarList' });
    await expect(service.listCalendars(ctx)).rejects.toMatchObject({ code: 'server_error' });
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
    expect(logs.join('\n')).not.toContain('test-access');

    expect(JSON.stringify(service.status(ctx))).not.toContain(FAKE_GOOGLE_REFRESH_TOKEN);
  });
});
