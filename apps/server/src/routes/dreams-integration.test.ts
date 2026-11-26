import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  Core,
  addDays,
  createRegistry,
  formatDay,
  silentLogger,
  zonedDateTimeToInstant,
  type Services,
} from '@cupula/domain';
import { DiskFileStore } from '@cupula/storage';
import { createServices } from '../../../../packages/domain/src/services/index.ts';
import { refreshReminderHorizon } from '../../../../packages/domain/src/services/reminder-horizon.ts';
import {
  cleanup as cleanupDomain,
  openVault,
  rawHandle,
} from '../../../../packages/domain/src/test-helpers.ts';
import type { OpenVault } from '../../../../packages/domain/src/test-helpers.ts';
import { createFakeImageSearchClient } from '../../../../packages/domain/src/test-support/dreams-fake-openverse.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import {
  API,
  PASSWORD,
  call,
  PORT,
  readError,
  readJson,
  sessionCookie,
  text,
} from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface IntegrationHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly services: Services;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: IntegrationHarness | undefined;

function current(): IntegrationHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<IntegrationHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const openverse = createFakeImageSearchClient();
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-dreams-test')),
    filesKey: Buffer.alloc(32, 91),
    dbKey: Buffer.alloc(32, 92),
    logger: silentLogger,
    now: env.clock.now,
  });
  const services = createServices(core, { external: { images: openverse.client } });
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
    services,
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
});

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

async function login(): Promise<string> {
  const response = await call(current().app, `${API}/auth/login`, {
    json: { password: PASSWORD },
  });
  expect(response.status).toBe(200);
  return sessionCookie(response);
}

