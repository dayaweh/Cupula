import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sealSecret } from '@cupula/crypto';
import {
  activityLog,
  calendarAccountCalendars,
  calendarAccounts,
  calendarOutbox,
  calendars,
  eventExceptions,
  events,
  newId,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import {
  FAKE_GOOGLE_ACCESS_TOKEN,
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  FAKE_GOOGLE_REDIRECT_URI,
  FAKE_GOOGLE_SCOPES,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type {
  FakeEventResource,
  FakeRequest,
  GoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import type { GoogleCalendarClient, RemoteEvent } from '../google/client.ts';
import { GoogleApiError } from '../google/errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createGoogleConflictsService } from './google-conflicts.ts';
import type { GoogleConflictsService } from './google-conflicts.ts';
import { createGooglePushService } from './google-sync-push.ts';
import type { GooglePushService, PushOutcome } from './google-sync-push.ts';

/**
 * Envio para o Google e fila de saída (contrato da fase 3, seções 2.5, 2.6, 2.7, 2.8, 3.1,
 * 4.3, 6.7 e 6.9; aceite S24, S25 (parte), S31).
 *
 * O servidor falso do Google (`test-support/google-fake-server.ts`) é o único interlocutor:
 * nenhum teste abre socket para fora de `127.0.0.1` (6.9). O access token é o primeiro que o
 * falso emite (`test-access-1`), porque o cache de token é do `GoogleSyncService` (4.3) e não
 * deste serviço.
 */

const START = 1_800_000_000_000;
const TOKENS_KEY = Buffer.alloc(32, 7);
const PRIMARY = 'ana@example.com';
const TZ = 'America/Sao_Paulo';
const EVENT_START = START + 3 * 3_600_000;
const EVENT_END = EVENT_START + 3_600_000;
const DAY = 86_400_000;

let fake: GoogleFakeServer;
let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let conflicts: GoogleConflictsService;
let push: GooglePushService;
let accountId: string;
let googleLocalCalendarId: string;

beforeEach(async () => {
  // Relógio do falso alinhado ao do cofre: o "mais recente" (2.6) fica determinístico.
  fake = await startGoogleFakeServer({ startAt: START });
  fake.addCalendar({ id: PRIMARY, summary: 'Ana', primary: true });

  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-envio')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  conflicts = createGoogleConflictsService(core);
  push = createGooglePushService(core, {
    accessToken: () => Promise.resolve(FAKE_GOOGLE_ACCESS_TOKEN),
    endpoints: fake.endpoints,
    conflicts,
    random: () => 0.5,
  });
  await seedAccount();
});

afterEach(async () => {
  handle.close();
  cleanup();
  await fake.close();
});

// ---------------------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(source: Record<string, unknown>, key: string): string | null {
  const value = source[key];
  return typeof value === 'string' ? value : null;
}

function requestJson(request: FakeRequest): Record<string, unknown> {
  const value: unknown = JSON.parse(request.body);
  if (!isRecord(value)) {
    throw new Error('o corpo da requisição não era um objeto JSON');
  }
  return value;
}

function privateProperties(event: FakeEventResource | null): Record<string, string> {
  if (event === null) {
    return {};
  }
  const value: unknown = event['extendedProperties'];
  if (!isRecord(value)) {
    return {};
  }
  const priv: unknown = value['private'];
  if (!isRecord(priv)) {
    return {};
  }
  const result: Record<string, string> = {};
  for (const [key, item] of Object.entries(priv)) {
    if (typeof item === 'string') {
      result[key] = item;
    }
  }
  return result;
}

function fakeTime(instant: number): { dateTime: string; timeZone: string } {
  return { dateTime: new Date(instant).toISOString(), timeZone: TZ };
}

/** Cria a conta conectada, o calendário-espelho e a escolha, sem passar pelo navegador. */
async function seedAccount(): Promise<void> {
  const verifier = 'v'.repeat(43);
  const code = fake.authorize({ codeVerifier: verifier, redirectUri: FAKE_GOOGLE_REDIRECT_URI });
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    code_verifier: verifier,
    redirect_uri: FAKE_GOOGLE_REDIRECT_URI,
    client_id: FAKE_GOOGLE_CLIENT_ID,
    client_secret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (valor fictício do servidor falso)
  });
  const response = await fetch(fake.endpoints.token, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data: unknown = await response.json();
  if (!isRecord(data)) {
    throw new Error('o token do servidor falso não veio como objeto');
  }
  const refresh = readString(data, 'refresh_token');
  if (refresh === null) {
    throw new Error('o servidor falso não emitiu refresh token');
  }

  accountId = newId();
  handle.db
    .insert(calendarAccounts)
    .values({
      id: accountId,
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      provider: 'google',
      accountEmail: PRIMARY,
      status: 'connected',
      refreshTokenCipher: sealSecret(
        TOKENS_KEY,
        { rowId: accountId, field: 'refresh_token' },
        refresh,
      ),
      tokenScopes: FAKE_GOOGLE_SCOPES,
      connectedAt: START,
      nextAttemptAt: START,
      consecutiveFailures: 0,
      scanWatermark: 0,
    })
    .run();

  handle.db
    .insert(calendarAccountCalendars)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      accountId,
      googleCalendarId: PRIMARY,
      summary: 'Ana',
      accessRole: 'owner',
      isPrimary: true,
      isSelected: true,
    })
    .run();

  googleLocalCalendarId = newId();
  handle.db
    .insert(calendars)
    .values({
      id: googleLocalCalendarId,
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      name: 'Ana (Google)',
      palette: 'blue',
      position: 1,
      isVisible: true,
      isDefault: false,
      origin: 'google',
      googleCalendarId: PRIMARY,
    })
    .run();
  // O log de requisições começa vazio em cada cenário (o token de fixture não conta).
  fake.clearRequests();
}

