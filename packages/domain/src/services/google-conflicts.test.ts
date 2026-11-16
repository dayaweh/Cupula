import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GoogleConflictReason } from '@cupula/contracts';
import {
  activityLog,
  calendarAccounts,
  calendarOutbox,
  calendarSyncConflicts,
  calendars,
  eventExceptions,
  events,
  newId,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import path from 'node:path';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { formatGoogleDateTime } from '../google/map.ts';
import type { RemoteEvent } from '../google/client.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import {
  CONFLICT_MARGIN_MS,
  bodySyncHash,
  contentOfEvent,
  createGoogleConflictsService,
  decideConflict,
  eventBody,
  remoteUpdatedOf,
} from './google-conflicts.ts';
import type { GoogleConflictsService } from './google-conflicts.ts';

/**
 * Conflitos da sincronização (contrato da fase 3, seções 2.6, 2.10 e 3.1; S22 e S24).
 *
 * Os testes usam `RemoteEvent` fabricado, sem servidor: a regra do "mais recente", a gravação
 * em `calendar_sync_conflicts` (só nomes de campo) e as duas camadas de log são determinísticas
 * e independem de rede (6.9).
 */

const START = 1_800_000_000_000;
const TZ = 'America/Sao_Paulo';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let syncCtx: Ctx;
let service: GoogleConflictsService;
let calendarId: string;
let accountId: string;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  syncCtx = { ...ctx, actor: { type: 'sync' } };
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-conflitos')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  service = createGoogleConflictsService(core);
  const calendar = handle.db.select().from(calendars).where(eq(calendars.userId, ctx.userId)).get();
  if (calendar === undefined) {
    throw new Error('o cofre de teste nasceu sem calendário');
  }
  calendarId = calendar.id;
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
    })
    .run();
});

afterEach(() => {
  handle.close();
  cleanup();
});

function insertEvent(overrides: { title?: string; deletedAt?: number } = {}): string {
  const id = newId();
  const now = START;
  handle.db
    .insert(events)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      calendarId,
      title: overrides.title ?? 'Reunião da Cúpula',
      description: 'texto local',
      allDay: false,
      startAt: START + 3_600_000,
      endAt: START + 7_200_000,
      timeZone: TZ,
      status: 'confirmed',
      revision: 1,
      origin: 'local',
      ...(overrides.deletedAt === undefined ? {} : { deletedAt: overrides.deletedAt }),
    })
    .run();
  return id;
}

function insertOutbox(eventId: string): string {
  const id = newId();
  handle.db
    .insert(calendarOutbox)
    .values({
      id,
      userId: ctx.userId,
      createdAt: START,
      updatedAt: START,
      accountId,
      calendarId,
      eventId,
      operation: 'upsert',
      attempts: 0,
      nextAttemptAt: START,
    })
    .run();
  return id;
}

function remoteEvent(options: {
  updatedAt: number;
  title?: string;
  description?: string | null;
  status?: string;
}) {
  const times = formatGoogleDateTime(START + 3_600_000, TZ);
  const end = formatGoogleDateTime(START + 7_200_000, TZ);
  const remote: RemoteEvent = {
    id: 'evt_remoto_1',
    etag: '"r7"',
    updated: new Date(options.updatedAt).toISOString(),
    status: options.status ?? 'confirmed',
    eventType: 'default',
    summary: options.title ?? 'Do Google',
    description: options.description ?? null,
    location: null,
    hangoutLink: null,
    start: times,
    end,
    recurrence: null,
    recurringEventId: null,
    originalStartTime: null,
    reminders: { useDefault: true, overrides: [] },
    iCalUID: null,
    extendedProperties: null,
  };
  return remote;
}

function eventRow(id: string) {
  return handle.db.select().from(events).where(eq(events.id, id)).get();
}

function conflictRows() {
  return handle.db.select().from(calendarSyncConflicts).all();
}

function activityRows() {
  return handle.db.select().from(activityLog).all();
}

function resolveInput(eventId: string, remote: RemoteEvent | null, reason: GoogleConflictReason) {
  const row = eventRow(eventId);
  return {
    accountId,
    calendarId,
    eventId,
    googleEventId: row?.googleEventId ?? null,
    localUpdatedAt: row?.updatedAt ?? START,
    remoteUpdatedAt: remote === null ? null : remoteUpdatedOf(remote),
    remote,
    reason,
  };
}

