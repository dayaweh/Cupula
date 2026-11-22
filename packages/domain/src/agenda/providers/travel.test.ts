import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calendarOutbox,
  cupolaMembers,
  cupolas,
  events,
  newId,
  travelItineraryItems,
  travelReservations,
  travelStops,
  travelTrips,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, dayStartMs, formatDay, zonedDateTimeToInstant } from '../../calendar-time.ts';
import { Core } from '../../core.ts';
import { silentLogger, userCtx } from '../../ctx.ts';
import type { Ctx } from '../../ctx.ts';
import { createRegistry } from '../../entities.ts';
import { createRecurrenceWork } from '../../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../../test-helpers.ts';
import type { OpenVault } from '../../test-helpers.ts';
import type { AgendaBudget, AgendaRange } from '../registry.ts';
import { createTravelProvider } from './travel.ts';

const TZ = 'America/Sao_Paulo';
const TRIP_TZ = 'Europe/Lisbon';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'arquivos-provedor-viagens')),
    filesKey: Buffer.alloc(32, 21),
    dbKey: Buffer.alloc(32, 22),
    logger: silentLogger,
    now: env.clock.now,
  });
});

afterEach(() => {
  handle.close();
  cleanup();
});

function range(from: string, to: string): AgendaRange {
  return {
    from: zonedDateTimeToInstant(from, '00:00', TZ),
    to: zonedDateTimeToInstant(to, '00:00', TZ),
  };
}

function expand(from = '2027-03-01', to = '2027-03-12', limit = 100) {
  const budget: AgendaBudget = { limit, remaining: limit, work: createRecurrenceWork(100) };
  return createTravelProvider(core).expand(ctx, range(from, to), budget);
}

function addUser(displayName: string): Ctx {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-viagem', env.clock.now);
}

function addTrip(input: {
  readonly name: string;
  readonly startDay?: string | null;
  readonly endDay?: string | null;
  readonly timeZone?: string;
  readonly status?: 'dream' | 'planning' | 'cancelled';
  readonly userId?: string;
  readonly cupolaId?: string | null;
  readonly remindEnabled?: boolean;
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
      name: input.name,
      status: input.status ?? 'planning',
      startDay: input.startDay ?? null,
      endDay: input.endDay ?? null,
      timeZone: input.timeZone ?? TRIP_TZ,
      remindEnabled: input.remindEnabled ?? true,
      revision: 1,
    })
    .run();
  return id;
}

function addStop(input: {
  readonly tripId: string;
  readonly city: string;
  readonly startDay: string;
  readonly endDay: string;
}): void {
  const now = env.clock.now();
  handle.db
    .insert(travelStops)
    .values({
      id: newId(),
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      tripId: input.tripId,
      city: input.city,
      country: 'Portugal',
      startDay: input.startDay,
      endDay: input.endDay,
      position: 0,
      revision: 1,
    })
    .run();
}

function addReservation(input: {
  readonly tripId: string;
  readonly type?: 'flight' | 'stay' | 'car' | 'train' | 'tour' | 'restaurant' | 'other';
  readonly title?: string;
  readonly startAt: number;
  readonly endAt?: number;
  readonly timeZone?: string;
  readonly place?: string | null;
  readonly confirmationCode?: string | null;
  readonly status?: 'pending' | 'confirmed' | 'cancelled';
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(travelReservations)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      tripId: input.tripId,
      type: input.type ?? 'flight',
      title: input.title ?? 'Voo TP123',
      startAt: input.startAt,
      endAt: input.endAt ?? input.startAt + 2 * 60 * 60_000,
      timeZone: input.timeZone ?? TRIP_TZ,
      place: input.place ?? 'Lisboa',
      confirmationCode: input.confirmationCode ?? null,
      status: input.status ?? 'confirmed',
      paid: false,
      revision: 1,
    })
    .run();
  return id;
}