async function createDream(json: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/dreams`, {
    cookie: current().cookie,
    json,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function reminders(cookie: string): Promise<Record<string, unknown>[]> {
  const response = await call(current().app, `${API}/reminders?limit=50`, { cookie });
  expect(response.status).toBe(200);
  const body = await readJson(response);
  return Array.isArray(body.items) ? body.items.map(record) : [];
}

describe('ajustes, busca, conexões da nota e sino', () => {
  it('os ajustes aceitam o lembrete de revisitar e recusam valor fora da lista', async () => {
    harness = await openHarness();
    const settings = await call(current().app, `${API}/settings`, { cookie: current().cookie });
    expect((await readJson(settings)).dreams).toEqual({ revisit: 'off' });

    const patched = await call(current().app, `${API}/settings`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { dreams: { revisit: 'quarterly' } },
    });
    expect(patched.status).toBe(200);
    expect((await readJson(patched)).dreams).toEqual({ revisit: 'quarterly' });

    const invalid = await call(current().app, `${API}/settings`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { dreams: { revisit: 'semanal' } },
    });
    expect(invalid.status).toBe(400);
    expect(await readError(invalid)).toMatchObject({ code: 'validation_error' });
  });

  it('a busca acha sonho e quadro com o escopo do leitor', async () => {
    harness = await openHarness();
    await createDream({ title: 'Casa de pedra com vista', phrase: 'Mar ao fundo' });
    const board = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
      json: { name: 'Família 2027' },
    });
    expect(board.status).toBe(201);

    const response = await call(current().app, `${API}/search?q=Casa`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    const body = await readJson(response);
    const items = Array.isArray(body.items) ? body.items : [];
    expect(items.map(record)).toMatchObject([
      { entityType: 'dream', title: 'Casa de pedra com vista' },
    ]);
    const boards = await call(current().app, `${API}/search?q=Fam%C3%ADlia`, {
      cookie: current().cookie,
    });
    const boardBody = await readJson(boards);
    const boardItems = Array.isArray(boardBody.items) ? boardBody.items : [];
    expect(boardItems.map(record)).toMatchObject([
      { entityType: 'dream_board', title: 'Família 2027' },
    ]);
  });

  it('o painel de conexões da nota ganha o sonho ligado', async () => {
    harness = await openHarness();
    const page = await call(current().app, `${API}/pages`, {
      cookie: current().cookie,
      json: { title: 'Por que a casa' },
    });
    expect(page.status).toBe(201);
    const pageId = text((await readJson(page)).id);
    const dream = await createDream({ title: 'Casa de pedra' });
    const linked = await call(current().app, `${API}/dreams/${text(dream.id)}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, pageId },
    });
    expect(linked.status).toBe(200);

    const attached = await call(current().app, `${API}/pages/${pageId}/attached`, {
      cookie: current().cookie,
    });
    expect(attached.status).toBe(200);
    const dreams = (await readJson(attached)).dreams;
    expect((Array.isArray(dreams) ? dreams : []).map(record)).toMatchObject([
      { id: text(dream.id), title: 'Casa de pedra' },
    ]);
  });

  it('o sino recebe o lembrete de revisitar no dia devido do mensal e a visita o limpa', async () => {
    harness = await openHarness();
    const monthly = await call(current().app, `${API}/settings`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { dreams: { revisit: 'monthly' } },
    });
    expect(monthly.status).toBe(200);
    const zone = 'America/Sao_Paulo';
    const startDay = formatDay(current().env.clock.now(), zone);

    current().env.clock.advance(29 * 86_400_000);
    refreshReminderHorizon(
      current().core,
      current().env.vault.ctx(current().env.grant, 'teste-horizonte'),
    );
    const day29 = await login();
    expect((await reminders(day29)).some((item) => item.entityType === 'dream_revisit')).toBe(
      false,
    );

    current().env.clock.advance(86_400_000);
    refreshReminderHorizon(
      current().core,
      current().env.vault.ctx(current().env.grant, 'teste-horizonte'),
    );
    const cookie = await login();

    const items = await reminders(cookie);
    const revisit = items.find((item) => item.entityType === 'dream_revisit');
    expect(revisit).toMatchObject({ entityType: 'dream_revisit', status: 'pending' });
    expect(text(revisit?.title)).toContain('Quadro dos Sonhos');
    expect(revisit?.dueAt).toBe(zonedDateTimeToInstant(addDays(startDay, 30), '09:00', zone));

    const visit = await call(current().app, `${API}/dreams/visit`, {
      cookie,
      method: 'POST',
    });
    expect(visit.status).toBe(200);
    const afterVisit = await reminders(cookie);
    expect(afterVisit.some((item) => item.entityType === 'dream_revisit')).toBe(false);
  });

  it('sonho, quadro e horizonte não criam evento na agenda', async () => {
    harness = await openHarness();
    await createDream({ title: 'Casa de pedra', horizon: { kind: 'date', day: '2027-03-15' } });
    const board = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
      json: { name: 'Meu quadro' },
    });
    expect(board.status).toBe(201);

    const from = Date.UTC(2027, 0, 1);
    const to = Date.UTC(2027, 11, 31);
    const events = await call(current().app, `${API}/events?from=${from}&to=${to}`, {
      cookie: current().cookie,
    });
    expect(events.status).toBe(200);
    const body = await readJson(events);
    expect(Array.isArray(body.items) ? body.items : []).toEqual([]);
  });

  it('o sino sugere o realizado e o marcar como realizado limpa o aviso', async () => {
    harness = await openHarness();
    const dream = await createDream({ title: 'Casa de pedra', phrase: 'Mar ao fundo' });
    const transformed = await call(current().app, `${API}/dreams/${text(dream.id)}/transform`, {
      cookie: current().cookie,
      json: { target: 'goal', fields: { kind: 'boolean' } },
    });
    expect(transformed.status).toBe(200);
    const transformedBody = await readJson(transformed);
    const progress = Array.isArray(transformedBody.progress)
      ? transformedBody.progress.map(record)
      : [];
    const goalId = text(progress[0]?.targetId);
    const completed = await call(current().app, `${API}/goals/${goalId}/complete`, {
      cookie: current().cookie,
      method: 'POST',
    });
    expect(completed.status).toBe(200);
    refreshReminderHorizon(
      current().core,
      current().env.vault.ctx(current().env.grant, 'teste-horizonte'),
    );

    const items = await reminders(current().cookie);
    const realized = items.find((item) => item.entityType === 'dream_realized');
    expect(realized).toMatchObject({ entityType: 'dream_realized', status: 'pending' });
    expect(text(realized?.title)).toContain('Casa de pedra');

    const day = formatDay(current().env.clock.now(), 'America/Sao_Paulo');
    const done = await call(current().app, `${API}/dreams/${text(dream.id)}/realize`, {
      cookie: current().cookie,
      json: { day },
    });
    expect(done.status).toBe(200);
    const after = await reminders(current().cookie);
    expect(after.some((item) => item.entityType === 'dream_realized')).toBe(false);
  });
});
