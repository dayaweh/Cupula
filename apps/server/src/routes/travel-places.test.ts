import { afterEach, describe, expect, it } from 'vitest';
import { API, call, readError, readItems, readJson, text } from '../test-helpers.ts';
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
});

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

function photoForm(bytes: Buffer, name: string): FormData {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), name);
  return form;
}

async function createTrip(name = 'Fotos'): Promise<string> {
  const response = await call(current().app, `${API}/travel/trips`, {
    cookie: current().cookie,
    json: { name },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

describe('lugares: visitar, desejar, linha do tempo e viagem sonho', () => {
  it('marca o lugar como visitado, conta países e cidades e cria a viagem sonho', async () => {
    harness = await openTravelHarness();
    const created = await call(current().app, `${API}/travel/places`, {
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
    expect(created.status).toBe(201);
    const place = await readJson(created);
    const placeId = text(place.id);
    expect(place).toMatchObject({ kind: 'wish', visitedDay: null, countryCode: 'PT' });

    const wishlist = await call(current().app, `${API}/travel/places?kind=wish`, {
      cookie: current().cookie,
    });
    expect(await readItems(wishlist)).toMatchObject([{ id: placeId }]);

    const visited = await call(current().app, `${API}/travel/places/${placeId}/visit`, {
      cookie: current().cookie,
      json: { day: '2027-01-05' },
    });
    expect(visited.status).toBe(200);
    expect(await readJson(visited)).toMatchObject({ kind: 'visited', visitedDay: '2027-01-05' });

    const timeline = await call(current().app, `${API}/travel/places/timeline`, {
      cookie: current().cookie,
    });
    expect(timeline.status).toBe(200);
    expect(await readJson(timeline)).toMatchObject({
      countryCount: 1,
      cityCount: 1,
      years: [{ year: 2027, countries: ['PT'] }],
    });

    const search = await call(current().app, `${API}/travel/places/search?q=lis&limit=5`, {
      cookie: current().cookie,
    });
    expect(search.status).toBe(200);
    expect(await readItems(search)).toMatchObject([{ id: placeId, name: 'Lisboa' }]);

    const wished = await call(current().app, `${API}/travel/places/${placeId}/wish`, {
      cookie: current().cookie,
      method: 'POST',
    });
    expect(await readJson(wished)).toMatchObject({ kind: 'wish', visitedDay: null });

    const edited = await call(current().app, `${API}/travel/places/${placeId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 3, note: 'Pastéis de Belém' },
    });
    expect(edited.status).toBe(200);
    expect(await readJson(edited)).toMatchObject({ note: 'Pastéis de Belém', revision: 4 });

    const extra = await call(current().app, `${API}/travel/places`, {
      cookie: current().cookie,
      json: { name: 'Porto', city: 'Porto', country: 'Portugal', countryCode: 'PT' },
    });
    const extraId = text((await readJson(extra)).id);
    const deleted = await call(current().app, `${API}/travel/places/${extraId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(deleted.status).toBe(200);

    const dream = await call(current().app, `${API}/travel/places/${placeId}/trip`, {
      cookie: current().cookie,
      json: {},
    });
    expect(dream.status).toBe(201);
    expect(await readJson(dream)).toMatchObject({
      name: 'Lisboa, Portugal',
      status: 'dream',
      wishPlace: { id: placeId },
    });
  });
});

describe('fotos da galeria', () => {
  it('envia a primeira foto como capa, edita, reordena e apaga limpando a capa', async () => {
    harness = await openTravelHarness();
    const tripId = await createTrip();
    const first = await call(current().app, `${API}/travel/trips/${tripId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(PNG, 'lisboa.png'),
    });
    expect(first.status).toBe(201);
    const photo = await readJson(first);
    const photoId = text(photo.id);
    const fileId = text(photo.fileId);
    expect(photo).toMatchObject({ position: 0, caption: null, takenDay: null });

    const detail = await call(current().app, `${API}/travel/trips/${tripId}`, {
      cookie: current().cookie,
    });
    expect(await readJson(detail)).toMatchObject({ coverFileId: fileId });

    const content = await call(current().app, `${API}/files/${fileId}`, {
      cookie: current().cookie,
    });
    expect(content.status).toBe(200);
    expect(content.headers.get('content-type')).toBe('image/png');
    expect(content.headers.get('content-security-policy')).toContain('sandbox');

    const edited = await call(current().app, `${API}/travel/trips/${tripId}/photos/${photoId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, caption: 'Praça do Comércio', takenDay: '2027-03-04' },
    });
    expect(edited.status).toBe(200);
    expect(await readJson(edited)).toMatchObject({
      caption: 'Praça do Comércio',
      takenDay: '2027-03-04',
    });

    const second = await call(current().app, `${API}/travel/trips/${tripId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(PNG, 'porto.png'),
    });
    expect(second.status).toBe(201);
    const secondBody = await readJson(second);
    const secondId = text(secondBody.id);
    const secondFileId = text(secondBody.fileId);

    const cover = await call(current().app, `${API}/travel/trips/${tripId}/cover`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { photoId: secondId, baseRevision: 1 },
    });
    expect(cover.status).toBe(200);
    expect(await readJson(cover)).toMatchObject({ coverFileId: secondFileId });

    const order = await call(current().app, `${API}/travel/trips/${tripId}/photos/order`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { ids: [secondId, photoId] },
    });
    expect(order.status).toBe(200);
    const list = await call(current().app, `${API}/travel/trips/${tripId}/photos`, {
      cookie: current().cookie,
    });
    expect(await readItems(list)).toMatchObject([{ id: secondId }, { id: photoId }]);

    const removed = await call(current().app, `${API}/travel/trips/${tripId}/photos/${secondId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    const after = await call(current().app, `${API}/travel/trips/${tripId}`, {
      cookie: current().cookie,
    });
    expect(await readJson(after)).toMatchObject({ coverFileId: null });
  });

  it('recusa SVG e foto acima de 10 MiB', async () => {
    harness = await openTravelHarness();
    const tripId = await createTrip();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    const rejected = await call(current().app, `${API}/travel/trips/${tripId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(svg, 'desenho.svg'),
    });
    expect(rejected.status).toBe(400);

    const huge = Buffer.alloc(10 * 1024 * 1024 + 1, 0x89);
    const tooLarge = await call(current().app, `${API}/travel/trips/${tripId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: photoForm(huge, 'grande.png'),
    });
    expect(tooLarge.status).toBe(413);
    expect(await readError(tooLarge)).toMatchObject({ code: 'payload_too_large' });
  });
});
