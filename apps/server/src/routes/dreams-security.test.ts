import { createHash } from 'node:crypto';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Core, createRegistry, silentLogger, type Logger, type Services } from '@cupula/domain';
import { cupolaMembers, newId, sessions, users } from '@cupula/db';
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
  FAKE_OPENVERSE_PNG,
  type FakeImageSearchClient,
} from '../../../../packages/domain/src/test-support/dreams-fake-openverse.ts';
import {
  FAKE_GOOGLE_CLIENT_ID,
  FAKE_GOOGLE_CLIENT_SECRET,
  startGoogleFakeServer,
} from '../../../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../../../test-support/google-fake-server.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import {
  API,
  call,
  cleanup as cleanupServer,
  PORT,
  readError,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface SecurityHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly services: Services;
  readonly app: App;
  readonly cookie: string;
  readonly openverse: FakeImageSearchClient;
  readonly logs: readonly string[];
  close(): void;
}

let harness: SecurityHarness | undefined;

function current(): SecurityHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function openHarness(
  options: { fail?: 'network' | 'timeout' | 'rate_limited' } = {},
): Promise<SecurityHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const openverse = createFakeImageSearchClient(options);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-dreams-test')),
    filesKey: Buffer.alloc(32, 81),
    dbKey: Buffer.alloc(32, 82),
    logger: silentLogger,
    now: env.clock.now,
  });
  const services = createServices(core, { external: { images: openverse.client } });
  Object.defineProperty(env.vault, 'services', { value: services, configurable: true });
  const logs: string[] = [];
  const capture =
    (level: string): Logger['info'] =>
    (message, fields) => {
      logs.push(`${level} ${message} ${JSON.stringify(fields ?? {})}`);
    };
  const logger: Logger = { info: capture('info'), warn: capture('warn'), error: capture('error') };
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
    logs,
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

interface Synthetic {
  readonly userId: string;
  readonly cookie: string;
}

