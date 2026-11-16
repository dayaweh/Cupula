import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GOOGLE_LIMITS, LIMITS } from '@cupula/contracts';
import type { EventScope } from '@cupula/contracts';
import {
  activityLog,
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendarOutbox,
  calendars,
  events,
  newId,
  softDelete,
} from '@cupula/db';
import type { CalendarEvent as EventRow, DatabaseHandle } from '@cupula/db';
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
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError } from '../errors.ts';
import { createGoogleCalendarClient } from '../google/client.ts';
import { exchangeCode } from '../google/oauth.ts';
import { importRecurrence } from '../google/recurrence-map.ts';
import type { MirrorReason } from '../google/recurrence-map.ts';
import { cleanup, openVault, rawHandle, START } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createGooglePushService } from './google-sync-push.ts';
import type { GooglePushService } from './google-sync-push.ts';
import { createMirrorLookup } from './google-jobs.ts';
import { createGoogleMirrorService, mirrorWindow } from './google-mirror.ts';
import type { GoogleMirrorService } from './google-mirror.ts';

/**
 * Espelho de série do Google fora da gramática fechada (contrato da fase 3, 2.8, 2.10, 3.4,
 * 4.5 e tarefa B5; aceite: motivo por família, janela e tetos, ocorrência editável/apagável
 * pela fila do B4 e `409` nos escopos de série).
 *
 * O servidor falso do Google (B0) é o único interlocutor: nenhum teste abre socket para fora
 * de `127.0.0.1`. O falso **não expande RRULE**; as ocorrências materializadas vêm das
 * exceções/instâncias criadas por fixture (6.9), que é exatamente o que o espelho lê.
 */

const PRIMARY = 'ana@example.com';
const TZ = 'America/Sao_Paulo';
const DAY = 86_400_000;
const HOUR = 3_600_000;

let fake: GoogleFakeServer;
let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let accountId: string;
let localCalendarId: string;
let accountCalendarId: string;
let push: GooglePushService;
let mirror: GoogleMirrorService;

beforeEach(async () => {
  fake = await startGoogleFakeServer();
  fake.addCalendar({ id: PRIMARY, summary: 'Ana', primary: true });
  env = await openVault();
  ctx = env.ctx;
  fake.setNow(env.clock.now());
  // O relógio dos testes anda em dias; o token de fixture precisa durar a rodada inteira.
  fake.setAccessTokenTtl(365 * DAY);
  await issueAccessToken();

  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-mirror')),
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
      accountEmail: PRIMARY,
      status: 'connected',
      // O envio do B4 exige cipher presente; o token do teste é injetado no serviço.
      refreshTokenCipher: 'fixture-cipher', // scan-secrets: allow (cifra fictícia)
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
      name: 'Ana (Google)',
      palette: 'blue',
      position: 1,
      origin: 'google',
      googleCalendarId: PRIMARY,
    })
    .run();

  accountCalendarId = newId();
  handle.db
    .insert(calendarAccountCalendars)
    .values({
      id: accountCalendarId,
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      accountId,
      googleCalendarId: PRIMARY,
      localCalendarId,
      summary: 'Ana',
      accessRole: 'owner',
      isPrimary: true,
      isSelected: true,
    })
    .run();

  push = createGooglePushService(core, {
    accessToken: () => Promise.resolve(FAKE_GOOGLE_ACCESS_TOKEN),
    endpoints: fake.endpoints,
  });
  mirror = createGoogleMirrorService(core, {
    client: createGoogleCalendarClient({ endpoints: fake.endpoints }),
    tokens: { accessToken: () => Promise.resolve(FAKE_GOOGLE_ACCESS_TOKEN) },
    outbox: push,
  });
  fake.clearRequests();
});

afterEach(async () => {
  handle.close();
  cleanup();
  await fake.close();
});

// ---------------------------------------------------------------------------------------
// Auxiliares
// ---------------------------------------------------------------------------------------

