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

interface JournalHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: JournalHarness | undefined;

function current(): JournalHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<JournalHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-journal-test')),
    filesKey: Buffer.alloc(32, 61),
    dbKey: Buffer.alloc(32, 62),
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

const TODAY = '2027-01-15';

describe('diário: leitura do dia', () => {
  it('dia sem registro devolve o registro vazio', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/journal/${TODAY}`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({
      day: TODAY,
      pageId: null,
      mood: null,
      starred: false,
      highlight: null,
    });
  });

  it('data impossível responde 400', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/journal/2027-02-30`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(400);
    expect((await readError(response)).code).toBe('validation_error');
  });
});

describe('diário: abrir o dia', () => {
  it('abre uma vez e devolve sempre a mesma nota, com o título longo do dia', async () => {
    harness = await openHarness();
    const first = await call(current().app, `${API}/journal/${TODAY}/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    expect(first.status).toBe(200);
    const opened = await readJson(first);
    expect(opened).toMatchObject({ day: TODAY });
    const pageId = text(opened.pageId);

    const second = await call(current().app, `${API}/journal/${TODAY}/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    expect(await readJson(second)).toEqual({ pageId, day: TODAY });

    const page = await readJson(
      await call(current().app, `${API}/pages/${pageId}`, { cookie: current().cookie }),
    );
    expect(page).toMatchObject({
      title: 'Diário: 15 de janeiro de 2027',
      cupolaId: null,
    });
    expect(
      await readJson(
        await call(current().app, `${API}/journal/${TODAY}`, {
          cookie: current().cookie,
        }),
      ),
    ).toMatchObject({ pageId, day: TODAY });
  });

  it('recusa o dia futuro com journal_future_day e aceita passado sem limite', async () => {
    harness = await openHarness();
    const future = await call(current().app, `${API}/journal/2027-01-16/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    expect(future.status).toBe(400);
    expect((await readError(future)).code).toBe('journal_future_day');

    const past = await call(current().app, `${API}/journal/2019-03-02/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    expect(past.status).toBe(200);
    const pageId = text((await readJson(past)).pageId);
    const page = await readJson(
      await call(current().app, `${API}/pages/${pageId}`, { cookie: current().cookie }),
    );
    expect(page).toMatchObject({
      title: 'Diário: 2 de março de 2019',
      cupolaId: null,
    });
  });

  it('lista o calendário do mês', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/journal/${TODAY}/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    await call(current().app, `${API}/journal/2027-01-14`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: 4 },
    });
    const items = await readItems(
      await call(current().app, `${API}/journal?month=2027-01`, { cookie: current().cookie }),
    );
    expect(items.map((item) => item.day)).toEqual(['2027-01-14', '2027-01-15']);
    expect(items[0]).toMatchObject({ day: '2027-01-14', mood: 4, pageId: null });
    expect(items[1]).toMatchObject({ day: TODAY, mood: null, starred: false });
    expect(items[1]?.pageId).toEqual(expect.any(String));
  });
});

describe('diário: humor, estrela e destaque', () => {
  it('grava humor sem criar a nota', async () => {
    harness = await openHarness();
    const saved = await call(current().app, `${API}/journal/${TODAY}`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: 5 },
    });
    expect(saved.status).toBe(200);
    expect(await readJson(saved)).toMatchObject({ day: TODAY, mood: 5, pageId: null });
    expect(
      await readJson(
        await call(current().app, `${API}/journal/${TODAY}`, {
          cookie: current().cookie,
        }),
      ),
    ).toMatchObject({ mood: 5, pageId: null });
  });

  it('grava estrela e destaque, aceita limpar o humor e recusa humor fora de 1 a 5', async () => {
    harness = await openHarness();
    const starred = await call(current().app, `${API}/journal/${TODAY}`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: 3, starred: true, highlight: 'O primeiro dia de casa.' },
    });
    expect(await readJson(starred)).toMatchObject({
      mood: 3,
      starred: true,
      highlight: 'O primeiro dia de casa.',
    });

    const cleared = await call(current().app, `${API}/journal/${TODAY}`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: null, highlight: null },
    });
    expect(await readJson(cleared)).toMatchObject({ mood: null, starred: true, highlight: null });

    const invalid = await call(current().app, `${API}/journal/${TODAY}`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: 6 },
    });
    expect(invalid.status).toBe(400);

    const future = await call(current().app, `${API}/journal/2027-02-01`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: 2 },
    });
    expect(future.status).toBe(400);
    expect((await readError(future)).code).toBe('journal_future_day');
  });
});

describe('diário: resumo do dia', () => {
  it('devolve o painel "O dia" do dia pedido', async () => {
    harness = await openHarness();
    const created = await call(current().app, `${API}/tasks`, {
      cookie: current().cookie,
      json: { title: 'Regar as plantas' },
    });
    expect(created.status).toBe(201);
    const task = await readJson(created);
    const taskId = text(task.id);
    await call(current().app, `${API}/tasks/${taskId}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { baseRevision: Number(task.revision) },
    });

    const response = await call(current().app, `${API}/journal/${TODAY}/summary`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    const summary = await readJson(response);
    expect(summary).toMatchObject({ day: TODAY });
    expect(record(summary.finance)).toMatchObject({ totalCents: 0 });
    expect(Array.isArray(summary.events)).toBe(true);
    expect(summary.tasksDone).toEqual([{ id: taskId, title: 'Regar as plantas' }]);
    expect(summary.habitsDone).toEqual([]);
    expect(summary.trips).toEqual([]);
    expect(summary.dreams).toEqual([]);
  });
});
