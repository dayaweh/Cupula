import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { createMapCache } from './map-cache.ts';
import type { MapCache } from './map-cache.ts';

const DAY = 24 * 60 * 60 * 1_000;

let dir: string;
let clock: number;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'cupula-map-cache-'));
  clock = 1_800_000_000_000;
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function asset(
  size: number,
  contentType = 'image/png',
): { bytes: Uint8Array; contentType: string } {
  return { bytes: new Uint8Array(size).fill(7), contentType };
}

async function cache(options: { maxBytes?: number } = {}): Promise<MapCache> {
  return createMapCache({ dir, now: () => clock, maxBytes: options.maxBytes ?? 1_024 });
}

describe('cache de mapas: disco, validade e LRU (2.8 e 6.3)', () => {
  it('grava e lê o binário com o tipo, e erra o que não existe', async () => {
    const store = await cache();
    expect(await store.read('tile:1/0/0')).toBeNull();
    await store.write('tile:1/0/0', asset(8, 'application/vnd.mapbox-vector-tile'));
    const hit = await store.read('tile:1/0/0');
    expect(hit?.contentType).toBe('application/vnd.mapbox-vector-tile');
    expect([...(hit?.bytes ?? [])]).toHaveLength(8);
    expect(await store.read('tile:1/0/1')).toBeNull();
  });

  it('expira em 30 dias e some do disco', async () => {
    const store = await cache();
    await store.write('style:liberty', asset(4, 'application/json'));
    clock += 29 * DAY;
    await expect(store.read('style:liberty')).resolves.not.toBeNull();
    clock += 2 * DAY;
    await expect(store.read('style:liberty')).resolves.toBeNull();
    expect(await store.totalBytes()).toBe(0);
  });

  it('despeja o menos usado quando passa do teto de bytes', async () => {
    const store = await cache({ maxBytes: 10 });
    await store.write('a', asset(4));
    clock += 1;
    await store.write('b', asset(4));
    clock += 1;
    await expect(store.read('a')).resolves.not.toBeNull();
    clock += 1;
    await store.write('c', asset(4));
    expect(await store.totalBytes()).toBeLessThanOrEqual(10);
    await expect(store.read('a')).resolves.not.toBeNull();
    await expect(store.read('b')).resolves.toBeNull();
    await expect(store.read('c')).resolves.not.toBeNull();
  });

  it('não guarda um objeto maior que o teto inteiro', async () => {
    const store = await cache({ maxBytes: 8 });
    await store.write('grande', asset(9));
    await expect(store.read('grande')).resolves.toBeNull();
    expect(await store.totalBytes()).toBe(0);
  });

  it('em teste, recusa pasta relativa e a pasta data/ do repositório', async () => {
    await expect(createMapCache({ dir: 'cache' })).rejects.toBeInstanceOf(ValidationError);
    await expect(
      createMapCache({ dir: path.join(process.cwd(), 'data', 'map-cache') }),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
