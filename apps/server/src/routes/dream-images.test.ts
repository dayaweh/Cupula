import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Core, createRegistry, silentLogger, type Logger, type Services } from '@cupula/domain';
import { DiskFileStore } from '@cupula/storage';
import { createServices } from '../../../../packages/domain/src/services/index.ts';
import {
  cleanup as cleanupDomain,
  openVault,
  rawHandle,
} from '../../../../packages/domain/src/test-helpers.ts';
import type { OpenVault } from '../../../../packages/domain/src/test-helpers.ts';
import {
  createFakeImageSearchClient,
  FAKE_OPENVERSE_BY,
  FAKE_OPENVERSE_CC0,
  FAKE_OPENVERSE_MATURE,
  FAKE_OPENVERSE_PNG,
  type FakeImageSearchClient,
} from '../../../../packages/domain/src/test-support/dreams-fake-openverse.ts';
import type { ImageSearchClient } from '../../../../packages/domain/src/external/types.ts';
import { ExternalError } from '../../../../packages/domain/src/external/http.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import { API, call, PORT, readError, readJson, text } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface ImagesHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly services: Services;
  readonly app: App;
  readonly cookie: string;
  readonly openverse: FakeImageSearchClient;
  close(): void;
}

let harness: ImagesHarness | undefined;

function current(): ImagesHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(
  options: {
    fail?: 'network' | 'timeout' | 'rate_limited';
    client?: ImageSearchClient;
  } = {},
): Promise<ImagesHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const openverse = createFakeImageSearchClient(options);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-dreams-test')),
    filesKey: Buffer.alloc(32, 71),
    dbKey: Buffer.alloc(32, 72),
    logger: silentLogger,
    now: env.clock.now,
  });
  const services = createServices(core, {
    external: { images: options.client ?? openverse.client },
  });
  Object.defineProperty(env.vault, 'services', { value: services, configurable: true });
  const logger: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const app = createApp({
    vault: env.vault,
    port: PORT,
    logger,
    version: '9.9.9',
    webDist: path.join(env.dataDir, 'sem-front'),
  });
  return {
    env,
    core,
    services,
    app,
    cookie: `${SESSION_COOKIE}=${env.grant.token}`,
    openverse,
    close() {
      handle.close();
      cleanupDomain();
    },
  };
}

afterEach(() => {
  harness?.close();
  harness = undefined;
});

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function imageForm(
  file: Uint8Array,
  thumb: Uint8Array,
  fields: Readonly<Record<string, string>> = {},
): FormData {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(file)], { type: 'image/png' }), 'sonho.png');
  form.set('thumb', new Blob([new Uint8Array(thumb)], { type: 'image/png' }), 'sonho-mini.png');
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value);
  }
  return form;
}

async function upload(fields: Readonly<Record<string, string>> = {}): Promise<Response> {
  return call(current().app, `${API}/dreams/images`, {
    cookie: current().cookie,
    method: 'POST',
    body: imageForm(FAKE_OPENVERSE_PNG, FAKE_OPENVERSE_PNG, fields),
  });
}

