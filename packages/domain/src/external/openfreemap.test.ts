import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { createOpenFreeMapTileClient } from './openfreemap.ts';

interface Captured {
  readonly url: string;
  readonly accept: string | null;
}

function fakeFetch(bytes: Uint8Array = new Uint8Array([1, 2, 3])): {
  fetcher: typeof fetch;
  calls: Captured[];
} {
  const calls: Captured[] = [];
  const fetcher = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push({ url, accept: new Headers(init?.headers).get('accept') });
    return Promise.resolve(new Response(bytes));
  };
  return { fetcher: fetcher, calls };
}

describe('OpenFreeMap: estilo, tile, glifo e sprite (6.2)', () => {
  it('pede o estilo da lista fechada no host fixo', async () => {
    const { fetcher, calls } = fakeFetch();
    const client = createOpenFreeMapTileClient({ fetch: fetcher });
    const asset = await client.style('bright');
    expect(calls[0]?.url).toBe('https://tiles.openfreemap.org/styles/bright');
    expect(calls[0]?.accept).toBe('application/json');
    expect(asset.contentType).toBe('application/json');
    expect([...asset.bytes]).toEqual([1, 2, 3]);
  });

  it('recusa estilo fora da lista antes de qualquer fetch', async () => {
    const { fetcher, calls } = fakeFetch();
    const client = createOpenFreeMapTileClient({ fetch: fetcher });
    await expect(client.style('escuro' as never)).rejects.toBeInstanceOf(ValidationError);
    expect(calls).toHaveLength(0);
  });

  it('pede o tile em z/x/y validados e responde como vetor', async () => {
    const { fetcher, calls } = fakeFetch();
    const client = createOpenFreeMapTileClient({ fetch: fetcher });
    const asset = await client.tile(4, 8, 5);
    expect(calls[0]?.url).toBe('https://tiles.openfreemap.org/planet/4/8/5.pbf');
    expect(asset.contentType).toBe('application/vnd.mapbox-vector-tile');
  });

  it('recusa z acima de 14, negativo, fracionário e x/y fora de 2^z', async () => {
    const { fetcher, calls } = fakeFetch();
    const client = createOpenFreeMapTileClient({ fetch: fetcher });
    for (const [z, x, y] of [
      [15, 0, 0],
      [-1, 0, 0],
      [1.5, 0, 0],
      [2, 4, 0],
      [2, 0, 4],
      [2, -1, 0],
    ]) {
      await expect(client.tile(z as number, x as number, y as number)).rejects.toBeInstanceOf(
        ValidationError,
      );
    }
    expect(calls).toHaveLength(0);
  });

  it('pede glifo com fonte e faixa validadas', async () => {
    const { fetcher, calls } = fakeFetch();
    const client = createOpenFreeMapTileClient({ fetch: fetcher });
    await client.glyphs('Noto Sans Regular', '0-255');
    expect(calls[0]?.url).toBe(
      'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular/0-255.pbf',
    );
    await client.glyphs('Noto Sans Regular,Noto Sans Bold', '256-511');
    expect(calls[1]?.url).toBe(
      'https://tiles.openfreemap.org/fonts/Noto%20Sans%20Regular%2CNoto%20Sans%20Bold/256-511.pbf',
    );
  });

  it('recusa fonte estranha e faixa fora de 256 em 256', async () => {
    const { fetcher, calls } = fakeFetch();
    const client = createOpenFreeMapTileClient({ fetch: fetcher });
    for (const font of ['', 'a'.repeat(65), 'Noto<script>', '../etc', 'Noto/Regular']) {
      await expect(client.glyphs(font, '0-255')).rejects.toBeInstanceOf(ValidationError);
    }
    for (const range of ['0-512', '128-383', '0-2555', '65536-65791', '', '0/255']) {
      await expect(client.glyphs('Noto Sans', range)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(calls).toHaveLength(0);
  });

  it('pede o sprite da lista fechada nos arquivos .json e .png, inclusive @2x', async () => {
    const { fetcher, calls } = fakeFetch();
    const client = createOpenFreeMapTileClient({ fetch: fetcher });
    const index = await client.sprite('basic', 'json');
    expect(calls[0]?.url).toBe('https://tiles.openfreemap.org/styles/liberty/sprite.json');
    expect(calls[0]?.accept).toBe('application/json');
    expect(index.contentType).toBe('application/json');
    const image = await client.sprite('basic', 'png');
    expect(calls[1]?.url).toBe('https://tiles.openfreemap.org/styles/liberty/sprite.png');
    expect(calls[1]?.accept).toBe('image/png');
    expect(image.contentType).toBe('image/png');
    await client.sprite('basic@2x', 'json');
    expect(calls[2]?.url).toBe('https://tiles.openfreemap.org/styles/liberty/sprite@2x.json');
    await client.sprite('basic@2x', 'png');
    expect(calls[3]?.url).toBe('https://tiles.openfreemap.org/styles/liberty/sprite@2x.png');
    await expect(client.sprite('evil' as never, 'png')).rejects.toBeInstanceOf(ValidationError);
    await expect(client.sprite('basic', 'svg' as never)).rejects.toBeInstanceOf(ValidationError);
    expect(calls).toHaveLength(4);
  });
});
