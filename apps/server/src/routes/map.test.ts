import { afterEach, describe, expect, it } from 'vitest';
import { API, call, readError, readJson } from '../test-helpers.ts';
import { openTravelHarness, type TravelHarness } from './travel-test-helpers.ts';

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

async function setOnline(enabled: boolean): Promise<void> {
  const response = await call(current().app, `${API}/settings`, {
    cookie: current().cookie,
    method: 'PATCH',
    json: { online: { enabled } },
  });
  expect(response.status).toBe(200);
}

describe('repasse de mapa', () => {
  it('serve o estilo reescrito sem host externo e guarda os tiles no cache', async () => {
    harness = await openTravelHarness();
    const style = await call(current().app, `${API}/map/style.json`, {
      cookie: current().cookie,
    });
    expect(style.status).toBe(200);
    const text = await style.text();
    expect(text).not.toContain('openfreemap.org');
    expect(text).not.toMatch(/https?:\/\//u);
    const parsed = JSON.parse(text) as {
      sources: Record<string, { tiles: string[] }>;
      glyphs: string;
      sprite: string;
    };
    expect(parsed.sources['openmaptiles']?.tiles).toEqual(['/api/v1/map/tiles/{z}/{x}/{y}']);
    expect(parsed.glyphs).toBe('/api/v1/map/fonts/{fontstack}/{range}');
    expect(parsed.sprite).toBe('/api/v1/map/sprite/basic');

    const tile = await call(current().app, `${API}/map/tiles/0/0/0`, {
      cookie: current().cookie,
    });
    expect(tile.status).toBe(200);
    expect(tile.headers.get('content-type')).toBe('application/vnd.mapbox-vector-tile');
    expect(tile.headers.get('x-content-type-options')).toBe('nosniff');
    expect(tile.headers.get('content-security-policy')).toContain('sandbox');
    await call(current().app, `${API}/map/tiles/0/0/0`, { cookie: current().cookie });
    expect(current().maps.calls.filter((entry) => entry.method === 'tile')).toHaveLength(1);

    const glyph = await call(current().app, `${API}/map/fonts/Open%20Sans%20Regular/0-255`, {
      cookie: current().cookie,
    });
    expect(glyph.status).toBe(200);

    const sprite = await call(current().app, `${API}/map/sprite/basic`, {
      cookie: current().cookie,
    });
    expect(sprite.status).toBe(200);
    expect(sprite.headers.get('content-type')).toBe('image/png');
  });

  it('recusa caminho de fora da faixa, fonte estranha e sprite desconhecido', async () => {
    harness = await openTravelHarness();
    const zoom = await call(current().app, `${API}/map/tiles/15/0/0`, {
      cookie: current().cookie,
    });
    expect(zoom.status).toBe(400);
    const outOfRange = await call(current().app, `${API}/map/tiles/2/4/0`, {
      cookie: current().cookie,
    });
    expect(outOfRange.status).toBe(400);
    const font = await call(current().app, `${API}/map/fonts/..%2Fsecret/0-255`, {
      cookie: current().cookie,
    });
    expect(font.status).toBe(400);
    const sprite = await call(current().app, `${API}/map/sprite/evil`, {
      cookie: current().cookie,
    });
    expect(sprite.status).toBe(400);
  });

  it('com recursos online desligados responde 409 e não chama o cliente', async () => {
    harness = await openTravelHarness();
    await setOnline(false);
    const style = await call(current().app, `${API}/map/style.json`, {
      cookie: current().cookie,
    });
    expect(style.status).toBe(409);
    expect(await readError(style)).toMatchObject({ code: 'invalid_state' });
    const tile = await call(current().app, `${API}/map/tiles/0/0/0`, {
      cookie: current().cookie,
    });
    expect(tile.status).toBe(409);
    expect(current().maps.callCount()).toBe(0);
  });
});

describe('busca de lugar', () => {
  it('usa a fonte falsa, cacheia a consulta e recusa com recursos online desligados', async () => {
    harness = await openTravelHarness();
    const first = await call(current().app, `${API}/travel/geocode?q=Sintra`, {
      cookie: current().cookie,
    });
    expect(first.status).toBe(200);
    const found = await readJson(first);
    const items = Array.isArray(found.items) ? found.items : [];
    expect(items[0]).toMatchObject({
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
    });
    await call(current().app, `${API}/travel/geocode?q=Sintra`, { cookie: current().cookie });
    expect(current().places.callCount()).toBe(1);

    await setOnline(false);
    const offline = await call(current().app, `${API}/travel/geocode?q=Porto`, {
      cookie: current().cookie,
    });
    expect(offline.status).toBe(409);
    expect(await readError(offline)).toMatchObject({ code: 'invalid_state' });
    expect(current().places.callCount()).toBe(1);
  });

  it('serve os contornos embutidos sem rede', async () => {
    harness = await openTravelHarness();
    const world = await call(current().app, `${API}/travel/world`, {
      cookie: current().cookie,
    });
    expect(world.status).toBe(200);
    expect(world.headers.get('content-type')).toContain('application/geo+json');
    expect(await readJson(world)).toMatchObject({ type: 'FeatureCollection' });
  });
});