describe('imagens dos sonhos: upload, fotos do app e Openverse', () => {
  it('recebe o par do upload e devolve os dois arquivos cifrados servidos por /files', async () => {
    harness = await openHarness();
    const response = await upload();
    expect(response.status).toBe(201);
    const body = await readJson(response);
    expect(body).toMatchObject({ source: 'upload', credit: null });
    const fileId = text(body.fileId);
    const thumbFileId = text(body.thumbFileId);
    expect(fileId).not.toBe(thumbFileId);

    for (const id of [fileId, thumbFileId]) {
      const file = await call(current().app, `${API}/files/${id}`, { cookie: current().cookie });
      expect(file.status).toBe(200);
      expect(file.headers.get('content-type')).toBe('image/png');
      expect(file.headers.get('x-content-type-options')).toBe('nosniff');
    }
  });

  it('aceita o caminho "fotos do app", mas recusa crédito fora do Openverse', async () => {
    harness = await openHarness();
    const app = await upload({ source: 'app' });
    expect(app.status).toBe(201);
    expect(await readJson(app)).toMatchObject({ source: 'app', credit: null });

    const wrong = await call(current().app, `${API}/dreams/images`, {
      cookie: current().cookie,
      method: 'POST',
      body: imageForm(FAKE_OPENVERSE_PNG, FAKE_OPENVERSE_PNG, {
        source: 'upload',
        openverseId: FAKE_OPENVERSE_BY,
      }),
    });
    expect(wrong.status).toBe(400);
    expect(await readError(wrong)).toMatchObject({ code: 'validation_error' });
  });

  it('busca no Openverse pelo fake, filtra mature e licença fora da lista e guarda no cache', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/dreams/openverse?q=farol&page=1`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    const body = await readJson(response);
    expect(body).toMatchObject({ page: 1, hasMore: true });
    const items = Array.isArray(body.items) ? body.items.map(record) : [];
    expect(items.map((item) => item.id)).toEqual([
      FAKE_OPENVERSE_BY,
      FAKE_OPENVERSE_CC0,
      expect.any(String),
    ]);
    expect(items[0]).toMatchObject({
      title: 'Farol na costa',
      creator: 'Ana Fotógrafa',
      license: 'by',
      licenseVersion: '4.0',
      width: 1_024,
      height: 768,
    });

    const repeat = await call(current().app, `${API}/dreams/openverse?q=farol`, {
      cookie: current().cookie,
    });
    expect(repeat.status).toBe(200);
    expect(current().openverse.searches).toHaveLength(1);

    const invalid = await call(current().app, `${API}/dreams/openverse?q=%3Cimg%3E`, {
      cookie: current().cookie,
    });
    expect(invalid.status).toBe(400);
  });

  it('grava a imagem do Openverse com o crédito que veio do cache da busca', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/dreams/openverse?q=farol`, { cookie: current().cookie });

    const response = await upload({ source: 'openverse', openverseId: FAKE_OPENVERSE_BY });
    expect(response.status).toBe(201);
    expect(await readJson(response)).toMatchObject({
      source: 'openverse',
      credit: {
        creator: 'Ana Fotógrafa',
        creatorUrl: 'https://exemplo.org/ana',
        license: 'by',
        licenseVersion: '4.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
        landingUrl: 'https://exemplo.org/farol',
        sourceId: FAKE_OPENVERSE_BY,
      },
    });

    const withoutSearch = await upload({
      source: 'openverse',
      openverseId: FAKE_OPENVERSE_MATURE,
    });
    expect(withoutSearch.status).toBe(404);
  });

  it('repassa miniatura e original só do cache do usuário, com nosniff, no-store e CSP sandbox', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/dreams/openverse?q=farol`, { cookie: current().cookie });

    const thumb = await call(current().app, `${API}/dreams/openverse/${FAKE_OPENVERSE_BY}/thumb`, {
      cookie: current().cookie,
    });
    expect(thumb.status).toBe(200);
    expect(thumb.headers.get('content-type')).toBe('image/png');
    expect(thumb.headers.get('x-content-type-options')).toBe('nosniff');
    expect(thumb.headers.get('cache-control')).toBe('no-store');
    expect(thumb.headers.get('content-security-policy')).toBe("sandbox; default-src 'none'");
    expect(new Uint8Array(await thumb.arrayBuffer())).toEqual(FAKE_OPENVERSE_PNG);
    expect(current().openverse.thumbs).toEqual([{ id: FAKE_OPENVERSE_BY, fullSize: false }]);

    const image = await call(current().app, `${API}/dreams/openverse/${FAKE_OPENVERSE_BY}/image`, {
      cookie: current().cookie,
    });
    expect(image.status).toBe(200);
    expect(image.headers.get('x-content-type-options')).toBe('nosniff');
    expect(current().openverse.thumbs.at(-1)).toEqual({ id: FAKE_OPENVERSE_BY, fullSize: true });

    const foreign = await call(
      current().app,
      `${API}/dreams/openverse/01234567-89ab-7def-8123-456789abcdef/thumb`,
      { cookie: current().cookie },
    );
    expect(foreign.status).toBe(404);
    expect(await readError(foreign)).toMatchObject({ code: 'not_found' });
  });

  it('marca com X-Dream-Image-Full-Size: 0 quando a original cai para a miniatura', async () => {
    const base = createFakeImageSearchClient();
    const client: ImageSearchClient = {
      search: (term, page) => base.client.search(term, page),
      thumb(_id, options = {}) {
        if (options.fullSize === true) {
          return Promise.reject(new ExternalError('network'));
        }
        return base.client.thumb(_id, options);
      },
    };
    harness = await openHarness({ client });
    await call(current().app, `${API}/dreams/openverse?q=farol`, { cookie: current().cookie });

    const image = await call(current().app, `${API}/dreams/openverse/${FAKE_OPENVERSE_BY}/image`, {
      cookie: current().cookie,
    });

    expect(image.status).toBe(200);
    expect(image.headers.get('x-dream-image-full-size')).toBe('0');
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(FAKE_OPENVERSE_PNG);
  });

  it('lista as fotos do app que o usuário lê, com fileId e miniatura', async () => {
    harness = await openHarness();
    const trip = await call(current().app, `${API}/travel/trips`, {
      cookie: current().cookie,
      json: { name: 'Sintra' },
    });
    expect(trip.status).toBe(201);
    const tripId = text((await readJson(trip)).id);
    const form = new FormData();
    form.set(
      'file',
      new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
      'sintra.png',
    );
    const photo = await call(current().app, `${API}/travel/trips/${tripId}/photos`, {
      cookie: current().cookie,
      method: 'POST',
      body: form,
    });
    expect(photo.status).toBe(201);
    const fileId = text((await readJson(photo)).fileId);

    const response = await call(current().app, `${API}/dreams/images/app-photos?limit=20`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    const body = await readJson(response);
    const items = Array.isArray(body.items) ? body.items.map(record) : [];
    expect(items).toMatchObject([
      { fileId, thumbFileId: fileId, group: 'travel', title: 'Sintra' },
    ]);
  });
});

describe('Openverse desligado e fora do ar', () => {
  it('com recursos online desligados a busca e o repasse respondem 409 e o fake não é chamado', async () => {
    harness = await openHarness();
    const off = await call(current().app, `${API}/settings`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { online: { enabled: false } },
    });
    expect(off.status).toBe(200);

    const search = await call(current().app, `${API}/dreams/openverse?q=farol`, {
      cookie: current().cookie,
    });
    expect(search.status).toBe(409);
    expect(await readError(search)).toMatchObject({ code: 'invalid_state' });

    const proxy = await call(current().app, `${API}/dreams/openverse/${FAKE_OPENVERSE_BY}/thumb`, {
      cookie: current().cookie,
    });
    expect(proxy.status).toBe(409);
    expect(await readError(proxy)).toMatchObject({ code: 'invalid_state' });
    expect(current().openverse.callCount()).toBe(0);
  });

  it('o 429 do Openverse vira 502 rate_limited', async () => {
    harness = await openHarness({ fail: 'rate_limited' });
    const response = await call(current().app, `${API}/dreams/openverse?q=farol`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(502);
    expect(await readError(response)).toMatchObject({ code: 'rate_limited' });
  });
});