interface LocalEventOptions {
  title?: string;
  calendarId?: string;
  rrule?: string | null;
  googleEventId?: string | null;
  googleEtag?: string | null;
  googleSyncHash?: string | null;
  deletedAt?: number | null;
}

function insertLocalEvent(options: LocalEventOptions = {}): string {
  const id = newId();
  const now = START;
  handle.db
    .insert(events)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      calendarId: options.calendarId ?? googleLocalCalendarId,
      title: options.title ?? 'Reunião',
      description: null,
      allDay: false,
      startAt: EVENT_START,
      endAt: EVENT_END,
      timeZone: TZ,
      rrule: options.rrule ?? null,
      reminderMinutes: null,
      status: 'confirmed',
      revision: 1,
      origin: 'local',
      googleEventId: options.googleEventId ?? null,
      googleEtag: options.googleEtag ?? null,
      googleSyncHash: options.googleSyncHash ?? null,
      ...(options.deletedAt === undefined || options.deletedAt === null
        ? {}
        : { deletedAt: options.deletedAt }),
    })
    .run();
  return id;
}

function enqueue(eventId: string, operation: 'upsert' | 'delete' = 'upsert'): boolean {
  return push.enqueue(ctx, {
    accountId,
    calendarId:
      handle.db.select().from(events).where(eq(events.id, eventId)).get()?.calendarId ??
      googleLocalCalendarId,
    eventId,
    operation,
  });
}

function eventRow(id: string) {
  return handle.db.select().from(events).where(eq(events.id, id)).get();
}

function exceptionRow(id: string) {
  return handle.db.select().from(eventExceptions).where(eq(eventExceptions.id, id)).get();
}

function outboxRows() {
  return handle.db.select().from(calendarOutbox).all();
}

function pendingRows() {
  return handle.db
    .select()
    .from(calendarOutbox)
    .where(and(eq(calendarOutbox.userId, ctx.userId), isNull(calendarOutbox.doneAt)))
    .all();
}

/** Linha de fila criada direto, como faria a rede de segurança da varredura (2.5). */
function insertPendingRow(eventId: string): void {
  const event = eventRow(eventId);
  handle.db
    .insert(calendarOutbox)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      accountId,
      calendarId: event?.calendarId ?? googleLocalCalendarId,
      eventId,
      operation: 'upsert',
      attempts: 0,
      nextAttemptAt: START,
    })
    .run();
}

function conflictList() {
  return conflicts.conflicts(ctx, { limit: 20 }).items;
}

async function runPush(): Promise<PushOutcome> {
  return push.pushOutbox(ctx, accountId);
}

// ---------------------------------------------------------------------------------------
// Inserção, idempotência e hash (2.5, S31)
// ---------------------------------------------------------------------------------------

