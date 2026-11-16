import path from 'node:path';
import { and, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GOOGLE_LIMITS } from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarOauthStates,
  calendarOutbox,
  calendarSyncConflicts,
  calendars,
  events,
  notifications,
} from '@cupula/db';
import type { CalendarEvent, DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  FAKE_GOOGLE_REDIRECT_URI,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type {
  FakeEventResource,
  GoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError } from '../errors.ts';
import { cleanup, openVault, rawHandle, START } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createReminderHorizonJob } from './reminder-horizon.ts';
import {
  createGoogleOutboxPruneJob,
  createGoogleSyncPollJob,
  GOOGLE_SYNC_POLL_JOB_KIND,
} from './google-jobs.ts';
import { createServices } from './index.ts';
import type { Services } from './index.ts';

/**
 * Integração da fase 3 de ponta a ponta (contrato, seções 2.14, 4.3, 4.5 e 6.8; tarefa B6):
 * I12–I21 do lado do domínio e S26.
 *
 * O fluxo é o de produção, sem atalho: `beginConnect`/`completeConnect` pelo servidor falso
 * (PKCE de verdade), escolha de calendário criando o espelho local, e o motor rodando pelo
 * `syncNow`/`runOnce` com o cache de access token. Nenhum socket sai de `127.0.0.1` (6.9).
 */

const TOKENS_KEY = Buffer.alloc(32, 7);
const PRIMARY = 'ana@example.com';
const WORK = 'trabalho';
const TZ = 'America/Sao_Paulo';
const HOUR = 3_600_000;
const EVENT_START = START + 2 * HOUR;
const EVENT_END = EVENT_START + HOUR;

let fake: GoogleFakeServer;
let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let services: Services;

