import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  calendarOutbox,
  cupolaMembers,
  cupolas,
  events,
  newId,
  travelReservations,
  travelTrips,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Reminder } from '@cupula/contracts';
import { refreshReminderHorizon } from './reminder-horizon.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createSettingsService } from './settings.ts';

const TRIP_TZ = 'Europe/Lisbon';
const HOUR_MS = 60 * 60_000;

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let reminders: RemindersService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-horizonte-viagem')),
    filesKey: Buffer.alloc(32, 31),
    dbKey: Buffer.alloc(32, 32),
    logger: silentLogger,
    now: env.clock.now,
  });
  reminders = createRemindersService(core);
  createSettingsService(core).patch(ctx, {
    review: { reminder: { enabled: false, weekday: 0, time: '18:00' } },
  });
});

afterEach(() => {
  handle.close();
  cleanup();
});

function addUser(displayName: string): Ctx {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  const created = userCtx(id, 'req-viagem', env.clock.now);
  createSettingsService(core).patch(created, {
    review: { reminder: { enabled: false, weekday: 0, time: '18:00' } },
  });
  return created;
}

function addCupola(
  ownerId: string,
  members: readonly { userId: string; role: 'viewer' | 'editor' | 'owner' }[],
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({ id, userId: ownerId, name: 'Casa', createdAt: now, updatedAt: now, revision: 1 })
    .run();
  for (const member of members) {
    handle.db
      .insert(cupolaMembers)
      .values({
        id: newId(),
        cupolaId: id,
        userId: member.userId,
        role: member.role,
        revision: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();
  }
  return id;
}

function addTrip(input: {
  readonly name?: string;
  readonly userId?: string;
  readonly cupolaId?: string | null;
  readonly startDay?: string | null;
  readonly endDay?: string | null;
  readonly status?: 'dream' | 'planning' | 'cancelled';
  readonly remindEnabled?: boolean;
  readonly deletedAt?: number | null;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(travelTrips)
    .values({
      id,
      userId: input.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      cupolaId: input.cupolaId ?? null,
      name: input.name ?? 'Lisboa',
      status: input.status ?? 'planning',
      startDay: input.startDay ?? '2027-02-05',
      endDay: input.endDay ?? '2027-02-09',
      timeZone: TRIP_TZ,
      remindEnabled: input.remindEnabled ?? true,
      deletedAt: input.deletedAt ?? null,
      revision: 1,
    })
    .run();
  return id;
}

function addReservation(input: {
  readonly tripId: string;
  readonly type?: 'flight' | 'stay' | 'car' | 'train' | 'tour' | 'restaurant' | 'other';
  readonly title?: string;
  readonly place?: string | null;
  readonly startAt: number;
  readonly remindMinutes?: number | null;
  readonly status?: 'pending' | 'confirmed' | 'cancelled';
  readonly userId?: string;
  readonly deletedAt?: number | null;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(travelReservations)
    .values({
      id,
      userId: input.userId ?? ctx.userId,
      createdAt: now,
      updatedAt: now,
      tripId: input.tripId,
      type: input.type ?? 'flight',
      title: input.title ?? 'Voo TP123',
      startAt: input.startAt,
      endAt: input.startAt + 2 * HOUR_MS,
      timeZone: TRIP_TZ,
      place: input.place ?? 'Lisboa',
      status: input.status ?? 'confirmed',
      paid: false,
      remindMinutes: input.remindMinutes ?? null,
      deletedAt: input.deletedAt ?? null,
      revision: 1,
    })
    .run();
  return id;
}

function pendingOf(who: Ctx, entityId: string): Reminder[] {
  return reminders
    .list(who, { limit: 100, entityId, status: 'pending' })
    .items.filter((row) => row.entityType === 'travel_reservation');
}

function flightAt(day: string, time: string): number {
  return zonedDateTimeToInstant(day, time, TRIP_TZ);
}

describe('sino de reserva (2.14, 4.10 e I2)', () => {
  it('avisa 24 h antes do voo e 3 h antes das outras reservas, às horas do próprio instante', () => {
    const tripId = addTrip({});
    const flight = addReservation({ tripId, startAt: flightAt('2027-02-05', '22:40') });
    const stay = addReservation({
      tripId,
      type: 'stay',
      title: 'Hotel Avenida',
      place: 'Porto',
      startAt: flightAt('2027-02-06', '15:00'),
    });

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 2, capped: false });

    expect(pendingOf(ctx, flight)).toMatchObject([
      {
        title: 'Voo TP123 · Lisboa',
        occurrenceAt: flightAt('2027-02-05', '22:40'),
        dueAt: flightAt('2027-02-04', '22:40'),
        status: 'pending',
        entityType: 'travel_reservation',
        entityId: flight,
      },
    ]);
    expect(pendingOf(ctx, stay)).toMatchObject([
      {
        title: 'Hotel Avenida · Porto',
        occurrenceAt: flightAt('2027-02-06', '15:00'),
        dueAt: flightAt('2027-02-06', '12:00'),
      },
    ]);

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0, removed: 0 });
    expect(pendingOf(ctx, flight)).toHaveLength(1);
  });

  it('o aviso configurado na reserva vence o padrão do tipo', () => {
    const tripId = addTrip({});
    const flight = addReservation({
      tripId,
      startAt: flightAt('2027-02-05', '22:40'),
      remindMinutes: 60,
    });

    refreshReminderHorizon(core, ctx);

    expect(pendingOf(ctx, flight)).toMatchObject([
      { dueAt: flightAt('2027-02-05', '21:40'), occurrenceAt: flightAt('2027-02-05', '22:40') },
    ]);
  });

  it('aviso de zero minutos quer dizer sem aviso', () => {
    const tripId = addTrip({});
    const silent = addReservation({
      tripId,
      startAt: flightAt('2027-02-05', '22:40'),
      remindMinutes: 0,
    });
    addReservation({ tripId, startAt: flightAt('2027-02-06', '10:00') });

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1 });
    expect(pendingOf(ctx, silent)).toEqual([]);
  });

  it('sonho, viagem cancelada, aviso desligado e reserva cancelada ficam fora', () => {
    const dream = addTrip({ status: 'dream', startDay: null, endDay: null });
    addReservation({ tripId: dream, startAt: flightAt('2027-02-05', '10:00') });
    const cancelled = addTrip({ status: 'cancelled' });
    addReservation({ tripId: cancelled, startAt: flightAt('2027-02-05', '10:00') });
    const silent = addTrip({ remindEnabled: false });
    addReservation({ tripId: silent, startAt: flightAt('2027-02-05', '10:00') });
    const tripId = addTrip({});
    addReservation({ tripId, status: 'cancelled', startAt: flightAt('2027-02-05', '10:00') });

    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 0 });
  });

  it('editar o horário troca o pendente e apagar a reserva limpa o pendente', () => {
    const tripId = addTrip({});
    const id = addReservation({ tripId, startAt: flightAt('2027-02-06', '10:00') });

    refreshReminderHorizon(core, ctx);
    expect(pendingOf(ctx, id)).toHaveLength(1);

    handle.db
      .update(travelReservations)
      .set({
        startAt: flightAt('2027-02-07', '10:00'),
        endAt: flightAt('2027-02-07', '12:00'),
        revision: 2,
      })
      .where(eq(travelReservations.id, id))
      .run();
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ created: 1, removed: 1 });
    expect(pendingOf(ctx, id)).toMatchObject([
      {
        occurrenceAt: flightAt('2027-02-07', '10:00'),
        dueAt: flightAt('2027-02-06', '10:00'),
      },
    ]);

    handle.db
      .update(travelReservations)
      .set({ deletedAt: env.clock.now(), revision: 3 })
      .where(eq(travelReservations.id, id))
      .run();
    expect(refreshReminderHorizon(core, ctx)).toMatchObject({ removed: 1 });
    expect(pendingOf(ctx, id)).toEqual([]);
  });

  it('o aviso é de cada membro que pode ler a viagem e sai quando ele deixa a cúpula', () => {
    const owner = ctx;
    const editor = addUser('Edu Editor');
    const cupolaId = addCupola(owner.userId, [
      { userId: owner.userId, role: 'owner' },
      { userId: editor.userId, role: 'editor' },
    ]);
    const tripId = addTrip({ cupolaId });
    const reservation = addReservation({ tripId, startAt: flightAt('2027-02-05', '22:40') });

    expect(refreshReminderHorizon(core, owner)).toMatchObject({ created: 1 });
    expect(refreshReminderHorizon(core, editor)).toMatchObject({ created: 1 });
    expect(pendingOf(owner, reservation)).toHaveLength(1);
    expect(pendingOf(editor, reservation)).toHaveLength(1);

    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(eq(cupolaMembers.userId, editor.userId))
      .run();
    expect(refreshReminderHorizon(core, editor)).toMatchObject({ removed: 1 });
    expect(pendingOf(editor, reservation)).toEqual([]);
    expect(pendingOf(owner, reservation)).toHaveLength(1);
  });

  it('respeita o orçamento da rodada e nada de viagem vira evento ou saída para o Google', () => {
    const tripId = addTrip({});
    addReservation({ tripId, startAt: flightAt('2027-02-05', '10:00') });
    addReservation({ tripId, startAt: flightAt('2027-02-06', '10:00') });
    addReservation({ tripId, startAt: flightAt('2027-02-07', '10:00') });

    expect(refreshReminderHorizon(core, ctx, { iterationBudget: 1 })).toMatchObject({ created: 1 });
    expect(handle.db.select().from(events).all()).toEqual([]);
    expect(handle.db.select().from(calendarOutbox).all()).toEqual([]);
  });
});
