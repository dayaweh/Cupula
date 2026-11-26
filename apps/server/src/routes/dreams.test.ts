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
import {
  createFakeImageSearchClient,
  type FakeImageSearchClient,
} from '../../../../packages/domain/src/test-support/dreams-fake-openverse.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import {
  API,
  call,
  cleanup,
  PASSWORD,
  PORT,
  readError,
  readJson,
  sessionCookie,
  text,
} from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

export interface DreamsHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly services: Services;
  readonly app: App;
  readonly cookie: string;
  readonly openverse: FakeImageSearchClient;
  readonly logs: readonly string[];
  close(): void;
}

export async function openDreamsHarness(): Promise<DreamsHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const openverse = createFakeImageSearchClient();
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-dreams-test')),
    filesKey: Buffer.alloc(32, 51),
    dbKey: Buffer.alloc(32, 52),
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

let harness: DreamsHarness | undefined;

function current(): DreamsHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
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

async function createDream(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const response = await call(current().app, `${API}/dreams`, {
    cookie: current().cookie,
    json: body,
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function createTag(name: string): Promise<string> {
  const response = await call(current().app, `${API}/tags`, {
    cookie: current().cookie,
    json: { name },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function firstArea(): Promise<string> {
  const response = await call(current().app, `${API}/life-areas`, { cookie: current().cookie });
  const body = await readJson(response);
  const items = Array.isArray(body.items) ? body.items : [];
  return text(record(items[0]).id);
}

export { createDream, createTag, current, firstArea, record };

describe('sonhos: criar, listar, ler, editar e apagar', () => {
  it('cria com horizonte, área e tags, lista na biblioteca e sobe a revisão no patch', async () => {
    harness = await openDreamsHarness();
    const areaId = await firstArea();
    const tagId = await createTag('Lar');

    const created = await createDream({
      title: 'Casa de pedra com vista para o mar',
      phrase: 'Acordar com o mar ao fundo e a manhã inteira pela frente.',
      lifeAreaId: areaId,
      horizon: { kind: 'year', year: 2027 },
      tagIds: [tagId],
    });
    const id = text(created.id);
    expect(created).toMatchObject({
      id,
      title: 'Casa de pedra com vista para o mar',
      phrase: 'Acordar com o mar ao fundo e a manhã inteira pela frente.',
      cupolaId: null,
      myRole: null,
      status: 'dreaming',
      horizon: { kind: 'year', year: 2027, day: null },
      image: null,
      credit: null,
      lifeAreaId: areaId,
      tagIds: [tagId],
      page: null,
      boardIds: [],
      progress: [],
      realizedSuggestion: null,
      realized: null,
      position: 0,
      revision: 1,
      boards: [],
    });

    const list = await call(current().app, `${API}/dreams?limit=50`, { cookie: current().cookie });
    expect(list.status).toBe(200);
    const page = await readJson(list);
    expect(Array.isArray(page.items) && page.items).toHaveLength(1);
    expect(record(Array.isArray(page.items) ? page.items[0] : {})).toMatchObject({ id });

    const detail = await call(current().app, `${API}/dreams/${id}`, { cookie: current().cookie });
    expect(detail.status).toBe(200);
    expect(await readJson(detail)).toMatchObject({ id, boards: [] });

    const updated = await call(current().app, `${API}/dreams/${id}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, title: 'Casa de pedra', tagIds: [] },
    });
    expect(updated.status).toBe(200);
    expect(await readJson(updated)).toMatchObject({
      id,
      title: 'Casa de pedra',
      tagIds: [],
      revision: 2,
    });

    const stale = await call(current().app, `${API}/dreams/${id}`, {
      cookie: current().cookie,
      method: 'PATCH',
      json: { baseRevision: 1, phrase: 'Outra' },
    });
    expect(stale.status).toBe(409);
    expect(await readError(stale)).toMatchObject({ code: 'conflict' });

    const removed = await call(current().app, `${API}/dreams/${id}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(removed.status).toBe(200);
    expect(await readJson(removed)).toEqual({ ok: true });
    const gone = await call(current().app, `${API}/dreams/${id}`, { cookie: current().cookie });
    expect(gone.status).toBe(404);
    expect(await readError(gone)).toMatchObject({ code: 'not_found' });
  });

  it('cria o sonho já ligado à nota numa transação', async () => {
    harness = await openDreamsHarness();
    const page = await call(current().app, `${API}/pages`, {
      cookie: current().cookie,
      json: { title: 'A casa' },
    });
    expect(page.status).toBe(201);
    const pageId = text((await readJson(page)).id);
    const dream = await createDream({ title: 'Casa de pedra', pageId });
    expect(dream.page).toEqual({ id: pageId, title: 'A casa' });
    const read = await call(current().app, `${API}/dreams/${text(dream.id)}`, {
      cookie: current().cookie,
    });
    expect(record(await readJson(read)).page).toEqual({ id: pageId, title: 'A casa' });
  });

  it('repassa os filtros da biblioteca: busca, área, tag, status, horizonte e quadro', async () => {
    harness = await openDreamsHarness();
    const areaId = await firstArea();
    const tagId = await createTag('Mar');
    const casa = await createDream({
      title: 'Casa de pedra',
      phrase: 'Mar ao fundo',
      lifeAreaId: areaId,
      horizon: { kind: 'year', year: 2027 },
      tagIds: [tagId],
    });
    await createDream({ title: 'Farol', horizon: { kind: 'someday' } });
    await createDream({ title: 'Sintra', horizon: { kind: 'date', day: '2027-03-15' } });

    async function ids(query: string): Promise<string[]> {
      const response = await call(current().app, `${API}/dreams?limit=50&${query}`, {
        cookie: current().cookie,
      });
      expect(response.status).toBe(200);
      const body = await readJson(response);
      return (Array.isArray(body.items) ? body.items : []).map((item) => text(record(item).id));
    }

    expect(await ids(`q=mar`)).toEqual([text(casa.id)]);
    expect(await ids(`areaId=${areaId}`)).toEqual([text(casa.id)]);
    expect(await ids(`tagId=${tagId}`)).toEqual([text(casa.id)]);
    expect(await ids('horizon=date')).toEqual([expect.any(String)]);
    expect(await ids('horizon=someday')).toHaveLength(1);
    expect((await ids('sort=name')).length).toBe(3);
    expect((await ids('boardId=none')).length).toBe(3);
    expect(await ids('status=dreaming')).toHaveLength(3);
    expect(await ids('status=realized')).toHaveLength(0);
  });
});

describe('realizados, sonho do dia, impacto, imagem e cópia', () => {
  it('marca como realizado com data e "como foi", tira do quadro ativo e monta a linha do tempo', async () => {
    harness = await openDreamsHarness();
    const dream = await createDream({
      title: 'Casa de pedra',
      phrase: 'Acordar com o mar',
      horizon: { kind: 'year', year: 2027 },
    });
    const id = text(dream.id);
    const board = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
    });
    const boardId = text(record(((await readJson(board)).items as unknown[])[0]).id);
    await call(current().app, `${API}/dreams/boards/${boardId}/items`, {
      cookie: current().cookie,
      json: { kind: 'dream', dreamId: id },
    });

    const future = await call(current().app, `${API}/dreams/${id}/realize`, {
      cookie: current().cookie,
      json: { day: '2099-01-01' },
    });
    expect(future.status).toBe(400);
    expect(await readError(future)).toMatchObject({ code: 'validation_error' });

    const realized = await call(current().app, `${API}/dreams/${id}/realize`, {
      cookie: current().cookie,
      json: { day: '2027-01-10', note: 'A chave na mão.' },
    });
    expect(realized.status).toBe(200);
    expect(await readJson(realized)).toMatchObject({
      id,
      status: 'realized',
      realized: { day: '2027-01-10', note: 'A chave na mão.', photo: null },
    });

    const detail = await call(current().app, `${API}/dreams/boards/${boardId}`, {
      cookie: current().cookie,
    });
    expect(await readJson(detail)).toMatchObject({
      counts: { dreams: 0, items: 0 },
      items: [],
      dreams: [],
    });

    const timeline = await call(current().app, `${API}/dreams/realized`, {
      cookie: current().cookie,
    });
    expect(timeline.status).toBe(200);
    const body = await readJson(timeline);
    expect(body).toMatchObject({ total: 1 });
    const years = Array.isArray(body.years) ? body.years : [];
    expect(years.map(record)).toMatchObject([
      { year: 2027, dreams: [{ id, title: 'Casa de pedra' }] },
    ]);

    const back = await call(current().app, `${API}/dreams/${id}/unrealize`, {
      cookie: current().cookie,
      method: 'POST',
    });
    expect(back.status).toBe(200);
    expect(await readJson(back)).toMatchObject({
      id,
      status: 'dreaming',
      realized: null,
    });
    const again = await call(current().app, `${API}/dreams/boards/${boardId}`, {
      cookie: current().cookie,
    });
    expect(await readJson(again)).toMatchObject({ counts: { dreams: 1, items: 1 } });
  });

  it('devolve o sonho do dia do quadro principal pessoal e troca no dia seguinte', async () => {
    harness = await openDreamsHarness();
    const first = await createDream({ title: 'Farol', phrase: 'Morar perto do mar' });
    const second = await createDream({ title: 'Casa', phrase: 'Varanda com vista' });
    const board = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
    });
    const boardId = text(record(((await readJson(board)).items as unknown[])[0]).id);
    for (const dream of [first, second]) {
      const added = await call(current().app, `${API}/dreams/boards/${boardId}/items`, {
        cookie: current().cookie,
        json: { kind: 'dream', dreamId: text(dream.id) },
      });
      expect(added.status).toBe(201);
    }

    const today = await call(current().app, `${API}/dreams/today`, { cookie: current().cookie });
    expect(today.status).toBe(200);
    const body = await readJson(today);
    expect(body).toMatchObject({ boardId });
    const chosen = text(record(body.dream).id);
    expect([text(first.id), text(second.id)]).toContain(chosen);

    current().env.clock.advance(86_400_000);
    const login = await call(current().app, `${API}/auth/login`, {
      json: { password: PASSWORD },
    });
    expect(login.status).toBe(200);
    const tomorrow = await call(current().app, `${API}/dreams/today`, {
      cookie: sessionCookie(login),
    });
    const next = await readJson(tomorrow);
    expect(text(record(next.dream).id)).not.toBe(chosen);
  });

  it('sem candidato o sonho do dia é nulo e a visita é idempotente no dia', async () => {
    harness = await openDreamsHarness();
    const today = await call(current().app, `${API}/dreams/today`, { cookie: current().cookie });
    expect(today.status).toBe(200);
    expect(await today.json()).toBeNull();

    const visited = await call(current().app, `${API}/dreams/visit`, {
      cookie: current().cookie,
      method: 'POST',
    });
    expect(visited.status).toBe(200);
    expect(await readJson(visited)).toEqual({ ok: true });
  });

  it('conta o impacto e liga ou desliga a imagem do sonho', async () => {
    harness = await openDreamsHarness();
    const dream = await createDream({ title: 'Casa de pedra' });
    const id = text(dream.id);

    const impact = await call(current().app, `${API}/dreams/${id}/impact`, {
      cookie: current().cookie,
    });
    expect(impact.status).toBe(200);
    expect(await readJson(impact)).toEqual({ boards: 0, links: 0, mentions: 0 });

    const pair: string[] = [];
    for (const name of ['sonho.png', 'sonho-mini.png']) {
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

    const withImage = await call(current().app, `${API}/dreams/${id}/image`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { upload: { fileId, thumbFileId } },
    });
    expect(withImage.status).toBe(200);
    expect(await readJson(withImage)).toMatchObject({
      image: { fileId, thumbFileId, source: 'upload' },
      credit: null,
      revision: 2,
    });

    const cleared = await call(current().app, `${API}/dreams/${id}/image`, {
      cookie: current().cookie,
      method: 'PUT',
      json: { upload: null },
    });
    expect(cleared.status).toBe(200);
    expect(await readJson(cleared)).toMatchObject({ image: null, credit: null, revision: 3 });
  });

  it('copia o sonho para uma cúpula e nasce "sonhando"', async () => {
    harness = await openDreamsHarness();
    const dream = await createDream({
      title: 'Casa de pedra',
      phrase: 'Mar ao fundo',
      horizon: { kind: 'year', year: 2027 },
    });
    const cupola = await call(current().app, `${API}/cupolas`, {
      cookie: current().cookie,
      json: { name: 'Casa' },
    });
    expect(cupola.status).toBe(201);
    const cupolaId = text((await readJson(cupola)).id);

    const copied = await call(current().app, `${API}/dreams/${text(dream.id)}/copy`, {
      cookie: current().cookie,
      json: { cupolaId },
    });
    expect(copied.status).toBe(201);
    const body = await readJson(copied);
    expect(body).toMatchObject({
      title: 'Casa de pedra',
      phrase: 'Mar ao fundo',
      cupolaId,
      status: 'dreaming',
      horizon: { kind: 'year', year: 2027, day: null },
    });
    expect(text(body.id)).not.toBe(text(dream.id));
  });
});

describe('ligações: transformar, ligar, dispensar e desligar', () => {
  it('transforma em meta, mostra o progresso, sugere o realizado e dispensa com "Agora não"', async () => {
    harness = await openDreamsHarness();
    const dream = await createDream({ title: 'Casa de pedra', phrase: 'Mar ao fundo' });
    const id = text(dream.id);

    const transformed = await call(current().app, `${API}/dreams/${id}/transform`, {
      cookie: current().cookie,
      json: { target: 'goal', fields: { kind: 'boolean' } },
    });
    expect(transformed.status).toBe(200);
    const body = await readJson(transformed);
    expect(body).toMatchObject({ id, status: 'on_the_way' });
    const progress = Array.isArray(body.progress) ? body.progress.map(record) : [];
    expect(progress).toHaveLength(1);
    expect(progress[0]).toMatchObject({ targetType: 'goal', percent: 0, fulfilled: false });
    const goalId = text(progress[0]?.targetId);

    const links = await call(current().app, `${API}/dreams/${id}/links`, {
      cookie: current().cookie,
    });
    expect(links.status).toBe(200);
    const listed = await readJson(links);
    const items = Array.isArray(listed.items) ? listed.items.map(record) : [];
    expect(items).toHaveLength(1);
    const linkId = text(items[0]?.id);
    expect(items[0]).toMatchObject({ suggestionDismissedAt: null });

    expect(body.realizedSuggestion).toBeNull();
    const completed = await call(current().app, `${API}/goals/${goalId}/complete`, {
      cookie: current().cookie,
      method: 'POST',
    });
    expect(completed.status).toBe(200);
    const afterComplete = await readJson(
      await call(current().app, `${API}/dreams/${id}`, { cookie: current().cookie }),
    );
    expect(afterComplete.realizedSuggestion).toMatchObject({
      targetType: 'goal',
      targetId: goalId,
    });

    const dismissed = await call(current().app, `${API}/dreams/${id}/links/${linkId}/dismiss`, {
      cookie: current().cookie,
      method: 'POST',
    });
    expect(dismissed.status).toBe(200);
    expect(typeof (await readJson(dismissed)).suggestionDismissedAt).toBe('number');
    const afterDismiss = await readJson(
      await call(current().app, `${API}/dreams/${id}`, { cookie: current().cookie }),
    );
    expect(afterDismiss.realizedSuggestion).toBeNull();
  });

  it('liga a uma meta existente, recusa a ligação repetida com 409 e desliga', async () => {
    harness = await openDreamsHarness();
    const goal = await call(current().app, `${API}/goals`, {
      cookie: current().cookie,
      json: { title: 'Juntar a entrada', kind: 'boolean' },
    });
    expect(goal.status).toBe(201);
    const goalId = text((await readJson(goal)).id);
    const dream = await createDream({ title: 'Casa de pedra' });
    const id = text(dream.id);

    const linked = await call(current().app, `${API}/dreams/${id}/links`, {
      cookie: current().cookie,
      json: { targetType: 'goal', targetId: goalId },
    });
    expect(linked.status).toBe(200);
    const body = await readJson(linked);
    expect(body).toMatchObject({ id, status: 'on_the_way' });
    const progress = Array.isArray(body.progress) ? body.progress.map(record) : [];
    expect(progress).toMatchObject([{ targetType: 'goal', targetId: goalId }]);

    const repeated = await call(current().app, `${API}/dreams/${id}/links`, {
      cookie: current().cookie,
      json: { targetType: 'goal', targetId: goalId },
    });
    expect(repeated.status).toBe(409);
    expect(await readError(repeated)).toMatchObject({ code: 'conflict' });

    const linkId = text(progress[0]?.linkId);
    const unlinked = await call(current().app, `${API}/dreams/${id}/links/${linkId}`, {
      cookie: current().cookie,
      method: 'DELETE',
    });
    expect(unlinked.status).toBe(200);
    expect(await readJson(unlinked)).toMatchObject({
      id,
      status: 'on_the_way',
      progress: [],
    });
  });
});

describe('trazer de Viagens', () => {
  it('lista os candidatos e cria o sonho ligado à viagem num clique', async () => {
    harness = await openDreamsHarness();
    const trip = await call(current().app, `${API}/travel/trips`, {
      cookie: current().cookie,
      json: { name: 'Sintra em família' },
    });
    expect(trip.status).toBe(201);
    const tripId = text((await readJson(trip)).id);
    const board = await call(current().app, `${API}/dreams/boards`, {
      cookie: current().cookie,
    });
    const boardId = text(record(((await readJson(board)).items as unknown[])[0]).id);

    const candidates = await call(
      current().app,
      `${API}/dreams/boards/${boardId}/travel-candidates`,
      { cookie: current().cookie },
    );
    expect(candidates.status).toBe(200);
    const list = await readJson(candidates);
    expect(list).toMatchObject({ places: [] });
    const trips = Array.isArray(list.trips) ? list.trips.map(record) : [];
    expect(trips).toMatchObject([{ id: tripId, name: 'Sintra em família', status: 'dream' }]);

    const created = await call(current().app, `${API}/dreams/boards/${boardId}/from-travel`, {
      cookie: current().cookie,
      json: { tripId },
    });
    expect(created.status).toBe(201);
    const dream = await readJson(created);
    expect(dream).toMatchObject({ title: 'Sintra em família', status: 'on_the_way' });
    const progress = Array.isArray(dream.progress) ? dream.progress.map(record) : [];
    expect(progress).toMatchObject([{ targetType: 'travel_trip', targetId: tripId }]);
    expect(dream.boardIds).toEqual([boardId]);

    const after = await readJson(
      await call(current().app, `${API}/dreams/boards/${boardId}/travel-candidates`, {
        cookie: current().cookie,
      }),
    );
    expect(after.trips).toEqual([]);
  });
});
