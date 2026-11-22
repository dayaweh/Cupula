import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  MAP_PREFIX,
  TRAVEL_MAP_STYLE_URL,
  geocodeTravelPlace,
  getTravelMapStyle,
  getTravelWorld,
  travelMapGlyphUrl,
  travelMapOpenUrl,
  travelMapSpriteUrl,
  travelMapTileUrl,
  travelMapStyleUrl,
} from './map.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente de Viagens: mapa por repasse', () => {
  it('monta as URLs sempre no próprio app', () => {
    expect(MAP_PREFIX).toBe('/api/v1/map');
    expect(travelMapStyleUrl()).toBe(TRAVEL_MAP_STYLE_URL);
    expect(travelMapTileUrl(3, 4, 2)).toBe('/api/v1/map/tiles/3/4/2');
    expect(travelMapGlyphUrl('Noto Sans', '0-255')).toBe('/api/v1/map/fonts/Noto%20Sans/0-255');
    expect(travelMapSpriteUrl('basic')).toBe('/api/v1/map/sprite/basic');
    expect(travelMapOpenUrl(38.7223, -9.1393)).toBe(
      'https://www.openstreetmap.org/?mlat=38.7223&mlon=-9.1393#map=12/38.7223/-9.1393',
    );
  });

  it('serve o estilo reescrito para o próprio app, sem host externo', async () => {
    setup();

    const style = await getTravelMapStyle();
    const text = JSON.stringify(style);

    expect(style['version']).toBe(8);
    expect(text).not.toMatch(/openfreemap\.org/);
    expect(text).not.toMatch(/https?:\/\//);
    expect(text).toContain('/api/v1/map/tiles/');
    expect(text).toContain('/api/v1/map/sprite/');
    expect(text).toContain('/api/v1/map/fonts/');
  });

  it('serve tiles validados com o tipo vetorial', async () => {
    setup();

    const response = await fetch(travelMapTileUrl(3, 4, 2));
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('application/vnd.mapbox-vector-tile');

    const invalid = await fetch(travelMapTileUrl(3, 9, 0));
    expect(invalid.status).toBe(400);
  });

  it('recusa sprite fora da lista fechada', async () => {
    setup();

    expect((await fetch(travelMapSpriteUrl('basic'))).status).toBe(200);
    expect((await fetch('/api/v1/map/sprite/outro')).status).toBe(404);
  });

  it('desliga estilo, tiles, glifos e sprites com "Recursos online" desligado', async () => {
    const api = setup();
    api.settings = { ...api.settings, online: { enabled: false } };

    await expect(getTravelMapStyle()).rejects.toThrow('map_style_unavailable');
    expect((await fetch(travelMapTileUrl(3, 4, 2))).status).toBe(409);
    expect((await fetch(travelMapGlyphUrl('Noto Sans', '0-255'))).status).toBe(409);
    expect((await fetch(travelMapSpriteUrl('basic'))).status).toBe(409);
  });

  it('serve os contornos embutidos mesmo sem rede', async () => {
    const api = setup();
    api.settings = { ...api.settings, online: { enabled: false } };

    const world = await getTravelWorld();
    expect(world.type).toBe('FeatureCollection');
    expect(world.features.map((feature) => feature.properties['iso_a2'])).toEqual(['PT', 'BR']);
  });
});

describe('cliente de Viagens: busca de lugar', () => {
  it('busca no Nominatim por Enter e devolve até 5 resultados', async () => {
    setup();

    const result = await geocodeTravelPlace('Sintra');
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({
      name: 'Sintra',
      city: 'Sintra',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.8029,
      lon: -9.3817,
    });
    expect(result.items[0]?.displayName).toContain('Sintra');
  });

  it('responde 409 com "Recursos online" desligado e não chama fonte externa', async () => {
    const api = setup();
    api.settings = { ...api.settings, online: { enabled: false } };

    await expect(geocodeTravelPlace('Sintra')).rejects.toMatchObject({
      status: 409,
      code: 'invalid_state',
    });
    expect(api.callsTo('GET', '/travel/geocode')).toHaveLength(1);
  });
});