/** Emite o access token de fixture pelo fluxo real do falso (`authorization_code` + PKCE). */
async function issueAccessToken(): Promise<void> {
  const codeVerifier = 'm'.repeat(43);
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

function fakeTime(instant: number): { dateTime: string; timeZone: string } {
  return { dateTime: new Date(instant).toISOString(), timeZone: TZ };
}

interface SeriesFixture {
  readonly id: string;
}

function addSeries(startAt = START + DAY, summary = 'Plantão'): SeriesFixture {
  const created = fake.addSeries(PRIMARY, {
    summary,
    start: fakeTime(startAt),
    end: fakeTime(startAt + HOUR),
    recurrence: ['RRULE:FREQ=HOURLY'],
  });
  return { id: created.id };
}

function addOccurrence(seriesId: string, startAt: number, summary?: string): string {
  const created = fake.addException(PRIMARY, seriesId, {
    originalStartTime: fakeTime(startAt),
    status: 'confirmed',
    ...(summary === undefined ? {} : { summary }),
    start: fakeTime(startAt),
    end: fakeTime(startAt + HOUR),
  });
  return created.id;
}

function register(
  googleEventId: string,
  reason: MirrorReason,
  input: { summary?: string; ruleText?: string } = {},
): void {
  mirror.onUnsupportedSeries(ctx, {
    accountId,
    localCalendarId,
    googleCalendarId: PRIMARY,
    googleEventId,
    summary: input.summary ?? 'Série do Google',
    reason,
    ruleText: input.ruleText ?? 'RRULE:FREQ=HOURLY',
  });
}

function seriesRow(googleEventId: string) {
  const row = handle.db
    .select()
    .from(calendarMirrorSeries)
    .where(
      and(
        eq(calendarMirrorSeries.userId, ctx.userId),
        eq(calendarMirrorSeries.calendarId, localCalendarId),
        eq(calendarMirrorSeries.googleEventId, googleEventId),
      ),
    )
    .get();
  if (row === undefined) {
    throw new Error(`a série ${googleEventId} não foi registrada`);
  }
  return row;
}

/** Quantas linhas de `calendar_mirror_series` o histórico registrou (não desfazível). */
function mirrorActivityCount(): number {
  return handle.db
    .select()
    .from(activityLog)
    .where(
      and(eq(activityLog.userId, ctx.userId), eq(activityLog.entityType, 'calendar_mirror_series')),
    )
    .all().length;
}

function occurrenceRows(googleSeriesId: string): EventRow[] {
  return handle.db
    .select()
    .from(events)
    .where(
      and(
        eq(events.userId, ctx.userId),
        eq(events.calendarId, localCalendarId),
        eq(events.googleRecurringEventId, googleSeriesId),
      ),
    )
    .orderBy(events.startAt)
    .all();
}

function occurrenceRow(googleEventId: string): EventRow {
  const row = handle.db
    .select()
    .from(events)
    .where(and(eq(events.userId, ctx.userId), eq(events.googleEventId, googleEventId)))
    .get();
  if (row === undefined) {
    throw new Error(`a ocorrência ${googleEventId} não foi materializada`);
  }
  return row;
}

function reasonOf(recurrence: readonly string[]): MirrorReason {
  const imported = importRecurrence({
    recurrence,
    allDay: false,
    timeZone: TZ,
    now: START,
  });
  if (imported.kind !== 'mirror') {
    throw new Error('a fixture deveria cair no espelho');
  }
  return imported.reason;
}

function tooManyExceptionLines(): string[] {
  return [
    'RRULE:FREQ=DAILY',
    ...Array.from({ length: LIMITS.eventExceptions + 3 }, () => 'EXDATE;VALUE=DATE:20260101'),
  ];
}

// ---------------------------------------------------------------------------------------
// Motivo por família de regra
// ---------------------------------------------------------------------------------------

describe('motivo do espelho por família de regra (2.8)', () => {
  it('guarda o reason fechado que a gramática recusou, para cada família', () => {
    const families: Array<{ id: string; recurrence: string[]; reason: MirrorReason }> = [
      { id: 'evt_freq', recurrence: ['RRULE:FREQ=HOURLY'], reason: 'unsupported_freq' },
      {
        id: 'evt_parts',
        recurrence: ['RRULE:FREQ=DAILY;BYHOUR=9'],
        reason: 'unsupported_parts',
      },
      {
        id: 'evt_count',
        recurrence: ['RRULE:FREQ=DAILY;COUNT=600'],
        reason: 'too_many',
      },
      {
        id: 'evt_interval',
        recurrence: ['RRULE:FREQ=DAILY;INTERVAL=400'],
        reason: 'too_many',
      },
      {
        id: 'evt_multi',
        recurrence: ['RRULE:FREQ=DAILY', 'RRULE:FREQ=WEEKLY'],
        reason: 'multi_rule',
      },
      {
        id: 'evt_exrule',
        recurrence: ['RRULE:FREQ=DAILY', 'EXRULE:FREQ=WEEKLY'],
        reason: 'exrule',
      },
      {
        id: 'evt_exceptions',
        recurrence: tooManyExceptionLines(),
        reason: 'too_many_exceptions',
      },
    ];

    for (const family of families) {
      expect(reasonOf(family.recurrence)).toBe(family.reason);
      register(family.id, family.reason);
      expect(seriesRow(family.id).reason).toBe(family.reason);
    }

    // O texto cru fica na linha para diagnóstico, mas não no histórico (2.8 e 6.4).
    const entries = handle.db
      .select()
      .from(activityLog)
      .where(
        and(
          eq(activityLog.userId, ctx.userId),
          eq(activityLog.entityType, 'calendar_mirror_series'),
        ),
      )
      .all();
    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      expect(entry.beforeJson).toBeNull();
      expect(entry.afterJson).toBeNull();
    }
  });

  it('trunca o nome e o texto cru nos tetos da tabela', () => {
    register('evt_long', 'unsupported_parts', {
      summary: 'S'.repeat(500),
      ruleText: 'R'.repeat(4_000),
    });
    const row = seriesRow('evt_long');
    expect(row.summary).toHaveLength(200);
    expect(row.ruleText).toHaveLength(2_000);
  });

  it('respeita o teto de 20 séries por conta e atualiza a existente sem gastar vaga', () => {
    register('evt_cap_first', 'unsupported_freq');
    for (let index = 1; index < GOOGLE_LIMITS.unsupportedSeries; index += 1) {
      register(`evt_cap_${index}`, 'unsupported_freq');
    }
    // 21ª série: fica fora, sem derrubar nada.
    register('evt_cap_overflow', 'unsupported_freq');

    const rows = handle.db
      .select()
      .from(calendarMirrorSeries)
      .where(
        and(
          eq(calendarMirrorSeries.userId, ctx.userId),
          eq(calendarMirrorSeries.accountId, accountId),
        ),
      )
      .all();
    expect(rows).toHaveLength(GOOGLE_LIMITS.unsupportedSeries);
    expect(rows.some((row) => row.googleEventId === 'evt_cap_overflow')).toBe(false);

    // Reencontrar a mesma série atualiza o diagnóstico e continua em 20.
    register('evt_cap_first', 'unsupported_freq', { summary: 'Nome novo' });
    expect(seriesRow('evt_cap_first').summary).toBe('Nome novo');
  });
});