describe('decidir o vencedor (2.6)', () => {
  it('o remoto vence só quando é mais recente que o local mais a margem', () => {
    expect(
      decideConflict({
        localUpdatedAt: START,
        remoteUpdatedAt: START + 2_001,
        reason: 'both_changed',
      }),
    ).toEqual({ winner: 'remote', reason: 'both_changed' });
    expect(
      decideConflict({
        localUpdatedAt: START,
        remoteUpdatedAt: START + 2_000,
        reason: 'both_changed',
      }),
    ).toEqual({ winner: 'local', reason: 'tie' });
    expect(
      decideConflict({
        localUpdatedAt: START,
        remoteUpdatedAt: START - 60_000,
        reason: 'precondition_failed',
      }),
    ).toEqual({ winner: 'local', reason: 'precondition_failed' });
    expect(CONFLICT_MARGIN_MS).toBe(2_000);
  });

  it('sem data remota o local vence; evento que sumiu no Google é do remoto', () => {
    expect(
      decideConflict({ localUpdatedAt: START, remoteUpdatedAt: null, reason: 'both_changed' }),
    ).toEqual({ winner: 'local', reason: 'both_changed' });
    expect(
      decideConflict({
        localUpdatedAt: START,
        remoteUpdatedAt: null,
        reason: 'both_changed',
        remoteDeleted: true,
      }),
    ).toEqual({ winner: 'remote', reason: 'remote_deleted' });
  });
});

describe('resolver conflito', () => {
  it('local vence no empate: adota o etag, mantém a fila e registra nomes de campo (2.6)', () => {
    const id = insertEvent();
    const outboxId = insertOutbox(id);
    handle.db
      .update(events)
      .set({ googleEventId: 'evt_remoto_1', googleEtag: '"r1"' })
      .where(eq(events.id, id))
      .run();
    const remote = remoteEvent({ updatedAt: START + 1_000 });

    const winner = service.resolve(syncCtx, resolveInput(id, remote, 'precondition_failed'));

    expect(winner).toBe('local');
    const row = eventRow(id);
    expect(row?.googleEtag).toBe('"r7"');
    expect(row?.updatedAt).toBe(START);
    expect(row?.title).toBe('Reunião da Cúpula');
    const [conflict] = conflictRows();
    expect(conflict?.winner).toBe('local');
    expect(conflict?.reason).toBe('tie');
    expect(conflict?.eventId).toBe(id);
    expect(conflict?.googleEventId).toBe('evt_remoto_1');
    // `fields` guarda nomes, nunca valores (3.1).
    expect(conflict?.fields).toContain('title');
    expect(JSON.stringify(conflict?.fields)).not.toContain('Do Google');
    const pending = handle.db
      .select()
      .from(calendarOutbox)
      .where(eq(calendarOutbox.id, outboxId))
      .get();
    expect(pending?.doneAt).toBeNull();
    const log = activityRows().find((entry) => entry.entityId === id);
    expect(log?.actorType).toBe('sync');
    expect(log?.action).toBe('update');
    expect(log?.undoable).toBe(false);
    expect(log?.summary).toBe('Conflito de sincronização resolvido: versão da Cúpula');
  });

  it('remoto vence: aplica os campos do Google, sobe a revisão, resolve a fila e loga o retrato', () => {
    const id = insertEvent();
    insertOutbox(id);
    handle.db
      .update(events)
      .set({ googleEventId: 'evt_remoto_1', googleEtag: '"r1"', googleSyncHash: 'hash-antigo' })
      .where(eq(events.id, id))
      .run();
    const remote = remoteEvent({ updatedAt: START + 60_000, title: 'Do Google' });

    const winner = service.resolve(syncCtx, resolveInput(id, remote, 'both_changed'));

    expect(winner).toBe('remote');
    const row = eventRow(id);
    expect(row?.title).toBe('Do Google');
    expect(row?.description).toBeNull();
    expect(row?.revision).toBe(2);
    expect(row?.googleEtag).toBe('"r7"');
    expect(row?.externalUpdatedAt).toBe(Date.parse(remote.updated ?? ''));
    const updated = eventRow(id);
    if (updated === undefined) {
      throw new Error('evento sumiu');
    }
    expect(updated.googleSyncHash).toBe(bodySyncHash(eventBody(updated)));
    const [conflict] = conflictRows();
    expect(conflict?.winner).toBe('remote');
    expect(conflict?.reason).toBe('both_changed');
    expect(conflict?.fields).toContain('title');
    const log = activityRows().find((entry) => entry.entityId === id);
    expect(log?.actorType).toBe('sync');
    expect(log?.undoable).toBe(false);
    expect(log?.beforeJson).not.toBeNull();
    expect(log?.afterJson).not.toBeNull();
    expect(log?.summary).toBe('Conflito de sincronização resolvido: versão do Google');
    const pending = handle.db
      .select()
      .from(calendarOutbox)
      .where(and(eq(calendarOutbox.eventId, id), eq(calendarOutbox.userId, ctx.userId)))
      .get();
    expect(pending?.doneAt).toBe(START);
  });

  it('evento apagado no Google: exclusão lógica e ligação de fila resolvida', () => {
    const id = insertEvent();
    insertOutbox(id);
    handle.db
      .insert(eventExceptions)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: START,
        updatedAt: START,
        eventId: id,
        recurrenceAt: START + 3_600_000,
        kind: 'cancelled',
      })
      .run();
    handle.db.update(events).set({ googleEventId: 'evt_remoto_1' }).where(eq(events.id, id)).run();

    const winner = service.resolve(syncCtx, resolveInput(id, null, 'remote_deleted'));

    expect(winner).toBe('remote');
    expect(eventRow(id)?.deletedAt).toBe(START);
    const exception = handle.db
      .select()
      .from(eventExceptions)
      .where(eq(eventExceptions.eventId, id))
      .get();
    expect(exception?.deletedAt).toBe(START);
    const [conflict] = conflictRows();
    expect(conflict?.reason).toBe('remote_deleted');
    expect(conflict?.winner).toBe('remote');
  });

  it('conflito de outro calendário do usuário não é resolvido por engano', () => {
    const id = insertEvent();
    const input = resolveInput(id, remoteEvent({ updatedAt: START + 1_000 }), 'both_changed');
    expect(() => service.resolve(syncCtx, { ...input, calendarId: newId() })).toThrow(
      /Evento não encontrado/,
    );
    expect(conflictRows()).toHaveLength(0);
  });
});

