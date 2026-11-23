import { afterEach, describe, expect, it } from 'vitest';
import { API, call, readError, readJson } from '../test-helpers.ts';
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
    expect(text).not.toMatch(/https?:/iu);
    expect(text).not.toContain('evil.example');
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

    const noto = await call(current().app, `${API}/map/fonts/Noto%20Sans%20Regular/256-511`, {
      cookie: current().cookie,
    });
    expect(noto.status).toBe(200);
    expect(noto.headers.get('content-type')).toBe('application/x-protobuf');
    const stack = await call(
      current().app,
      `${API}/map/fonts/Noto%20Sans%20Regular%2CNoto%20Sans%20Bold/0-255`,
      { cookie: current().cookie },
    );
    expect(stack.status).toBe(200);
    expect(
      current()
        .maps.calls.filter((entry) => entry.method === 'glyphs')
        .map((entry) => ({
          font: entry.font,
          range: entry.range,
        })),
    ).toEqual([
      { font: 'Open Sans Regular', range: '0-255' },
      { font: 'Noto Sans Regular', range: '256-511' },
      { font: 'Noto Sans Regular,Noto Sans Bold', range: '0-255' },
    ]);

    const spriteJson = await call(current().app, `${API}/map/sprite/basic.json`, {
      cookie: current().cookie,
    });
    expect(spriteJson.status).toBe(200);
    expect(spriteJson.headers.get('content-type')).toBe('application/json');
    expect(spriteJson.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await readJson(spriteJson)).toEqual({});

    const sprite = await call(current().app, `${API}/map/sprite/basic.png`, {
      cookie: current().cookie,
    });
    expect(sprite.status).toBe(200);
    expect(sprite.headers.get('content-type')).toBe('image/png');

    const retina = await call(current().app, `${API}/map/sprite/basic@2x.png`, {
      cookie: current().cookie,
    });
    expect(retina.status).toBe(200);
    expect(retina.headers.get('content-type')).toBe('image/png');

    expect(current().maps.calls.filter((entry) => entry.method === 'sprite')).toEqual([
      { method: 'sprite', name: 'basic', file: 'json' },
      { method: 'sprite', name: 'basic', file: 'png' },
      { method: 'sprite', name: 'basic@2x', file: 'png' },
    ]);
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
    const spriteType = await call(current().app, `${API}/map/sprite/basic.svg`, {
      cookie: current().cookie,
    });
    expect(spriteType.status).toBe(400);
    const spriteBare = await call(current().app, `${API}/map/sprite/basic`, {
      cookie: current().cookie,
    });
    expect(spriteBare.status).toBe(400);
  });

  it('recusa travessia codificada, barra codificada e query de host antes de qualquer fetch', async () => {
    harness = await openTravelHarness();
    const paths = [
      '/map/tiles/%2e%2e/0/0',
      '/map/tiles/0/0/0%2f..%2f',
      '/map/fonts/%2e%2e%2Fetc/0-255',
      '/map/fonts/Noto%2FSans/0-255',
      '/map/fonts/Noto%20Sans/0-255%2e%2e',
      '/map/sprite/%2e%2e',
      '/map/sprite/basic%2F..%2Fsecret',
      '/map/sprite/basic.json%2F..%2Fsecret',
      '/map/sprite/basic.png%2e%2e',
      '/map/style.json?style=..%2F..%2Fetc',
      '/map/style.json?style=liberty&url=https%3A%2F%2Fevil.example',
    ];
    for (const path of paths) {
      const response = await call(current().app, `${API}${path}`, { cookie: current().cookie });
      expect([400, 404]).toContain(response.status);
      expect(await readError(response)).toMatchObject({
        code: response.status === 404 ? 'not_found' : 'validation_error',
      });
    }
    expect(current().maps.callCount()).toBe(0);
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
