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
import { createFakeImageSearchClient } from '../../../../packages/domain/src/test-support/dreams-fake-openverse.ts';
import type { FakeImageSearchClient } from '../../../../packages/domain/src/test-support/dreams-fake-openverse.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import { API, call, PORT, readError, readJson, text } from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface DreamsHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly services: Services;
  readonly app: App;
  readonly cookie: string;
  readonly openverse: FakeImageSearchClient;
  close(): void;
}

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

let harness: DreamsHarness | undefined;

function current(): DreamsHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(): Promise<DreamsHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const openverse = createFakeImageSearchClient();
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-dreams-test')),
    filesKey: Buffer.alloc(32, 61),
    dbKey: Buffer.alloc(32, 62),
    logger: silentLogger,
    now: env.clock.now,
  });
  const services = createServices(core, { external: { images: openverse.client } });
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

async function createBoard(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/dreams/boards`, {
    cookie: current().cookie,
    json: body,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function createDream(title: string): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/dreams`, {
    cookie: current().cookie,
    json: { title },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function addItem(boardId: string, json: Record<string, unknown>): Promise<Response> {
  return call(current().app, `${API}/dreams/boards/${boardId}/items`, {
    cookie: current().cookie,
    json,
  });
}

describe('quadros: principal, criação, edição e exclusão', () => {
  it('cria "Meu quadro" uma vez na primeira leitura e devolve o principal', async () => {
    harness = await openHarness();
    const first = await call(current().app, `${API}/dreams/boards`, { cookie: current().cookie });
    expect(first.status).toBe(200);
    const body = await readJson(first);
    const items = Array.isArray(body.items) ? body.items : [];
    expect(items).toHaveLength(1);
    expect(record(items[0])).toMatchObject({
      name: 'Meu quadro',
      cupolaId: null,
      myRole: null,
      isMain: true,
      background: 'paper',
      backgroundImage: null,
      layoutRevision: 1,
      position: 0,
      counts: { dreams: 0, items: 0 },
      revision: 1,
    });

    const second = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
    });
    const again = await readJson(second);
    expect(Array.isArray(again.items) && again.items).toHaveLength(1);
  });

  it('cria outro quadro, edita com revisão, troca o principal e promove o mais antigo ao apagar', async () => {
    harness = await openHarness();
    const main = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
    });
    const mainItems = (await readJson(main)).items;
    const mainId = text(record(Array.isArray(mainItems) ? mainItems[0] : {}).id);

    const family = await createBoard({ name: 'Família' });
    const familyId = text(family.id);
    expect(family).toMatchObject({
      name: 'Família',
      isMain: false,
      position: 1,
      counts: { dreams: 0, items: 0 },
      items: [],
      dreams: [],
    });

    const renamed = await call(current().app, `${API}/dreams/boards/${familyId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, name: 'Família 2027' },
    });
    expect(renamed.status).toBe(200);
    expect(await readJson(renamed)).toMatchObject({
      id: familyId,
      name: 'Família 2027',
      revision: 2,
    });

    const stale = await call(current().app, `${API}/dreams/boards/${familyId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, name: 'Outro' },
    });
    expect(stale.status).toBe(409);
    expect(await readError(stale)).toMatchObject({ code: 'conflict' });

    const promoted = await call(current().app, `${API}/dreams/boards/${familyId}/main`, {
      cookie: current().cookie,
      method: 'PUT',
    });
    expect(promoted.status).toBe(200);
    expect(await readJson(promoted)).toMatchObject({ id: familyId, isMain: true });

    const list = await call(current().app, `${API}/dreams/boards`, { cookie: current().cookie });
    const listed = (await readJson(list)).items;
    const mains = (Array.isArray(listed) ? listed : []).filter(
      (board) => record(board).isMain === true,
    );
    expect(mains).toHaveLength(1);
    expect(record(mains[0])).toMatchObject({ id: familyId });

    const removed = await call(current().app, `${API}/dreams/boards/${familyId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true, mainBoardId: mainId });

    const after = await call(current().app, `${API}/dreams/boards`, { cookie: current().cookie });
    const remaining = (await readJson(after)).items;
    expect(Array.isArray(remaining) && remaining).toHaveLength(1);
    expect(record(Array.isArray(remaining) ? remaining[0] : {})).toMatchObject({
      id: mainId,
      isMain: true,
    });
  });

  it('o detalhe do quadro traz os sonhos dos itens e as contagens', async () => {
    harness = await openHarness();
    const dream = await createDream('Casa de pedra');
    const dreamId = text(dream.id);
    const board = await createBoard({ name: 'Sala' });
    const boardId = text(board.id);

    expect(await addItem(boardId, { kind: 'dream', dreamId })).toHaveProperty('status', 201);

    const detail = await call(current().app, `${API}/dreams/boards/${boardId}`, {
      cookie: current().cookie,
    });
    expect(detail.status).toBe(200);
    const body = await readJson(detail);
    expect(body).toMatchObject({ id: boardId, counts: { dreams: 1, items: 1 } });
    const dreams = Array.isArray(body.dreams) ? body.dreams : [];
    expect(dreams.map(record)).toMatchObject([{ id: dreamId, boardIds: [boardId] }]);
  });
});

describe('itens do quadro', () => {
  it('põe o sonho com a geometria padrão e recusa o mesmo sonho duas vezes com 409', async () => {
    harness = await openHarness();
    const dream = await createDream('Casa de pedra');
    const board = await createBoard({ name: 'Sala' });
    const boardId = text(board.id);

    const added = await addItem(boardId, { kind: 'dream', dreamId: text(dream.id) });
    expect(added.status).toBe(201);
    expect(await readJson(added)).toMatchObject({
      kind: 'dream',
      dreamId: text(dream.id),
      x: 0,
      y: 0,
      width: 240,
      height: 180,
      rotation: 0,
      z: 0,
      mosaicPosition: 0,
      revision: 1,
    });

    const duplicate = await addItem(boardId, { kind: 'dream', dreamId: text(dream.id) });
    expect(duplicate.status).toBe(409);
    expect(await readError(duplicate)).toMatchObject({ code: 'conflict' });
  });

  it('aceita a frase solta com geometria, edita o texto e apaga o item', async () => {
    harness = await openHarness();
    const board = await createBoard({ name: 'Sala' });
    const boardId = text(board.id);

    const added = await addItem(boardId, {
      kind: 'text',
      text: '2027 é o ano da casa',
      textStyle: 'title',
      geometry: { x: -120, y: 40, width: 400, height: 120, rotation: 8, z: 4 },
    });
    expect(added.status).toBe(201);
    const item = await readJson(added);
    const itemId = text(item.id);
    expect(item).toMatchObject({
      kind: 'text',
      text: '2027 é o ano da casa',
      textStyle: 'title',
      x: -120,
      y: 40,
      width: 400,
      height: 120,
      rotation: 8,
      z: 4,
      mosaicPosition: 0,
    });

    const updated = await call(current().app, `${API}/dreams/boards/${boardId}/items/${itemId}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, text: '2028 é o ano da casa' },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      id: itemId,
      text: '2028 é o ano da casa',
      revision: 2,
    });

    const removed = await call(current().app, `${API}/dreams/boards/${boardId}/items/${itemId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    const detail = await call(current().app, `${API}/dreams/boards/${boardId}`, {
      cookie: current().cookie,
    });
    expect(await readJson(detail)).toMatchObject({ counts: { dreams: 0, items: 0 }, items: [] });
  });

  it('recusa com 400 o sonho de outro escopo', async () => {
    harness = await openHarness();
    const cupola = await call(current().app, `${API}/cupolas`, {
      cookie: current().cookie,
      json: { name: 'Casa' },
    });
    expect(cupola.status).toBe(201);
    const cupolaId = text((await readJson(cupola)).id);
    const shared = await call(current().app, `${API}/dreams`, {
      cookie: current().cookie,
      json: { title: 'Cozinha da cúpula', cupolaId },
    });
    expect(shared.status).toBe(201);
    const board = await createBoard({ name: 'Sala' });

    const wrong = await addItem(text(board.id), {
      kind: 'dream',
      dreamId: text((await readJson(shared)).id),
    });
    expect(wrong.status).toBe(400);
    expect(await readError(wrong)).toMatchObject({ code: 'validation_error' });
  });
});

describe('layout e mosaico', () => {
  it('grava o layout com revisão, sobe layoutRevision e recusa a revisão vencida com 409', async () => {
    harness = await openHarness();
    const board = await createBoard({ name: 'Sala' });
    const boardId = text(board.id);
    const first = await readJson(await addItem(boardId, { kind: 'text', text: 'Primeira' }));
    const second = await readJson(await addItem(boardId, { kind: 'text', text: 'Segunda' }));

    const moved = await call(current().app, `${API}/dreams/boards/${boardId}/layout`, {
      cookie: current().cookie,
      method: 'PUT',
      json: {
        layoutRevision: 1,
        items: [
          {
            id: text(first.id),
            x: 120,
            y: -40,
            width: 300,
            height: 200,
            rotation: 8,
            z: 2,
          },
        ],
      },
    });
    expect(moved.status).toBe(200);
    const detail = await readJson(moved);
    expect(detail).toMatchObject({ id: boardId, layoutRevision: 2 });
    const items = Array.isArray(detail.items) ? detail.items : [];
    expect(record(items.find((item) => record(item).id === text(first.id)))).toMatchObject({
      x: 120,
      y: -40,
      width: 300,
      height: 200,
      rotation: 8,
      z: 2,
      revision: 2,
    });

    const stale = await call(current().app, `${API}/dreams/boards/${boardId}/layout`, {
      cookie: current().cookie,
      method: 'PUT',
      json: {
        layoutRevision: 1,
        items: [{ id: text(second.id), x: 0, y: 0, width: 240, height: 180, rotation: 0, z: 0 }],
      },
    });
    expect(stale.status).toBe(409);
    expect(await readError(stale)).toMatchObject({ code: 'conflict' });

    const foreign = await call(current().app, `${API}/dreams/boards/${boardId}/layout`, {
      cookie: current().cookie,
      method: 'PUT',
      json: {
        layoutRevision: 2,
        items: [
          {
            id: '01234567-89ab-7def-8123-456789abcdef',
            x: 0,
            y: 0,
            width: 240,
            height: 180,
            rotation: 0,
            z: 0,
          },
        ],
      },
    });
    expect(foreign.status).toBe(404);
  });

  it('move o item no mosaico para antes de outro e sobe layoutRevision', async () => {
    harness = await openHarness();
    const board = await createBoard({ name: 'Sala' });
    const boardId = text(board.id);
    const ids: string[] = [];
    for (const value of ['um', 'dois', 'três']) {
      const response = await addItem(boardId, { kind: 'text', text: value });
      expect(response.status).toBe(201);
      ids.push(text((await readJson(response)).id));
    }

    const moved = await call(
      current().app,
      `${API}/dreams/boards/${boardId}/items/${ids[2]}/mosaic-move`,
      {
        cookie: current().cookie,
        json: { beforeId: ids[0], layoutRevision: 1 },
      },
    );
    expect(moved.status).toBe(200);
    const detail = await readJson(moved);
    expect(detail).toMatchObject({ layoutRevision: 2 });
    const items = Array.isArray(detail.items) ? detail.items : [];
    const order = items
      .map(record)
      .sort((left, right) => Number(left.mosaicPosition) - Number(right.mosaicPosition))
      .map((item) => item.id);
    expect(order).toEqual([ids[2], ids[0], ids[1]]);

    const stale = await call(
      current().app,
      `${API}/dreams/boards/${boardId}/items/${ids[1]}/mosaic-move`,
      {
        cookie: current().cookie,
        json: { beforeId: null, layoutRevision: 1 },
      },
    );
    expect(stale.status).toBe(409);
  });
});

describe('ordem dos quadros', () => {
  it('grava a ordem inteira do escopo e recusa ordem que mistura escopos', async () => {
    harness = await openHarness();
    const main = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
    });
    const mainId = text(record(((await readJson(main)).items as unknown[])[0]).id);
    const family = await createBoard({ name: 'Família' });
    const work = await createBoard({ name: 'Trabalho' });

    const reordered = await call(current().app, `${API}/dreams/boards/order`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { ids: [text(work.id), mainId, text(family.id)] },
    });
    expect(reordered.status).toBe(200);
    expect(await readJson(reordered)).toEqual({ ok: true });

    const list = await call(current().app, `${API}/dreams/boards`, { cookie: current().cookie });
    const items = ((await readJson(list)).items as unknown[]).map(record);
    expect(items.map((board) => board.id)).toEqual([text(work.id), mainId, text(family.id)]);

    const cupola = await call(current().app, `${API}/cupolas`, {
      cookie: current().cookie,
      json: { name: 'Casa' },
    });
    expect(cupola.status).toBe(201);
    const cupolaId = text((await readJson(cupola)).id);
    const shared = await createBoard({ name: 'Casa', cupolaId });
    const mixed = await call(current().app, `${API}/dreams/boards/order`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { ids: [mainId, text(shared.id)] },
    });
    expect(mixed.status).toBe(400);
    expect(await readError(mixed)).toMatchObject({ code: 'validation_error' });

    const missing = await call(current().app, `${API}/dreams/boards/order`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { ids: ['01234567-89ab-7def-8123-456789abcdef'] },
    });
    expect(missing.status).toBe(404);
  });
});

describe('fundo do quadro', () => {
  it('troca entre os prontos e exige o par de arquivos no fundo com imagem', async () => {
    harness = await openHarness();
    const board = await createBoard({ name: 'Sala' });
    const boardId = text(board.id);

    const night = await call(current().app, `${API}/dreams/boards/${boardId}/background`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { background: 'night' },
    });
    expect(night.status).toBe(200);
    expect(await readJson(night)).toMatchObject({ background: 'night', backgroundImage: null });

    const missing = await call(current().app, `${API}/dreams/boards/${boardId}/background`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { background: 'image' },
    });
    expect(missing.status).toBe(400);
    expect(await readError(missing)).toMatchObject({ code: 'validation_error' });

    const pair: string[] = [];
    for (const name of ['fundo.png', 'fundo-mini.png']) {
      const form = new FormData();
      form.set('file', new Blob([PNG], { type: 'image/png' }), name);
      const upload = await call(current().app, `${API}/files`, {
        cookie: current().cookie,
        method: 'POST',
        body: form,
      });
      expect(upload.status).toBe(201);
      pair.push(text((await readJson(upload)).id));
    }
    const [fileId, thumbFileId] = pair;

    const image = await call(current().app, `${API}/dreams/boards/${boardId}/background`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { background: 'image', upload: { fileId, thumbFileId } },
    });
    expect(image.status).toBe(200);
    expect(await readJson(image)).toMatchObject({
      background: 'image',
      backgroundImage: { fileId, thumbFileId },
    });

    const paper = await call(current().app, `${API}/dreams/boards/${boardId}/background`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { background: 'paper' },
    });
    expect(paper.status).toBe(200);
    expect(await readJson(paper)).toMatchObject({ background: 'paper', backgroundImage: null });
  });
});
