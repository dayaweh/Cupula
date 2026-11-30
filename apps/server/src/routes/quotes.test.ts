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

interface QuotesHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  close(): void;
}

let harness: QuotesHarness | undefined;

function current(): QuotesHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<QuotesHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-quotes-test')),
    filesKey: Buffer.alloc(32, 83),
    dbKey: Buffer.alloc(32, 84),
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

async function createQuote(json: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/quotes`, {
    cookie: current().cookie,
    json,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function listQuotes(): Promise<Record<string, unknown>[]> {
  return readItems(await call(current().app, `${API}/quotes`, { cookie: current().cookie }));
}

describe('frases próprias: CRUD', () => {
  it('cria na ordem, edita, lista e exclui', async () => {
    harness = await openHarness();
    expect(await listQuotes()).toEqual([]);

    const first = await createQuote({ text: 'Devagar se vai ao longe', author: 'Provérbio' });
    expect(first).toMatchObject({
      text: 'Devagar se vai ao longe',
      author: 'Provérbio',
      position: 0,
    });
    const second = await createQuote({ text: 'Água mole em pedra dura' });
    expect(second).toMatchObject({ author: null, position: 1 });

    const edited = await call(current().app, `${API}/quotes/${text(first.id)}`, {
      method: 'PATCH',
      cookie: current().cookie,
      json: { text: 'Devagar e sempre' },
    });
    expect(edited.status).toBe(200);
    expect(await readJson(edited)).toMatchObject({ text: 'Devagar e sempre', position: 0 });

    const removed = await call(current().app, `${API}/quotes/${text(first.id)}`, {
      method: 'DELETE',
      cookie: current().cookie,
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    expect((await listQuotes()).map((quote) => quote.id)).toEqual([second.id]);
  });

  it('frase que não existe responde 404 e texto vazio responde 400', async () => {
    harness = await openHarness();
    const missing = await call(
      current().app,
      `${API}/quotes/01234567-89ab-7def-8123-456789abcdef`,
      { method: 'DELETE', cookie: current().cookie },
    );
    expect(missing.status).toBe(404);
    expect((await readError(missing)).message).toBe('Frase não encontrada.');

    const empty = await call(current().app, `${API}/quotes`, {
      cookie: current().cookie,
      json: { text: '   ' },
    });
    expect(empty.status).toBe(400);
  });

  it('grava a ordem escolhida', async () => {
    harness = await openHarness();
    const first = await createQuote({ text: 'Um' });
    const second = await createQuote({ text: 'Dois' });
    const response = await call(current().app, `${API}/quotes/order`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { ids: [text(second.id), text(first.id)] },
    });
    expect(response.status).toBe(200);
    expect((await readJson(response)).items).toMatchObject([
      { id: second.id, text: 'Dois', position: 0 },
      { id: first.id, text: 'Um', position: 1 },
    ]);
  });
});

describe('frase do dia', () => {
  it('é estável no dia e inclui as embutidas', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/quotes/today`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(200);
    const quote = await readJson(response);
    const quoteText = quote.text;
    const quoteAuthor = quote.author;
    expect(typeof quoteText).toBe('string');
    expect(typeof quoteAuthor).toBe('string');
    expect(quoteText).not.toBe('');

    const again = await readJson(
      await call(current().app, `${API}/quotes/today`, { cookie: current().cookie }),
    );
    expect(again).toEqual(quote);
  });

  it('sem frases próprias e com as embutidas desligadas responde 204', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/settings`, {
      method: 'PATCH',
      cookie: current().cookie,
      json: { quotes: { builtIn: false } },
    });
    const response = await call(current().app, `${API}/quotes/today`, {
      cookie: current().cookie,
    });
    expect(response.status).toBe(204);
  });
});
