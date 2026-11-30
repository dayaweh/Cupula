import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { Core, createRegistry, silentLogger } from '@cupula/domain';
import { DiskFileStore } from '@cupula/storage';
import { createServices } from '../../../../packages/domain/src/services/index.ts';
import {
  cleanup as cleanupDomain,
  openVault,
  rawHandle,
} from '../../../../packages/domain/src/test-helpers.ts';
import type { OpenVault } from '../../../../packages/domain/src/test-helpers.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import { API, PORT, call, cleanup, readError, readItems, readJson, text } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface SearchHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: SearchHarness | undefined;

function current(): SearchHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<SearchHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-search-today-test')),
    filesKey: Buffer.alloc(32, 87),
    dbKey: Buffer.alloc(32, 88),
    logger: silentLogger,
    now: env.clock.now,
  });
  const services = createServices(core, {});
  Object.defineProperty(env.vault, 'services', { value: services, configurable: true });
  const app = createApp({
    vault: env.vault,
    port: PORT,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    version: '9.9.9',
    webDist: path.join(env.dataDir, 'sem-front'),
  });
  return {
    env,
    core,
    app,
    cookie: `${SESSION_COOKIE}=${env.grant.token}`,
    close() {
      handle.close();
      cleanupDomain();
    },
  };
}

afterEach(() => {
  harness?.close();
  harness = undefined;
  cleanup();
});

async function addRecent(query: string): Promise<Response> {
  return call(current().app, `${API}/search/recents`, {
    cookie: current().cookie,
    json: { query },
  });
}

async function recentQueries(): Promise<unknown[]> {
  const items = await readItems(
    await call(current().app, `${API}/search/recents`, { cookie: current().cookie }),
  );
  return items.map((item) => item.query);
}

async function createTask(json: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/tasks`, {
    cookie: current().cookie,
    json,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function search(query: string): Promise<Record<string, unknown>[]> {
  return readItems(
    await call(current().app, `${API}/search?${query}`, { cookie: current().cookie }),
  );
}

describe('buscas recentes', () => {
  it('grava, normaliza e lista a mais recente primeiro', async () => {
    harness = await openHarness();
    const first = await addRecent('São  Paulo');
    expect(first.status).toBe(201);
    expect(await readJson(first)).toMatchObject({ query: 'São  Paulo' });

    current().env.clock.advance(1_000);
    const second = await addRecent('casa');
    expect(second.status).toBe(201);
    expect(await recentQueries()).toEqual(['casa', 'São  Paulo']);

    current().env.clock.advance(1_000);
    const again = await addRecent('sao paulo');
    expect(again.status).toBe(201);
    expect(await recentQueries()).toEqual(['sao paulo', 'casa']);
  });

  it('guarda só as dez últimas', async () => {
    harness = await openHarness();
    for (let index = 1; index <= 12; index += 1) {
      current().env.clock.advance(1_000);
      expect((await addRecent(`busca ${String(index)}`)).status).toBe(201);
    }
    expect(await recentQueries()).toEqual([
      'busca 12',
      'busca 11',
      'busca 10',
      'busca 9',
      'busca 8',
      'busca 7',
      'busca 6',
      'busca 5',
      'busca 4',
      'busca 3',
    ]);
  });

  it('apaga uma e limpa todas de verdade', async () => {
    harness = await openHarness();
    const one = await readJson(await addRecent('viagem'));
    await addRecent('casa');
    const removed = await call(current().app, `${API}/search/recents/${text(one.id)}`, {
      method: 'DELETE',
      cookie: current().cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    expect(await recentQueries()).toEqual(['casa']);

    const cleared = await call(current().app, `${API}/search/recents`, {
      method: 'DELETE',
      cookie: current().cookie,
    });
    expect(cleared.status).toBe(200);
    expect(await readJson(cleared)).toEqual({ ok: true });
    expect(await recentQueries()).toEqual([]);
  });

  it('busca recente que não existe responde 404 e texto vazio responde 400', async () => {
    harness = await openHarness();
    const missing = await call(
      current().app,
      `${API}/search/recents/01234567-89ab-7def-8123-456789abcdef`,
      { method: 'DELETE', cookie: current().cookie },
    );
    expect(missing.status).toBe(404);
    expect((await readError(missing)).message).toBe('Busca não encontrada.');
    expect((await addRecent('   ')).status).toBe(400);
  });
});

describe('busca: filtros de área, data e escopo', () => {
  it('filtra pela área da vida e some com os tipos sem área', async () => {
    harness = await openHarness();
    const areas = await readItems(
      await call(current().app, `${API}/life-areas`, { cookie: current().cookie }),
    );
    const first = areas[0];
    const second = areas[1];
    if (first === undefined || second === undefined) {
      throw new Error('Esperava duas áreas da vida.');
    }
    await createTask({ title: 'Pintar a sala', lifeAreaId: first.id });
    await createTask({ title: 'Pintar a parede', lifeAreaId: second.id });
    await createTask({ title: 'Pintar a porta' });

    expect(await search(`q=Pintar&lifeAreaId=${text(first.id)}`)).toHaveLength(1);
    expect(await search(`q=Pintar&lifeAreaId=${text(first.id)}`)).toEqual([
      expect.objectContaining({ entityType: 'task', title: 'Pintar a sala' }),
    ]);
    expect(await search('q=Pintar')).toHaveLength(3);
  });

  it('filtra pela data de atualização e pelo escopo pessoal', async () => {
    harness = await openHarness();
    await createTask({ title: 'Regar as plantas' });

    expect(await search('q=Regar&from=2027-01-15&to=2027-01-15')).toHaveLength(1);
    expect(await search('q=Regar&from=2027-01-16')).toEqual([]);
    expect(await search('q=Regar&to=2027-01-14')).toEqual([]);
    expect(await search('q=Regar&scope=personal')).toHaveLength(1);
    expect(await search('q=Regar&scope=01234567-89ab-7def-8123-456789abcdef')).toEqual([]);
  });

  it('recusa limite acima do teto e data inicial depois da final', async () => {
    harness = await openHarness();
    const tooMany = await call(current().app, `${API}/search?q=casa&limit=51`, {
      cookie: current().cookie,
    });
    expect(tooMany.status).toBe(400);
    const inverted = await call(
      current().app,
      `${API}/search?q=casa&from=2027-02-01&to=2027-01-01`,
      {
        cookie: current().cookie,
      },
    );
    expect(inverted.status).toBe(400);
  });
});

describe('busca: diário e revisão com a marca special', () => {
  it('marca a página do diário e a da revisão', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/journal/2027-01-15/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    await call(current().app, `${API}/reviews/2027-01-04/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { answers: {}, keepFocus: [], newFocus: [] },
    });

    const journal = await search('q=Diário');
    expect(journal.map((hit) => hit.special)).toEqual(['journal', 'journal']);
    expect(journal.map((hit) => hit.title).sort()).toEqual([
      'Diário',
      'Diário: 15 de janeiro de 2027',
    ]);

    const review = await search('q=Revisão');
    expect(review).toEqual([
      expect.objectContaining({
        entityType: 'page',
        special: 'review',
        title: 'Revisão: semana 1 (4 a 10 de jan. de 2027)',
      }),
    ]);

    const common = await search('q=Pintar');
    expect(common).toEqual([]);
  });
});