function addItem(input: {
  readonly tripId: string;
  readonly day: string | null;
  readonly time?: string | null;
  readonly title?: string;
  readonly place?: string | null;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(travelItineraryItems)
    .values({
      id,
      userId: ctx.userId,
      createdAt: now,
      updatedAt: now,
      tripId: input.tripId,
      day: input.day,
      position: 0,
      title: input.title ?? 'Alfama',
      time: input.time ?? null,
      place: input.place ?? null,
      revision: 1,
    })
    .run();
  return id;
}

describe('provedor "Viagens" do feed (2.4 e I1)', () => {
  it('devolve a viagem de dia inteiro, a reserva no fuso dela e o item com hora', () => {
    const tripId = addTrip({
      name: 'Lisboa e Porto 2027',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const departure = zonedDateTimeToInstant('2027-03-03', '22:40', TRIP_TZ);
    const reservationId = addReservation({
      tripId,
      startAt: departure,
      place: 'Lisboa',
      confirmationCode: 'ABC123',
    });
    const itemId = addItem({
      tripId,
      day: '2027-03-04',
      time: '09:30',
      title: 'Alfama',
      place: 'Lisboa',
    });

    expect(expand()).toEqual([
      {
        kind: 'trip',
        id: tripId,
        occurrenceAt: dayStartMs('2027-03-03', TRIP_TZ),
        title: 'Lisboa e Porto 2027',
        start: dayStartMs('2027-03-03', TRIP_TZ),
        end: dayStartMs('2027-03-10', TRIP_TZ),
        allDay: true,
        timeZone: TRIP_TZ,
        palette: 'teal',
        icon: 'plane',
        sourceId: null,
        navigable: true,
        meta: { tripId, tripName: 'Lisboa e Porto 2027', tripStatus: 'booked' },
      },
      {
        kind: 'trip_reservation',
        id: reservationId,
        occurrenceAt: departure,
        title: 'Voo TP123 · Lisboa',
        start: departure,
        end: departure + 2 * 60 * 60_000,
        allDay: false,
        timeZone: TRIP_TZ,
        palette: 'teal',
        icon: 'plane',
        sourceId: null,
        navigable: true,
        meta: {
          tripId,
          reservationId,
          reservationType: 'flight',
          place: 'Lisboa',
          confirmationCode: 'ABC123',
        },
      },
      {
        kind: 'trip_item',
        id: itemId,
        occurrenceAt: zonedDateTimeToInstant('2027-03-04', '09:30', TRIP_TZ),
        title: 'Alfama',
        start: zonedDateTimeToInstant('2027-03-04', '09:30', TRIP_TZ),
        end: zonedDateTimeToInstant('2027-03-04', '09:30', TRIP_TZ) + 60 * 60_000,
        allDay: false,
        timeZone: TRIP_TZ,
        palette: 'teal',
        icon: 'map-pin',
        sourceId: null,
        navigable: true,
        meta: { tripId, itemId, place: 'Lisboa' },
      },
    ]);
  });

  it('converte o horário da reserva para o fuso do usuário e usa bilhete fora do voo', () => {
    const tripId = addTrip({ name: 'Porto', startDay: '2027-03-03', endDay: '2027-03-09' });
    const checkIn = zonedDateTimeToInstant('2027-03-03', '23:00', TRIP_TZ);
    const reservationId = addReservation({
      tripId,
      type: 'stay',
      title: 'Hotel Avenida',
      startAt: checkIn,
      place: 'Porto',
    });

    const [reservation] = expand('2027-03-03', '2027-03-04').filter(
      (item) => item.id === reservationId,
    );
    expect(reservation).toMatchObject({
      start: checkIn,
      end: checkIn + 2 * 60 * 60_000,
      allDay: false,
      timeZone: TRIP_TZ,
      icon: 'ticket',
      meta: { reservationId, reservationType: 'stay', place: 'Porto' },
    });
    expect(new Date(checkIn).toISOString()).toBe('2027-03-03T23:00:00.000Z');
  });

  it('sonho, cancelada e item sem hora ficam fora, e as paradas dão a faixa', () => {
    addTrip({ name: 'Sonho', status: 'dream' });
    const cancelled = addTrip({
      name: 'Cancelada',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
      status: 'cancelled',
    });
    addReservation({
      tripId: cancelled,
      startAt: zonedDateTimeToInstant('2027-03-04', '10:00', TRIP_TZ),
    });
    const withStops = addTrip({ name: 'Paradas' });
    addStop({ tripId: withStops, city: 'Lisboa', startDay: '2027-03-03', endDay: '2027-03-06' });
    addStop({ tripId: withStops, city: 'Porto', startDay: '2027-03-06', endDay: '2027-03-09' });
    addItem({ tripId: withStops, day: '2027-03-04', title: 'Sem hora' });
    addItem({ tripId: withStops, day: null, time: '11:00', title: 'Sem dia' });

    expect(expand()).toEqual([
      {
        kind: 'trip',
        id: withStops,
        occurrenceAt: dayStartMs('2027-03-03', TRIP_TZ),
        title: 'Paradas',
        start: dayStartMs('2027-03-03', TRIP_TZ),
        end: dayStartMs('2027-03-10', TRIP_TZ),
        allDay: true,
        timeZone: TRIP_TZ,
        palette: 'teal',
        icon: 'plane',
        sourceId: null,
        navigable: true,
        meta: { tripId: withStops, tripName: 'Paradas', tripStatus: 'planning' },
      },
    ]);
  });

  it('respeita a janela, o orçamento da fonte e o dono da viagem', () => {
    const mine = addTrip({ name: 'Minha', startDay: '2027-03-03', endDay: '2027-03-04' });
    const second = addTrip({ name: 'Outra minha', startDay: '2027-03-06', endDay: '2027-03-07' });
    const other = addUser('Outra pessoa');
    const theirs = addTrip({
      name: 'Alheia',
      startDay: '2027-03-03',
      endDay: '2027-03-04',
      userId: other.userId,
    });

    expect(expand('2027-03-03', '2027-03-05').map((item) => item.id)).toEqual([mine]);
    expect(expand('2027-06-01', '2027-06-10')).toEqual([]);
    expect(expand('2027-03-01', '2027-03-12', 0)).toEqual([]);
    expect(expand('2027-03-01', '2027-03-12', 1).map((item) => item.id)).toEqual([mine, second]);
    expect(expand('2027-03-01', '2027-03-12').map((item) => item.id)).not.toContain(theirs);
  });

  it('membro da cúpula lê a viagem compartilhada e o de fora não', () => {
    const cupolaId = newId();
    const now = env.clock.now();
    handle.db
      .insert(cupolas)
      .values({
        id: cupolaId,
        userId: ctx.userId,
        name: 'Casa',
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
    const member = addUser('Membro');
    handle.db
      .insert(cupolaMembers)
      .values({
        id: newId(),
        cupolaId,
        userId: member.userId,
        role: 'viewer',
        revision: 1,
        createdAt: now,
        updatedAt: now,
      })
      .run();
    const stranger = addUser('Estranho');
    const tripId = addTrip({
      name: 'Da casa',
      startDay: '2027-03-03',
      endDay: '2027-03-04',
      cupolaId,
    });

    const budget: AgendaBudget = { limit: 10, remaining: 10, work: createRecurrenceWork(50) };
    const window = range('2027-03-01', '2027-03-12');
    const provider = createTravelProvider(core);
    expect(provider.expand(member, window, budget).map((item) => item.id)).toEqual([tripId]);
    expect(provider.expand(stranger, window, budget)).toEqual([]);
  });

  it('usa o mesmo "hoje" do detalhe e da lista, no fuso do usuário', () => {
    env.clock.advance(3 * 60 * 60_000);
    const utcToday = formatDay(env.clock.now(), 'UTC');
    const start = addDays(utcToday, 1);
    const end = addDays(utcToday, 2);
    const tripId = addTrip({
      name: 'Kiritimati',
      startDay: start,
      endDay: end,
      timeZone: 'Pacific/Kiritimati',
    });
    addReservation({
      tripId,
      startAt: zonedDateTimeToInstant(start, '10:00', 'Pacific/Kiritimati'),
      timeZone: 'Pacific/Kiritimati',
    });

    const [trip] = expand(utcToday, addDays(utcToday, 3)).filter((item) => item.id === tripId);
    expect(trip?.meta).toMatchObject({ tripId, tripStatus: 'booked' });
  });

  it('lê viagens, paradas, reservas e itens em lote, sem N+1', () => {
    for (let index = 0; index < 4; index += 1) {
      const tripId = addTrip({
        name: `Viagem ${String(index)}`,
        startDay: '2027-03-03',
        endDay: '2027-03-05',
      });
      addStop({ tripId, city: 'Lisboa', startDay: '2027-03-03', endDay: '2027-03-05' });
      addReservation({
        tripId,
        startAt: zonedDateTimeToInstant('2027-03-04', '10:00', TRIP_TZ),
      });
      addItem({ tripId, day: '2027-03-04', time: '09:00' });
    }

    const spy = vi.spyOn(handle.sqlite, 'prepare');
    try {
      expect(expand()).toHaveLength(12);
      const selects = spy.mock.calls
        .map(([source]) => source.trimStart().toLowerCase())
        .filter((source) => source.startsWith('select'));
      expect(selects.length).toBeLessThanOrEqual(6);
    } finally {
      spy.mockRestore();
    }
  });

  it('nada de viagem vira evento nem saída para o Google', () => {
    const tripId = addTrip({ name: 'Lisboa', startDay: '2027-03-03', endDay: '2027-03-09' });
    addReservation({ tripId, startAt: zonedDateTimeToInstant('2027-03-04', '10:00', TRIP_TZ) });
    addItem({ tripId, day: '2027-03-04', time: '09:00' });

    expect(expand()).toHaveLength(3);
    expect(handle.db.select().from(events).all()).toEqual([]);
    expect(handle.db.select().from(calendarOutbox).all()).toEqual([]);
  });
});
