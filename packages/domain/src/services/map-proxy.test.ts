import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Ctx } from '../ctx.ts';
import { InvalidStateError, ValidationError } from '../errors.ts';
import { ExternalError } from '../external/http.ts';
import { createFakeMapTileClient } from '../test-support/travel-fake-maps.ts';
import type { FakeMapTileClient } from '../test-support/travel-fake-maps.ts';
import { createMapCache } from './map-cache.ts';
import { createMapProxyService } from './map-proxy.ts';

let dir: string;
let clock: number;

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), 'cupula-map-proxy-'));
  clock = 1_800_000_000_000;
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

function ctx(): Ctx {
  return { userId: 'u1', actor: { type: 'user', id: 'u1' }, requestId: 'req-1', now: () => clock };
}

async function proxy(
  online = true,
): Promise<FakeMapTileClient & { service: ReturnType<typeof createMapProxyService> }> {
  const fake = createFakeMapTileClient();
  const cache = await createMapCache({ dir, now: () => clock });
  const service = createMapProxyService({
    client: fake.client,
    cache,
    online: () => online,
  });
  return { ...fake, service };
}

describe('repasse de mapas: estilo reescrito (6.2)', () => {
  it('reescreve estilo, tiles, glifos e sprites para o próprio app, sem host externo', async () => {
    const fake = await proxy();
    const asset = await fake.service.style(ctx(), 'liberty');
    expect(asset.contentType).toBe('application/json');
    const json = Buffer.from(asset.bytes).toString('utf8');
    const style = JSON.parse(json) as Record<string, unknown>;
    expect(json).not.toContain('openfreemap.org');
    expect(json).not.toContain('http');
    expect(style['glyphs']).toBe('/api/v1/map/fonts/{fontstack}/{range}');
    expect(style['sprite']).toBe('/api/v1/map/sprite/basic');
    expect(style['sources']).toEqual({
      openmaptiles: {
        type: 'vector',
        minzoom: 0,
        maxzoom: 14,
        attribution: '© OpenFreeMap © OpenStreetMap',
        tiles: ['/api/v1/map/tiles/{z}/{x}/{y}'],
      },
    });
    expect(style['metadata']).toEqual({ name: 'Fake' });
    expect(fake.callCount()).toBe(1);
  });

  it('descarta URL absoluta com esquema em maiúsculas ou barra invertida', async () => {
    const source = {
      version: 8,
      name: 'Fake',
      metadata: {
        icon: 'HTTPS://evil.example/icon.png',
        alt: 'HtTp://evil.example/alt',
        note: String.raw`https:\\evil.example\\nota`,
        attribution: '© OpenFreeMap © OpenStreetMap',
      },
      sources: {
        openmaptiles: {
          type: 'vector',
          url: 'HTTPS://evil.example/planet',
          tiles: ['https://evil.example/{z}/{x}/{y}'],
          attribution: '© OpenFreeMap © OpenStreetMap',
        },
      },
      layers: [],
    };
    const fake = createFakeMapTileClient({
      style: Buffer.from(JSON.stringify(source), 'utf8'),
    });
    const cache = await createMapCache({ dir, now: () => clock });
    const service = createMapProxyService({ client: fake.client, cache, online: () => true });
    const asset = await service.style(ctx(), 'liberty');
    const json = Buffer.from(asset.bytes).toString('utf8');
    expect(json).not.toContain('evil.example');
    expect(json).not.toMatch(/https?:/iu);
    expect(json).toContain('© OpenFreeMap © OpenStreetMap');
  });

  it('serve estilo, tiles, glifos e sprites com o tipo certo', async () => {
    const fake = await proxy();
    const service = fake.service;
    expect((await service.tile(ctx(), 4, 8, 5)).contentType).toBe(
      'application/vnd.mapbox-vector-tile',
    );
    expect((await service.glyphs(ctx(), 'Noto Sans Regular', '0-255')).contentType).toBe(
      'application/x-protobuf',
    );
    expect((await service.sprite(ctx(), 'basic.json')).contentType).toBe('application/json');
    expect((await service.sprite(ctx(), 'basic.png')).contentType).toBe('image/png');
    expect(fake.calls).toEqual([
      { method: 'tile', z: 4, x: 8, y: 5 },
      { method: 'glyphs', font: 'Noto Sans Regular', range: '0-255' },
      { method: 'sprite', name: 'basic', file: 'json' },
      { method: 'sprite', name: 'basic', file: 'png' },
    ]);
  });

  it('serve os quatro arquivos de sprite que a MapLibre pede e cacheia cada um', async () => {
    const fake = await proxy();
    const names = ['basic.json', 'basic.png', 'basic@2x.json', 'basic@2x.png'];
    for (const name of names) {
      await fake.service.sprite(ctx(), name);
    }
    expect(fake.calls).toEqual([
      { method: 'sprite', name: 'basic', file: 'json' },
      { method: 'sprite', name: 'basic', file: 'png' },
      { method: 'sprite', name: 'basic@2x', file: 'json' },
      { method: 'sprite', name: 'basic@2x', file: 'png' },
    ]);
    await fake.service.sprite(ctx(), 'basic.json');
    expect(fake.callCount()).toBe(4);
  });
});

