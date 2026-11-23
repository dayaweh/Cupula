import { describe, expect, it } from 'vitest';
import { ExternalError } from '../external/http.ts';
import { createFakeMapTileClient } from './travel-fake-maps.ts';
import { createFakePlaceSearchClient } from './travel-fake-places.ts';
import { createFakeTravelRateClient, FAKE_RATES } from './travel-fake-rates.ts';

describe('fakes de viagem: determinísticos e com contagem', () => {
  it('cotação responde por dia e por janela e conta cada método', async () => {
    const fake = createFakeTravelRateClient();
    await expect(fake.client.daily('EUR-BRL', 2)).resolves.toEqual(FAKE_RATES.slice(0, 2));
    await expect(fake.client.on('EUR-BRL', '2026-11-20')).resolves.toEqual(FAKE_RATES[1]);
    await expect(fake.client.on('EUR-BRL', '2026-01-01')).resolves.toBeNull();
    expect(fake.calls).toEqual([
      { method: 'daily', pair: 'EUR-BRL', days: 2 },
      { method: 'on', pair: 'EUR-BRL', day: '2026-11-20' },
      { method: 'on', pair: 'EUR-BRL', day: '2026-01-01' },
    ]);
    expect(fake.callCount()).toBe(3);
    fake.reset();
    expect(fake.callCount()).toBe(0);
  });

  it('cotação falha de forma fechada quando pedida', async () => {
    const fake = createFakeTravelRateClient({ fail: 'timeout' });
    await expect(fake.client.daily('EUR-BRL', 1)).rejects.toBeInstanceOf(ExternalError);
    await expect(fake.client.on('EUR-BRL', '2026-11-20')).rejects.toBeInstanceOf(ExternalError);
  });

  it('lugar guarda os termos consultados e devolve a lista determinística', async () => {
    const fake = createFakePlaceSearchClient();
    const items = await fake.client.search('Sintra');
    expect(items.map((item) => item.name)).toEqual(['Sintra', 'Lisboa']);
    await fake.client.search('Porto');
    expect(fake.terms).toEqual(['Sintra', 'Porto']);
    expect(fake.callCount()).toBe(2);
  });

  it('mapa conta estilo, tile, glifo e sprite com os argumentos', async () => {
    const fake = createFakeMapTileClient();
    await fake.client.style('bright');
    await fake.client.tile(4, 8, 5);
    await fake.client.glyphs('Noto Sans', '0-255');
    await fake.client.sprite('basic@2x', 'png');
    const index = await fake.client.sprite('basic', 'json');
    expect(index.contentType).toBe('application/json');
    expect(JSON.parse(Buffer.from(index.bytes).toString('utf8'))).toEqual({});
    const image = await fake.client.sprite('basic', 'png');
    expect(image.contentType).toBe('image/png');
    expect([...image.bytes.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(fake.calls).toEqual([
      { method: 'style', name: 'bright' },
      { method: 'tile', z: 4, x: 8, y: 5 },
      { method: 'glyphs', font: 'Noto Sans', range: '0-255' },
      { method: 'sprite', name: 'basic@2x', file: 'png' },
      { method: 'sprite', name: 'basic', file: 'json' },
      { method: 'sprite', name: 'basic', file: 'png' },
    ]);
    expect(fake.callCount()).toBe(6);
  });
});
