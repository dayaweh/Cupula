import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GOOGLE_LIMITS } from '@cupula/contracts';
import {
  activityLog,
  calendarAccountCalendars,
  calendarAccounts,
  calendarOutbox,
  calendars,
  eventExceptions,
  events,
  newId,
  users,
} from '@cupula/db';
import type {
  CalendarAccountCalendar,
  CalendarEvent as EventRow,
  DatabaseHandle,
} from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import {
  FAKE_GOOGLE_ACCESS_TOKEN,
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  FAKE_GOOGLE_REDIRECT_URI,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { Core } from '../core.ts';
import type { Ctx, Logger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { NotFoundError } from '../errors.ts';
import { createGoogleCalendarClient } from '../google/client.ts';
import type { GoogleCalendarClient, RemoteEvent, RemoteEventPage } from '../google/client.ts';
import { exchangeCode } from '../google/oauth.ts';
import { cleanup, openVault, rawHandle, START } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createGoogleSyncPullService } from './google-sync-pull.ts';
import type {
  CalendarSyncOutcome,
  GoogleSyncPullService,
  PullConflictInput,
  UnsupportedSeriesInput,
} from './google-sync-pull.ts';

/**
 * Puxada do Google (contrato da fase 3, tarefa B3 e seções 2.5–2.10, 4.3, 6.3 e 6.8).
 *
 * Os cenários usam o servidor falso do Google (B0) para o caminho real do cliente HTTP e um
 * cliente de mentira, local ao teste, só para paginação/retomada e para a instância que
 * chega antes do mestre (o falso não pagina abaixo de 2 500 itens). Nenhum socket sai do
 * loopback: a guarda global de rede cobre todos os testes.
 *
 * Cobertura de aceite da B3: completa retomável, incremental com parâmetros congelados,
 * `410` → completa na mesma rodada, reconciliação de ausentes só sem fila (S23), série
 * fora da gramática encaminhada ao espelho (sem implementá-lo), conflito pela interface do
 * contrato e escrita de eventos por `mutate` com ator `sync`.
 */

const PRIMARY = 'ana@example.com';
const GOOGLE_ID = /^[A-Za-z0-9_@.+-]{1,320}$/u;
const SHA256_HEX = /^[0-9a-f]{64}$/u;

let fake: GoogleFakeServer;
let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let accountId: string;
let calendarRowId: string;
let localCalendarId: string;
let service: GoogleSyncPullService;
let mirrors: UnsupportedSeriesInput[];
let supported: string[];
let conflictInputs: PullConflictInput[];
let conflictWinner: 'local' | 'remote';

beforeEach(async () => {
  fake = await startGoogleFakeServer();
  fake.addCalendar({ id: PRIMARY, summary: 'Ana', primary: true });
  env = await openVault();
  ctx = env.ctx;
  // Relógios alinhados: o "mais recente" do conflito é determinístico (2.6).
  fake.setNow(env.clock.now());
  await issueAccessToken();
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-google-pull')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: {
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    },
    now: env.clock.now,
  });

  accountId = newId();
  handle.db
    .insert(calendarAccounts)
    .values({
      id: accountId,
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      provider: 'google',
      status: 'connected',
      connectedAt: START,
      consecutiveFailures: 0,
    })
    .run();
  localCalendarId = newId();
  handle.db
    .insert(calendars)
    .values({
      id: localCalendarId,
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      name: 'Google',
      palette: 'blue',
      position: 1,
      origin: 'google',
      googleCalendarId: PRIMARY,
    })
    .run();
  calendarRowId = newId();
  handle.db
    .insert(calendarAccountCalendars)
    .values({
      id: calendarRowId,
      userId: ctx.userId,
      accountId,
      createdAt: START,
      updatedAt: START,
      googleCalendarId: PRIMARY,
      localCalendarId,
      summary: 'Ana',
      accessRole: 'owner',
      isPrimary: true,
      isSelected: true,
    })
    .run();

  mirrors = [];
  supported = [];
  conflictInputs = [];
  conflictWinner = 'remote';
  service = buildService();
});

afterEach(async () => {
  handle.close();
  cleanup();
  await fake.close();
});

// ---------------------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------------------

/**
 * Emite o access token de fixture pelo fluxo real do falso (`authorization_code` + PKCE):
 * o falso só aceita `Bearer` que ele mesmo emitiu (6.9).
 */