function syntheticUser(displayName: string): Synthetic {
  const userId = newId();
  const now = current().env.clock.now();
  current()
    .core.db.insert(users)
    .values({ id: userId, displayName, createdAt: now, updatedAt: now })
    .run();
  const token = `synthetic-${userId}`;
  current()
    .core.db.insert(sessions)
    .values({
      userId,
      tokenHash: createHash('sha256').update(token, 'utf8').digest('hex'),
      expiresAt: now + 86_400_000,
      lastSeenAt: now,
      lockedAt: null,
      userAgent: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return { userId, cookie: `${SESSION_COOKIE}=${token}` };
}

function addMember(userId: string, cupolaId: string, role: 'owner' | 'editor' | 'viewer'): void {
  const now = current().env.clock.now();
  current()
    .core.db.insert(cupolaMembers)
    .values({
      id: newId(),
      userId,
      cupolaId,
      role,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
}

async function createCupola(cookie: string, name = 'Casa'): Promise<string> {
  const response = await call(current().app, `${API}/cupolas`, { cookie, json: { name } });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function createDream(
  cookie: string,
  json: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/dreams`, { cookie, json });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function createBoard(
  cookie: string,
  json: Record<string, unknown>,
  expected = 201,
): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/dreams/boards`, { cookie, json });
  expect(response.status).toBe(expected);
  return readJson(response);
}

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

async function uploadPair(cookie: string): Promise<{ fileId: string; thumbFileId: string }> {
  const body = new FormData();
  body.set(
    'file',
    new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
    'sonho.png',
  );
  body.set(
    'thumb',
    new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
    'sonho-mini.png',
  );
  const response = await call(current().app, `${API}/dreams/images`, {
    cookie,
    method: 'POST',
    body,
  });
  expect(response.status).toBe(201);
  const json = await readJson(response);
  return { fileId: text(json.fileId), thumbFileId: text(json.thumbFileId) };
}

async function statusOfFile(cookie: string, fileId: string): Promise<number> {
  const response = await call(current().app, `${API}/files/${fileId}`, { cookie });
  return response.status;
}

describe('isolamento: sonho, quadro, item e ligação de outro dono respondem 404', () => {
  it('todas as rotas com id devolvem 404 e não vazam nada', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const dream = await createDream(owner, { title: 'Casa de pedra', phrase: 'Mar ao fundo' });
    const dreamId = text(dream.id);
    const board = await createBoard(owner, { name: 'Sala' });
    const boardId = text(board.id);
    const added = await call(current().app, `${API}/dreams/boards/${boardId}/items`, {
      cookie: owner,
      json: { kind: 'text', text: 'Frase do dono' },
    });
    expect(added.status).toBe(201);
    const itemId = text((await readJson(added)).id);
    const transformed = await call(current().app, `${API}/dreams/${dreamId}/transform`, {
      cookie: owner,
      json: { target: 'goal', fields: { kind: 'boolean' } },
    });
    expect(transformed.status).toBe(200);
    const transformedBody = await readJson(transformed);
    const progress = Array.isArray(transformedBody.progress)
      ? transformedBody.progress.map(record)
      : [];
    const linkId = progress[0] === undefined ? MISSING_ID : text(progress[0].linkId);

    const stranger = syntheticUser('Estranho');
    const requests: readonly [string, string, Record<string, unknown> | undefined][] = [
      ['GET', `/dreams/${dreamId}`, undefined],
      ['PATCH', `/dreams/${dreamId}`, { baseRevision: 1, title: 'Invadido' }],
      ['DELETE', `/dreams/${dreamId}`, undefined],
      ['GET', `/dreams/${dreamId}/impact`, undefined],
      ['PUT', `/dreams/${dreamId}/image`, { upload: null }],
      ['POST', `/dreams/${dreamId}/realize`, { day: '2027-01-10' }],
      ['POST', `/dreams/${dreamId}/unrealize`, undefined],
      ['POST', `/dreams/${dreamId}/copy`, { cupolaId: null }],
      ['GET', `/dreams/${dreamId}/links`, undefined],
      ['POST', `/dreams/${dreamId}/transform`, { target: 'goal', fields: { kind: 'boolean' } }],
      ['POST', `/dreams/${dreamId}/links`, { targetType: 'goal', targetId: MISSING_ID }],
      ['DELETE', `/dreams/${dreamId}/links/${linkId}`, undefined],
      ['POST', `/dreams/${dreamId}/links/${linkId}/dismiss`, undefined],
      ['GET', `/dreams/boards/${boardId}`, undefined],
      ['PATCH', `/dreams/boards/${boardId}`, { baseRevision: 1, name: 'Invadido' }],
      ['DELETE', `/dreams/boards/${boardId}`, undefined],
      ['PUT', `/dreams/boards/${boardId}/main`, undefined],
      ['PUT', `/dreams/boards/${boardId}/background`, { background: 'night' }],
      ['POST', `/dreams/boards/${boardId}/items`, { kind: 'text', text: 'Invadido' }],
      ['PATCH', `/dreams/boards/${boardId}/items/${itemId}`, { baseRevision: 1, text: 'X' }],
      ['DELETE', `/dreams/boards/${boardId}/items/${itemId}`, undefined],
      [
        'PUT',
        `/dreams/boards/${boardId}/layout`,
        {
          layoutRevision: 1,
          items: [{ id: itemId, x: 0, y: 0, width: 240, height: 180, rotation: 0, z: 0 }],
        },
      ],
      [
        'POST',
        `/dreams/boards/${boardId}/items/${itemId}/mosaic-move`,
        { beforeId: null, layoutRevision: 1 },
      ],
      ['GET', `/dreams/boards/${boardId}/travel-candidates`, undefined],
      ['POST', `/dreams/boards/${boardId}/from-travel`, { tripId: MISSING_ID }],
    ];
    for (const [method, target, json] of requests) {
      const response = await call(current().app, `${API}${target}`, {
        cookie: stranger.cookie,
        ...(method === 'GET' ? {} : { method }),
        ...(json === undefined ? {} : { json }),
      });
      expect([method, target, response.status]).toEqual([method, target, 404]);
      expect(await readError(response)).toMatchObject({ code: 'not_found' });
    }

    const own = await call(current().app, `${API}/dreams/${dreamId}`, { cookie: owner });
    expect(own.status).toBe(200);
  });
});

describe('cúpula: viewer escreve 403, editor apaga quadro 403 e não membro 404', () => {
  it('a matriz de papéis do quadro e do sonho', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const cupolaId = await createCupola(owner);
    const board = await createBoard(owner, { name: 'Casa', cupolaId });
    const boardId = text(board.id);
    const dream = await createDream(owner, { title: 'Cozinha', cupolaId });
    const dreamId = text(dream.id);
    const added = await call(current().app, `${API}/dreams/boards/${boardId}/items`, {
      cookie: owner,
      json: { kind: 'dream', dreamId },
    });
    expect(added.status).toBe(201);

    const viewer = syntheticUser('Leitora');
    addMember(viewer.userId, cupolaId, 'viewer');
    const editor = syntheticUser('Editor');
    addMember(editor.userId, cupolaId, 'editor');
    const outsider = syntheticUser('De fora');

    expect(
      (await call(current().app, `${API}/dreams/boards/${boardId}`, { cookie: viewer.cookie }))
        .status,
    ).toBe(200);
    expect(
      (await call(current().app, `${API}/dreams/${dreamId}`, { cookie: viewer.cookie })).status,
    ).toBe(200);

    const viewerWrites: readonly [string, string, Record<string, unknown>][] = [
      ['PATCH', `/dreams/${dreamId}`, { baseRevision: 1, title: 'Nova' }],
      ['POST', `/dreams/${dreamId}/realize`, { day: '2027-01-10' }],
      ['PATCH', `/dreams/boards/${boardId}`, { baseRevision: 1, name: 'Nova' }],
      ['PUT', `/dreams/boards/${boardId}/background`, { background: 'night' }],
      ['POST', `/dreams/boards/${boardId}/items`, { kind: 'text', text: 'Nova' }],
      [
        'PUT',
        `/dreams/boards/${boardId}/layout`,
        {
          layoutRevision: 1,
          items: [{ id: MISSING_ID, x: 0, y: 0, width: 240, height: 180, rotation: 0, z: 0 }],
        },
      ],
    ];
    for (const [method, target, json] of viewerWrites) {
      const response = await call(current().app, `${API}${target}`, {
        cookie: viewer.cookie,
        method,
        json,
      });
      expect([target, response.status]).toEqual([target, 403]);
      expect(await readError(response)).toMatchObject({ code: 'forbidden' });
    }
    const viewerCreate = await call(current().app, `${API}/dreams`, {
      cookie: viewer.cookie,
      json: { title: 'Sonho novo', cupolaId },
    });
    expect(viewerCreate.status).toBe(403);

    const editorDelete = await call(current().app, `${API}/dreams/boards/${boardId}`, {
      cookie: editor.cookie,
      method: 'DELETE',
    });
    expect(editorDelete.status).toBe(403);
    const editorMain = await call(current().app, `${API}/dreams/boards/${boardId}/main`, {
      cookie: editor.cookie,
      method: 'PUT',
    });
    expect(editorMain.status).toBe(403);
    const editorDeleteDream = await call(current().app, `${API}/dreams/${dreamId}`, {
      cookie: editor.cookie,
      method: 'DELETE',
    });
    expect(editorDeleteDream.status).toBe(403);

    const editorEdit = await call(current().app, `${API}/dreams/${dreamId}`, {
      cookie: editor.cookie,
      method: 'PATCH',
      json: { baseRevision: 1, title: 'Cozinha nova' },
    });
    expect(editorEdit.status).toBe(200);

    expect(
      (await call(current().app, `${API}/dreams/boards/${boardId}`, { cookie: outsider.cookie }))
        .status,
    ).toBe(404);
    expect(
      (await call(current().app, `${API}/dreams/${dreamId}`, { cookie: outsider.cookie })).status,
    ).toBe(404);
  });

  it('membro removido volta a 404 no sonho, no quadro e no arquivo', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const cupolaId = await createCupola(owner);
    const pair = await uploadPair(owner);
    const dream = await createDream(owner, {
      title: 'Casa de pedra',
      cupolaId,
      image: { ...pair, source: 'upload' },
    });
    const board = await createBoard(owner, { name: 'Casa', cupolaId });

    const member = syntheticUser('Membro');
    addMember(member.userId, cupolaId, 'editor');
    expect(
      (await call(current().app, `${API}/dreams/${text(dream.id)}`, { cookie: member.cookie }))
        .status,
    ).toBe(200);
    expect(await statusOfFile(member.cookie, pair.fileId)).toBe(200);

    current()
      .core.db.update(cupolaMembers)
      .set({ deletedAt: current().env.clock.now() })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, member.userId)))
      .run();

    const requests: readonly [string, string, Record<string, unknown> | undefined][] = [
      ['GET', `/dreams/${text(dream.id)}`, undefined],
      ['PATCH', `/dreams/${text(dream.id)}`, { baseRevision: 1, title: 'X' }],
      ['GET', `/dreams/boards/${text(board.id)}`, undefined],
      ['POST', `/dreams/boards/${text(board.id)}/items`, { kind: 'text', text: 'X' }],
    ];
    for (const [method, target, json] of requests) {
      const response = await call(current().app, `${API}${target}`, {
        cookie: member.cookie,
        method,
        ...(json === undefined ? {} : { json }),
      });
      expect([method, target, response.status]).toEqual([method, target, 404]);
      expect(await readError(response)).toMatchObject({ code: 'not_found' });
    }
    expect(await statusOfFile(member.cookie, pair.fileId)).toBe(404);
  });

  it('desfazer o sonho depois de removido da cúpula responde 409 e nada volta', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const cupolaId = await createCupola(owner);
    const editor = syntheticUser('Editora');
    addMember(editor.userId, cupolaId, 'editor');

    const dream = await createDream(editor.cookie, { title: 'Sonho da editora', cupolaId });
    const dreamId = text(dream.id);
    const deleted = await call(current().app, `${API}/dreams/${dreamId}`, {
      cookie: editor.cookie,
      method: 'DELETE',
    });
    expect(deleted.status).toBe(200);

    const activity = await readJson(
      await call(current().app, `${API}/activity?limit=20`, { cookie: editor.cookie }),
    );
    const rows = Array.isArray(activity.items) ? activity.items.map(record) : [];
    const entry = rows.find((row) => row.entityType === 'dream_delete');
    expect(entry).toBeDefined();
    const entryId = text(entry?.id);

    const removed = await call(
      current().app,
      `${API}/cupolas/${cupolaId}/members/${editor.userId}`,
      { cookie: owner, method: 'DELETE' },
    );
    expect(removed.status).toBe(200);

    const undo = await call(current().app, `${API}/activity/${entryId}/undo`, {
      cookie: editor.cookie,
      method: 'POST',
    });
    expect(undo.status).toBe(409);
    expect(await readError(undo)).toMatchObject({ code: 'conflict' });

    const stillDeleted = await call(current().app, `${API}/dreams/${dreamId}`, { cookie: owner });
    expect(stillDeleted.status).toBe(404);
  });

  it('a ligação pessoal de outro membro não aparece no sonho de cúpula', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const cupolaId = await createCupola(owner);
    const dream = await createDream(owner, { title: 'Casa de pedra', cupolaId });
    const dreamId = text(dream.id);
    const transformed = await call(current().app, `${API}/dreams/${dreamId}/transform`, {
      cookie: owner,
      json: { target: 'goal', fields: { kind: 'boolean' } },
    });
    expect(transformed.status).toBe(200);

    const viewer = syntheticUser('Leitora');
    addMember(viewer.userId, cupolaId, 'viewer');

    const seen = await call(current().app, `${API}/dreams/${dreamId}`, { cookie: viewer.cookie });
    expect(seen.status).toBe(200);
    expect(await readJson(seen)).toMatchObject({ progress: [], realizedSuggestion: null });

    const links = await call(current().app, `${API}/dreams/${dreamId}/links`, {
      cookie: viewer.cookie,
    });
    expect(links.status).toBe(200);
    expect(await readJson(links)).toEqual({ items: [] });

    const own = await call(current().app, `${API}/dreams/${dreamId}/links`, { cookie: owner });
    const ownBody = await readJson(own);
    const items = Array.isArray(ownBody.items) ? ownBody.items.map(record) : [];
    expect(items).toHaveLength(1);
  });
});