describe('inserir e repetir sem duplicar (2.5 e S31)', () => {
  it('cria com iCalUID determinístico e a segunda volta não faz requisição', async () => {
    const id = insertLocalEvent({ title: 'Reunião de equipe' });
    expect(enqueue(id)).toBe(true);

    const first = await runPush();
    expect(first.pushed).toBe(1);
    expect(first.requests).toBe(1);
    const remote = fake.listEvents(PRIMARY);
    expect(remote).toHaveLength(1);
    expect(remote[0]?.iCalUID).toBe(`${id}@cupula.local`);
    expect(privateProperties(remote[0] ?? null)['cupula_event_id']).toBe(id);
    expect(eventRow(id)?.googleEventId).toBe(remote[0]?.id);
    expect(eventRow(id)?.googleSyncHash).not.toBeNull();
    expect(pendingRows()).toHaveLength(0);

    // Estado igual: nada a enfileirar e nada a enviar (hash do conteúdo, 2.7).
    expect(enqueue(id)).toBe(false);
    fake.clearRequests();
    const second = await runPush();
    expect(second.requests).toBe(0);
    expect(second.pushed).toBe(0);
    expect(fake.countRequests()).toBe(0);
  });

  it('linha pendente com o mesmo hash não gera escrita (R4: duas voltas sem mudança)', async () => {
    const id = insertLocalEvent({ title: 'Sem mudança' });
    expect(enqueue(id)).toBe(true);
    await runPush();
    expect(pendingRows()).toHaveLength(0);

    // A varredura de estado pode enfileirar de novo; o hash igual impede o envio.
    insertPendingRow(id);
    fake.clearRequests();
    const outcome = await runPush();
    expect(outcome.requests).toBe(0);
    expect(outcome.skipped).toBe(1);
    expect(pendingRows()).toHaveLength(0);
    expect(fake.countRequests()).toBe(0);
  });

  it('409 duplicate adota o id existente, sem duplicar o evento (S31)', async () => {
    const id = insertLocalEvent({ title: 'Reunião' });
    fake.addEvent(PRIMARY, {
      id: 'existing_1',
      iCalUID: `${id}@cupula.local`,
      summary: 'Já estava lá',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_END),
    });
    expect(enqueue(id)).toBe(true);

    const outcome = await runPush();
    expect(outcome.pushed).toBe(1);
    expect(fake.listEvents(PRIMARY)).toHaveLength(1);
    expect(eventRow(id)?.googleEventId).toBe('existing_1');
    // Convergiu para o estado local em vez de deixar duas verdades.
    expect(fake.getEvent(PRIMARY, 'existing_1')?.summary).toBe('Reunião');
    expect(fake.countRequests({ method: 'POST', pathIncludes: '/events' })).toBe(1);
    expect(fake.countRequests({ method: 'GET', pathIncludes: '/events' })).toBe(1);
    expect(fake.countRequests({ method: 'PATCH', pathIncludes: '/events' })).toBe(1);
    expect(pendingRows()).toHaveLength(0);
  });

  it('PATCH só manda os campos nossos e preserva convidados, Meet e anexos (2.5)', async () => {
    const id = insertLocalEvent({ title: 'Novo título' });
    fake.addEvent(PRIMARY, {
      id: 'evt_1',
      summary: 'Título antigo',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_END),
      attendees: [{ email: 'convidada@example.com' }],
      conferenceData: { conferenceId: 'meet-1' },
      attachments: [{ fileUrl: 'https://example.com/ata.pdf' }],
    });
    handle.db
      .update(events)
      .set({ googleEventId: 'evt_1', googleEtag: '"r1"' })
      .where(eq(events.id, id))
      .run();
    expect(enqueue(id)).toBe(true);

    const outcome = await runPush();
    expect(outcome.pushed).toBe(1);
    const patched = fake.getEvent(PRIMARY, 'evt_1');
    expect(patched?.summary).toBe('Novo título');
    expect(patched?.['attendees']).toEqual([{ email: 'convidada@example.com' }]);
    expect(patched?.['conferenceData']).toEqual({ conferenceId: 'meet-1' });
    expect(patched?.['attachments']).toEqual([{ fileUrl: 'https://example.com/ata.pdf' }]);
    const patchRequest = fake.requests.filter((request) => request.method === 'PATCH').at(-1);
    if (patchRequest === undefined) {
      throw new Error('o envio não fez PATCH');
    }
    const body = requestJson(patchRequest);
    expect(body).not.toHaveProperty('attendees');
    expect(body).not.toHaveProperty('conferenceData');
    expect(body).not.toHaveProperty('attachments');
  });
});

// ---------------------------------------------------------------------------------------
// Conflito pelo etag (2.6 e S24)
// ---------------------------------------------------------------------------------------

