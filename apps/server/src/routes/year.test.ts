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
import { API, PORT, call, cleanup, readError, readItems, readJson } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface YearHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: YearHarness | undefined;

function current(): YearHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<YearHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-year-test')),
    filesKey: Buffer.alloc(32, 75),
    dbKey: Buffer.alloc(32, 76),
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

async function yearOf(value: string): Promise<Record<string, unknown>> {
  return readJson(await call(current().app, `${API}/year/${value}`, { cookie: current().cookie }));
}

describe('Meu ano: período e números', () => {
  it('o ano em andamento vai de 1º de janeiro até hoje', async () => {
    harness = await openHarness();
    const summary = await yearOf('2027');
    expect(summary).toMatchObject({ year: 2027, from: '2027-01-01', to: '2027-01-15' });
    const areas = Array.isArray(summary.areas) ? summary.areas : [];
    const listed = await readItems(
      await call(current().app, `${API}/life-areas`, { cookie: current().cookie }),
    );
    expect(areas.map((area) => (area as Record<string, unknown>).lifeAreaName)).toEqual(
      listed.map((area) => area.name),
    );
    expect(summary.mood).toEqual({
      monthly: Array(12).fill(null),
      distribution: [
        { mood: 1, count: 0 },
        { mood: 2, count: 0 },
        { mood: 3, count: 0 },
        { mood: 4, count: 0 },
        { mood: 5, count: 0 },
      ],
    });
    expect(summary.notes).toEqual({ written: 0, journalDays: 0, reviews: 0 });
    expect(summary.highlights).toEqual([]);
  });

  it('um ano passado cobre o ano inteiro', async () => {
    harness = await openHarness();
    const summary = await yearOf('2026');
    expect(summary).toMatchObject({ year: 2026, from: '2026-01-01', to: '2026-12-31' });
  });

  it('futuro e antes de 2000 respondem 400', async () => {
    harness = await openHarness();
    const future = await call(current().app, `${API}/year/2028`, { cookie: current().cookie });
    expect(future.status).toBe(400);
    expect((await readError(future)).code).toBe('validation_error');
    const old = await call(current().app, `${API}/year/1999`, { cookie: current().cookie });
    expect(old.status).toBe(400);
  });
});

describe('Meu ano: destaques e notas', () => {
  it('junta o destaque da revisão e o dia com estrela em ordem de data', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/reviews/2027-01-04/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { answers: { highlight: 'A semana do mar' }, keepFocus: [], newFocus: [] },
    });
    await call(current().app, `${API}/journal/2027-01-10/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    await call(current().app, `${API}/journal/2027-01-10`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { starred: true, highlight: 'O primeiro dia de casa' },
    });
    await call(current().app, `${API}/journal/2027-01-11/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    await call(current().app, `${API}/journal/2027-01-11`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: 5 },
    });
    const ctx = current().env.vault.ctx(current().env.grant, 'semente');
    current().env.vault.services.pages.create(ctx, { title: 'Uma nota comum' });

    const summary = await yearOf('2027');
    expect(summary.highlights).toEqual([
      { day: '2027-01-04', text: 'A semana do mar' },
      { day: '2027-01-10', text: 'O primeiro dia de casa' },
    ]);
    expect(summary.notes).toEqual({ written: 1, journalDays: 2, reviews: 1 });
    expect(summary.mood).toMatchObject({
      monthly: [5, null, null, null, null, null, null, null, null, null, null, null],
    });
  });
});