// ---------------------------------------------------------------------------------------
// Janela e tetos
// ---------------------------------------------------------------------------------------

describe('janela materializada e tetos (2.8 e SEG-2-01)', () => {
  it('materializa no máximo 50 ocorrências da janela de 7 atrás a 120 à frente', async () => {
    const series = addSeries();
    for (let index = 0; index < 60; index += 1) {
      addOccurrence(series.id, START + DAY + index * HOUR);
    }
    register(series.id, 'unsupported_freq');
    fake.clearRequests();

    const outcome = await mirror.refreshSeries(ctx, seriesRow(series.id).id, {
      // Pedir acima do contrato não aumenta o teto.
      maxOccurrences: 500,
    });

    expect(outcome.error).toBeNull();
    expect(outcome.occurrences).toBe(GOOGLE_LIMITS.mirrorOccurrences);
    expect(outcome.removed).toBe(0);
    expect(outcome.window).toEqual(mirrorWindow(START));

    const rows = occurrenceRows(series.id).filter((row) => row.deletedAt === null);
    expect(rows).toHaveLength(GOOGLE_LIMITS.mirrorOccurrences);
    for (const row of rows) {
      expect(row.origin).toBe('google');
      expect(row.rrule).toBeNull();
      expect(row.googleRecurringEventId).toBe(series.id);
      expect(row.googleEventId?.startsWith(`${series.id}_`)).toBe(true);
      expect(row.googleSyncHash).not.toBeNull();
    }

    const stored = seriesRow(series.id);
    expect(stored.expandedFrom).toBe(START - GOOGLE_LIMITS.mirrorDaysBack * DAY);
    expect(stored.expandedTo).toBe(START + GOOGLE_LIMITS.mirrorDaysAhead * DAY);
    expect(stored.lastExpandedAt).toBe(START);

    const request = fake.requests.find((entry) => entry.path.endsWith('/instances'));
    expect(request).toBeDefined();
    expect(request?.query['maxResults']).toBe(String(GOOGLE_LIMITS.mirrorOccurrences));
    expect(request?.query['timeMin']).toBe(
      new Date(START - GOOGLE_LIMITS.mirrorDaysBack * DAY).toISOString(),
    );
    expect(request?.query['timeMax']).toBe(
      new Date(START + GOOGLE_LIMITS.mirrorDaysAhead * DAY).toISOString(),
    );
  });

  it('renova a janela quando o tempo anda: remove a antiga e materializa a nova', async () => {
    const series = addSeries();
    const oldRemoteId = addOccurrence(series.id, START + DAY);
    register(series.id, 'unsupported_freq');
    await mirror.refreshSeries(ctx, seriesRow(series.id).id);
    expect(occurrenceRows(series.id).filter((row) => row.deletedAt === null)).toHaveLength(1);

    env.clock.advance(10 * DAY);
    fake.setNow(env.clock.now());
    const newStart = env.clock.now() + DAY;
    const newRemoteId = addOccurrence(series.id, newStart);

    const outcome = await mirror.refreshSeries(ctx, seriesRow(series.id).id);
    const now = env.clock.now();
    expect(outcome.occurrences).toBe(1);
    expect(outcome.removed).toBe(1);
    expect(outcome.window).toEqual(mirrorWindow(now));

    const oldRow = occurrenceRow(oldRemoteId);
    expect(oldRow.deletedAt).not.toBeNull();
    const newRow = occurrenceRow(newRemoteId);
    expect(newRow.deletedAt).toBeNull();
    expect(newRow.startAt).toBe(newStart);

    const stored = seriesRow(series.id);
    expect(stored.expandedFrom).toBe(now - GOOGLE_LIMITS.mirrorDaysBack * DAY);
    expect(stored.expandedTo).toBe(now + GOOGLE_LIMITS.mirrorDaysAhead * DAY);
    expect(stored.lastExpandedAt).toBe(now);
  });

  it('não sobrescreve nem apaga ocorrência com envio pendente na fila (S23)', async () => {
    const series = addSeries();
    const remoteId = addOccurrence(series.id, START + DAY);
    register(series.id, 'unsupported_freq');
    await mirror.refreshSeries(ctx, seriesRow(series.id).id);
    const local = occurrenceRow(remoteId);

    const now = env.clock.now();
    handle.db
      .insert(calendarOutbox)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        accountId,
        calendarId: localCalendarId,
        eventId: local.id,
        operation: 'upsert',
        attempts: 0,
        nextAttemptAt: now,
      })
      .run();

    env.clock.advance(30 * DAY);
    fake.setNow(env.clock.now());
    const outcome = await mirror.refreshSeries(ctx, seriesRow(series.id).id);

    expect(outcome.occurrences).toBe(0);
    expect(outcome.removed).toBe(0);
    expect(outcome.skipped).toBe(1);
    const kept = occurrenceRow(remoteId);
    expect(kept.deletedAt).toBeNull();
    expect(kept.title).toBe(local.title);
  });

  it('calendário desmarcado para de puxar ocorrências e a rodada respeita o prazo', async () => {
    const series = addSeries();
    addOccurrence(series.id, START + DAY);
    register(series.id, 'unsupported_freq');
    fake.clearRequests();

    handle.db
      .update(calendarAccountCalendars)
      .set({ isSelected: false })
      .where(eq(calendarAccountCalendars.id, accountCalendarId))
      .run();
    const skipped = await mirror.refreshSeries(ctx, seriesRow(series.id).id);
    expect(skipped.occurrences).toBe(0);
    expect(fake.requests).toHaveLength(0);

    handle.db
      .update(calendarAccountCalendars)
      .set({ isSelected: true })
      .where(eq(calendarAccountCalendars.id, accountCalendarId))
      .run();
    const budget = await mirror.refreshMirrors(ctx, accountId, { deadline: ctx.now() });
    expect(budget.exhausted).toBe(true);
    expect(budget.series).toBe(0);
    expect(fake.requests).toHaveLength(0);
  });

  it('segue com as outras séries quando uma falha, gravando o código por série', async () => {
    const good = addSeries(START + DAY, 'Boa');
    addOccurrence(good.id, START + DAY);
    register(good.id, 'unsupported_freq');
    register('evt_that_does_not_exist', 'unsupported_freq');

    const result = await mirror.refreshMirrors(ctx, accountId);

    expect(result.series).toBe(2);
    expect(result.occurrences).toBe(1);
    expect(result.exhausted).toBe(false);
    expect(seriesRow(good.id).lastErrorCode).toBeNull();
    expect(seriesRow(good.id).lastExpandedAt).toBe(START);
    // REV-3-07: série que sumiu no Google (404 de `instances`) sai de cena — tombstone da
    // linha e das cópias — em vez de repetir o erro para sempre.
    expect(result.errors).toBe(0);
    const retired = seriesRow('evt_that_does_not_exist');
    expect(retired.deletedAt).not.toBeNull();
    expect(mirrorActivityCount()).toBeGreaterThan(0);
  });

  it('erro transitório fica no código por série e a rodada segue (4.5)', async () => {
    const flaky = addSeries(START + 2 * DAY, 'Instável');
    register(flaky.id, 'unsupported_freq');
    fake.failNext({ status: 500 });

    const result = await mirror.refreshMirrors(ctx, accountId);

    expect(result.errors).toBe(1);
    expect(seriesRow(flaky.id).lastErrorCode).toBe('server_error');
  });

  it('REV-3-07: série que volta a caber na gramática sai do espelho sem duplicar', async () => {
    const series = addSeries();
    const first = addOccurrence(series.id, START + DAY);
    const second = addOccurrence(series.id, START + 2 * DAY);
    register(series.id, 'unsupported_freq');
    await mirror.refreshSeries(ctx, seriesRow(series.id).id);
    expect(occurrenceRow(first).deletedAt).toBeNull();
    expect(occurrenceRow(second).deletedAt).toBeNull();

    // A ocorrência `second` tem edição local pendente: o tombstone do espelho não a apaga.
    handle.db
      .update(events)
      .set({ title: 'Editada na Cúpula', deletedAt: null })
      .where(eq(events.id, occurrenceRow(second).id))
      .run();
    expect(
      push.enqueue(ctx, {
        accountId,
        calendarId: localCalendarId,
        eventId: occurrenceRow(second).id,
        operation: 'upsert',
      }),
    ).toBe(true);

    mirror.onSupportedSeries(ctx, {
      accountId,
      localCalendarId,
      googleEventId: series.id,
    });

    // A série virou evento normal na puxada: a linha de espelho e as cópias saem de cena.
    expect(seriesRow(series.id).deletedAt).not.toBeNull();
    expect(occurrenceRow(first).deletedAt).not.toBeNull();
    expect(occurrenceRow(second).deletedAt).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// Ocorrência editável e apagável pela fila do B4
// ---------------------------------------------------------------------------------------

describe('ocorrência espelho na fila de saída (I16 e B4)', () => {
  it('edita e apaga a instância no Google pelo outbox', async () => {
    // Caminho de produção (2.5): `EventsService` resolve o espelho pelo lookup e enfileira no
    // envio. É o mesmo par que a fiação da B6 usa — sem método só de teste (REV-3-16).
    const lookup = createMirrorLookup(core);
    function enqueueThroughHook(eventId: string, operation: 'upsert' | 'delete'): boolean {
      const mirrorRef = lookup.findMirror(ctx.userId, localCalendarId);
      if (mirrorRef === null) {
        return false;
      }
      return push.enqueue(ctx, {
        accountId: mirrorRef.accountId,
        calendarId: mirrorRef.calendarId,
        eventId,
        operation,
      });
    }

    const series = addSeries();
    const remoteId = addOccurrence(series.id, START + DAY);
    register(series.id, 'unsupported_freq');
    await mirror.refreshSeries(ctx, seriesRow(series.id).id);
    const local = occurrenceRow(remoteId);

    const now = env.clock.now();
    core.mutate(
      ctx,
      {
        action: 'update',
        entityType: 'event',
        entityId: local.id,
        summary: 'Edição local de teste',
      },
      () => {
        handle.db
          .update(events)
          .set({ title: 'Editada na Cúpula', revision: local.revision + 1, updatedAt: now })
          .where(and(eq(events.userId, ctx.userId), eq(events.id, local.id)))
          .run();
      },
    );
    expect(enqueueThroughHook(local.id, 'upsert')).toBe(true);
    const edited = await push.pushOutbox(ctx, accountId);
    expect(edited.pushed).toBeGreaterThanOrEqual(1);
    expect(fake.getEvent(PRIMARY, remoteId)?.summary).toBe('Editada na Cúpula');

    const afterEdit = occurrenceRow(remoteId);
    core.mutate(
      ctx,
      {
        action: 'delete',
        entityType: 'event',
        entityId: afterEdit.id,
        summary: 'Exclusão local de teste',
      },
      () => {
        handle.db
          .update(events)
          .set(softDelete(now))
          .where(and(eq(events.userId, ctx.userId), eq(events.id, afterEdit.id)))
          .run();
      },
    );
    expect(enqueueThroughHook(afterEdit.id, 'delete')).toBe(true);
    await push.pushOutbox(ctx, accountId);
    expect(fake.getEvent(PRIMARY, remoteId)).toBeNull();

    // Evento em calendário local não tem espelho: o lookup devolve nulo e nada é enfileirado.
    const localCalendar = newId();
    handle.db
      .insert(calendars)
      .values({
        id: localCalendar,
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        name: 'Pessoal',
        palette: 'blue',
        position: 2,
        origin: 'local',
      })
      .run();
    const localOnly = newId();
    handle.db
      .insert(events)
      .values({
        id: localOnly,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        calendarId: localCalendar,
        title: 'Evento local',
        allDay: false,
        startAt: START,
        endAt: START + HOUR,
        timeZone: TZ,
        rrule: null,
        status: 'confirmed',
        revision: 1,
        origin: 'local',
      })
      .run();
    expect(lookup.findMirror(ctx.userId, localCalendar)).toBeNull();
  });

  it('seriesOfEvent reconhece a ocorrência; evento comum não é espelho', async () => {
    const series = addSeries();
    const remoteId = addOccurrence(series.id, START + DAY);
    register(series.id, 'unsupported_freq');
    await mirror.refreshSeries(ctx, seriesRow(series.id).id);

    const local = occurrenceRow(remoteId);
    expect(mirror.seriesOfEvent(ctx, local.id)?.googleEventId).toBe(series.id);

    const localOnly = newId();
    handle.db
      .insert(events)
      .values({
        id: localOnly,
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        calendarId: localCalendarId,
        title: 'Evento local',
        allDay: false,
        startAt: START,
        endAt: START + HOUR,
        timeZone: TZ,
        rrule: null,
        status: 'confirmed',
        revision: 1,
        origin: 'local',
      })
      .run();
    expect(mirror.seriesOfEvent(ctx, localOnly)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// Escopos de série
// ---------------------------------------------------------------------------------------

describe('escopos de série numa série espelho (2.8)', () => {
  it('aceita "só este" e recusa "este e os próximos" e "toda a série" com 409', async () => {
    const series = addSeries();
    const remoteId = addOccurrence(series.id, START + DAY);
    register(series.id, 'unsupported_freq');
    await mirror.refreshSeries(ctx, seriesRow(series.id).id);
    const local = occurrenceRow(remoteId);

    expect(() => {
      mirror.assertScopeEditable(ctx, local.id, 'this');
    }).not.toThrow();

    for (const scope of ['following', 'all'] satisfies EventScope[]) {
      let failure: unknown;
      try {
        mirror.assertScopeEditable(ctx, local.id, scope);
      } catch (error) {
        failure = error;
      }
      expect(failure).toBeInstanceOf(ConflictError);
      if (failure instanceof ConflictError) {
        expect(failure.code).toBe('conflict');
        expect(failure.message).toContain('edite a série no Google');
      }
    }
  });

  it('não interfere em evento fora do espelho', () => {
    const localOnly = newId();
    handle.db
      .insert(events)
      .values({
        id: localOnly,
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        calendarId: localCalendarId,
        title: 'Evento local',
        allDay: false,
        startAt: START,
        endAt: START + HOUR,
        timeZone: TZ,
        rrule: null,
        status: 'confirmed',
        revision: 1,
        origin: 'local',
      })
      .run();
    for (const scope of ['this', 'following', 'all'] satisfies EventScope[]) {
      expect(() => {
        mirror.assertScopeEditable(ctx, localOnly, scope);
      }).not.toThrow();
    }
  });
});