async function issueAccessToken(): Promise<void> {
  const codeVerifier = 'p'.repeat(43);
  const code = fake.authorize({ codeVerifier, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
  await exchangeCode({
    code,
    codeVerifier,
    redirectUri: FAKE_GOOGLE_REDIRECT_URI,
    clientId: FAKE_GOOGLE_CLIENT_ID,
    clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (fixture do servidor falso)
    endpoints: fake.endpoints,
  });
}

function buildService(
  input: {
    client?: GoogleCalendarClient;
    withoutConflicts?: boolean;
    logger?: Logger;
  } = {},
): GoogleSyncPullService {
  return createGoogleSyncPullService(core, {
    client: input.client ?? createGoogleCalendarClient({ endpoints: fake.endpoints }),
    tokens: { accessToken: () => Promise.resolve(FAKE_GOOGLE_ACCESS_TOKEN) },
    ...(input.logger === undefined ? {} : { logger: input.logger }),
    mirror: {
      onUnsupportedSeries: (_ctx, item) => {
        mirrors.push(item);
      },
      onSupportedSeries: (_ctx, item) => {
        supported.push(item.googleEventId);
      },
    },
    ...(input.withoutConflicts === true
      ? {}
      : {
          conflicts: {
            resolveConflict: (_ctx: Ctx, item: PullConflictInput) => {
              conflictInputs.push(item);
              return conflictWinner;
            },
          },
        }),
  });
}

function accountCalendarRow(): CalendarAccountCalendar {
  const row = handle.db
    .select()
    .from(calendarAccountCalendars)
    .where(eq(calendarAccountCalendars.id, calendarRowId))
    .get();
  if (row === undefined) {
    throw new Error('a linha do calendário remoto sumiu');
  }
  return row;
}

async function pullNow(deadline?: number): Promise<CalendarSyncOutcome> {
  return service.pullCalendar(
    ctx,
    accountId,
    accountCalendarRow(),
    deadline === undefined ? {} : { deadline },
  );
}

function eventRow(googleEventId: string): EventRow {
  const row = handle.db
    .select()
    .from(events)
    .where(
      and(
        eq(events.userId, ctx.userId),
        eq(events.calendarId, localCalendarId),
        eq(events.googleEventId, googleEventId),
      ),
    )
    .get();
  if (row === undefined) {
    throw new Error(`o evento ${googleEventId} não foi importado`);
  }
  return row;
}

function exceptionRows(eventId: string) {
  return handle.db
    .select()
    .from(eventExceptions)
    .where(and(eq(eventExceptions.userId, ctx.userId), eq(eventExceptions.eventId, eventId)))
    .all();
}

function liveEvents(): EventRow[] {
  return handle.db
    .select()
    .from(events)
    .where(and(eq(events.userId, ctx.userId), eq(events.calendarId, localCalendarId)))
    .all()
    .filter((row) => row.deletedAt === null);
}

function addPendingOutbox(eventId: string): string {
  const id = newId();
  handle.db
    .insert(calendarOutbox)
    .values({
      id,
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      accountId,
      calendarId: localCalendarId,
      eventId,
      operation: 'upsert',
      attempts: 0,
      nextAttemptAt: START,
    })
    .run();
  return id;
}

function outboxRow(id: string) {
  return handle.db.select().from(calendarOutbox).where(eq(calendarOutbox.id, id)).get();
}

function activityCount(): number {
  return handle.db.select().from(activityLog).where(eq(activityLog.userId, ctx.userId)).all()
    .length;
}

function forceFullSync(): void {
  handle.db
    .update(calendarAccountCalendars)
    .set({ syncToken: null, syncTokenAt: null, fullSyncPageToken: null })
    .where(eq(calendarAccountCalendars.id, calendarRowId))
    .run();
}

function insertGhostEvent(googleEventId: string): string {
  const id = newId();
  handle.db
    .insert(events)
    .values({
      id,
      userId: ctx.userId,
      createdAt: START - 86_400_000,
      updatedAt: START - 86_400_000,
      calendarId: localCalendarId,
      title: `Fantasma ${googleEventId}`,
      allDay: false,
      startAt: START,
      endAt: START + 3_600_000,
      timeZone: 'America/Sao_Paulo',
      revision: 1,
      origin: 'google',
      googleEventId,
    })
    .run();
  return id;
}

function remoteEvent(id: string, extra: Partial<RemoteEvent> = {}): RemoteEvent {
  return {
    id,
    etag: null,
    updated: null,
    status: null,
    eventType: null,
    summary: null,
    description: null,
    location: null,
    hangoutLink: null,
    start: null,
    end: null,
    recurrence: null,
    recurringEventId: null,
    originalStartTime: null,
    reminders: null,
    iCalUID: null,
    extendedProperties: null,
    ...extra,
  };
}

/** Cliente de mentira para paginação/retomada; nada aqui toca a rede. */
interface StubClient {
  readonly client: GoogleCalendarClient;
  readonly listCalls: { pageToken: string | null; syncToken: string | null }[];
  readonly masterCalls: () => number;
}

function stubClient(input: {
  pages: RemoteEventPage[];
  master?: RemoteEvent | null;
  onPage?: (page: number) => void;
}): StubClient {
  const listCalls: { pageToken: string | null; syncToken: string | null }[] = [];
  let index = 0;
  let masterCalls = 0;
  const client: GoogleCalendarClient = {
    listCalendars: () => Promise.reject(new Error('listCalendars não é usado na puxada')),
    listEvents: (request) => {
      listCalls.push({
        pageToken: request.pageToken ?? null,
        syncToken: request.syncToken ?? null,
      });
      const page = input.pages[index];
      index += 1;
      if (page === undefined) {
        return Promise.reject(new Error('página inesperada'));
      }
      input.onPage?.(index);
      return Promise.resolve(page);
    },
    getEvent: () => {
      masterCalls += 1;
      return Promise.resolve(input.master ?? null);
    },
    insertEvent: () => Promise.reject(new Error('insertEvent não é usado na puxada')),
    patchEvent: () => Promise.reject(new Error('patchEvent não é usado na puxada')),
    deleteEvent: () => Promise.reject(new Error('deleteEvent não é usado na puxada')),
    listInstances: () => Promise.resolve([]),
  };
  return {
    client,
    listCalls,
    masterCalls: () => masterCalls,
  };
}

function page(
  items: RemoteEvent[],
  nextPageToken: string | null,
  nextSyncToken: string | null,
): RemoteEventPage {
  return { items, nextPageToken, nextSyncToken };
}

// ---------------------------------------------------------------------------------------
// Completa
// ---------------------------------------------------------------------------------------

describe('puxada completa (2.5 e 2.7)', () => {
  it('importa eventos, dia inteiro, série e exceções, e grava o token só no fim', async () => {
    const meeting = fake.addEvent(PRIMARY, {
      summary: 'Reunião semanal',
      description: '<p>Oi<br>time</p><script>alert(1)</script>',
      location: 'Sala 1',
      hangoutLink: 'https://meet.google.com/abc-defg-hij',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      reminders: {
        useDefault: false,
        overrides: [
          { method: 'popup', minutes: 10 },
          { method: 'popup', minutes: 60 },
          { method: 'popup', minutes: 10080 },
          { method: 'popup', minutes: 20000 },
          { method: 'email', minutes: 5 },
        ],
      },
    });
    const allDay = fake.addEvent(PRIMARY, {
      summary: 'Feriado',
      start: { date: '2026-11-16' },
      end: { date: '2026-11-18' },
    });
    const series = fake.addSeries(PRIMARY, {
      summary: 'Diária',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T09:30:00-03:00', timeZone: 'America/Sao_Paulo' },
      recurrence: ['RRULE:FREQ=DAILY;COUNT=4', 'EXDATE:20261117T120000Z'],
    });
    const moved = fake.addException(PRIMARY, series.id, {
      originalStartTime: { dateTime: '2026-11-18T09:00:00-03:00' },
      status: 'confirmed',
      summary: 'Diária (movida)',
      start: { dateTime: '2026-11-18T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-18T10:30:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    const cancelled = fake.addException(PRIMARY, series.id, {
      originalStartTime: { dateTime: '2026-11-19T09:00:00-03:00' },
    });

    const outcome = await pullNow();

    expect(outcome).toMatchObject({
      localCalendarId,
      pulled: 5,
      skipped: 2,
      errors: 0,
      conflicts: 0,
      deleted: 0,
      mirrors: 0,
      pages: 1,
      truncated: 0,
      remindersDropped: 2,
      fullSyncCompleted: true,
      resumable: false,
      stopped: null,
    });

    // Evento com hora: texto achatado, link só https e lembretes dentro do teto da fase 2.
    const meetingRow = eventRow(meeting.id);
    expect(meetingRow).toMatchObject({
      calendarId: localCalendarId,
      title: 'Reunião semanal',
      description: 'Oi\ntime\nalert(1)',
      location: 'Sala 1',
      linkUrl: 'https://meet.google.com/abc-defg-hij',
      allDay: false,
      timeZone: 'America/Sao_Paulo',
      origin: 'google',
      reminderMinutes: [10, 60, 10080],
      status: 'confirmed',
      rrule: null,
      googleRecurringEventId: null,
      deletedAt: null,
    });
    expect(meetingRow.startAt).toBe(Date.parse('2026-11-16T09:00:00-03:00'));
    expect(meetingRow.endAt).toBe(Date.parse('2026-11-16T10:00:00-03:00'));
    expect(meetingRow.googleEtag).not.toBeNull();
    expect(meetingRow.externalUpdatedAt).toBe(Date.parse(meeting.updated));
    expect(meetingRow.googleSyncHash).toMatch(SHA256_HEX);

    // Dia inteiro: `end.date` do Google é exclusivo; o nosso fim é inclusivo (2.7).
    const allDayRow = eventRow(allDay.id);
    expect(allDayRow).toMatchObject({
      allDay: true,
      startDate: '2026-11-16',
      endDate: '2026-11-17',
      startAt: Date.parse('2026-11-16T00:00:00-03:00'),
      endAt: Date.parse('2026-11-18T00:00:00-03:00'),
    });

    // Série: regra canônica (nunca o texto cru do Google).
    const seriesRow = eventRow(series.id);
    expect(seriesRow.rrule).toBe('FREQ=DAILY;COUNT=4');

    // Exceções: EXDATE derivado, instância alterada e instância cancelada.
    const exceptions = exceptionRows(seriesRow.id);
    expect(exceptions).toHaveLength(3);
    const exdate = exceptions.find(
      (row) => row.recurrenceAt === Date.parse('2026-11-17T12:00:00Z'),
    );
    expect(exdate).toMatchObject({
      kind: 'cancelled',
      googleEventId: null,
      origin: 'google',
      startAt: null,
    });
    const override = exceptions.find(
      (row) => row.recurrenceAt === Date.parse('2026-11-18T12:00:00Z'),
    );
    expect(override).toMatchObject({
      kind: 'override',
      googleEventId: moved.id,
      title: 'Diária (movida)',
      origin: 'google',
    });
    expect(override?.startAt).toBe(Date.parse('2026-11-18T10:00:00-03:00'));
    const cancelledRow = exceptions.find(
      (row) => row.recurrenceAt === Date.parse('2026-11-19T12:00:00Z'),
    );
    expect(cancelledRow).toMatchObject({
      kind: 'cancelled',
      googleEventId: cancelled.id,
      title: null,
      origin: 'google',
    });

    // Estado de sincronização: token e timestamps só depois da última página (2.5).
    const state = accountCalendarRow();
    expect(state.syncToken).toMatch(/^sync\./u);
    expect(state.syncTokenAt).toBe(ctx.now());
    expect(state.lastFullSyncAt).toBe(ctx.now());
    expect(state.lastIncrementalSyncAt).toBeNull();
    expect(state.fullSyncPageToken).toBeNull();
    expect(state.fullSyncStartedAt).toBeNull();
    expect(state.lastErrorCode).toBeNull();

    // Parâmetros congelados na primeira chamada (2.5): sem filtro de data.
    const request = fake.requests.find((item) => item.path.includes('/events'));
    expect(request?.query).toMatchObject({
      showDeleted: 'true',
      singleEvents: 'false',
      eventTypes: 'default',
      maxResults: String(GOOGLE_LIMITS.remotePageSize),
    });
    expect(request?.query['timeMin']).toBeUndefined();
    expect(request?.query['timeMax']).toBeUndefined();
    expect(request?.query['syncToken']).toBeUndefined();
  });

  it('duas completas sem mudança não escrevem nada (motor não se alimenta)', async () => {
    fake.addEvent(PRIMARY, {
      summary: 'Consulta',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    await pullNow();
    const imported = liveEvents();
    expect(imported).toHaveLength(1);
    const activity = activityCount();
    const updatedAt = imported[0]?.updatedAt;

    forceFullSync();
    const second = await pullNow();

    expect(second.pulled).toBe(0);
    expect(second.fullSyncCompleted).toBe(true);
    expect(activityCount()).toBe(activity);
    expect(liveEvents()).toHaveLength(1);
    expect(liveEvents()[0]?.updatedAt).toBe(updatedAt);
  });
});

// ---------------------------------------------------------------------------------------
// Incremental e 410
// ---------------------------------------------------------------------------------------

describe('incremental e 410 (2.5 e S23)', () => {
  it('401 renova o token uma vez e, se continuar, sobe o erro de conta (4.3)', async () => {
    const calls: boolean[] = [];
    service = createGoogleSyncPullService(core, {
      client: createGoogleCalendarClient({ endpoints: fake.endpoints }),
      tokens: {
        accessToken: (_ctx, _accountId, forceRefresh) => {
          calls.push(forceRefresh === true);
          return Promise.resolve(FAKE_GOOGLE_ACCESS_TOKEN);
        },
      },
    });
    // Token que o Google não reconhece mais: 401 na primeira e na segunda tentativa.
    fake.expireAccessToken();

    await expect(pullNow()).rejects.toMatchObject({ code: 'unauthorized' });
    expect(calls).toEqual([false, true]);
    expect(accountCalendarRow().lastErrorCode).toBe('unauthorized');
  });

  it('incremental usa syncToken com os mesmos parâmetros congelados', async () => {
    const first = fake.addEvent(PRIMARY, {
      summary: 'Primeiro',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    await pullNow();
    const token = accountCalendarRow().syncToken;
    expect(token).not.toBeNull();

    fake.clearRequests();
    const second = fake.addEvent(PRIMARY, {
      summary: 'Segundo',
      start: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-17T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    const outcome = await pullNow();

    expect(outcome.pulled).toBe(1);
    expect(outcome.fullSyncCompleted).toBe(false);
    expect(eventRow(second.id).title).toBe('Segundo');
    expect(eventRow(first.id).title).toBe('Primeiro');

    const requests = fake.requests.filter((item) => item.path.includes('/events'));
    expect(requests).toHaveLength(1);
    expect(requests[0]?.query).toMatchObject({
      syncToken: token,
      showDeleted: 'true',
      singleEvents: 'false',
      eventTypes: 'default',
      maxResults: String(GOOGLE_LIMITS.remotePageSize),
    });
    expect(requests[0]?.query['timeMin']).toBeUndefined();
    expect(requests[0]?.query['orderBy']).toBeUndefined();
    const state = accountCalendarRow();
    expect(state.syncToken).not.toBe(token);
    expect(state.lastIncrementalSyncAt).toBe(ctx.now());
    expect(state.lastFullSyncAt).toBe(START);
  });

  it('410 vira completa na mesma rodada e não apaga a fila de saída (S23)', async () => {
    const kept = fake.addEvent(PRIMARY, {
      summary: 'Editado na Cúpula',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    await pullNow();
    const localKept = eventRow(kept.id);
    handle.db
      .update(events)
      .set({ title: 'Editado na Cúpula (pendente)', updatedAt: ctx.now() })
      .where(eq(events.id, localKept.id))
      .run();
    const outboxId = addPendingOutbox(localKept.id);
    fake.clearRequests();

    const novo = fake.addEvent(PRIMARY, {
      summary: 'Criado no Google',
      start: { dateTime: '2026-11-18T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-18T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    fake.expireSyncToken(PRIMARY);

    const outcome = await pullNow();

    expect(outcome.fullSyncCompleted).toBe(true);
    expect(outcome.stopped).toBeNull();
    expect(eventRow(novo.id).title).toBe('Criado no Google');
    expect(eventRow(kept.id).deletedAt).toBeNull();
    // A fila pendente do evento local continua intacta (R5): o `410` não é limpeza local.
    expect(outboxRow(outboxId)?.doneAt).toBeNull();
    // A rodada fez o caminho da completa: sem `syncToken` e com os parâmetros congelados.
    const requests = fake.requests.filter((item) => item.path.includes('/events'));
    expect(requests.some((item) => item.query['syncToken'] !== undefined)).toBe(true);
    expect(requests.some((item) => item.query['syncToken'] === undefined)).toBe(true);
    expect(accountCalendarRow().syncToken).toMatch(/^sync\./u);
  });

  it('cancelado sem recurringEventId apaga o local, as exceções e fecha a fila (I17)', async () => {
    const meeting = fake.addEvent(PRIMARY, {
      summary: 'Vai sumir',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    await pullNow();
    const local = eventRow(meeting.id);
    const outboxId = addPendingOutbox(local.id);
    handle.db
      .insert(eventExceptions)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        eventId: local.id,
        recurrenceAt: START,
        kind: 'override',
        origin: 'local',
      })
      .run();

    fake.deleteEvent(PRIMARY, meeting.id);
    const outcome = await pullNow();

    expect(outcome.deleted).toBe(1);
    expect(eventRow(meeting.id).deletedAt).not.toBeNull();
    const exceptions = exceptionRows(local.id);
    expect(exceptions).toHaveLength(1);
    expect(exceptions[0]?.deletedAt).not.toBeNull();
    expect(outboxRow(outboxId)?.doneAt).toBe(ctx.now());
    // Nenhum evento local criado pelo Google é apagado (I17).
    expect(liveEvents()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------
// Reconciliação (S23)
// ---------------------------------------------------------------------------------------

describe('reconciliação da completa (2.5 e S23)', () => {
  it('apaga ausente sem fila e preserva ausente com fila pendente', async () => {
    const real = fake.addEvent(PRIMARY, {
      summary: 'Continua',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    await pullNow();
    expect(eventRow(real.id).deletedAt).toBeNull();

    // Dois eventos locais que o Google não conhece mais: um com fila pendente, outro sem.
    const semFila = insertGhostEvent('fantasma_sem_fila');
    const comFila = insertGhostEvent('fantasma_com_fila');
    const outboxId = addPendingOutbox(comFila);

    forceFullSync();
    const outcome = await pullNow();

    expect(outcome.fullSyncCompleted).toBe(true);
    expect(outcome.deleted).toBe(1);
    const semFilaRow = handle.db.select().from(events).where(eq(events.id, semFila)).get();
    expect(semFilaRow?.deletedAt).not.toBeNull();
    const comFilaRow = handle.db.select().from(events).where(eq(events.id, comFila)).get();
    expect(comFilaRow?.deletedAt).toBeNull();
    expect(outboxRow(outboxId)?.doneAt).toBeNull();
    expect(eventRow(real.id).deletedAt).toBeNull();
    // A exclusão da reconciliação não é desfazível e sai com ator `sync` (2.10).
    const log = handle.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.userId, ctx.userId), eq(activityLog.entityId, semFila)))
      .get();
    expect(log).toMatchObject({ actorType: 'sync', action: 'delete', undoable: false });
  });
});

// ---------------------------------------------------------------------------------------
// Série fora da gramática (2.8)
// ---------------------------------------------------------------------------------------

describe('série fora da gramática (2.8)', () => {
  it('encaminha ao espelho com o motivo, sem criar evento local', async () => {
    const hourly = fake.addSeries(PRIMARY, {
      summary: 'A cada hora',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T09:30:00-03:00', timeZone: 'America/Sao_Paulo' },
      recurrence: ['RRULE:FREQ=HOURLY;COUNT=10'],
    });
    const tooMany = fake.addSeries(PRIMARY, {
      summary: 'Demais',
      start: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-17T09:30:00-03:00', timeZone: 'America/Sao_Paulo' },
      recurrence: ['RRULE:FREQ=DAILY;COUNT=900'],
    });

    const outcome = await pullNow();

    expect(outcome.mirrors).toBe(2);
    expect(liveEvents()).toHaveLength(0);
    expect(mirrors.map((item) => item.reason).sort()).toEqual(['too_many', 'unsupported_freq']);
    const freq = mirrors.find((item) => item.googleEventId === hourly.id);
    expect(freq).toMatchObject({
      accountId,
      localCalendarId,
      googleCalendarId: PRIMARY,
      summary: 'A cada hora',
      reason: 'unsupported_freq',
    });
    expect(freq?.ruleText).toContain('FREQ=HOURLY');
    expect(mirrors.find((item) => item.googleEventId === tooMany.id)?.reason).toBe('too_many');
  });
});

// ---------------------------------------------------------------------------------------
// Conflito pela interface do contrato (2.6)
// ---------------------------------------------------------------------------------------

describe('conflito (2.6)', () => {
  async function importedEvent(): Promise<{ row: EventRow; remote: RemoteEvent }> {
    const fixture = fake.addEvent(PRIMARY, {
      summary: 'Alinhamento',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    await pullNow();
    const row = eventRow(fixture.id);
    // A "edição no Google" acontece depois: relógio do falso anda 1 min (2.6).
    fake.advance(60_000);
    const edit = createGoogleCalendarClient({ endpoints: fake.endpoints });
    const remote = await edit.patchEvent({
      calendarId: PRIMARY,
      eventId: fixture.id,
      accessToken: FAKE_GOOGLE_ACCESS_TOKEN,
      body: {
        summary: 'Alinhamento (Google)',
        description: null,
        location: null,
        start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
        end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
        status: 'confirmed',
      },
    });
    return { row, remote };
  }

  it('delega ao resolvedor e, com o remoto vencendo, aplica e fecha a fila', async () => {
    const { row } = await importedEvent();
    const outboxId = addPendingOutbox(row.id);
    conflictWinner = 'remote';

    const outcome = await pullNow();

    expect(outcome.conflicts).toBe(1);
    expect(conflictInputs).toHaveLength(1);
    expect(conflictInputs[0]).toMatchObject({
      accountId,
      localCalendarId,
      eventId: row.id,
      googleEventId: row.googleEventId,
      localPending: true,
      reason: 'both_changed',
    });
    expect(conflictInputs[0]?.fields).toContain('title');
    const updated = eventRow(row.googleEventId ?? '');
    expect(updated.title).toBe('Alinhamento (Google)');
    expect(updated.deletedAt).toBeNull();
    expect(updated.origin).toBe('google');
    expect(outboxRow(outboxId)?.doneAt).toBe(ctx.now());
    const log = handle.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.userId, ctx.userId), eq(activityLog.entityId, row.id)))
      .all();
    expect(log.some((entry) => entry.actorType === 'sync')).toBe(true);
  });

  it('com o local vencendo, mantém conteúdo e fila e atualiza o etag', async () => {
    const { row, remote } = await importedEvent();
    const outboxId = addPendingOutbox(row.id);
    conflictWinner = 'local';

    const outcome = await pullNow();

    expect(outcome.conflicts).toBe(1);
    const kept = eventRow(row.googleEventId ?? '');
    expect(kept.title).toBe('Alinhamento');
    expect(kept.googleEtag).toBe(remote.etag);
    expect(outboxRow(outboxId)?.doneAt).toBeNull();
  });

  it('sem resolvedor, o local sobrevive e o conflito fica contado', async () => {
    const { row } = await importedEvent();
    addPendingOutbox(row.id);
    service = buildService({ withoutConflicts: true });

    const outcome = await pullNow();

    expect(outcome.conflicts).toBe(1);
    expect(eventRow(row.googleEventId ?? '').title).toBe('Alinhamento');
  });

  it('evento local sem fila é atualizado e preserva deslocamento e página', async () => {
    const { row } = await importedEvent();
    handle.db.update(events).set({ travelMinutes: 15 }).where(eq(events.id, row.id)).run();

    await pullNow();

    const updated = eventRow(row.googleEventId ?? '');
    expect(updated.title).toBe('Alinhamento (Google)');
    expect(updated.travelMinutes).toBe(15);
    expect(updated.pageId).toBeNull();
    expect(updated.revision).toBe(row.revision + 1);
  });
});

// ---------------------------------------------------------------------------------------
// Paginação, retomada e ordem das instâncias
// ---------------------------------------------------------------------------------------

describe('paginação e retomada (2.5)', () => {
  it('suspende no orçamento, guarda a página e a próxima rodada continua dela', async () => {
    const one = remoteEvent('evt_1', {
      summary: 'Um',
      etag: '"r1"',
      updated: '2026-11-16T12:00:00Z',
      status: 'confirmed',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    const two = remoteEvent('evt_2', {
      summary: 'Dois',
      status: 'confirmed',
      start: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-17T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    const three = remoteEvent('evt_3', {
      summary: 'Três',
      status: 'confirmed',
      start: { dateTime: '2026-11-18T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-18T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });

    const first = stubClient({
      pages: [
        page([one], 'page.1', null),
        page([two], 'page.2', null),
        page([three], null, 'sync.9'),
      ],
      onPage: (pageNumber) => {
        if (pageNumber === 1) {
          // Simula o tempo gasto: a rodada estoura o prazo antes da página seguinte.
          env.clock.advance(GOOGLE_LIMITS.calendarBudgetMs + 1_000);
        }
      },
    });
    service = buildService({ client: first.client });
    const outcome = await pullNow();

    expect(outcome.stopped).toBe('budget');
    expect(outcome.resumable).toBe(true);
    expect(outcome.fullSyncCompleted).toBe(false);
    expect(outcome.pages).toBe(1);
    expect(liveEvents().map((row) => row.title)).toEqual(['Um']);
    const state = accountCalendarRow();
    expect(state.syncToken).toBeNull();
    expect(state.fullSyncPageToken).toBe('page.1');
    expect(state.fullSyncStartedAt).toBe(START);

    const second = stubClient({
      pages: [page([two], 'page.2', null), page([three], null, 'sync.9')],
    });
    service = buildService({ client: second.client });
    const resumed = await pullNow();

    expect(second.listCalls[0]).toEqual({ pageToken: 'page.1', syncToken: null });
    expect(resumed.fullSyncCompleted).toBe(true);
    expect(resumed.pages).toBe(2);
    expect(
      liveEvents()
        .map((row) => row.title)
        .sort(),
    ).toEqual(['Dois', 'Três', 'Um']);
    const finished = accountCalendarRow();
    expect(finished.syncToken).toBe('sync.9');
    expect(finished.fullSyncPageToken).toBeNull();
  });

  it('instância que chega antes do mestre busca o mestre no Google', async () => {
    const originalStart = { dateTime: '2026-11-17T09:00:00-03:00', timeZone: 'America/Sao_Paulo' };
    const master = remoteEvent('evt_master', {
      summary: 'Série',
      status: 'confirmed',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T09:30:00-03:00', timeZone: 'America/Sao_Paulo' },
      recurrence: ['RRULE:FREQ=DAILY;COUNT=3'],
    });
    const instance = remoteEvent('evt_master_20261117T120000Z', {
      status: 'confirmed',
      summary: 'Série (movida)',
      recurringEventId: 'evt_master',
      originalStartTime: originalStart,
      start: { dateTime: '2026-11-17T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-17T10:30:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    const stub = stubClient({ pages: [page([instance], null, 'sync.2')], master });
    service = buildService({ client: stub.client });

    const outcome = await pullNow();

    expect(outcome.pulled).toBe(2);
    expect(stub.listCalls).toHaveLength(1);
    expect(stub.masterCalls()).toBe(1);
    const masterRow = eventRow('evt_master');
    expect(masterRow.rrule).toBe('FREQ=DAILY;COUNT=3');
    const exceptions = exceptionRows(masterRow.id);
    expect(exceptions).toHaveLength(1);
    expect(exceptions[0]).toMatchObject({
      kind: 'override',
      googleEventId: instance.id,
      title: 'Série (movida)',
      recurrenceAt: Date.parse('2026-11-17T12:00:00Z'),
    });
  });
});

// ---------------------------------------------------------------------------------------
// Isolamento e API isolada
// ---------------------------------------------------------------------------------------

describe('isolamento e aplicação isolada (6.6 e 4.3)', () => {
  it('calendário de outro usuário não existe para a sessão (S22)', async () => {
    const outroUserId = 'user_outro';
    handle.db
      .insert(users)
      .values({ id: outroUserId, createdAt: START, updatedAt: START, displayName: 'Outro' })
      .run();
    const outraConta = newId();
    handle.db
      .insert(calendarAccounts)
      .values({
        id: outraConta,
        userId: outroUserId,
        createdAt: START,
        updatedAt: START,
        provider: 'google',
        status: 'connected',
        connectedAt: START,
        consecutiveFailures: 0,
      })
      .run();
    const outroCalendario = newId();
    handle.db
      .insert(calendars)
      .values({
        id: outroCalendario,
        userId: outroUserId,
        createdAt: START,
        updatedAt: START,
        name: 'Alheio',
        palette: 'red',
        position: 0,
        origin: 'google',
        googleCalendarId: 'alheio@example.com',
      })
      .run();
    const outraLinha = newId();
    handle.db
      .insert(calendarAccountCalendars)
      .values({
        id: outraLinha,
        userId: outroUserId,
        accountId: outraConta,
        createdAt: START,
        updatedAt: START,
        googleCalendarId: 'alheio@example.com',
        localCalendarId: outroCalendario,
        summary: 'Alheio',
        accessRole: 'owner',
        isSelected: true,
      })
      .run();

    await expect(
      service.pullCalendar(ctx, accountId, {
        ...accountCalendarRow(),
        id: outraLinha,
      }),
    ).rejects.toBeInstanceOf(NotFoundError);
    await expect(
      service.pullCalendar(ctx, outraConta, accountCalendarRow()),
    ).rejects.toBeInstanceOf(NotFoundError);
  });

  it('applyRemoteEvent escreve só os campos do Google e mantém a identidade remota', async () => {
    const fixture = fake.addEvent(PRIMARY, {
      summary: 'Isolado',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    await pullNow();
    const row = eventRow(fixture.id);
    handle.db.update(events).set({ travelMinutes: 20 }).where(eq(events.id, row.id)).run();

    const applied = service.applyRemoteEvent(
      ctx,
      accountId,
      accountCalendarRow(),
      remoteEvent(fixture.id, {
        summary: 'Isolado (novo)',
        status: 'confirmed',
        etag: '"r99"',
        updated: '2026-11-20T12:00:00Z',
        start: { dateTime: '2026-11-16T11:00:00-03:00', timeZone: 'America/Sao_Paulo' },
        end: { dateTime: '2026-11-16T12:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      }),
    );

    expect(applied.type).toBe('updated');
    const updated = eventRow(fixture.id);
    expect(updated.title).toBe('Isolado (novo)');
    expect(updated.startAt).toBe(Date.parse('2026-11-16T11:00:00-03:00'));
    expect(updated.googleEtag).toBe('"r99"');
    expect(updated.travelMinutes).toBe(20);
    expect(updated.origin).toBe('google');
    expect(updated.googleEventId).toBe(fixture.id);
    expect(updated.googleSyncHash).toMatch(SHA256_HEX);
    expect(GOOGLE_ID.test(updated.googleEventId ?? '')).toBe(true);
  });
});

// ---------------------------------------------------------------------------------------
// Correções da revisão e da segurança na puxada
// ---------------------------------------------------------------------------------------

describe('correções da puxada (REV-3-06, REV-3-15, SEG-3-03 e SEG-3-04)', () => {
  function masterAndInstance(instanceTitle: string): {
    master: RemoteEvent;
    instance: RemoteEvent;
  } {
    const master = remoteEvent('evt_master', {
      summary: 'Série',
      status: 'confirmed',
      etag: '"r1"',
      updated: '2026-11-16T12:00:00Z',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T09:30:00-03:00', timeZone: 'America/Sao_Paulo' },
      recurrence: ['RRULE:FREQ=DAILY;COUNT=3'],
    });
    const instance = remoteEvent('evt_master_20261117T120000Z', {
      status: 'confirmed',
      summary: instanceTitle,
      etag: '"r2"',
      updated: '2026-11-16T12:00:00Z',
      recurringEventId: 'evt_master',
      originalStartTime: {
        dateTime: '2026-11-17T09:00:00-03:00',
        timeZone: 'America/Sao_Paulo',
      },
      start: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-17T09:30:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    return { master, instance };
  }

  it('REV-3-06: instância remota não sobrescreve ocorrência com fila pendente', async () => {
    const first = masterAndInstance('Ocorrência local');
    const setup = stubClient({ pages: [page([first.master, first.instance], null, 'sync.1')] });
    service = buildService({ client: setup.client });
    await pullNow();

    const masterRow = eventRow('evt_master');
    const exception = exceptionRows(masterRow.id)[0];
    expect(exception?.title).toBe('Ocorrência local');
    if (exception === undefined) {
      throw new Error('a exceção deveria existir');
    }
    const outboxId = addPendingOutbox(masterRow.id);
    handle.db
      .update(eventExceptions)
      .set({ title: 'Editada na Cúpula', updatedAt: START + 60_000 })
      .where(eq(eventExceptions.id, exception.id))
      .run();

    const later = masterAndInstance('Versão do Google');
    const second = stubClient({ pages: [page([later.instance], null, 'sync.2')] });
    service = buildService({ client: second.client });
    const outcome = await pullNow();

    expect(outcome.conflicts).toBe(1);
    expect(exceptionRows(masterRow.id)[0]?.title).toBe('Editada na Cúpula');
    expect(outboxRow(outboxId)?.doneAt).toBeNull();
  });

  it('REV-3-15: link_url é do Google; edição local só não dispara escrita nem conflito', async () => {
    const fixture = fake.addEvent(PRIMARY, {
      summary: 'Com Meet',
      hangoutLink: 'https://meet.google.com/abc-defg-hij',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    await pullNow();
    const row = eventRow(fixture.id);
    expect(row.linkUrl).toBe('https://meet.google.com/abc-defg-hij');
    const activityBefore = activityCount();

    // `link_url` não entra no corpo do `PATCH` nem na assinatura de conteúdo: editar localmente
    // não pode criar conflito, revisão nova ou escrita (quem manda no campo é o Google).
    handle.db
      .update(events)
      .set({ linkUrl: 'https://exemplo.test/outro' })
      .where(eq(events.id, row.id))
      .run();
    await pullNow();

    const unchanged = eventRow(fixture.id);
    expect(unchanged.revision).toBe(row.revision);
    expect(activityCount()).toBe(activityBefore);
    expect(conflictInputs).toHaveLength(0);

    // Mudança real do Google repõe o link remoto (o campo é da leitura).
    const edit = createGoogleCalendarClient({ endpoints: fake.endpoints });
    await edit.patchEvent({
      calendarId: PRIMARY,
      eventId: fixture.id,
      accessToken: FAKE_GOOGLE_ACCESS_TOKEN,
      body: {
        summary: 'Com Meet (novo)',
        description: null,
        location: null,
        start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
        end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
        status: 'confirmed',
      },
    });
    await pullNow();

    const after = eventRow(fixture.id);
    expect(after.title).toBe('Com Meet (novo)');
    expect(after.linkUrl).toBe('https://meet.google.com/abc-defg-hij');
    expect(after.revision).toBe(row.revision + 1);
  });

  it('SEG-3-03: incremental acima de 40 páginas retoma da página gravada', async () => {
    handle.db
      .update(calendarAccountCalendars)
      .set({ syncToken: 'tok.1', syncTokenAt: START })
      .where(eq(calendarAccountCalendars.id, calendarRowId))
      .run();
    const pages = Array.from({ length: GOOGLE_LIMITS.fullSyncPages }, (_item, index) =>
      page([], `inc.${String(index + 1)}`, null),
    );
    const first = stubClient({ pages });
    service = buildService({ client: first.client });

    const outcome = await pullNow();

    expect(outcome.stopped).toBe('pages');
    expect(outcome.resumable).toBe(true);
    const state = accountCalendarRow();
    expect(state.syncToken).toBe('tok.1');
    expect(state.fullSyncPageToken).toBe(`inc.${String(GOOGLE_LIMITS.fullSyncPages)}`);

    const second = stubClient({ pages: [page([], null, 'tok.2')] });
    service = buildService({ client: second.client });
    const resumed = await pullNow();

    expect(second.listCalls[0]).toEqual({
      pageToken: `inc.${String(GOOGLE_LIMITS.fullSyncPages)}`,
      syncToken: 'tok.1',
    });
    expect(resumed.stopped).toBeNull();
    expect(accountCalendarRow().syncToken).toBe('tok.2');
    expect(accountCalendarRow().fullSyncPageToken).toBeNull();
  });

  it('REV-3-07: série que voltou a caber na gramática avisa o espelho para sair de cena', async () => {
    const accepted = remoteEvent('evt_aceita', {
      summary: 'Série aceita',
      status: 'confirmed',
      etag: '"r1"',
      updated: '2026-11-16T12:00:00Z',
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-16T09:30:00-03:00', timeZone: 'America/Sao_Paulo' },
      recurrence: ['RRULE:FREQ=DAILY;COUNT=3'],
    });
    const single = remoteEvent('evt_unico', {
      summary: 'Evento único',
      status: 'confirmed',
      start: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-17T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
    });
    const stub = stubClient({ pages: [page([accepted, single], null, 'sync.1')] });
    service = buildService({ client: stub.client });

    await pullNow();

    expect(supported).toEqual(['evt_aceita']);
    expect(eventRow('evt_aceita').rrule).toBe('FREQ=DAILY;COUNT=3');
  });

  it('SEG-3-04: o aviso do espelho não grava o id do calendário remoto no log', async () => {
    const lines: { message: string; fields: string }[] = [];
    const logger: Logger = {
      info: () => undefined,
      error: () => undefined,
      warn(message, fields) {
        lines.push({ message, fields: JSON.stringify(fields ?? {}) });
      },
    };
    const series = fake.addSeries(PRIMARY, {
      summary: 'Plantão',
      start: { dateTime: '2026-11-17T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      end: { dateTime: '2026-11-17T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
      recurrence: ['RRULE:FREQ=DAILY;BYHOUR=7'],
    });
    service = buildService({ logger });

    await pullNow();

    expect(mirrors.map((item) => item.googleEventId)).toEqual([series.id]);
    const raw = JSON.stringify(lines);
    // O id do calendário `primary` é o e-mail da conta: não pode aparecer no log.
    expect(raw).not.toContain(PRIMARY);
    expect(raw).not.toContain('@');
  });
});
