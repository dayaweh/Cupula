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

interface HomeHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: HomeHarness | undefined;

function current(): HomeHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<HomeHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-home-test')),
    filesKey: Buffer.alloc(32, 79),
    dbKey: Buffer.alloc(32, 80),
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

async function createAccount(): Promise<string> {
  const response = await call(current().app, `${API}/finance/accounts`, {
    cookie: current().cookie,
    json: {
      name: 'Conta corrente',
      kind: 'checking',
      openingBalanceCents: 100_000,
      openingDay: '2027-01-01',
    },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function expenseCategory(): Promise<string> {
  const items = await readItems(
    await call(current().app, `${API}/finance/categories?kind=expense`, {
      cookie: current().cookie,
    }),
  );
  const category = items[0];
  if (category === undefined) {
    throw new Error('Esperava uma categoria de despesa semeada.');
  }
  return text(category.id);
}

async function spend(
  accountId: string,
  amountCents: number,
  description: string,
  categoryId: string,
): Promise<void> {
  const response = await call(current().app, `${API}/finance/transactions`, {
    cookie: current().cookie,
    json: {
      kind: 'expense',
      day: '2027-01-15',
      amountCents,
      accountId,
      categoryId,
      description,
      status: 'cleared',
    },
  });
  expect(response.status).toBe(201);
}

describe('Início: finanças do mês', () => {
  it('sem conta responde 204', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/home/finance`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(204);
  });

  it('com conta devolve o gasto do mês e as listas curtas', async () => {
    harness = await openHarness();
    const accountId = await createAccount();
    const categoryId = await expenseCategory();
    await spend(accountId, 12_500, 'Feira', categoryId);
    await spend(accountId, 3_000, 'Pão', categoryId);

    const response = await call(current().app, `${API}/home/finance`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    expect(await readJson(response)).toMatchObject({
      month: '2027-01',
      spentCents: 15_500,
      budgetCents: 0,
      categories: [],
      upcoming: [],
    });
  });
});

describe('Início: metas em andamento', () => {
  it('sem meta devolve lista vazia e com metas ordena pelo prazo mais próximo', async () => {
    harness = await openHarness();
    const empty = await call(current().app, `${API}/home/goals`, { cookie: current().cookie });
    expect(empty.status).toBe(200);
    expect(await readItems(empty)).toEqual([]);

    for (const [title, dueDay] of [
      ['Sem prazo', null],
      ['Mais tarde', '2027-03-01'],
      ['Antes', '2027-02-01'],
      ['Depois', '2027-04-01'],
    ] as const) {
      const created = await call(current().app, `${API}/goals`, {
        cookie: current().cookie,
        json: { title, kind: 'boolean', ...(dueDay === null ? {} : { dueDay }) },
      });
      expect(created.status).toBe(201);
    }

    const items = await readItems(
      await call(current().app, `${API}/home/goals`, { cookie: current().cookie }),
    );
    expect(items.map((item) => item.title)).toEqual(['Antes', 'Mais tarde', 'Depois']);
  });
});