describe('tetos: 50 quadros e 300 itens respondem 409', () => {
  it('recusa o 51º quadro do escopo com 409', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/dreams/boards`, { cookie: current().cookie });
    for (let index = 2; index <= 50; index += 1) {
      const response = await call(current().app, `${API}/dreams/boards`, {
        cookie: current().cookie,
        json: { name: `Quadro ${String(index)}` },
      });
      expect(response.status).toBe(201);
    }
    const overflow = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
      json: { name: 'Quadro 51' },
    });
    expect(overflow.status).toBe(409);
    expect(await readError(overflow)).toMatchObject({ code: 'conflict' });
  }, 60_000);

  it('recusa o 301º item do quadro com 409', async () => {
    harness = await openHarness();
    const board = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
      json: { name: 'Sala' },
    });
    expect(board.status).toBe(201);
    const boardId = text((await readJson(board)).id);
    for (let index = 1; index <= 300; index += 1) {
      const response = await call(current().app, `${API}/dreams/boards/${boardId}/items`, {
        cookie: current().cookie,
        json: { kind: 'text', text: `Frase ${String(index)}` },
      });
      expect(response.status).toBe(201);
    }
    const overflow = await call(current().app, `${API}/dreams/boards/${boardId}/items`, {
      cookie: current().cookie,
      json: { kind: 'text', text: 'Frase 301' },
    });
    expect(overflow.status).toBe(409);
    expect(await readError(overflow)).toMatchObject({ code: 'conflict' });
  }, 120_000);
});

describe('menção: a rota genérica de links recusa sonho', () => {
  it('recusa `mentions` com sonho e aceita as outras relações', async () => {
    harness = await openHarness();
    const page = await call(current().app, `${API}/pages`, {
      cookie: current().cookie,
      json: { title: 'Nota pessoal' },
    });
    expect(page.status).toBe(201);
    const pageId = text((await readJson(page)).id);
    const dream = await createDream(current().cookie, { title: 'Casa de pedra' });

    const refused = await call(current().app, `${API}/links`, {
      cookie: current().cookie,
      json: {
        sourceType: 'page',
        sourceId: pageId,
        targetType: 'dream',
        targetId: text(dream.id),
        relation: 'mentions',
      },
    });
    expect(refused.status).toBe(400);
    expect(await readError(refused)).toMatchObject({ code: 'validation_error' });

    const accepted = await call(current().app, `${API}/links`, {
      cookie: current().cookie,
      json: {
        sourceType: 'page',
        sourceId: pageId,
        targetType: 'dream',
        targetId: text(dream.id),
        relation: 'related',
      },
    });
    expect(accepted.status).toBe(201);
  });
});

describe('imagens: SVG, HTML, poliglota, 16 MiB e miniatura grande são recusados', () => {
  function form(file: Uint8Array, thumb: Uint8Array = FAKE_OPENVERSE_PNG): FormData {
    const body = new FormData();
    body.set('file', new Blob([new Uint8Array(file)], { type: 'image/png' }), 'imagem.png');
    body.set('thumb', new Blob([new Uint8Array(thumb)], { type: 'image/png' }), 'miniatura.png');
    return body;
  }

  async function post(body: FormData): Promise<Response> {
    return call(current().app, `${API}/dreams/images`, {
      cookie: current().cookie,
      method: 'POST',
      body,
    });
  }

  it('recusa SVG e HTML pelos magic bytes', async () => {
    harness = await openHarness();
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>', 'utf8');
    const svgResponse = await post(form(svg));
    expect(svgResponse.status).toBe(400);
    expect(await readError(svgResponse)).toMatchObject({ code: 'validation_error' });

    const html = Buffer.from('<html><body>oi</body></html>', 'utf8');
    expect((await post(form(html))).status).toBe(400);
  });

  it('recusa poliglota com marcação ativa depois do PNG', async () => {
    harness = await openHarness();
    const polyglot = Buffer.concat([
      Buffer.from(FAKE_OPENVERSE_PNG),
      Buffer.from('<script>alert(1)</script>', 'utf8'),
    ]);
    const response = await post(form(polyglot));
    expect(response.status).toBe(400);
  });

  it('recusa a imagem acima de 15 MiB e a miniatura acima de 1 MiB com 413', async () => {
    harness = await openHarness();
    const large = Buffer.concat([Buffer.from(FAKE_OPENVERSE_PNG), Buffer.alloc(16 * 1024 * 1024)]);
    const largeResponse = await post(form(large));
    expect(largeResponse.status).toBe(413);
    expect(await readError(largeResponse)).toMatchObject({ code: 'payload_too_large' });

    const bigThumb = Buffer.concat([
      Buffer.from(FAKE_OPENVERSE_PNG),
      Buffer.alloc(2 * 1024 * 1024),
    ]);
    const thumbResponse = await post(form(FAKE_OPENVERSE_PNG, bigThumb));
    expect(thumbResponse.status).toBe(413);
    expect(await readError(thumbResponse)).toMatchObject({ code: 'payload_too_large' });
  });

  it('não aceita multipart em rota humana de JSON e exige o content-type do envio', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/dreams`, {
      cookie: current().cookie,
      method: 'POST',
      headers: { 'Content-Type': 'multipart/form-data; boundary=x' },
      body: new FormData(),
    });
    expect(response.status).toBe(415);

    const wrongType = await call(current().app, `${API}/dreams/images`, {
      cookie: current().cookie,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(wrongType.status).toBe(415);
  });
});