beforeEach(async () => {
  fake = await startGoogleFakeServer({ startAt: START });
  fake.addCalendar({ id: PRIMARY, summary: 'Ana', primary: true });
  fake.addCalendar({ id: WORK, summary: 'Trabalho' });

  env = await openVault();
  ctx = env.ctx;
  fake.setNow(env.clock.now());
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-google-integracao')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    now: env.clock.now,
  });
  services = createServices(core, {
    tokensKey: TOKENS_KEY,
    redirectUri: FAKE_GOOGLE_REDIRECT_URI,
    clientId: FAKE_GOOGLE_CLIENT_ID,
    clientSecret: FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (fixture do servidor falso)
    endpoints: fake.endpoints,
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

function fakeTime(instant: number): { dateTime: string; timeZone: string } {
  return { dateTime: new Date(instant).toISOString(), timeZone: TZ };
}

/** Conecta pelo fluxo real (PKCE conferido pelo falso) e conclui pelo `state`. */
async function connect(): Promise<void> {
  const started = services.googleAccounts.beginConnect(ctx);
  const authorization = await fetch(started.authorizationUrl, { redirect: 'manual' });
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
  await expect(services.googleAccounts.completeConnect({ code, state })).resolves.toBe('conectado');
}

/** Escolhe os calendários informados; a lista precisa conter todos os da conta (2.9). */
async function select(selected: readonly string[]): Promise<void> {
  const list = await services.googleAccounts.listCalendars(ctx);
  services.googleAccounts.setSelection(ctx, {
    items: list.items.map((item) => ({
      googleCalendarId: item.googleCalendarId,
      isSelected: selected.includes(item.googleCalendarId),
    })),
  });
}

/** Uma rodada, sem passar pela trava de 10 s do botão. */
async function runRound(): Promise<Awaited<ReturnType<Services['googleSync']['runOnce']>>> {
  return await services.googleSync.runOnce(ctx, { trigger: 'manual' });
}

function localEventByTitle(title: string): CalendarEvent {
  const row = core.db
    .select()
    .from(events)
    .where(and(eq(events.userId, ctx.userId), eq(events.title, title)))
    .get();
  if (row === undefined) {
    throw new Error(`o evento "${title}" não foi importado.`);
  }
  return row;
}

function pendingOutbox(): number {
  return core.db
    .select({ id: calendarOutbox.id })
    .from(calendarOutbox)
    .where(and(eq(calendarOutbox.userId, ctx.userId), isNull(calendarOutbox.doneAt)))
    .all().length;
}

/** `PATCH` no servidor falso, como se o dono tivesse editado o evento no Google. */
async function patchRemote(calendarId: string, eventId: string, body: unknown): Promise<void> {
  const token = fake.getTokens().access.at(-1);
  if (token === undefined) {
    throw new Error('o servidor falso não emitiu access token.');
  }
  const response = await fetch(
    `${fake.endpoints.api}/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  expect(response.status).toBe(200);
}

function addRemoteEvent(input: {
  readonly summary: string;
  readonly reminderMinutes?: readonly number[];
}): FakeEventResource {
  return fake.addEvent(PRIMARY, {
    summary: input.summary,
    start: fakeTime(EVENT_START),
    end: fakeTime(EVENT_END),
    ...(input.reminderMinutes === undefined
      ? {}
      : {
          reminders: {
            useDefault: false,
            overrides: input.reminderMinutes.map((minutes) => ({ method: 'popup', minutes })),
          },
        }),
  });
}

async function prepareMirrors(): Promise<void> {
  await connect();
  await select([PRIMARY, WORK]);
}

// ---------------------------------------------------------------------------------------
// I12 — feed, Início (mesma porta do feed) e busca
// ---------------------------------------------------------------------------------------

describe('I12: evento importado no feed e na busca', () => {
  it('aparece na agenda com meta.origin=google e é achado pelo título', async () => {
    await prepareMirrors();
    const remote = addRemoteEvent({ summary: 'Reunião de planejamento' });
    const result = await runRound();
    expect(result.pulled).toBe(1);

    const feed = services.agenda.feed(ctx, {
      from: EVENT_START - HOUR,
      to: EVENT_END + HOUR,
      limit: 50,
    });
    const item = feed.items.find((entry) => entry.title === 'Reunião de planejamento');
    expect(item).toMatchObject({ kind: 'event', meta: { origin: 'google' } });

    const hits = services.search.query(ctx, { q: 'planejamento', limit: 10 }).items;
    expect(hits).toMatchObject([
      { entityType: 'event', entityId: localEventByTitle('Reunião de planejamento').id },
    ]);
    // O id remoto chegou junto: o mesmo item do feed, sem consulta extra.
    const imported = localEventByTitle('Reunião de planejamento');
    expect(imported.googleEventId).toBe(remote.id);
    // 7.4: o detalhe expõe a data da última alteração remota e o vínculo de série espelho.
    const detail = services.events.get(ctx, imported.id);
    expect(detail.externalUpdatedAt).toBeTypeOf('number');
    expect(detail.googleRecurringEventId).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// I13 — lembrete de evento importado
// ---------------------------------------------------------------------------------------

describe('I13: lembrete do evento importado dispara com link para o dia', () => {
  it('agenda.reminder_horizon cria a linha e reminders.fire notifica', async () => {
    await prepareMirrors();
    addRemoteEvent({ summary: 'Consulta médica', reminderMinutes: [30] });
    await runRound();
    const event = localEventByTitle('Consulta médica');
    expect(event.reminderMinutes).toEqual([30]);

    const horizon = createReminderHorizonJob(core);
    await horizon(
      {
        id: 'job-horizonte',
        kind: 'agenda.reminder_horizon',
        userId: ctx.userId,
        payload: null,
        attempts: 1,
      },
      ctx,
    );
    // Passa do horário do evento: o lembrete vence e o disparo é o mesmo do evento local.
    env.clock.advance(3 * HOUR);
    expect(services.reminders.fireDue(ctx)).toEqual({ fired: 1 });

    const fired = services.notifications
      .list(ctx, { limit: 50, unreadOnly: true })
      .items.find((item) => item.link?.startsWith(`/calendario?evento=${event.id}`) === true);
    expect(fired).toBeDefined();
    expect(fired?.link).toContain('data=');
  });
});

// ---------------------------------------------------------------------------------------
// I14 — erro de sincronização no sino
// ---------------------------------------------------------------------------------------

describe('I14: erro de sincronização aparece no sino', () => {
  it('notifica uma vez por código, com link para Configurações › Integrações', async () => {
    await prepareMirrors();
    fake.failNext({ status: 500, message: 'texto-interno-que-nao-pode-vazar' });
    await runRound();
    fake.failNext({ status: 500 });
    await runRound();

    const items = services.notifications.list(ctx, { limit: 50, unreadOnly: true }).items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      link: '/configuracoes/integracoes',
      title: 'Falha ao sincronizar com o Google',
      reminderId: null,
    });
    const raw = JSON.stringify(items);
    expect(raw).not.toContain('texto-interno-que-nao-pode-vazar');
    expect(raw).not.toMatch(/refresh_token|access_token/u);
    for (const token of fake.getTokens().refresh) {
      expect(raw).not.toContain(token);
    }
    const account = core.db.select().from(calendarAccounts).get();
    expect(account).toMatchObject({ lastErrorCode: 'server_error', lastSyncResult: 'error' });
  });
});

// ---------------------------------------------------------------------------------------
// I15 — nota ligada ao evento sobrevive à atualização remota
// ---------------------------------------------------------------------------------------

describe('I15: nota do evento importado continua ligada', () => {
  it('atualização vinda do Google não toca em pageId', async () => {
    await prepareMirrors();
    const remote = addRemoteEvent({ summary: 'Sessão de terapia' });
    await runRound();
    const imported = localEventByTitle('Sessão de terapia');
    const page = services.pages.create(ctx, { title: 'Anotações da sessão' });
    services.events.linkPage(ctx, imported.id, { pageId: page.id });

    await patchRemote(PRIMARY, remote.id, { summary: 'Sessão de terapia (remarcada)' });
    await runRound();

    const after = services.events.get(ctx, imported.id);
    expect(after.title).toBe('Sessão de terapia (remarcada)');
    expect(after.pageId).toBe(page.id);
    expect(services.pages.attached(ctx, page.id).events.map((item) => item.id)).toContain(
      imported.id,
    );
  });
});

// ---------------------------------------------------------------------------------------
// I16 — edição local de evento importado chega ao Google
// ---------------------------------------------------------------------------------------

describe('I16: editar evento importado enfileira e chega ao Google', () => {
  it('a alteração local entra na fila, o ciclo seguinte envia e o origin continua google', async () => {
    await prepareMirrors();
    const remote = addRemoteEvent({ summary: 'Almoço de equipe' });
    await runRound();
    const imported = localEventByTitle('Almoço de equipe');
    expect(pendingOutbox()).toBe(0);

    services.events.update(ctx, imported.id, {
      baseRevision: imported.revision,
      title: 'Almoço de equipe (novo horário)',
    });
    expect(pendingOutbox()).toBe(1);

    const result = await runRound();
    expect(result.pushed).toBeGreaterThanOrEqual(1);
    expect(pendingOutbox()).toBe(0);

    const patched = fake.getEvent(PRIMARY, remote.id);
    expect(patched?.summary).toBe('Almoço de equipe (novo horário)');
    const local = services.events.get(ctx, imported.id);
    expect(local).toMatchObject({ origin: 'google', title: 'Almoço de equipe (novo horário)' });
  });

  it('apagar evento importado enfileira delete e some no Google (2.10)', async () => {
    await prepareMirrors();
    const remote = addRemoteEvent({ summary: 'Evento que será apagado' });
    await runRound();
    const imported = localEventByTitle('Evento que será apagado');

    services.events.delete(ctx, imported.id, { scope: 'all' });
    expect(pendingOutbox()).toBe(1);
    await runRound();

    expect(fake.getEvent(PRIMARY, remote.id)).toBeNull();
    expect(localEventByTitle('Evento que será apagado').deletedAt).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------------------
// I17 — apagar no Google apaga na Cúpula, sem tocar no local
// ---------------------------------------------------------------------------------------

describe('I17: exclusão no Google', () => {
  it('evento espelhado some e evento local continua', async () => {
    await prepareMirrors();
    const remote = addRemoteEvent({ summary: 'Compromisso do Google' });
    const localCalendar = services.calendars
      .list(ctx)
      .items.find((calendar) => calendar.origin === 'local');
    if (localCalendar === undefined) {
      throw new Error('faltou o calendário local da fase 2.');
    }
    const local = services.events.create(ctx, {
      calendarId: localCalendar.id,
      title: 'Compromisso da Cúpula',
      allDay: false,
      startAt: EVENT_START,
      endAt: EVENT_END,
      timeZone: TZ,
    });

    await runRound();
    fake.deleteEvent(PRIMARY, remote.id);
    await runRound();

    expect(localEventByTitle('Compromisso do Google').deletedAt).not.toBeNull();
    expect(services.events.get(ctx, local.id).title).toBe('Compromisso da Cúpula');
  });
});

// ---------------------------------------------------------------------------------------
// I19 — desconectar mantém o calendário e os eventos
// ---------------------------------------------------------------------------------------

describe('I19: desconectar mantém os eventos e o app segue local', () => {
  it('feed continua com o evento importado e a sincronização recusa', async () => {
    await prepareMirrors();
    addRemoteEvent({ summary: 'Evento que fica' });
    await runRound();

    await expect(
      services.googleAccounts.disconnect(ctx, { keepEvents: true }),
    ).resolves.toMatchObject({ kept: true, events: 1 });

    const feed = services.agenda.feed(ctx, {
      from: EVENT_START - HOUR,
      to: EVENT_END + HOUR,
      limit: 50,
    });
    expect(feed.items.find((item) => item.title === 'Evento que fica')).toMatchObject({
      meta: { origin: 'google' },
    });
    const mirror = services.calendars
      .list(ctx)
      .items.find((calendar) => calendar.origin === 'google');
    expect(mirror).toBeDefined();
    await expect(services.googleAccounts.syncNow(ctx)).rejects.toBeInstanceOf(ConflictError);
  });
});

// ---------------------------------------------------------------------------------------
// I20 — tarefa, rotina e lembrete nunca vão ao Google
// ---------------------------------------------------------------------------------------

describe('I20: uso local não gera requisição de escrita', () => {
  it('criar tarefa, rotina e lembrete e concluir a tarefa não envia nada', async () => {
    await prepareMirrors();
    await runRound();
    fake.clearRequests();

    const task = services.tasks.create(ctx, { title: 'Comprar pão' });
    services.tasks.complete(ctx, task.id, { baseRevision: task.revision });
    services.routines.create(ctx, {
      title: 'Alongar',
      startTime: '07:00',
      daysOfWeek: [1, 3, 5],
    });
    services.reminders.create(ctx, { title: 'Pagar luz', dueAt: env.clock.now() + HOUR });

    const result = await runRound();
    expect(result.pushed).toBe(0);
    expect(pendingOutbox()).toBe(0);
    // Só leitura no Calendar: nenhum POST/PATCH/DELETE no caminho de eventos.
    const writes = fake.requests.filter(
      (request) => request.path.includes('/calendar/v3/') && request.method !== 'GET',
    );
    expect(writes).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------
// I21 — calendário do Google não se apaga; desmarcar para de sincronizar
// ---------------------------------------------------------------------------------------

describe('I21: calendário espelho não é apagado pela Cúpula', () => {
  it('DELETE responde 409 e o calendário continua', async () => {
    await prepareMirrors();
    const mirror = core.db
      .select()
      .from(calendars)
      .where(and(eq(calendars.userId, ctx.userId), eq(calendars.origin, 'google')))
      .get();
    if (mirror === undefined) {
      throw new Error('faltou o calendário-espelho.');
    }
    expect(() => services.calendars.delete(ctx, mirror.id)).toThrow(ConflictError);
    expect(services.calendars.list(ctx).items.map((item) => item.id)).toContain(mirror.id);
  });

  it('desmarcar para de sincronizar e esconde o espelho', async () => {
    await prepareMirrors();
    await select([]);
    const mirrors = core.db
      .select()
      .from(calendars)
      .where(and(eq(calendars.userId, ctx.userId), eq(calendars.origin, 'google')))
      .all();
    expect(mirrors.length).toBeGreaterThan(0);
    expect(mirrors.every((row) => !row.isVisible)).toBe(true);
    const choices = core.db
      .select()
      .from(calendarAccountCalendars)
      .where(eq(calendarAccountCalendars.userId, ctx.userId))
      .all();
    expect(choices.every((row) => !row.isSelected)).toBe(true);

    fake.clearRequests();
    await runRound();
    // Nenhum calendário escolhido: a rodada não puxa evento nenhum.
    expect(fake.requests.filter((request) => request.path.includes('/events'))).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------
// S26 — lembretes do Google: 4 viram 3, 20 000 min é descartado, o evento entra
// ---------------------------------------------------------------------------------------

describe('S26: lembretes de fora respeitam os tetos da fase 2', () => {
  it('quatro offsets viram três, o excessivo é descartado e o status conta', async () => {
    await prepareMirrors();
    addRemoteEvent({
      summary: 'Reunião com lembretes demais',
      reminderMinutes: [0, 10, 20, 30, 20_000],
    });
    const result = await runRound();

    const imported = localEventByTitle('Reunião com lembretes demais');
    expect(imported.reminderMinutes).toEqual([0, 10, 20]);
    // O adaptador conta os dois descartes (o quarto offset e o acima de 10 080 min).
    expect(result.skipped).toBeGreaterThanOrEqual(2);
    expect(result.errors).toBe(0);
    expect(imported.deletedAt).toBeNull();

    // O status mostra o aviso sem citar o evento nem o valor descartado.
    const status = services.googleAccounts.status(ctx);
    expect(status.connected).toBe(true);
    const raw = JSON.stringify(status);
    expect(raw).not.toContain('20000');
    expect(raw).not.toContain('Reunião com lembretes demais');
  });
});

// ---------------------------------------------------------------------------------------
// Item 5 — a convenção do hash é a mesma dos dois lados
// ---------------------------------------------------------------------------------------

describe('hash do conteúdo enviável', () => {
  it('evento puxado e não alterado não gera envio', async () => {
    await prepareMirrors();
    addRemoteEvent({ summary: 'Evento estável', reminderMinutes: [10] });
    const first = await runRound();
    expect(first.pulled).toBe(1);
    expect(pendingOutbox()).toBe(0);

    // Duas voltas sem mudança: zero envio, e nenhum `PATCH`/`POST` de evento no falso.
    fake.clearRequests();
    await runRound();
    await runRound();
    const writes = fake.requests.filter(
      (request) => request.path.includes('/calendar/v3/') && request.method !== 'GET',
    );
    expect(writes).toEqual([]);
    expect(pendingOutbox()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------
// Jobs e idempotência (4.5)
// ---------------------------------------------------------------------------------------

describe('jobs do motor', () => {
  it('google.sync_poll roda a conta vencida e se reagenda em 5 min', async () => {
    await prepareMirrors();
    addRemoteEvent({ summary: 'Evento do poll' });
    core.db.update(calendarAccounts).set({ nextAttemptAt: 0 }).run();

    const job = createGoogleSyncPollJob(core, services.googleSync);
    const outcome = await job(
      {
        id: 'job-poll',
        kind: GOOGLE_SYNC_POLL_JOB_KIND,
        userId: ctx.userId,
        payload: null,
        attempts: 1,
      },
      ctx,
    );
    expect(outcome?.nextRunAt).toBe(ctx.now() + GOOGLE_LIMITS.pollIntervalMs);
    expect(localEventByTitle('Evento do poll').googleEventId).not.toBeNull();
    // A conta saiu vencida para a próxima rodada.
    expect(core.db.select().from(calendarAccounts).get()?.nextAttemptAt).toBeGreaterThan(ctx.now());
  });

  it('google.sync_poll é idempotente: segunda rodada não duplica evento', async () => {
    await prepareMirrors();
    addRemoteEvent({ summary: 'Evento único' });
    core.db.update(calendarAccounts).set({ nextAttemptAt: 0 }).run();
    const job = createGoogleSyncPollJob(core, services.googleSync);
    const run = {
      id: 'job-poll',
      kind: GOOGLE_SYNC_POLL_JOB_KIND,
      userId: ctx.userId,
      payload: null,
      attempts: 1,
    };
    await job(run, ctx);
    const count = () =>
      core.db
        .select({ id: events.id })
        .from(events)
        .where(and(eq(events.userId, ctx.userId), eq(events.title, 'Evento único')))
        .all().length;
    expect(count()).toBe(1);
    core.db.update(calendarAccounts).set({ nextAttemptAt: 0 }).run();
    await job(run, ctx);
    expect(count()).toBe(1);
  });

  it('google.outbox_prune apaga fila resolvida, conflito antigo e state vencido', async () => {
    const old = ctx.now() - 40 * 24 * 3_600_000;
    const veryOld = ctx.now() - 200 * 24 * 3_600_000;
    const stamp = { userId: ctx.userId, createdAt: old, updatedAt: old };
    const event = services.events.create(ctx, {
      calendarId: services.calendars.list(ctx).items[0]?.id ?? '',
      title: 'Evento qualquer',
      allDay: false,
      startAt: EVENT_START,
      endAt: EVENT_END,
      timeZone: TZ,
    });
    const calendar = core.db.select().from(calendars).get();
    if (calendar === undefined) {
      throw new Error('faltou calendário.');
    }
    core.db
      .insert(calendarAccounts)
      .values({
        id: 'conta-poda',
        ...stamp,
        provider: 'google',
        status: 'disconnected',
        consecutiveFailures: 0,
      })
      .run();
    core.db
      .insert(calendarOutbox)
      .values({
        id: 'outbox-velha',
        ...stamp,
        accountId: 'conta-poda',
        calendarId: calendar.id,
        eventId: event.id,
        operation: 'upsert',
        nextAttemptAt: old,
        doneAt: old,
      })
      .run();
    core.db
      .insert(calendarSyncConflicts)
      .values({
        id: 'conflito-velho',
        ...stamp,
        createdAt: veryOld,
        updatedAt: veryOld,
        accountId: 'conta-poda',
        calendarId: calendar.id,
        eventId: event.id,
        localUpdatedAt: veryOld,
        remoteUpdatedAt: veryOld,
        winner: 'local',
        reason: 'tie',
        fields: ['title'],
        resolvedAt: veryOld,
      })
      .run();
    core.db
      .insert(calendarOauthStates)
      .values({
        id: 'state-vencido',
        ...stamp,
        stateHash: 'a'.repeat(64),
        codeVerifierCipher: 'blob',
        redirectUri: 'http://127.0.0.1:4317/api/v1/integrations/google/callback',
        expiresAt: ctx.now() - 1,
      })
      .run();

    const job = createGoogleOutboxPruneJob(core);
    const outcome = await job(
      {
        id: 'job-poda',
        kind: 'google.outbox_prune',
        userId: ctx.userId,
        payload: null,
        attempts: 1,
      },
      ctx,
    );
    expect(outcome?.nextRunAt).toBe(ctx.now() + 24 * 3_600_000);
    expect(
      core.db.select().from(calendarOutbox).where(eq(calendarOutbox.id, 'outbox-velha')).all(),
    ).toEqual([]);
    expect(
      core.db
        .select()
        .from(calendarOauthStates)
        .where(eq(calendarOauthStates.id, 'state-vencido'))
        .all(),
    ).toEqual([]);
    expect(core.db.select().from(calendarSyncConflicts).all()).toEqual([]);
    expect(core.db.select().from(notifications).all()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------------------
// Correções da revisão, da segurança e do QA (ponta a ponta)
// ---------------------------------------------------------------------------------------

describe('correções da fase 3 (REV-3-02, 03, 12, 14; SEG-3-06; QA-3-03 e 06)', () => {
  function mirrorCalendarId(): string {
    const mirror = core.db
      .select()
      .from(calendars)
      .where(and(eq(calendars.userId, ctx.userId), eq(calendars.origin, 'google')))
      .get();
    if (mirror === undefined) {
      throw new Error('faltou o calendário-espelho.');
    }
    return mirror.id;
  }

  it('REV-3-02: depois de reconectar, o primeiro envio usa o token novo', async () => {
    await prepareMirrors();
    const remote = addRemoteEvent({ summary: 'Evento que volta' });
    await runRound();
    const imported = localEventByTitle('Evento que volta');

    // Desconectar revoga os tokens no Google; reconectar emite outros. O motor já tinha um
    // access token em cache desta primeira rodada.
    await services.googleAccounts.disconnect(ctx, { keepEvents: true });
    await connect();

    // A edição é feita depois de reconectar (o desconectar fecha a fila, 2.11).
    services.events.update(ctx, imported.id, {
      baseRevision: imported.revision,
      title: 'Evento que volta (editado)',
    });
    expect(pendingOutbox()).toBe(1);

    const result = await runRound();

    expect(result.pushed).toBeGreaterThanOrEqual(1);
    expect(pendingOutbox()).toBe(0);
    const account = core.db.select().from(calendarAccounts).get();
    expect(account).toMatchObject({ status: 'connected', lastErrorCode: null });
    expect(fake.getEvent(PRIMARY, remote.id)?.summary).toBe('Evento que volta (editado)');
  });

  it('REV-3-03: 401 no envio marca reconectar e avisa no sino', async () => {
    await prepareMirrors();
    addRemoteEvent({ summary: 'Evento com 401' });
    await runRound();
    const imported = localEventByTitle('Evento com 401');
    services.events.update(ctx, imported.id, {
      baseRevision: imported.revision,
      title: 'Evento com 401 (editado)',
    });
    fake.failNext({ status: 401 });

    await runRound();

    const account = core.db.select().from(calendarAccounts).get();
    expect(account).toMatchObject({ status: 'reconnect_required', lastErrorCode: 'unauthorized' });
    const items = services.notifications.list(ctx, { limit: 20, unreadOnly: true }).items;
    expect(items.some((item) => item.link === '/configuracoes/integracoes')).toBe(true);
    // A fila não se perde: a linha continua pendente para depois de reconectar.
    expect(pendingOutbox()).toBe(1);
  });

  it('REV-3-12: rodada parcial reencadeia conta e job em 30 s', async () => {
    await prepareMirrors();
    // 30 eventos novos: o envio gasta os 25 de orçamento e para antes da fila vazia.
    const calendarId = mirrorCalendarId();
    for (let index = 0; index < 30; index += 1) {
      services.events.create(ctx, {
        calendarId,
        title: `Envio ${String(index)}`,
        allDay: false,
        startAt: EVENT_START + index * 60_000,
        endAt: EVENT_END + index * 60_000,
        timeZone: TZ,
      });
    }
    expect(pendingOutbox()).toBe(30);
    core.db.update(calendarAccounts).set({ nextAttemptAt: 0 }).run();

    const job = createGoogleSyncPollJob(core, services.googleSync);
    const outcome = await job(
      {
        id: 'job-poll',
        kind: GOOGLE_SYNC_POLL_JOB_KIND,
        userId: ctx.userId,
        payload: null,
        attempts: 1,
      },
      ctx,
    );

    const account = core.db.select().from(calendarAccounts).get();
    expect(account?.lastSyncResult).toBe('partial');
    expect(account?.nextAttemptAt).toBe(ctx.now() + 30_000);
    expect(outcome?.nextRunAt).toBe(ctx.now() + 30_000);
    expect(pendingOutbox()).toBe(5);
  });

  it('QA-3-03/REV-3-14: a rodada que descobre a série espelho já materializa', async () => {
    await prepareMirrors();
    const series = fake.addSeries(PRIMARY, {
      summary: 'Plantão',
      start: fakeTime(EVENT_START),
      end: fakeTime(EVENT_START + HOUR),
      recurrence: ['RRULE:FREQ=DAILY;BYHOUR=7'],
    });
    fake.addException(PRIMARY, series.id, {
      originalStartTime: fakeTime(EVENT_START + 24 * HOUR),
      status: 'confirmed',
      start: fakeTime(EVENT_START + 24 * HOUR),
      end: fakeTime(EVENT_START + 25 * HOUR),
    });

    await runRound();

    const occurrences = core.db
      .select()
      .from(events)
      .where(
        and(
          eq(events.userId, ctx.userId),
          eq(events.calendarId, mirrorCalendarId()),
          eq(events.googleRecurringEventId, series.id),
        ),
      )
      .all();
    expect(occurrences).toHaveLength(1);
    expect(occurrences[0]?.deletedAt).toBeNull();
    expect(services.googleAccounts.status(ctx).unsupportedSeries).toBe(1);
  });

  it('SEG-3-06: com a conta desconectada, editar não cria fila fantasma', async () => {
    await prepareMirrors();
    addRemoteEvent({ summary: 'Evento offline' });
    await runRound();
    const imported = localEventByTitle('Evento offline');
    await services.googleAccounts.disconnect(ctx, { keepEvents: true });

    services.events.update(ctx, imported.id, {
      baseRevision: imported.revision,
      title: 'Evento offline (editado sem conta)',
    });

    expect(pendingOutbox()).toBe(0);
    expect(services.googleAccounts.status(ctx).pendingPushes).toBe(0);
  });

  it('QA-3-06: reconectar depois de "desconectar apagando" reimporta os eventos', async () => {
    await prepareMirrors();
    const remote = addRemoteEvent({ summary: 'Volta depois da desconexão' });
    await runRound();
    const imported = localEventByTitle('Volta depois da desconexão');
    const removed = await services.googleAccounts.disconnect(ctx, { keepEvents: false });
    expect(removed).toMatchObject({ events: 1, kept: false });
    expect(
      core.db.select().from(events).where(eq(events.id, imported.id)).get()?.deletedAt,
    ).not.toBeNull();

    await connect();
    await runRound();

    const revived = core.db.select().from(events).where(eq(events.id, imported.id)).get();
    expect(revived?.deletedAt).toBeNull();
    expect(revived?.googleEventId).toBe(remote.id);
    expect(revived?.title).toBe('Volta depois da desconexão');
  });
});