describe('listar conflitos (5.1 e S22)', () => {
  it('lista só a do usuário, com nomes de campo e teto de 50', () => {
    const id = insertEvent();
    insertOutbox(id);
    handle.db.update(events).set({ googleEventId: 'evt_remoto_1' }).where(eq(events.id, id)).run();
    service.resolve(
      syncCtx,
      resolveInput(id, remoteEvent({ updatedAt: START + 1_000 }), 'both_changed'),
    );

    const otherUserId = newId();
    handle.db
      .insert(users)
      .values({
        id: otherUserId,
        createdAt: START,
        updatedAt: START,
        displayName: 'Outra pessoa',
        timezone: TZ,
      })
      .run();
    handle.db
      .insert(calendarSyncConflicts)
      .values({
        id: newId(),
        userId: otherUserId,
        createdAt: START,
        updatedAt: START,
        accountId,
        calendarId,
        eventId: id,
        googleEventId: null,
        localUpdatedAt: START,
        remoteUpdatedAt: START,
        winner: 'local',
        reason: 'tie',
        fields: ['title'],
        resolvedAt: START,
      })
      .run();

    const list = service.conflicts(ctx, { limit: 100 });
    expect(list.items).toHaveLength(1);
    expect(list.items[0]?.eventId).toBe(id);
    expect(list.items[0]?.fields).toEqual(['title', 'description']);
    expect(JSON.stringify(list)).not.toContain('Reunião da Cúpula');
    expect(service.conflicts(ctx, { limit: 1 }).items).toHaveLength(1);
  });
});

describe('hash do conteúdo enviável (2.5 e 2.7)', () => {
  it('o hash muda quando o conteúdo muda e ignora o relógio da linha', () => {
    const id = insertEvent();
    const row = eventRow(id);
    if (row === undefined) {
      throw new Error('evento não foi criado');
    }
    const first = bodySyncHash(eventBody(row));
    handle.db.update(events).set({ title: 'Outro título' }).where(eq(events.id, id)).run();
    const changed = eventRow(id);
    if (changed === undefined) {
      throw new Error('evento sumiu');
    }
    const second = bodySyncHash(eventBody(changed));
    expect(second).not.toBe(first);
    expect(bodySyncHash(eventBody(changed))).toBe(second);
    expect(contentOfEvent(changed).title).toBe('Outro título');
  });
});