describe('arquivos do sonho: leitor abre imagem, fundo e item; outro escopo e outra área, 404', () => {
  it('o membro lê os três arquivos de cúpula e não lê arquivo pessoal nem anexo de nota', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const cupolaId = await createCupola(owner);

    const dreamPair = await uploadPair(owner);
    const dream = await createDream(owner, {
      title: 'Casa de pedra',
      cupolaId,
      image: { ...dreamPair, source: 'upload' },
    });
    expect(text(dream.id)).toBeTruthy();

    const backgroundPair = await uploadPair(owner);
    const board = await createBoard(owner, {
      name: 'Casa',
      cupolaId,
      background: 'image',
      upload: backgroundPair,
    });

    const itemPair = await uploadPair(owner);
    const item = await call(current().app, `${API}/dreams/boards/${text(board.id)}/items`, {
      cookie: owner,
      json: { kind: 'image', upload: { ...itemPair, source: 'upload' } },
    });
    expect(item.status).toBe(201);

    const viewer = syntheticUser('Leitora');
    addMember(viewer.userId, cupolaId, 'viewer');
    const memberFiles = [dreamPair, backgroundPair, itemPair].flatMap((pair) => [
      pair.fileId,
      pair.thumbFileId,
    ]);
    for (const fileId of memberFiles) {
      const response = await call(current().app, `${API}/files/${fileId}`, {
        cookie: viewer.cookie,
      });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    }

    const outsider = syntheticUser('De fora');
    for (const fileId of memberFiles) {
      expect(await statusOfFile(outsider.cookie, fileId)).toBe(404);
    }

    const editor = syntheticUser('Editora');
    addMember(editor.userId, cupolaId, 'editor');
    const personalPair = await uploadPair(editor.cookie);
    const personal = await createDream(editor.cookie, {
      title: 'Sonho só meu',
      image: { ...personalPair, source: 'upload' },
    });
    expect(text(personal.id)).toBeTruthy();
    expect(await statusOfFile(viewer.cookie, personalPair.fileId)).toBe(404);

    const page = await call(current().app, `${API}/pages`, {
      cookie: owner,
      json: { title: 'Nota pessoal' },
    });
    expect(page.status).toBe(201);
    const pageId = text((await readJson(page)).id);
    const attachment = new FormData();
    attachment.set(
      'file',
      new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
      'planta.png',
    );
    attachment.set('pageId', pageId);
    const uploaded = await call(current().app, `${API}/files`, {
      cookie: owner,
      method: 'POST',
      body: attachment,
    });
    expect(uploaded.status).toBe(201);
    const attachmentId = text((await readJson(uploaded)).id);
    expect(await statusOfFile(viewer.cookie, attachmentId)).toBe(404);
  });
});