describe('If-Match e 412 (2.6 e S24)', () => {
  it('412 com empate: o local vence, o etag é atualizado e o reenvio passa', async () => {
    const id = insertLocalEvent({ title: 'Da Cúpula' });
    fake.addEvent(PRIMARY, {
      id: 'evt_1',
      summary: 'Do Google',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_END),
    });
    handle.db
      .update(events)
      .set({ googleEventId: 'evt_1', googleEtag: '"r0"', googleSyncHash: 'hash-velho' })
      .where(eq(events.id, id))
      .run();
    expect(enqueue(id)).toBe(true);

    const first = await runPush();
    expect(first.conflicts).toBe(1);
    expect(first.deferred).toBe(1);
    expect(eventRow(id)?.googleEtag).toBe('"r1"');
    expect(conflictList()[0]?.winner).toBe('local');
    expect(conflictList()[0]?.reason).toBe('tie');
    expect(pendingRows()).toHaveLength(1);

    fake.clearRequests();
    const second = await runPush();
    expect(second.pushed).toBe(1);
    expect(second.requests).toBe(1);
    expect(fake.countRequests({ method: 'PATCH' })).toBe(1);
    expect(conflictList()).toHaveLength(1);
    expect(pendingRows()).toHaveLength(0);
    expect(fake.getEvent(PRIMARY, 'evt_1')?.summary).toBe('Da Cúpula');
  });

  it('412 com o Google mais recente: o remoto vence, com log de sincronização', async () => {
    const id = insertLocalEvent({ title: 'Local' });
    fake.advance(10_000);
    fake.addEvent(PRIMARY, {
      id: 'evt_1',
      summary: 'Remoto',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_END),
    });
    handle.db
      .update(events)
      .set({ googleEventId: 'evt_1', googleEtag: '"r0"', googleSyncHash: 'hash-velho' })
      .where(eq(events.id, id))
      .run();
    expect(enqueue(id)).toBe(true);

    const outcome = await runPush();
    expect(outcome.conflicts).toBe(1);
    const row = eventRow(id);
    expect(row?.title).toBe('Remoto');
    expect(row?.revision).toBe(2);
    expect(row?.updatedAt).toBe(START);
    expect(conflictList()[0]?.winner).toBe('remote');
    expect(pendingRows()).toHaveLength(0);
    const log = handle.db
      .select()
      .from(activityLog)
      .all()
      .find((entry) => entry.entityId === id);
    expect(log?.actorType).toBe('sync');
    expect(log?.undoable).toBe(false);
    expect(log?.summary).toBe('Conflito de sincronização resolvido: versão do Google');
    expect(fake.getEvent(PRIMARY, 'evt_1')?.summary).toBe('Remoto');
  });
});

// ---------------------------------------------------------------------------------------
// Recuo, disjuntor e erro permanente (2.5, 6.7 e S25)
// ---------------------------------------------------------------------------------------

