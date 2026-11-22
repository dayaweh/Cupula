import path from 'node:path';
import { existsSync, readdirSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ACTIVITY_ENTITY_TYPES } from '@cupula/contracts';
import { dumpTable, newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { DEFAULT_TIME_ZONE, formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { InvalidStateError } from '../errors.ts';
import { ExternalError } from '../external/http.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createFakeMapTileClient } from '../test-support/travel-fake-maps.ts';
import { createFakePlaceSearchClient } from '../test-support/travel-fake-places.ts';
import { createFakeTravelRateClient } from '../test-support/travel-fake-rates.ts';
import { createServices } from './index.ts';
import type { Services } from './index.ts';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');

function pngChunk(type: string, chunk: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(chunk.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), chunk]);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(body) >>> 0, 0);
  return Buffer.concat([length, body, checksum]);
}

function png(side: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header[8] = 8;
  header[9] = 2;
  const raw = Buffer.alloc(side * (1 + side * 3));
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly services: Services;
  readonly rates: ReturnType<typeof createFakeTravelRateClient>;
  readonly places: ReturnType<typeof createFakePlaceSearchClient>;
  readonly maps: ReturnType<typeof createFakeMapTileClient>;
}

let fixture: Fixture | undefined;

function extraCore(env: OpenVault, handle: DatabaseHandle, seed: number): Core {
  return new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, `files-extra-${String(seed)}`)),
    filesKey: Buffer.alloc(32, seed),
    dbKey: Buffer.alloc(32, seed + 1),
    logger: silentLogger,
    now: env.clock.now,
  });
}

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = extraCore(env, handle, 101);
  const rates = createFakeTravelRateClient();
  const places = createFakePlaceSearchClient();
  const maps = createFakeMapTileClient();
  const services = createServices(core, {
    external: { rates: rates.client, places: places.client, maps: maps.client },
  });
  return { env, handle, core, services, rates, places, maps };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture?.handle.close();
  cleanup();
  fixture = undefined;
});

function current(): Fixture {
  if (fixture === undefined) {
    throw new Error('faltou o cenário');
  }
  return fixture;
}

function today(): string {
  return formatDay(current().env.clock.now(), DEFAULT_TIME_ZONE);
}

function reservationInstant(day: string, time: string, timeZone: string): number {
  const [year, month, dayOfMonth] = day.split('-').map(Number) as [number, number, number];
  const [hours, minutes] = time.split(':').map(Number) as [number, number];
  let result = Date.UTC(year, month - 1, dayOfMonth, hours, minutes);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(result);
    const part = (type: string): number =>
      Number(formatted.find((entry) => entry.type === type)?.value ?? '0');
    const wall = Date.UTC(
      part('year'),
      part('month') - 1,
      part('day'),
      part('hour'),
      part('minute'),
    );
    const target = Date.UTC(year, month - 1, dayOfMonth, hours, minutes);
    result += target - wall;
  }
  return result;
}

function accountId(services: Services): string {
  return services.financeAccounts.create(current().env.ctx, {
    name: 'Conta da viagem',
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: today(),
  }).id;
}

function createTrip(services: Services = current().services): string {
  return services.travelTrips.create(current().env.ctx, {
    name: 'Lisboa e Porto 2027',
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    defaultAccountId: accountId(services),
  }).id;
}

function createReservation(
  tripId: string,
  amountMinor: number | null = 42_000,
  services: Services = current().services,
): string {
  const startAt = reservationInstant('2027-03-03', '22:40', 'Europe/Lisbon');
  return services.travelReservations.create(current().env.ctx, tripId, {
    type: 'flight',
    title: 'Voo para Lisboa',
    startAt,
    endAt: startAt + 2 * 60 * 60_000,
    timeZone: 'Europe/Lisbon',
    confirmationCode: 'ABC123',
    status: 'confirmed',
    ...(amountMinor === null ? {} : { amountMinor, currency: 'BRL' }),
  }).id;
}