describe('repasse do Openverse: proxy fechado, travessia e uuid inválido', () => {
  it('id de outra pessoa, uuid inválido, travessia e barra codificada não chamam o Openverse', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const search = await call(current().app, `${API}/dreams/openverse?q=farol`, { cookie: owner });
    expect(search.status).toBe(200);
    expect(current().openverse.searches).toHaveLength(1);

    const other = syntheticUser('Outra pessoa');
    const otherProxy = await call(
      current().app,
      `${API}/dreams/openverse/${FAKE_OPENVERSE_BY}/thumb`,
      { cookie: other.cookie },
    );
    expect(otherProxy.status).toBe(404);
    expect(await readError(otherProxy)).toMatchObject({ code: 'not_found' });

    const hostilePaths = [
      `${API}/dreams/openverse/nao-e-uuid/thumb`,
      `${API}/dreams/openverse/${FAKE_OPENVERSE_BY.toUpperCase()}/image`,
      `${API}/dreams/openverse/${FAKE_OPENVERSE_BY}%2F..%2F..%2Fstatus/thumb`,
      `${API}/dreams/openverse/..%2F${FAKE_OPENVERSE_BY}/image`,
      `${API}/dreams/openverse/${FAKE_OPENVERSE_BY}/../../status/thumb`,
    ];
    for (const path of hostilePaths) {
      const response = await call(current().app, path, { cookie: owner });
      expect([400, 404], path).toContain(response.status);
      const body = await response.text();
      expect(body).not.toContain('api.openverse.org');
    }
    expect(current().openverse.thumbs).toHaveLength(0);

    const injected = await call(
      current().app,
      `${API}/dreams/openverse/${FAKE_OPENVERSE_BY}/thumb?url=https://exemplo.org/x`,
      { cookie: owner },
    );
    expect(injected.status).toBe(200);
    expect(current().openverse.thumbs).toEqual([{ id: FAKE_OPENVERSE_BY, fullSize: false }]);
  });
});

