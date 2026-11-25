import { createHash } from 'node:crypto';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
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
  FAKE_OPENVERSE_PNG,
  type FakeImageSearchClient,
} from '../../../../packages/domain/src/test-support/dreams-fake-openverse.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import { API, call, PORT, readError, readJson, text } from '../test-helpers.ts';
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

async function openHarness(): Promise<SecurityHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const openverse = createFakeImageSearchClient();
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
      expect(line).not.toContain('exemplo.org');
    }
  });
});