describe('fiação dos serviços de Viagens', () => {
  it('expõe viagens, roteiro, reservas, dinheiro, checklists, fotos, lugares, companheiros, mapa e busca', () => {
    const { services, env } = current();
    for (const name of [
      'travelTrips',
      'travelItinerary',
      'travelReservations',
      'travelMoney',
      'travelChecklists',
      'travelPhotos',
      'travelPlaces',
      'travelCompanions',
      'mapProxy',
      'travelGeocoding',
    ] as const) {
      expect(services[name], name).toBeDefined();
    }

    const trip = services.travelTrips.create(env.ctx, { name: 'Caminho do vinho' });
    expect(services.travelTrips.get(env.ctx, trip.id).name).toBe('Caminho do vinho');
    expect(services.travelChecklists.templates(env.ctx).items.map((item) => item.name)).toContain(
      'Mala',
    );
  });

  it('grava os tipos de atividade que ainda faltavam no contrato', async () => {
    const { services, env, core } = current();
    const tripId = createTrip();
    services.travelTrips.update(env.ctx, tripId, 1, {
      stops: [
        { city: 'Lisboa', country: 'Portugal', startDay: '2027-03-03', endDay: '2027-03-06' },
      ],
    });
    services.travelItinerary.create(env.ctx, tripId, { day: '2027-03-04', title: 'Alfama' });
    const reservationId = createReservation(tripId);
    const reservation = services.travelReservations.get(env.ctx, tripId, reservationId);
    await services.travelReservations.addFile(
      env.ctx,
      tripId,
      reservationId,
      PDF_BYTES,
      'bilhete.pdf',
    );
    await services.travelReservations.setPaid(
      env.ctx,
      tripId,
      reservationId,
      true,
      reservation.revision,
    );
    services.travelChecklists.createTemplate(env.ctx, {
      name: 'Praia',
      items: [{ title: 'Protetor' }],
    });

    for (const entityType of [
      'travel_trip_edit',
      'travel_itinerary_item',
      'travel_reservation',
      'travel_reservation_paid',
      'travel_reservation_file',
      'travel_checklist_template',
    ]) {
      const page = services.activity.list(env.ctx, { limit: 50, entityType });
      expect(page.items.length, entityType).toBeGreaterThan(0);
      expect((ACTIVITY_ENTITY_TYPES as readonly string[]).includes(entityType), entityType).toBe(
        true,
      );
    }
    expect(new Set(ACTIVITY_ENTITY_TYPES).size).toBe(ACTIVITY_ENTITY_TYPES.length);
    expect(dumpTable(core.handle, 'calendar_outbox')).toEqual([]);
  });

  it('os clientes externos entram por injeção e o cache de mapas fica em <dataDir>/map-cache', async () => {
    const { services, env, maps, places, rates } = current();
    const style = await services.mapProxy.style(env.ctx);
    expect(Buffer.from(style.bytes).toString('utf8')).not.toContain('tiles.openfreemap.org');
    expect((await services.mapProxy.style(env.ctx)).bytes).toEqual(style.bytes);
    expect(maps.callCount()).toBe(1);
    const cacheDir = path.join(env.dataDir, 'map-cache');
    expect(existsSync(cacheDir)).toBe(true);
    expect(readdirSync(cacheDir).length).toBeGreaterThan(0);

    const search = await services.travelGeocoding.search(env.ctx, 'Sintra');
    expect(search.items.map((item) => item.name)).toEqual(['Sintra', 'Lisboa']);
    expect(places.terms).toEqual(['Sintra']);

    const rate = await services.travelMoney.refreshRate(env.ctx, {
      currency: 'EUR',
      day: '2026-11-21',
    });
    expect(rate).toMatchObject({
      rateScaled: 612_000_000,
      day: '2026-11-21',
      source: 'awesomeapi',
    });
    expect(rates.calls).toEqual([{ method: 'on', pair: 'EUR-BRL', day: '2026-11-21' }]);
  });

  it('o verificador online lê settings.online.enabled sem chamar os fakes', async () => {
    const { services, env, maps, places } = current();
    services.settings.patch(env.ctx, { online: { enabled: false } });
    await expect(services.travelGeocoding.search(env.ctx, 'Sintra')).rejects.toBeInstanceOf(
      InvalidStateError,
    );
    await expect(services.mapProxy.style(env.ctx)).rejects.toBeInstanceOf(InvalidStateError);
    expect(places.callCount()).toBe(0);
    expect(maps.callCount()).toBe(0);

    services.settings.patch(env.ctx, { online: { enabled: true } });
    const found = await services.travelGeocoding.search(env.ctx, 'Sintra');
    expect(found.items.map((item) => item.name)).toEqual(['Sintra', 'Lisboa']);
    expect(places.callCount()).toBe(1);
  });

  it('o interruptor online vale para quem pede, não para o primeiro usuário', async () => {
    const { services, env, handle, maps, places } = current();
    const memberId = newId();
    const now = env.clock.now();
    handle.db
      .insert(users)
      .values({ id: memberId, displayName: 'Membro', createdAt: now, updatedAt: now })
      .run();
    const memberCtx = env.vault.ctx({ userId: memberId }, 'req-membro');

    services.settings.patch(env.ctx, { online: { enabled: false } });

    await expect(services.travelGeocoding.search(env.ctx, 'Sintra')).rejects.toBeInstanceOf(
      InvalidStateError,
    );
    await expect(services.mapProxy.style(env.ctx)).rejects.toBeInstanceOf(InvalidStateError);
    const found = await services.travelGeocoding.search(memberCtx, 'Sintra');
    expect(found.items.map((item) => item.name)).toEqual(['Sintra', 'Lisboa']);
    await expect(services.mapProxy.style(memberCtx)).resolves.toBeDefined();
    expect(places.callCount()).toBe(1);
    expect(maps.callCount()).toBe(1);
  });

  it('sem injeção, os clientes de produção usam o fetch global', async () => {
    const { env, handle } = current();
    const services = createServices(extraCore(env, handle, 103));
    await expect(services.travelGeocoding.search(env.ctx, 'Sintra')).rejects.toBeInstanceOf(
      ExternalError,
    );
    await expect(services.mapProxy.style(env.ctx)).rejects.toBeInstanceOf(ExternalError);
  });

  it('criar viagem, reserva e gasto não gera linha no calendar_outbox nem chamada ao Google (I14)', async () => {
    const { env, handle, rates, places, maps } = current();
    const googleFetch = vi.fn<typeof fetch>();
    const wired = createServices(extraCore(env, handle, 105), {
      google: {
        tokensKey: Buffer.alloc(32, 107),
        redirectUri: 'http://127.0.0.1:0/api/v1/integrations/google/callback',
        fetch: googleFetch,
      },
      external: { rates: rates.client, places: places.client, maps: maps.client },
    });
    const tripId = createTrip(wired);
    const reservationId = createReservation(tripId, 42_000, wired);
    const reservation = wired.travelReservations.get(env.ctx, tripId, reservationId);
    await wired.travelReservations.setPaid(
      env.ctx,
      tripId,
      reservationId,
      true,
      reservation.revision,
    );
    await wired.travelMoney.createExpense(env.ctx, tripId, {
      category: 'food',
      description: 'Jantar',
      day: today(),
      amountMinor: 4_200,
      currency: 'BRL',
    });
    expect(dumpTable(handle, 'calendar_outbox')).toEqual([]);
    expect(googleFetch).not.toHaveBeenCalled();
  });

  it('serve a foto da galeria e os companheiros', async () => {
    const { services, env } = current();
    const tripId = createTrip();
    const photo = await services.travelPhotos.upload(env.ctx, tripId, png(8), 'praça.png');
    expect(services.travelTrips.get(env.ctx, tripId).coverFileId).toBe(photo.fileId);
    expect(services.travelCompanions.list(env.ctx, tripId).items).toEqual([]);
    const person = services.people.create(env.ctx, { name: 'Helena Prado' });
    expect(services.travelCompanions.add(env.ctx, tripId, person.id).personId).toBe(person.id);
  });
});