describe('Openverse fora do ar: timeout e rede fecham em 502 sem eco', () => {
  it('timeout vira 502 timeout e falha de rede vira 502 network', async () => {
    harness = await openHarness({ fail: 'timeout' });
    const timeout = await call(current().app, `${API}/dreams/openverse?q=farol`, {
      cookie: current().cookie,
    });
    expect(timeout.status).toBe(502);
    expect(await readError(timeout)).toMatchObject({
      code: 'timeout',
      message: 'O serviço externo demorou demais para responder.',
    });
    expect(current().openverse.callCount()).toBe(1);

    harness.close();
    harness = await openHarness({ fail: 'network' });
    const network = await call(current().app, `${API}/dreams/openverse?q=farol`, {
      cookie: current().cookie,
    });
    expect(network.status).toBe(502);
    expect(await readError(network)).toMatchObject({
      code: 'network',
      message: 'Não foi possível consultar o serviço externo.',
    });
  });
});

describe('cópia entre escopos: recifra no destino e o leitor não copia para a cúpula', () => {
  it('a cópia ganha arquivos novos que o leitor abre; o original pessoal segue 404 para ele', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const pair = await uploadPair(owner);
    const dream = await createDream(owner, {
      title: 'Casa de pedra',
      phrase: 'Mar ao fundo',
      image: { ...pair, source: 'upload' },
    });
    const cupolaId = await createCupola(owner);
    const viewer = syntheticUser('Leitora');
    addMember(viewer.userId, cupolaId, 'viewer');

    const copied = await call(current().app, `${API}/dreams/${text(dream.id)}/copy`, {
      cookie: owner,
      json: { cupolaId },
    });
    expect(copied.status).toBe(201);
    const body = await readJson(copied);
    expect(text(body.cupolaId)).toBe(cupolaId);
    const copyImage = record(body.image);
    const copyFileId = text(copyImage.fileId);
    const copyThumbId = text(copyImage.thumbFileId);
    expect(copyFileId).not.toBe(pair.fileId);
    expect(copyThumbId).not.toBe(pair.thumbFileId);

    expect(await statusOfFile(viewer.cookie, copyFileId)).toBe(200);
    expect(await statusOfFile(viewer.cookie, copyThumbId)).toBe(200);
    expect(await statusOfFile(viewer.cookie, pair.fileId)).toBe(404);
    expect(await statusOfFile(viewer.cookie, pair.thumbFileId)).toBe(404);
    expect(await statusOfFile(owner, pair.fileId)).toBe(200);

    const otherCupolaRow = await call(current().app, `${API}/cupolas`, {
      cookie: owner,
      json: { name: 'Praia' },
    });
    expect(otherCupolaRow.status).toBe(201);
    const otherCupolaId = text((await readJson(otherCupolaRow)).id);
    addMember(viewer.userId, otherCupolaId, 'viewer');
    const denied = await call(current().app, `${API}/dreams/${text(body.id)}/copy`, {
      cookie: viewer.cookie,
      json: { cupolaId: otherCupolaId },
    });
    expect(denied.status).toBe(403);
    expect(await readError(denied)).toMatchObject({ code: 'forbidden' });

    const outsider = syntheticUser('De fora');
    const hidden = await call(current().app, `${API}/dreams/${text(body.id)}/copy`, {
      cookie: outsider.cookie,
      json: { cupolaId },
    });
    expect(hidden.status).toBe(404);
  });
});

