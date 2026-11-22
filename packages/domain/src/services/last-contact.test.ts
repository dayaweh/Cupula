import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calendars,
  eventPeople,
  events,
  newId,
  people,
  personInteractions,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, dayStartMs, DEFAULT_TIME_ZONE, formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { loadLastContactDays } from './last-contact.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;

beforeEach(async () => {
  env = await openVault();
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-contato')),
    filesKey: Buffer.alloc(32, 61),
    dbKey: Buffer.alloc(32, 62),
    logger: silentLogger,
    now: env.clock.now,
  });
  ctx = env.ctx;
});

afterEach(() => {
  handle.close();
  cleanup();
});

function today(): string {
  return formatDay(ctx.now(), DEFAULT_TIME_ZONE);
}

function seedPerson(name: string): string {
  const id = newId();
  const now = ctx.now();
  handle.db
    .insert(people)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      name,
      nameKey: name.toLowerCase(),
      remindDaysBefore: 3,
      revision: 1,
    })
    .run();
  return id;
}

function seedInteraction(personId: string, day: string): void {
  const now = ctx.now();
  handle.db
    .insert(personInteractions)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      personId,
      kind: 'call',
      occurredOn: day,
      summary: 'Ligação',
      revision: 1,
    })
    .run();
}

function seedEvent(
  personId: string,
  day: string,
  options: {
    readonly rrule?: string | null;
    readonly status?: 'confirmed' | 'tentative' | 'cancelled';
    readonly origin?: 'local' | 'google';
  } = {},
): void {
  const calendar = handle.db.select().from(calendars).get();
  if (calendar === undefined) throw new Error('faltou o calendário semeado');
  const now = ctx.now();
  const id = newId();
  const startAt = dayStartMs(day, DEFAULT_TIME_ZONE) + 19 * 60 * 60_000;
  handle.db
    .insert(events)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      calendarId: calendar.id,
      title: 'Encontro',
      allDay: false,
      startAt,
      endAt: startAt + 60 * 60_000,
      timeZone: DEFAULT_TIME_ZONE,
      origin: options.origin ?? 'local',
      rrule: options.rrule ?? null,
      status: options.status ?? 'confirmed',
      revision: 1,
    })
    .run();
  handle.db
    .insert(eventPeople)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      eventId: id,
      personId,
      revision: 1,
    })
    .run();
}

describe('último contato numa consulta só', () => {
  it('junta interação e encontro derivado, ignora futuro, cancelado, recorrente e do Google', () => {
    const helena = seedPerson('Helena');
    const tomas = seedPerson('Tomás');
    seedInteraction(helena, addDays(today(), -5));
    seedEvent(helena, addDays(today(), -2));
    seedEvent(helena, addDays(today(), -1), { status: 'cancelled' });
    seedEvent(helena, addDays(today(), -1), { rrule: 'FREQ=WEEKLY' });
    seedEvent(helena, addDays(today(), -1), { origin: 'google' });
    seedEvent(helena, addDays(today(), 1));
    seedInteraction(tomas, addDays(today(), -3));
    seedEvent(tomas, addDays(today(), -10));

    const result = loadLastContactDays(
      core.db,
      ctx.userId,
      [helena, tomas],
      ctx.now(),
      DEFAULT_TIME_ZONE,
    );
    expect(result.get(helena)).toBe(addDays(today(), -2));
    expect(result.get(tomas)).toBe(addDays(today(), -3));
  });

  it('não devolve id fora do conjunto pedido e gasta uma preparação de SQL', () => {
    const helena = seedPerson('Helena');
    const tomas = seedPerson('Tomás');
    seedInteraction(helena, addDays(today(), -4));
    seedInteraction(tomas, addDays(today(), -1));
    const spy = vi.spyOn(handle.sqlite, 'prepare');
    const result = loadLastContactDays(core.db, ctx.userId, [helena], ctx.now(), DEFAULT_TIME_ZONE);
    expect([...result.keys()]).toEqual([helena]);
    expect(result.get(helena)).toBe(addDays(today(), -4));
    expect(result.has(tomas)).toBe(false);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });

  it('não vê interação de pessoa de outro dono', () => {
    const otherUserId = newId();
    const now = ctx.now();
    handle.db
      .insert(users)
      .values({ id: otherUserId, displayName: 'Outro', createdAt: now, updatedAt: now })
      .run();
    const otherPerson = newId();
    handle.db
      .insert(people)
      .values({
        id: otherPerson,
        userId: otherUserId,
        createdAt: now,
        updatedAt: now,
        name: 'Alheia',
        nameKey: 'alheia',
        remindDaysBefore: 3,
        revision: 1,
      })
      .run();
    handle.db
      .insert(personInteractions)
      .values({
        id: newId(),
        userId: otherUserId,
        createdAt: now,
        updatedAt: now,
        personId: otherPerson,
        kind: 'call',
        occurredOn: today(),
        summary: 'Ligação',
        revision: 1,
      })
      .run();

    const result = loadLastContactDays(core.db, ctx.userId, [otherPerson], now, DEFAULT_TIME_ZONE);
    expect(result.get(otherPerson)).toBeNull();
  });
});
