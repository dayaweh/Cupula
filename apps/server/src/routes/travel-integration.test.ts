import { afterEach, describe, expect, it, vi } from 'vitest';
import { JOB_KINDS } from '@cupula/domain';
import { createReminderHorizonJob } from '../../../../packages/domain/src/services/reminder-horizon.ts';
import { API, call, readItems, readJson, text } from '../test-helpers.ts';
import { openTravelHarness, type TravelHarness } from '../../../../test-support/travel-harness.ts';

let harness: TravelHarness | undefined;

function current(): TravelHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

afterEach(() => {
  harness?.close();
  harness = undefined;
  vi.unstubAllGlobals();
});

async function createTrip(): Promise<string> {
  const response = await call(current().app, `${API}/travel/trips`, {
    cookie: current().cookie,
    json: {
      name: 'Lisboa e Porto 2027',
      timeZone: 'Europe/Lisbon',
      stops: [
        {
          city: 'Lisboa',
          country: 'Portugal',
          countryCode: 'PT',
          startDay: '2027-03-03',
          endDay: '2027-03-09',
        },
      ],
    },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function createReservation(tripId: string): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/travel/trips/${tripId}/reservations`, {
    cookie: current().cookie,
    json: {
      type: 'flight',
      title: 'Voo TP123',
      startAt: Date.UTC(2027, 1, 5, 22, 40),
      endAt: Date.UTC(2027, 1, 6, 2, 30),
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      confirmationCode: 'ABC123',
      status: 'confirmed',
      airline: 'TAP',
      flightNumber: 'TP123',
      origin: 'GRU',
      destination: 'LIS',
    },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

describe('integração: Início, agenda, busca, sino e nada ao Google', () => {
  it('leva a viagem ao overview, à agenda e à busca sem nenhuma requisição externa', async () => {
    harness = await openTravelHarness();
    const fetcher = vi.fn(() => Promise.reject(new Error('rede proibida no teste')));
    vi.stubGlobal('fetch', fetcher);

    const tripId = await createTrip();
    const reservation = await createReservation(tripId);
    const place = await call(current().app, `${API}/travel/places`, {
      cookie: current().cookie,
      json: {
        name: 'Lisboa',
        city: 'Lisboa',
        country: 'Portugal',
        countryCode: 'PT',
        lat: 38.7223,
        lon: -9.1393,
      },
    });
    const placeId = text((await readJson(place)).id);
    await call(current().app, `${API}/travel/places/${placeId}/visit`, {
      cookie: current().cookie,
      json: { day: '2027-02-06', tripId },
    });

    const overview = await call(current().app, `${API}/travel/trips/overview`, {
      cookie: current().cookie,
    });
    expect(await readJson(overview)).toMatchObject({
      next: { tripId, status: 'booked', destinationCode: 'LIS' },
      current: null,
    });

    const sources = await call(current().app, `${API}/agenda/sources`, {
      cookie: current().cookie,
    });
    expect((await readItems(sources)).map((source) => source.id)).toContain('travel');

    const feed = await call(
      current().app,
      `${API}/agenda/feed?from=${String(Date.UTC(2027, 0, 15))}&to=${String(Date.UTC(2027, 2, 18))}&sources=travel&limit=50`,
      { cookie: current().cookie },
    );
    expect(feed.status).toBe(200);
    const kinds = (await readItems(feed)).map((item) => item.kind);
    expect(kinds).toContain('trip');
    expect(kinds).toContain('trip_reservation');

    const tripSearch = await call(current().app, `${API}/search?q=Lisboa`, {
      cookie: current().cookie,
    });
    expect(await readItems(tripSearch)).toContainEqual(
      expect.objectContaining({ entityType: 'travel_trip', entityId: tripId }),
    );
    const reservationSearch = await call(current().app, `${API}/search?q=ABC123`, {
      cookie: current().cookie,
    });
    expect(await readItems(reservationSearch)).toContainEqual(
      expect.objectContaining({
        entityType: 'travel_reservation',
        entityId: text(reservation.id),
      }),
    );

    const settings = await call(current().app, `${API}/settings`, { cookie: current().cookie });
    expect(await readJson(settings)).toMatchObject({ online: { enabled: true } });

    expect(fetcher).not.toHaveBeenCalled();
    const logged = current().logs.join(' ');
    expect(logged).not.toContain('Lisboa');
    expect(logged).not.toContain('ABC123');
  });

  it('semeia o aviso da reserva no sino e limpa ao apagar a reserva', async () => {
    harness = await openTravelHarness();
    const tripId = await createTrip();
    const reservation = await createReservation(tripId);

    const runHorizon = async (): Promise<void> => {
      const handler = createReminderHorizonJob(current().core);
      await handler(
        {
          id: `horizon-${String(current().env.clock.now())}`,
          kind: JOB_KINDS.agendaReminderHorizon,
          userId: current().env.ctx.userId,
          payload: null,
          attempts: 0,
        },
        current().env.ctx,
      );
    };
    await runHorizon();

    const reminders = await call(
      current().app,
      `${API}/reminders?source=travel_reservation&limit=20`,
      { cookie: current().cookie },
    );
    expect(reminders.status).toBe(200);
    const pending = await readItems(reminders);
    expect(pending).toContainEqual(
      expect.objectContaining({ entityType: 'travel_reservation', title: 'Voo TP123 · Lisboa' }),
    );

    await call(
      current().app,
      `${API}/travel/trips/${tripId}/reservations/${text(reservation.id)}`,
      { cookie: current().cookie, method: 'DELETE' },
    );
    current().env.clock.advance(60_000);
    await runHorizon();
    const after = await call(current().app, `${API}/reminders?source=travel_reservation&limit=20`, {
      cookie: current().cookie,
    });
    expect(await readItems(after)).toHaveLength(0);
  });
});