describe('imagens: par incompleto e arquivo de outro dono são recusados', () => {
  it('envio sem miniatura, troca com um só arquivo, crédito do navegador e par alheio são recusados', async () => {
    harness = await openHarness();
    const owner = current().cookie;
    const dream = await createDream(owner, { title: 'Casa de pedra' });

    const noThumb = new FormData();
    noThumb.set(
      'file',
      new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
      'sonho.png',
    );
    const missingThumb = await call(current().app, `${API}/dreams/images`, {
      cookie: owner,
      method: 'POST',
      body: noThumb,
    });
    expect(missingThumb.status).toBe(400);
    expect(await readError(missingThumb)).toMatchObject({ code: 'validation_error' });

    const withCredit = new FormData();
    withCredit.set(
      'file',
      new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
      'sonho.png',
    );
    withCredit.set(
      'thumb',
      new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
      'sonho-mini.png',
    );
    withCredit.set('source', 'openverse');
    withCredit.set('openverseId', FAKE_OPENVERSE_BY);
    withCredit.set('credit', '{"creator":"Crédito forjado"}');
    const forged = await call(current().app, `${API}/dreams/images`, {
      cookie: owner,
      method: 'POST',
      body: withCredit,
    });
    expect(forged.status).toBe(400);
    expect(await readError(forged)).toMatchObject({ code: 'validation_error' });

    const pair = await uploadPair(owner);
    const incomplete = await call(current().app, `${API}/dreams/${text(dream.id)}/image`, {
      cookie: owner,
      method: 'PUT',
      json: { upload: { fileId: pair.fileId } },
    });
    expect(incomplete.status).toBe(400);
    expect(await readError(incomplete)).toMatchObject({ code: 'validation_error' });

    const stranger = syntheticUser('Outra pessoa');
    const strangerPair = await uploadPair(stranger.cookie);
    const alien = await call(current().app, `${API}/dreams/${text(dream.id)}/image`, {
      cookie: owner,
      method: 'PUT',
      json: { upload: strangerPair },
    });
    expect(alien.status).toBe(404);
    expect(await readError(alien)).toMatchObject({ code: 'not_found' });
  });
});

describe('CSP: sem mudança e sem host do Openverse em img-src e connect-src', () => {
  it('a política entregue não cita o Openverse e mantém as duas diretivas fechadas', async () => {
    harness = await openHarness();
    const response = await call(current().app, `${API}/status`, { cookie: current().cookie });
    const policy = response.headers.get('content-security-policy') ?? '';
    expect(policy).not.toBe('');
    expect(policy).not.toContain('openverse');
    const directives = policy.split(';').map((part) => part.trim());
    expect(directives).toContain("img-src 'self' blob: data:");
    expect(directives).toContain("connect-src 'self'");
    for (const directive of directives) {
      expect(directive).not.toMatch(/https?:|wss?:/u);
    }
  });
});

