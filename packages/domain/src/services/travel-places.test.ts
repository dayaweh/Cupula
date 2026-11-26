import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newId, dreamLinks, dreams, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createTravelItineraryService } from './travel-itinerary.ts';
import type { TravelItineraryService } from './travel-itinerary.ts';
import { createTravelPlacesService } from './travel-places.ts';
import type { TravelPlacesService } from './travel-places.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly trips: TravelTripsService;
  readonly itinerary: TravelItineraryService;
  readonly places: TravelPlacesService;
  readonly activity: ActivityService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-travel-lugares-teste')),
    filesKey: Buffer.alloc(32, 103),
    dbKey: Buffer.alloc(32, 104),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    trips: createTravelTripsService(core),
    itinerary: createTravelItineraryService(core),
    places: createTravelPlacesService(core),
    activity: createActivityService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra', fixture.env.clock.now);
}

function trip(): string {
  return fixture.trips.create(fixture.ctx, {
    name: 'Lisboa e Porto 2027',
    startDay: '2027-03-03',
    endDay: '2027-03-09',
  }).id;
}

describe('lugares: quero conhecer e por onde andei', () => {
  it('guarda o desejo com coordenadas e a visita fica na lista e no tempo', () => {
    const placed = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.797,
      lon: -9.388,
    });

    expect(placed.kind).toBe('wish');
    expect(placed.revision).toBe(1);
    expect(placed.lat).toBeCloseTo(38.797, 6);
    expect(placed.lon).toBeCloseTo(-9.388, 6);
    expect(fixture.places.wishlist(fixture.ctx).items.map((item) => item.name)).toEqual(['Sintra']);
    expect(fixture.places.visited(fixture.ctx).items).toEqual([]);
    expect(fixture.places.timeline(fixture.ctx)).toEqual({
      countryCount: 0,
      cityCount: 0,
      years: [],
    });

    const visit = fixture.places.visit(fixture.ctx, placed.id, { day: '2027-03-04' });
    expect(visit.kind).toBe('visited');
    expect(visit.visitedDay).toBe('2027-03-04');
    expect(visit.tripId).toBeNull();
    expect(visit.itineraryItemId).toBeNull();
    expect(visit.revision).toBe(2);
    expect(fixture.places.wishlist(fixture.ctx).items).toEqual([]);
    const timeline = fixture.places.timeline(fixture.ctx);
    expect(timeline.countryCount).toBe(1);
    expect(timeline.cityCount).toBe(1);
    expect(timeline.years.map((year) => year.year)).toEqual([2027]);
    expect(timeline.years[0]?.countries).toEqual(['PT']);
    expect(timeline.years[0]?.places.map((item) => item.name)).toEqual(['Sintra']);

    const wish = fixture.places.wish(fixture.ctx, placed.id);
    expect(wish.kind).toBe('wish');
    expect(wish.visitedDay).toBeNull();
    expect(fixture.places.timeline(fixture.ctx).years).toEqual([]);
  });

  it('marca como visitado a partir de um item do roteiro, guardando a origem', () => {
    const tripId = trip();
    const item = fixture.itinerary.create(fixture.ctx, tripId, {
      day: '2027-03-05',
      title: 'Mosteiro dos Jerónimos',
    });
    const placed = fixture.places.create(fixture.ctx, {
      name: 'Mosteiro dos Jerónimos',
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
    });

    const visit = fixture.places.visit(fixture.ctx, placed.id, {
      day: '2027-03-05',
      tripId,
      itineraryItemId: item.id,
    });

    expect(visit.tripId).toBe(tripId);
    expect(visit.itineraryItemId).toBe(item.id);
    expect(fixture.places.visited(fixture.ctx).items.map((value) => value.id)).toEqual([placed.id]);
    expect(fixture.places.timeline(fixture.ctx).countryCount).toBe(1);
  });

  it('recusa item de outra viagem e item de outro dono', () => {
    const tripId = trip();
    const otherTrip = trip();
    const foreignItem = fixture.itinerary.create(fixture.ctx, otherTrip, {
      day: '2027-03-05',
      title: 'De outra viagem',
    });
    const placed = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });

    expect(() =>
      fixture.places.visit(fixture.ctx, placed.id, {
        day: '2027-03-05',
        tripId,
        itineraryItemId: foreignItem.id,
      }),
    ).toThrow(NotFoundError);

    const stranger = syntheticUser('Estranho');
    expect(() => fixture.places.visit(stranger, placed.id, { day: '2027-03-05' })).toThrow(
      NotFoundError,
    );
  });

  it('vira viagem sonho com o nome da cidade e o país, sem gastar o lugar', () => {
    const placed = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
    });

    const dream = fixture.places.createTripFromPlace(fixture.ctx, placed.id, {});

    expect(dream.name).toBe('Sintra, Portugal');
    expect(dream.status).toBe('dream');
    expect(dream.startDay).toBeNull();
    expect(dream.wishPlace?.id).toBe(placed.id);
    expect(fixture.places.wishlist(fixture.ctx).items.map((item) => item.id)).toEqual([placed.id]);

    const named = fixture.places.create(fixture.ctx, {
      name: 'Évora',
      city: 'Évora',
      country: 'Portugal',
    });
    expect(
      fixture.places.createTripFromPlace(fixture.ctx, named.id, { name: 'Évora 2028' }).name,
    ).toBe('Évora 2028');

    fixture.places.visit(fixture.ctx, placed.id, { day: '2026-03-05' });
    expect(() => fixture.places.createTripFromPlace(fixture.ctx, placed.id, {})).toThrow(
      ValidationError,
    );
  });

  it('edita com revisão, apaga com desfazer e isola por dono', () => {
    const placed = fixture.places.create(fixture.ctx, {
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
    });
    expect(() => fixture.places.update(fixture.ctx, placed.id, 9, { note: 'Nota' })).toThrow(
      ConflictError,
    );
    const updated = fixture.places.update(fixture.ctx, placed.id, 1, {
      note: 'Ir de trem',
      visitedDay: null,
    });
    expect(updated.note).toBe('Ir de trem');
    expect(updated.revision).toBe(2);

    fixture.places.remove(fixture.ctx, placed.id);
    expect(fixture.places.wishlist(fixture.ctx).items).toEqual([]);
    const entry = fixture.activity
      .list(fixture.ctx, { limit: 10, entityType: 'travel_place_delete' })
      .items.find((item) => item.action === 'delete');
    fixture.activity.undo(fixture.ctx, entry?.id ?? '');
    expect(fixture.places.wishlist(fixture.ctx).items.map((item) => item.id)).toEqual([placed.id]);

    const stranger = syntheticUser('Estranho');
    expect(fixture.places.wishlist(stranger).items).toEqual([]);
    expect(() => fixture.places.update(stranger, placed.id, 3, { note: 'Nada' })).toThrow(
      NotFoundError,
    );
    expect(() => {
      fixture.places.remove(stranger, placed.id);
    }).toThrow(NotFoundError);
  });

  it('busca nos lugares do dono com teto de oito', () => {
    for (let index = 0; index < 10; index += 1) {
      fixture.places.create(fixture.ctx, {
        name: `Lugar ${String(index)}`,
        city: 'Porto',
        country: 'Portugal',
        note: 'Perto do rio',
      });
    }
    const found = fixture.places.search(fixture.ctx, 'porto', 8);
    expect(found.items).toHaveLength(8);
    expect(fixture.places.search(fixture.ctx, 'rio', 8).items).toHaveLength(8);
    expect(fixture.places.search(fixture.ctx, 'Lisboa', 8).items).toEqual([]);
    const stranger = syntheticUser('Estranho');
    expect(fixture.places.search(stranger, 'porto', 8).items).toEqual([]);
  });
});