describe('repasse de mapas: cache em disco (2.8)', () => {
  it('serve do cache e não repete a chamada ao cliente', async () => {
    const fake = await proxy();
    await fake.service.style(ctx(), 'liberty');
    await fake.service.style(ctx(), 'liberty');
    await fake.service.tile(ctx(), 3, 2, 1);
    await fake.service.tile(ctx(), 3, 2, 1);
    expect(fake.callCount()).toBe(2);
  });

  it('não guarda resposta que falhou', async () => {
    const failing = createFakeMapTileClient({ fail: 'network' });
    const cache = await createMapCache({ dir, now: () => clock });
    const service = createMapProxyService({
      client: failing.client,
      cache,
      online: () => true,
    });
    await expect(service.tile(ctx(), 3, 2, 1)).rejects.toBeInstanceOf(ExternalError);
    await expect(service.tile(ctx(), 3, 2, 1)).rejects.toBeInstanceOf(ExternalError);
    expect(failing.callCount()).toBe(2);
  });

  it('o interruptor é de quem pede, não do primeiro usuário', async () => {
    const fake = createFakeMapTileClient();
    const cache = await createMapCache({ dir, now: () => clock });
    const service = createMapProxyService({
      client: fake.client,
      cache,
      online: (request) => request.userId === 'u1',
    });
    await expect(service.tile(ctx(), 1, 0, 0)).resolves.toBeDefined();
    await expect(service.tile({ ...ctx(), userId: 'u2' }, 1, 0, 0)).rejects.toBeInstanceOf(
      InvalidStateError,
    );
    expect(fake.callCount()).toBe(1);
  });
});

describe('repasse de mapas: caminho validado antes do fetch (6.2)', () => {
  it('recusa estilo, z/x/y, fonte, faixa e sprite fora da regra', async () => {
    const fake = await proxy();
    const service = fake.service;
    await expect(service.style(ctx(), 'escuro')).rejects.toBeInstanceOf(ValidationError);
    for (const [z, x, y] of [
      [15, 0, 0],
      [2, 4, 0],
      [2, 0, -1],
      [1.2, 0, 0],
    ]) {
      await expect(
        service.tile(ctx(), z as number, x as number, y as number),
      ).rejects.toBeInstanceOf(ValidationError);
    }
    await expect(service.glyphs(ctx(), 'Noto<style>', '0-255')).rejects.toBeInstanceOf(
      ValidationError,
    );
    await expect(service.glyphs(ctx(), 'Noto Sans', '128-383')).rejects.toBeInstanceOf(
      ValidationError,
    );
    for (const name of [
      'basic',
      'basic.svg',
      'basic.json.png',
      'basic@3x.json',
      'outro.png',
      'basic.json/../secret',
      String.raw`basic\json`,
    ]) {
      await expect(service.sprite(ctx(), name)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(fake.callCount()).toBe(0);
  });
});

describe('repasse de mapas: recursos online desligados (2.13)', () => {
  it('responde 409 invalid_state e não chama o cliente', async () => {
    const fake = await proxy(false);
    const service = fake.service;
    for (const call of [
      service.style(ctx(), 'liberty'),
      service.tile(ctx(), 1, 0, 0),
      service.glyphs(ctx(), 'Noto Sans', '0-255'),
      service.sprite(ctx(), 'basic.png'),
    ]) {
      await expect(call).rejects.toBeInstanceOf(InvalidStateError);
    }
    expect(fake.callCount()).toBe(0);
  });

  it('usa a mensagem fechada do contrato', async () => {
    const fake = await proxy(false);
    await expect(fake.service.style(ctx(), 'liberty')).rejects.toThrow(
      'Recursos online desligados nos Ajustes.',
    );
  });
});