describe('nada de sonho vai ao Google', () => {
  const saved = new Map<string, string | undefined>();
  let fake: GoogleFakeServer;

  function setEnv(name: string, value: string): void {
    if (!saved.has(name)) {
      saved.set(name, process.env[name]);
    }
    process.env[name] = value;
  }

  beforeEach(async () => {
    fake = await startGoogleFakeServer();
    fake.addCalendar({ id: 'ana@example.com', summary: 'Ana', primary: true });
    setEnv('CUPULA_E2E', '1');
    setEnv('CUPULA_GOOGLE_TEST_ENDPOINTS', fake.url);
    setEnv('GOOGLE_CLIENT_ID', FAKE_GOOGLE_CLIENT_ID);
    setEnv('GOOGLE_CLIENT_SECRET', FAKE_GOOGLE_CLIENT_SECRET);
  });

  afterEach(async () => {
    await fake.close();
    cleanupServer();
    for (const [name, value] of saved) {
      if (value === undefined) {
        Reflect.deleteProperty(process.env, name);
      } else {
        process.env[name] = value;
      }
    }
    saved.clear();
  });

  it('sonho, quadro e imagem não geram requisição nem entram no envio', async () => {
    const signed = await signedIn();
    const started = await call(signed.app, `${API}/integrations/google/connect`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(started.status).toBe(200);
    const authorization = await fetch(text((await readJson(started)).authorizationUrl), {
      redirect: 'manual',
    });
    const location = authorization.headers.get('location');
    if (location === null) {
      throw new Error('o servidor falso não devolveu o Location do callback.');
    }
    const target = new URL(location);
    const code = target.searchParams.get('code');
    const state = target.searchParams.get('state');
    if (code === null || state === null) {
      throw new Error('o servidor falso não devolveu code e state.');
    }
    await signed.vault.services.googleAccounts.completeConnect({ code, state });
    const selected = await call(signed.app, `${API}/integrations/google/calendars`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { items: [{ googleCalendarId: 'ana@example.com', isSelected: true }] },
    });
    expect(selected.status).toBe(200);

    fake.clearRequests();
    const dream = await call(signed.app, `${API}/dreams`, {
      cookie: signed.cookie,
      json: { title: 'Casa Secreta 73', phrase: 'Frase Secreta 73' },
    });
    expect(dream.status).toBe(201);
    const board = await call(signed.app, `${API}/dreams/boards`, {
      cookie: signed.cookie,
      json: { name: 'Quadro Secreto 73' },
    });
    expect(board.status).toBe(201);
    const image = new FormData();
    image.set(
      'file',
      new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
      'segredo73.png',
    );
    image.set(
      'thumb',
      new Blob([new Uint8Array(FAKE_OPENVERSE_PNG)], { type: 'image/png' }),
      'segredo73-mini.png',
    );
    const uploaded = await call(signed.app, `${API}/dreams/images`, {
      cookie: signed.cookie,
      method: 'POST',
      body: image,
    });
    expect(uploaded.status).toBe(201);
    expect(fake.countRequests()).toBe(0);

    const sync = await call(signed.app, `${API}/integrations/google/sync`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(sync.status).toBe(200);
    for (const request of fake.requests) {
      expect(request.path).not.toContain('dream');
      const body = JSON.stringify(request.body);
      expect(body).not.toContain('Casa Secreta 73');
      expect(body).not.toContain('Frase Secreta 73');
      expect(body).not.toContain('Quadro Secreto 73');
      expect(body).not.toContain('segredo73');
    }
  }, 30_000);
});

describe('logs: nenhum título, frase, termo ou URL', () => {
  it('o registro HTTP não carrega o conteúdo do sonho nem o termo do Openverse', async () => {
    harness = await openHarness();
    const created = await createDream(current().cookie, {
      title: 'Sonho Secreto 42',
      phrase: 'Frase Secreta 42',
    });
    expect(created.id).toBeTruthy();
    await call(current().app, `${API}/dreams?q=Secreto`, { cookie: current().cookie });
    await call(current().app, `${API}/dreams/openverse?q=farol%20secreto`, {
      cookie: current().cookie,
    });
    expect(current().openverse.searches.length).toBe(1);
    for (const line of current().logs) {
      expect(line).not.toContain('Sonho Secreto 42');
      expect(line).not.toContain('Frase Secreta 42');
      expect(line).not.toContain('farol secreto');
      expect(line).not.toContain('Farol na costa');
      expect(line).not.toContain('exemplo.org');
      expect(line).not.toContain('sonho.png');
    }
  });
});