describe('recuo e disjuntor (2.5, 6.7 e S25)', () => {
  it('dois limites de taxa na rodada abrem o disjuntor e a rodada tem no máximo 5 requisições', async () => {
    const ids = Array.from({ length: 5 }, (_, index) =>
      insertLocalEvent({ title: `Evento ${String(index)}` }),
    );
    for (const id of ids) {
      expect(enqueue(id)).toBe(true);
    }
    fake.failNext({ status: 429 });
    fake.failNext({ status: 403, reason: 'rateLimitExceeded' });

    const outcome = await runPush();
    expect(outcome.breakerOpen).toBe(true);
    expect(outcome.requests).toBe(2);
    expect(outcome.deferred).toBe(2);
    expect(outcome.pushed).toBe(0);
    expect(fake.countRequests()).toBeLessThanOrEqual(5);
    expect(pendingRows()).toHaveLength(5);
    const attempted = pendingRows().filter((row) => row.attempts === 1);
    expect(attempted).toHaveLength(2);
    for (const row of attempted) {
      expect(row.lastErrorCode).toBe('rate_limited');
      expect(row.nextAttemptAt).toBeGreaterThan(START);
    }
  });

  it('erro transitório recua 5 s × 2^(tentativas−1) e volta só quando vence', async () => {
    const id = insertLocalEvent();
    expect(enqueue(id)).toBe(true);
    fake.failNext({ status: 500 });

    const first = await runPush();
    expect(first.deferred).toBe(1);
    const pending = outboxRows()[0];
    expect(pending?.attempts).toBe(1);
    expect(pending?.nextAttemptAt).toBe(START + 5_000);
    expect(pending?.lastErrorCode).toBe('server_error');

    const second = await runPush();
    expect(second.attempted).toBe(0);
    expect(second.requests).toBe(0);

    env.clock.advance(5_001);
    fake.failNext({ status: 500 });
    const secondRetry = await runPush();
    expect(secondRetry.deferred).toBe(1);
    const afterSecond = outboxRows()[0];
    expect(afterSecond?.attempts).toBe(2);
    // 5 s × 2^(2−1) com jitter de 0,5 = 10 s.
    expect(afterSecond?.nextAttemptAt).toBe(START + 5_001 + 10_000);

    env.clock.advance(10_001);
    const third = await runPush();
    expect(third.pushed).toBe(1);
    expect(pendingRows()).toHaveLength(0);
  });

  it('400 é erro permanente do item: linha `failed`, sem retentativa', async () => {
    const id = insertLocalEvent();
    expect(enqueue(id)).toBe(true);
    fake.failNext({ status: 400, reason: 'invalid' });

    const outcome = await runPush();
    expect(outcome.errors).toBe(1);
    expect(outcome.deferred).toBe(0);
    const row = outboxRows()[0];
    expect(row?.doneAt).toBe(START);
    expect(row?.lastErrorCode).toBe('invalid_request');

    fake.clearRequests();
    const again = await runPush();
    expect(again.attempted).toBe(0);
    expect(fake.countRequests()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------
// Remoção e calendário local (2.5, 2.9, 2.12)
// ---------------------------------------------------------------------------------------

describe('apagar e não enviar (2.5 e 2.12)', () => {
  it('evento que sumiu no Google: exclusão lógica local e conflito registrado', async () => {
    const id = insertLocalEvent();
    fake.addEvent(PRIMARY, {
      id: 'evt_1',
      summary: 'Vai sumir',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_END),
    });
    fake.deleteEvent(PRIMARY, 'evt_1');
    handle.db
      .update(events)
      .set({ googleEventId: 'evt_1', googleEtag: '"r1"' })
      .where(eq(events.id, id))
      .run();
    expect(enqueue(id)).toBe(true);

    const outcome = await runPush();
    expect(outcome.conflicts).toBe(1);
    expect(eventRow(id)?.deletedAt).toBe(START);
    expect(conflictList()[0]?.reason).toBe('remote_deleted');
    expect(conflictList()[0]?.winner).toBe('remote');
    expect(pendingRows()).toHaveLength(0);
  });

  it('apagar na Cúpula apaga no Google e resolve a fila', async () => {
    const id = insertLocalEvent();
    fake.addEvent(PRIMARY, {
      id: 'evt_1',
      summary: 'Some dos dois lados',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_END),
    });
    handle.db
      .update(events)
      .set({ googleEventId: 'evt_1', googleEtag: '"r1"', deletedAt: START })
      .where(eq(events.id, id))
      .run();
    expect(enqueue(id, 'delete')).toBe(true);

    const outcome = await runPush();
    expect(outcome.pushed).toBe(1);
    expect(fake.getEvent(PRIMARY, 'evt_1')).toBeNull();
    expect(pendingRows()).toHaveLength(0);
    expect(conflictList()).toHaveLength(0);
  });

  it('evento de calendário local não gera nenhuma requisição (2.12)', async () => {
    const localCalendar = handle.db
      .select()
      .from(calendars)
      .where(and(eq(calendars.userId, ctx.userId), eq(calendars.origin, 'local')))
      .get();
    if (localCalendar === undefined) {
      throw new Error('o cofre de teste nasceu sem calendário local');
    }
    const id = insertLocalEvent({ calendarId: localCalendar.id });
    expect(
      push.enqueue(ctx, {
        accountId,
        calendarId: localCalendar.id,
        eventId: id,
        operation: 'upsert',
      }),
    ).toBe(true);

    const outcome = await runPush();
    expect(outcome.skipped).toBe(1);
    expect(outcome.requests).toBe(0);
    expect(fake.countRequests()).toBe(0);
    expect(pendingRows()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------
// Série e exceções (2.7 e 2.8)
// ---------------------------------------------------------------------------------------

describe('série e exceções (2.7 e 2.8)', () => {
  function seedSeries(seriesId: string, withInstance: boolean): string {
    const id = insertLocalEvent({
      title: 'Diária',
      rrule: 'FREQ=DAILY;COUNT=3',
      googleEventId: seriesId,
      googleEtag: '"r1"',
    });
    fake.addSeries(PRIMARY, {
      id: seriesId,
      summary: 'Diária',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_END),
      recurrence: ['RRULE:FREQ=DAILY;COUNT=3'],
    });
    if (withInstance) {
      fake.addException(PRIMARY, seriesId, {
        originalStartTime: fakeTime(EVENT_START + DAY),
        status: 'confirmed',
        summary: 'Ocorrência alterada',
        start: fakeTime(EVENT_START + DAY),
        end: fakeTime(EVENT_END + DAY),
      });
    }
    return id;
  }

  function insertCancelled(seriesId: string, instant: number): string {
    const id = newId();
    handle.db
      .insert(eventExceptions)
      .values({
        id,
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        eventId: seriesId,
        recurrenceAt: instant,
        kind: 'cancelled',
        origin: 'local',
      })
      .run();
    return id;
  }

  function insertOverride(seriesId: string, instant: number): string {
    const id = newId();
    handle.db
      .insert(eventExceptions)
      .values({
        id,
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        eventId: seriesId,
        recurrenceAt: instant,
        kind: 'override',
        startAt: instant,
        endAt: instant + 3_600_000,
        allDay: false,
        title: 'Ocorrência alterada',
        timeZone: TZ,
        status: 'confirmed',
        origin: 'local',
      })
      .run();
    return id;
  }

  it('ocorrência cancelada vira EXDATE na série inteira (2.8)', async () => {
    const id = seedSeries('series_1', false);
    insertCancelled(id, EVENT_START + DAY);
    expect(enqueue(id)).toBe(true);

    const outcome = await runPush();
    expect(outcome.pushed).toBe(1);
    const remote = fake.getEvent(PRIMARY, 'series_1');
    const recurrence = remote?.recurrence ?? [];
    expect(recurrence.some((line) => line.startsWith('RRULE:FREQ=DAILY;COUNT=3'))).toBe(true);
    expect(recurrence.some((line) => line.startsWith('EXDATE:'))).toBe(true);
    expect(pendingRows()).toHaveLength(0);
  });

  it('ocorrência alterada usa PATCH na instância "<master>_<originalStart>" (2.8)', async () => {
    const id = seedSeries('series_1', true);
    const exceptionId = insertOverride(id, EVENT_START + DAY);
    expect(enqueue(id)).toBe(true);

    await runPush();
    const instanceId = `series_1_${new Date(EVENT_START + DAY)
      .toISOString()
      .replace(/[-:]/gu, '')
      .replace(/\.\d{3}Z$/u, 'Z')}`;
    expect(fake.getEvent(PRIMARY, instanceId)?.summary).toBe('Ocorrência alterada');
    expect(exceptionRow(exceptionId)?.googleEventId).toBe(instanceId);
    const paths = fake.requests.filter((request) => request.method === 'PATCH').map((r) => r.path);
    expect(paths.some((requestPath) => requestPath.endsWith(`/events/${instanceId}`))).toBe(true);
  });

  it('"só este" sem horário mantém a data da ocorrência no Google (achado do spike P0)', async () => {
    // Na conta real, editar só o título da 2ª ocorrência mandava o início da série (a 1ª
    // ocorrência) e o Google movia a instância para lá.
    const id = seedSeries('series_1', true);
    const exceptionId = newId();
    handle.db
      .insert(eventExceptions)
      .values({
        id: exceptionId,
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        eventId: id,
        recurrenceAt: EVENT_START + DAY,
        kind: 'override',
        title: 'Só o título',
        status: 'confirmed',
        origin: 'local',
      })
      .run();
    expect(enqueue(id)).toBe(true);

    await runPush();
    const instanceId = `series_1_${new Date(EVENT_START + DAY)
      .toISOString()
      .replace(/[-:]/gu, '')
      .replace(/\.\d{3}Z$/u, 'Z')}`;
    const remote = fake.getEvent(PRIMARY, instanceId);
    expect(remote?.summary).toBe('Só o título');
    expect(Date.parse(remote?.start.dateTime ?? '')).toBe(EVENT_START + DAY);
    expect(Date.parse(remote?.end.dateTime ?? '')).toBe(EVENT_END + DAY);
  });

  it('404 na instância cai no modo autônomo: EXDATE mais evento próprio (2.8)', async () => {
    const id = seedSeries('series_1', false);
    const exceptionId = insertOverride(id, EVENT_START + DAY);
    expect(enqueue(id)).toBe(true);

    const outcome = await runPush();
    expect(outcome.pushed).toBe(1);
    const exception = exceptionRow(exceptionId);
    expect(exception?.googleEventId).not.toBeNull();
    const standalone = fake.getEvent(PRIMARY, exception?.googleEventId ?? 'nao-existe');
    expect(standalone).not.toBeNull();
    expect(privateProperties(standalone ?? null)['cupula_exception_of']).toBe('series_1');
    expect(privateProperties(standalone ?? null)['cupula_original_start']).toBe(
      String(EVENT_START + DAY),
    );
    const recurrence = fake.getEvent(PRIMARY, 'series_1')?.recurrence ?? [];
    expect(recurrence.some((line) => line.startsWith('EXDATE:'))).toBe(true);
    expect(pendingRows()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------
// Coalescência e isolamento (2.5, 3.1 e 6.6)
// ---------------------------------------------------------------------------------------

describe('fila como estado (2.5) e isolamento (6.6)', () => {
  it('duas edições seguidas viram uma linha pendente, e a exclusão muda a operação', () => {
    const id = insertLocalEvent({ title: 'Primeira versão' });
    expect(enqueue(id)).toBe(true);
    const first = pendingRows();
    expect(first).toHaveLength(1);
    const firstId = first[0]?.id;
    expect(first[0]?.operation).toBe('upsert');

    handle.db.update(events).set({ title: 'Segunda versão' }).where(eq(events.id, id)).run();
    expect(enqueue(id)).toBe(true);
    const second = pendingRows();
    expect(second).toHaveLength(1);
    expect(second[0]?.id).toBe(firstId);
    expect(second[0]?.attempts).toBe(0);

    handle.db
      .update(events)
      .set({ deletedAt: START, googleEventId: 'evt_nunca' })
      .where(eq(events.id, id))
      .run();
    expect(enqueue(id, 'delete')).toBe(true);
    const third = pendingRows();
    expect(third).toHaveLength(1);
    expect(third[0]?.operation).toBe('delete');
    expect(outboxRows()).toHaveLength(1);
  });

  it('conta de outro usuário não é tocada (6.6)', async () => {
    await expect(runPushWith(newId())).rejects.toThrow(/Conta do Google não encontrada/);
    expect(() =>
      push.enqueue(ctx, {
        accountId: newId(),
        calendarId: googleLocalCalendarId,
        eventId: insertLocalEvent(),
        operation: 'upsert',
      }),
    ).toThrow(/Conta do Google não encontrada/);
  });
});

async function runPushWith(otherAccountId: string): Promise<PushOutcome> {
  return push.pushOutbox(ctx, otherAccountId);
}

// ---------------------------------------------------------------------------------------
// Correções da revisão e da segurança no envio
// ---------------------------------------------------------------------------------------

describe('correções do envio (REV-3-01, 04, 05, 11 e 13)', () => {
  function seedSeries(seriesId: string): string {
    const id = insertLocalEvent({
      title: 'Diária',
      rrule: 'FREQ=DAILY;COUNT=3',
      googleEventId: seriesId,
      googleEtag: '"r1"',
    });
    fake.addSeries(PRIMARY, {
      id: seriesId,
      summary: 'Diária',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_END),
      recurrence: ['RRULE:FREQ=DAILY;COUNT=3'],
    });
    return id;
  }

  function insertOverride(
    seriesId: string,
    instant: number,
    title = 'Ocorrência alterada',
  ): string {
    const id = newId();
    handle.db
      .insert(eventExceptions)
      .values({
        id,
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        eventId: seriesId,
        recurrenceAt: instant,
        kind: 'override',
        startAt: instant,
        endAt: instant + 3_600_000,
        allDay: false,
        title,
        timeZone: TZ,
        status: 'confirmed',
        origin: 'local',
      })
      .run();
    return id;
  }

  function compactUtc(instant: number): string {
    return new Date(instant)
      .toISOString()
      .replace(/[-:]/gu, '')
      .replace(/\.\d{3}Z$/u, 'Z');
  }

  function patchRequests(): FakeRequest[] {
    return fake.requests.filter((request) => request.method === 'PATCH');
  }

  it('REV-3-01: série editada para não repetir limpa a recurrence no Google', async () => {
    const id = seedSeries('series_1');
    const exceptionId = insertOverride(id, EVENT_START + DAY);
    // O dono desmarca a repetição na Cúpula (`events.update` com `rrule: null`).
    handle.db.update(events).set({ rrule: null }).where(eq(events.id, id)).run();
    expect(enqueue(id)).toBe(true);

    const outcome = await runPush();
    expect(outcome.pushed).toBe(1);
    expect(outcome.errors).toBe(0);

    const masterPatch = patchRequests().find((request) =>
      request.path.endsWith('/events/series_1'),
    );
    expect(masterPatch).toBeDefined();
    // `recurrence: []` é o que limpa a regra: `PATCH` sem o campo preservaria a antiga.
    const masterBody = masterPatch === undefined ? {} : requestJson(masterPatch);
    expect(masterBody).toMatchObject({ recurrence: [] });
    expect(fake.getEvent(PRIMARY, 'series_1')?.recurrence ?? []).toEqual([]);
    // As exceções da série deixaram de existir junto com a regra.
    expect(exceptionRow(exceptionId)?.deletedAt).not.toBeNull();
    // A puxada seguinte não encontra regra nenhuma e nada volta para a fila.
    expect(enqueue(id)).toBe(false);
    expect(pendingRows()).toHaveLength(0);
  });

  it('REV-3-04: 410 na instância cai no modo autônomo em vez de erro permanente', async () => {
    const id = seedSeries('series_1');
    const instant = EVENT_START + DAY;
    const exceptionId = insertOverride(id, instant);
    const instanceId = `series_1_${compactUtc(instant)}`;
    expect(enqueue(id)).toBe(true);
    // Só o `PATCH` da instância recebe 410; o da série passa.
    fake.failNext({ status: 410, reason: 'deleted', method: 'PATCH', pathIncludes: instanceId });

    const outcome = await runPush();

    expect(outcome.errors).toBe(0);
    expect(outcome.pushed).toBe(1);
    const exception = exceptionRow(exceptionId);
    expect(exception?.googleEventId).not.toBeNull();
    expect(exception?.googleEventId).not.toBe(instanceId);
    expect(pendingRows()).toHaveLength(0);
  });

  it('REV-3-05: 412 de ocorrência com o Google mais recente registra conflito e o remoto vence', async () => {
    const id = seedSeries('series_1');
    const instant = EVENT_START + DAY;
    const exceptionId = insertOverride(id, instant);
    const instanceId = `series_1_${compactUtc(instant)}`;
    // A exceção local já conhece a instância, com `etag` velho: o `PATCH` vai bater em 412.
    handle.db
      .update(eventExceptions)
      .set({ googleEventId: instanceId, googleEtag: '"r0"' })
      .where(eq(eventExceptions.id, exceptionId))
      .run();
    fake.addException(PRIMARY, 'series_1', {
      originalStartTime: fakeTime(instant),
      status: 'confirmed',
      summary: 'Versão antiga',
      start: fakeTime(instant),
      end: fakeTime(instant + 3_600_000),
    });
    // O Google edita a ocorrência depois da última sincronização.
    fake.advance(60_000);
    const token = fake.getTokens().access.at(-1) ?? '';
    const patched = await fetch(
      `${fake.endpoints.api}/calendars/${encodeURIComponent(PRIMARY)}/events/${encodeURIComponent(instanceId)}`,
      {
        method: 'PATCH',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ summary: 'Google mudou a ocorrência' }),
      },
    );
    expect(patched.status).toBe(200);
    expect(enqueue(id)).toBe(true);

    const outcome = await runPush();

    expect(outcome.conflicts).toBe(1);
    const registered = conflictList()[0];
    expect(registered).toMatchObject({
      winner: 'remote',
      reason: 'precondition_failed',
      eventId: id,
    });
    expect(registered?.fields).toContain('title');
    expect(exceptionRow(exceptionId)?.title).toBe('Google mudou a ocorrência');
    expect(pendingRows()).toHaveLength(0);
  });

  it('REV-3-11: erro permanente de item chama o aviso uma vez por código', async () => {
    const codes: string[] = [];
    const reporting = createGooglePushService(core, {
      accessToken: () => Promise.resolve(FAKE_GOOGLE_ACCESS_TOKEN),
      endpoints: fake.endpoints,
      conflicts,
      random: () => 0.5,
      onItemError: (_ctx, code) => codes.push(code),
    });
    const id = insertLocalEvent({ title: 'Item inválido' });
    reporting.enqueue(ctx, {
      accountId,
      calendarId: googleLocalCalendarId,
      eventId: id,
      operation: 'upsert',
    });
    fake.failNext({ status: 400, reason: 'invalid' });

    const outcome = await reporting.pushOutbox(ctx, accountId);

    expect(outcome.errors).toBe(1);
    expect(codes).toEqual(['invalid_request']);
  });

  it('REV-3-13: 409 duplicate sem o iCalUID esperado não adota outro evento nem faz PATCH', async () => {
    const other: RemoteEvent = {
      id: 'evt_de_terceiro',
      etag: '"r9"',
      updated: '2026-11-16T12:00:00Z',
      status: 'confirmed',
      eventType: 'default',
      summary: 'Evento de terceiro',
      description: null,
      location: null,
      hangoutLink: null,
      start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: TZ },
      end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: TZ },
      recurrence: null,
      recurringEventId: null,
      originalStartTime: null,
      reminders: null,
      iCalUID: 'outro@exemplo.local',
      extendedProperties: null,
    };
    let patchCalls = 0;
    const client: GoogleCalendarClient = {
      listCalendars: () => Promise.reject(new Error('não usado')),
      listEvents: () =>
        Promise.resolve({ items: [other], nextPageToken: null, nextSyncToken: null }),
      getEvent: () => Promise.resolve(null),
      insertEvent: () =>
        Promise.reject(new GoogleApiError('invalid_request', { status: 409, reason: 'duplicate' })),
      patchEvent: () => {
        patchCalls += 1;
        return Promise.reject(new Error('não deveria fazer PATCH'));
      },
      deleteEvent: () => Promise.reject(new Error('não usado')),
      listInstances: () => Promise.resolve([]),
    };
    const isolated = createGooglePushService(core, {
      accessToken: () => Promise.resolve(FAKE_GOOGLE_ACCESS_TOKEN),
      client,
      conflicts,
      random: () => 0.5,
    });
    const id = insertLocalEvent({ title: 'Sem par no Google' });
    isolated.enqueue(ctx, {
      accountId,
      calendarId: googleLocalCalendarId,
      eventId: id,
      operation: 'upsert',
    });

    const outcome = await isolated.pushOutbox(ctx, accountId);

    expect(patchCalls).toBe(0);
    expect(outcome.errors).toBe(1);
    expect(eventRow(id)?.googleEventId).toBeNull();
    expect(pendingRows()).toHaveLength(0);
    expect(outboxRows()[0]?.lastErrorCode).toBe('invalid_request');
  });
});