describe('lugares: leitura em lote', () => {
  function seedDreamLink(placeId: string, title: string): string {
    const now = fixture.env.clock.now();
    const dreamId = newId();
    fixture.handle.db
      .insert(dreams)
      .values({
        id: dreamId,
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        cupolaId: null,
        title,
        horizonKind: 'someday',
      })
      .run();
    fixture.handle.db
      .insert(dreamLinks)
      .values({
        id: newId(),
        userId: fixture.ctx.userId,
        createdAt: now,
        updatedAt: now,
        dreamId,
        targetType: 'travel_place',
        targetId: placeId,
        suggestionDismissedAt: null,
        revision: 1,
      })
      .run();
    return dreamId;
  }

  function dreamReads(run: () => void): string[] {
    const spy = vi.spyOn(fixture.handle.sqlite, 'prepare');
    try {
      run();
      return spy.mock.calls
        .map(([source]) => source)
        .filter((source) => source.includes('"dream_links"'));
    } finally {
      spy.mockRestore();
    }
  }

  it('lê o sonho de origem de todos os lugares numa consulta só', () => {
    const dreamIds: string[] = [];
    for (let index = 0; index < 3; index += 1) {
      const place = fixture.places.create(fixture.ctx, {
        name: `Lugar ${String(index)}`,
        city: 'Porto',
        country: 'Portugal',
      });
      dreamIds.push(seedDreamLink(place.id, `Sonho ${String(index)}`));
    }

    let listed: ReturnType<TravelPlacesService['wishlist']> | undefined;
    const reads = dreamReads(() => {
      listed = fixture.places.wishlist(fixture.ctx);
    });

    expect(reads).toHaveLength(1);
    expect(listed?.items.map((item) => item.dream?.id)).toEqual(dreamIds);
  });
});
