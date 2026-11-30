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
import { API, PORT, call, cleanup, readItems, readJson, text } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface IntegrationHarness {
  readonly env: OpenVault;
  readonly core: Core;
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
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-today-integration-test')),
    filesKey: Buffer.alloc(32, 91),
    dbKey: Buffer.alloc(32, 92),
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

const TODAY = '2027-01-15';
const PENDING_WEEK = '2027-01-04';
const CURRENT_WEEK = '2027-01-11';

describe('jornada do dia até o ano', () => {
  it('abre o diário, marca o humor, conclui a revisão com foco e vê o destaque no ano', async () => {
    harness = await openHarness();

    const opened = await readJson(
      await call(current().app, `${API}/journal/${TODAY}/open`, {
        method: 'POST',
        cookie: current().cookie,
      }),
    );
    const pageId = text(opened.pageId);
    await call(current().app, `${API}/journal/${TODAY}`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { mood: 4, starred: true, highlight: 'O primeiro dia de casa' },
    });

    const task = await readJson(
      await call(current().app, `${API}/tasks`, {
        cookie: current().cookie,
        json: { title: 'Terminar o capítulo' },
      }),
    );
    const taskId = text(task.id);

    const review = await readJson(
      await call(current().app, `${API}/reviews/${PENDING_WEEK}/complete`, {
        method: 'POST',
        cookie: current().cookie,
        json: {
          answers: { good: 'A casa cheia.', highlight: 'A semana do mar' },
          keepFocus: [],
          newFocus: [taskId],
        },
      }),
    );
    expect(review).toMatchObject({ weekStart: PENDING_WEEK, status: 'done' });

    const focus = await readItems(
      await call(current().app, `${API}/tasks?focusWeek=${CURRENT_WEEK}`, {
        cookie: current().cookie,
      }),
    );
    expect(focus).toEqual([expect.objectContaining({ id: taskId, title: 'Terminar o capítulo' })]);

    const year = await readJson(
      await call(current().app, `${API}/year/2027`, { cookie: current().cookie }),
    );
    expect(year.highlights).toEqual([
      { day: PENDING_WEEK, text: 'A semana do mar' },
      { day: TODAY, text: 'O primeiro dia de casa' },
    ]);
    expect(year.notes).toEqual({ written: 0, journalDays: 1, reviews: 1 });

    const day = await readJson(
      await call(current().app, `${API}/journal/${TODAY}`, { cookie: current().cookie }),
    );
    expect(day).toMatchObject({ pageId, mood: 4, starred: true });
    const pending = await call(current().app, `${API}/reviews/pending`, {
      cookie: current().cookie,
    });
    expect(pending.status).toBe(204);
    expect(await pending.text()).toBe('');
  });
});
