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

interface AreaHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: AreaHarness | undefined;

function current(): AreaHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<AreaHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-area-test')),
    filesKey: Buffer.alloc(32, 77),
    dbKey: Buffer.alloc(32, 78),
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

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

async function firstArea(): Promise<Record<string, unknown>> {
  const items = await readItems(
    await call(current().app, `${API}/life-areas`, { cookie: current().cookie }),
  );
  const area = items[0];
  if (area === undefined) {
    throw new Error('Esperava uma área da vida.');
  }
  return area;
}

describe('painel por área', () => {
  it('traz a área com tarefas abertas, concluídas nos últimos 30 dias e a roda do mês', async () => {
    harness = await openHarness();
    const area = await firstArea();
    const areaId = text(area.id);
    const created = await call(current().app, `${API}/tasks`, {
      cookie: current().cookie,
      json: { title: 'Pintar a sala', lifeAreaId: areaId, dueDate: '2027-01-16' },
    });
    expect(created.status).toBe(201);
    const task = await readJson(created);
    const done = await call(current().app, `${API}/tasks`, {
      cookie: current().cookie,
      json: { title: 'Comprar tinta', lifeAreaId: areaId },
    });
    const doneTask = await readJson(done);
    await call(current().app, `${API}/tasks/${text(doneTask.id)}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { baseRevision: Number(doneTask.revision) },
    });
    await call(current().app, `${API}/life-wheel/2027-01`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { scores: [{ lifeAreaId: areaId, score: 8 }] },
    });

    const response = await call(current().app, `${API}/life-areas/${areaId}/panel`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    const panel = await readJson(response);
    expect(panel.area).toMatchObject({ id: areaId, name: area.name });
    expect(record(panel.tasks)).toMatchObject({ doneLast30: 1 });
    expect((panel.tasks as Record<string, unknown>).items).toEqual([
      expect.objectContaining({ id: task.id, title: 'Pintar a sala' }),
    ]);
    expect(panel.wheel).toEqual([{ month: '2027-01', score: 8 }]);
    expect(record(panel)).toMatchObject({ projects: [], goals: [], habits: [], dreams: [] });
    expect(panel.trips).toEqual([]);
    expect(panel.people).toEqual([]);
    expect(panel.notes).toEqual([]);
  });

  it('área que não existe responde 404', async () => {
    harness = await openHarness();
    const response = await call(
      current().app,
      `${API}/life-areas/01234567-89ab-7def-8123-456789abcdef/panel`,
      { cookie: current().cookie },
    );
    expect(response.status).toBe(404);
    expect((await readError(response)).message).toBe('Área não encontrada.');
  });
});
