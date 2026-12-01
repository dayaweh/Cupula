import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { CHANGE_HEADERS, PASSWORD } from '../support.ts';
import { expect, test } from './fixtures.ts';
import { freezeClockAt, HOME_QUOTE, localDayInput, patchSettings, signIn } from './helpers.ts';
import { FAKE_OPENVERSE_BY } from '../../packages/domain/src/test-support/dreams-fake-openverse.ts';

process.env.CUPULA_E2E_ORIGIN = 'http://cupula.localhost:4464';

const THEMES = ['light', 'dark'] as const;

const DREAM = 'Casa de pedra com vista para o mar';
const DREAM_PHRASE = 'Acordar com o mar ao fundo e a manhã inteira pela frente.';
const LIGHTHOUSE = 'Morar perto de um farol';
const LIGHTHOUSE_PHRASE = 'Ouvir o mar e acender a luz toda noite.';
const SAIL = 'Aprender a velejar';
const SAIL_PHRASE = 'Sentir o vento levar o barco sem pressa.';
const TABLE = 'Mesa de madeira maciça';
const REALIZED = 'Kyoto na primavera';
const REALIZED_NOTE = 'As cerejeiras caíram no rio e o dia parou.';
const AREA = 'Lar';
const TAG_A = 'Casa';
const TAG_B = 'Mar';
const TEXT_TITLE = 'Sonhos de 2027';
const TEXT_PHRASE = '2027 é o ano da casa';
const VEIL_BOARD = 'Mar e pedra';

const IMAGE_DREAM = path.join(import.meta.dirname, 'fixtures', 'paisagem-sonho.png');
const IMAGE_VEIL = path.join(import.meta.dirname, 'fixtures', 'veu-sonho.png');

type JsonObject = Record<string, unknown>;

interface Seeded {
  readonly boardId: string;
  readonly corridorBoardId: string;
  readonly detailDreamId: string;
}

let seeded: Seeded = { boardId: '', corridorBoardId: '', detailDreamId: '' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function itemsOf(body: unknown): readonly unknown[] {
  return isRecord(body) && isList(body['items']) ? body['items'] : [];
}

function stringField(body: unknown, key: string): string {
  if (isRecord(body) && typeof body[key] === 'string') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API.`);
}

async function apiGet(request: APIRequestContext, target: string): Promise<JsonObject> {
  const response = await request.get(target);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`GET ${target} (${response.status()}): ${JSON.stringify(body)}`);
  }
  if (!isRecord(body)) throw new Error(`GET ${target} não devolveu um objeto.`);
  return body;
}

async function apiSend(
  request: APIRequestContext,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  target: string,
  data?: unknown,
): Promise<JsonObject> {
  const response = await request.fetch(target, {
    method,
    headers: CHANGE_HEADERS,
    ...(data === undefined ? {} : { data }),
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`${method} ${target} (${response.status()}): ${JSON.stringify(body)}`);
  }
  if (!isRecord(body)) throw new Error(`${method} ${target} não devolveu um objeto.`);
  return body;
}

async function ensureVault(request: APIRequestContext): Promise<void> {
  const status = await apiGet(request, '/api/v1/status');
  if (stringField(status, 'state') === 'uninitialized') {
    await apiSend(request, 'POST', '/api/v1/auth/setup', { password: PASSWORD });
    return;
  }
  await apiSend(request, 'POST', '/api/v1/auth/login', { password: PASSWORD });
}

async function ensureNamed(
  request: APIRequestContext,
  target: string,
  name: string,
): Promise<string> {
  const body = await apiGet(request, target);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiSend(request, 'POST', target, { name });
  return stringField(created, 'id');
}

async function removeAll(
  request: APIRequestContext,
  listUrl: string,
  basePath: string,
): Promise<void> {
  const body = await apiGet(request, listUrl);
  for (const item of itemsOf(body)) {
    if (!isRecord(item) || typeof item['id'] !== 'string') continue;
    await request.delete(`${basePath}/${item['id']}`, { headers: CHANGE_HEADERS });
  }
}

async function resetDreams(request: APIRequestContext): Promise<void> {
  await removeAll(request, '/api/v1/dreams?limit=100', '/api/v1/dreams');
  await removeAll(request, '/api/v1/dreams?limit=100&status=realized', '/api/v1/dreams');
  await removeAll(request, '/api/v1/dreams/boards', '/api/v1/dreams/boards');
}

interface Pair {
  readonly fileId: string;
  readonly thumbFileId: string;
  readonly source: string;
  readonly credit: JsonObject | null;
}

async function uploadPair(
  request: APIRequestContext,
  source: 'upload' | 'openverse',
  openverseId?: string,
  file = IMAGE_DREAM,
  thumb = IMAGE_DREAM,
): Promise<Pair> {
  const response = await request.post('/api/v1/dreams/images', {
    headers: CHANGE_HEADERS,
    multipart: {
      file: {
        name: 'imagem-sonho.png',
        mimeType: 'image/png',
        buffer: readFileSync(file),
      },
      thumb: {
        name: 'miniatura-sonho.png',
        mimeType: 'image/png',
        buffer: readFileSync(thumb),
      },
      source,
      ...(openverseId === undefined ? {} : { openverseId }),
    },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`POST /dreams/images (${response.status()}): ${JSON.stringify(body)}`);
  }
  if (!isRecord(body)) throw new Error('POST /dreams/images sem objeto.');
  return {
    fileId: stringField(body, 'fileId'),
    thumbFileId: stringField(body, 'thumbFileId'),
    source: stringField(body, 'source'),
    credit: isRecord(body['credit']) ? body['credit'] : null,
  };
}

async function createDream(
  request: APIRequestContext,
  input: Record<string, unknown>,
  pair: Pair | null,
  boardId: string | null,
): Promise<string> {
  const created = await apiSend(request, 'POST', '/api/v1/dreams', {
    ...input,
    ...(boardId === null ? {} : { boardId }),
  });
  const id = stringField(created, 'id');
  if (pair !== null) {
    await apiSend(request, 'PUT', `/api/v1/dreams/${id}/image`, {
      upload: {
        fileId: pair.fileId,
        thumbFileId: pair.thumbFileId,
        source: pair.source,
        ...(pair.credit === null ? {} : { credit: pair.credit }),
      },
    });
  }
  return id;
}

async function addItem(
  request: APIRequestContext,
  boardId: string,
  input: Record<string, unknown>,
): Promise<void> {
  await apiSend(request, 'POST', `/api/v1/dreams/boards/${boardId}/items`, input);
}

async function saveLayout(
  request: APIRequestContext,
  boardId: string,
  geometry: Record<
    string,
    { x: number; y: number; width: number; height: number; rotation: number }
  >,
): Promise<void> {
  const board = await apiGet(request, `/api/v1/dreams/boards/${boardId}`);
  const items = itemsOf(board).map((item) => {
    if (!isRecord(item)) throw new Error('Item de quadro sem objeto.');
    const id = stringField(item, 'id');
    const target = geometry[id];
    return {
      id,
      x: target?.x ?? Number(item['x']),
      y: target?.y ?? Number(item['y']),
      width: target?.width ?? Number(item['width']),
      height: target?.height ?? Number(item['height']),
      rotation: target?.rotation ?? Number(item['rotation']),
      z: Number(item['z']),
    };
  });
  await apiSend(request, 'PUT', `/api/v1/dreams/boards/${boardId}/layout`, {
    layoutRevision: Number(board['layoutRevision']),
    items,
  });
}

async function seedVisualData(request: APIRequestContext): Promise<void> {
  await resetDreams(request);
  await apiSend(request, 'PATCH', '/api/v1/settings', {
    theme: 'light',
    density: 'comfortable',
    online: { enabled: true },
    quotes: { builtIn: false },
    dreams: { revisit: 'off' },
  });
  const quotes = await apiGet(request, '/api/v1/quotes');
  const hasQuote = itemsOf(quotes).some(
    (item) => isRecord(item) && item['text'] === HOME_QUOTE.text,
  );
  if (!hasQuote) {
    await apiSend(request, 'POST', '/api/v1/quotes', {
      text: HOME_QUOTE.text,
      author: HOME_QUOTE.author,
    });
  }
  const areaId = await ensureNamed(request, '/api/v1/life-areas', AREA);
  const tagA = await ensureNamed(request, '/api/v1/tags', TAG_A);
  const tagB = await ensureNamed(request, '/api/v1/tags', TAG_B);

  const boards = await apiGet(request, '/api/v1/dreams/boards');
  const main = itemsOf(boards).find((item) => isRecord(item) && item['isMain'] === true);
  if (!isRecord(main)) throw new Error('O quadro principal não nasceu.');
  const boardId = stringField(main, 'id');
  await apiSend(request, 'PUT', `/api/v1/dreams/boards/${boardId}/background`, {
    background: 'lavender',
  });

  const upload = await uploadPair(request, 'upload');
  const dreamId = await createDream(
    request,
    {
      title: DREAM,
      phrase: DREAM_PHRASE,
      lifeAreaId: areaId,
      horizon: { kind: 'year', year: 2027 },
      tagIds: [tagA, tagB],
    },
    upload,
    boardId,
  );

  await apiGet(request, `/api/v1/dreams/openverse?q=lighthouse&page=1`);
  const openverse = await uploadPair(request, 'openverse', FAKE_OPENVERSE_BY);
  const lighthouseId = await createDream(
    request,
    {
      title: LIGHTHOUSE,
      phrase: LIGHTHOUSE_PHRASE,
      lifeAreaId: areaId,
      horizon: { kind: 'someday' },
      tagIds: [tagB],
    },
    openverse,
    boardId,
  );

  await createDream(
    request,
    {
      title: SAIL,
      phrase: SAIL_PHRASE,
      lifeAreaId: areaId,
      horizon: { kind: 'year', year: 2028 },
    },
    null,
    boardId,
  );

  await createDream(request, { title: TABLE, horizon: { kind: 'someday' } }, null, null);

  const realizedPair = await uploadPair(request, 'upload');
  const realizedId = await createDream(
    request,
    {
      title: REALIZED,
      phrase: 'Ver as cerejeiras de perto.',
      lifeAreaId: areaId,
      horizon: { kind: 'year', year: 2024 },
    },
    realizedPair,
    null,
  );
  await apiSend(request, 'POST', `/api/v1/dreams/${realizedId}/realize`, {
    day: '2026-10-03',
    note: REALIZED_NOTE,
    photo: {
      fileId: realizedPair.fileId,
      thumbFileId: realizedPair.thumbFileId,
      source: realizedPair.source,
    },
  });

  for (const [id, value] of [
    [dreamId, 40_000],
    [lighthouseId, 60_000],
  ] as const) {
    const transformed = await apiSend(request, 'POST', `/api/v1/dreams/${id}/transform`, {
      target: 'goal',
      fields: { kind: 'numeric', unit: 'R$', startValue: 0, targetValue: 100_000 },
    });
    const progress = transformed['progress'];
    const link = isList(progress) ? progress[0] : null;
    const goalId = isRecord(link) ? stringField(link, 'targetId') : '';
    await apiSend(request, 'POST', `/api/v1/goals/${goalId}/checkins`, {
      day: localDayInput(),
      value,
    });
  }

  await addItem(request, boardId, {
    kind: 'text',
    text: TEXT_TITLE,
    textStyle: 'title',
  });
  await addItem(request, boardId, {
    kind: 'text',
    text: TEXT_PHRASE,
    textStyle: 'phrase',
  });
  const decorative = await uploadPair(request, 'upload');
  await addItem(request, boardId, {
    kind: 'image',
    upload: {
      fileId: decorative.fileId,
      thumbFileId: decorative.thumbFileId,
      source: decorative.source,
    },
  });

  const created = await apiSend(request, 'POST', '/api/v1/dreams/boards', {
    name: VEIL_BOARD,
    background: 'paper',
  });
  const veilBoardId = stringField(created, 'id');
  const veilPair = await uploadPair(request, 'upload', undefined, IMAGE_VEIL, IMAGE_VEIL);
  await apiSend(request, 'PUT', `/api/v1/dreams/boards/${veilBoardId}/background`, {
    background: 'image',
    upload: { fileId: veilPair.fileId, thumbFileId: veilPair.thumbFileId },
  });
  await addItem(request, veilBoardId, {
    kind: 'dream',
    dreamId,
    geometry: { x: 48, y: 60, width: 260, height: 300, rotation: 0, z: 1 },
  });

  const board = await apiGet(request, `/api/v1/dreams/boards/${boardId}`);
  const byKind = (kind: string, text?: string): string => {
    const found = itemsOf(board).find(
      (item) =>
        isRecord(item) && item['kind'] === kind && (text === undefined || item['text'] === text),
    );
    if (!isRecord(found)) throw new Error(`Item ${kind} da semente não voltou.`);
    return stringField(found, 'id');
  };
  const dreamItem = itemsOf(board).find(
    (item) => isRecord(item) && item['kind'] === 'dream' && item['dreamId'] === dreamId,
  );
  const lighthouseItem = itemsOf(board).find(
    (item) => isRecord(item) && item['kind'] === 'dream' && item['dreamId'] === lighthouseId,
  );
  if (!isRecord(dreamItem) || !isRecord(lighthouseItem)) {
    throw new Error('Os cartões da semente não voltaram no quadro.');
  }
  const sailItem = itemsOf(board).find(
    (item) =>
      isRecord(item) &&
      item['kind'] === 'dream' &&
      item['dreamId'] !== dreamId &&
      item['dreamId'] !== lighthouseId,
  );
  if (!isRecord(sailItem)) throw new Error('O terceiro cartão da semente não voltou.');

  await saveLayout(request, boardId, {
    [stringField(dreamItem, 'id')]: { x: 30, y: 100, width: 250, height: 290, rotation: -4 },
    [stringField(lighthouseItem, 'id')]: { x: 310, y: 95, width: 240, height: 285, rotation: 3 },
    [stringField(sailItem, 'id')]: { x: 580, y: 100, width: 220, height: 250, rotation: 6 },
    [byKind('text', TEXT_TITLE)]: { x: 30, y: 8, width: 440, height: 76, rotation: 0 },
    [byKind('text', TEXT_PHRASE)]: { x: 38, y: 405, width: 430, height: 80, rotation: 0 },
    [byKind('image')]: { x: 510, y: 390, width: 250, height: 160, rotation: -2 },
  });

  seeded = { boardId, corridorBoardId: veilBoardId, detailDreamId: lighthouseId };
}

async function makeOnlyDreamEligible(request: APIRequestContext): Promise<() => Promise<void>> {
  const list = await apiGet(request, '/api/v1/dreams?limit=100');
  const ids: string[] = [];
  for (const item of itemsOf(list)) {
    if (!isRecord(item)) continue;
    if (item['title'] !== LIGHTHOUSE && item['title'] !== SAIL) continue;
    ids.push(stringField(item, 'id'));
  }
  if (ids.length !== 2) throw new Error('Os sonhos da cena da Início não estão na semente.');
  for (const id of ids) {
    await apiSend(request, 'POST', `/api/v1/dreams/${id}/realize`, { day: '2026-10-03' });
  }
  return async () => {
    for (const id of ids) {
      await apiSend(request, 'POST', `/api/v1/dreams/${id}/unrealize`);
    }
  };
}

test.beforeAll(async ({ request }) => {
  await ensureVault(request);
  await seedVisualData(request);
});

test.afterAll(async ({ request }) => {
  await ensureVault(request);
  await resetDreams(request);
});

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await page.evaluate(() => document.fonts.ready);
  await page
    .waitForFunction(
      () => Array.from(document.images).every((image) => image.complete),
      undefined,
      { timeout: 5_000 },
    )
    .catch(() => undefined);
  const dialog = page.getByRole('dialog');
  if ((await dialog.count()) > 0) {
    await dialog.first().evaluate((element) => {
      element.scrollTop = 0;
    });
  }
  await page.waitForTimeout(700);
  await page.mouse.move(2, 2);
}

function shellMasks(page: Page): Locator[] {
  return [page.locator('time'), page.locator('header').first(), page.locator('#barra-lateral')];
}

interface Screen {
  readonly name: string;
  readonly path: () => string;
  readonly online: boolean;
  readonly dialog?: boolean;
  readonly arrange?: (request: APIRequestContext) => Promise<() => Promise<void>>;
  readonly ready: (page: Page) => Promise<void>;
  readonly target?: (page: Page) => Locator;
}

const screens: readonly Screen[] = [
  {
    name: 'area-livre',
    path: () => `/sonhos/quadros/${seeded.boardId}?visao=livre`,
    online: false,
    ready: async (page) => {
      const region = page.getByRole('region', { name: 'Área livre do quadro' });
      await expect(region.locator('canvas').first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ver como mosaico' })).toBeVisible();
    },
  },
  {
    name: 'mosaico',
    path: () => `/sonhos/quadros/${seeded.boardId}?visao=mosaico`,
    online: false,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Mosaico do quadro' })).toBeVisible();
      await expect(
        page.getByRole('article', { name: new RegExp(DREAM, 'u') }).first(),
      ).toBeVisible();
    },
  },
  {
    name: 'detalhe',
    path: () => `/sonhos/sonho/${seeded.detailDreamId}`,
    online: false,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: LIGHTHOUSE })).toBeVisible();
      await expect(page.getByText('Foto: Ana Fotógrafa · CC BY 4.0')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Caminho' })).toContainText('meta 60%');
    },
  },
  {
    name: 'biblioteca',
    path: () => '/sonhos/todos',
    online: false,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Todos os sonhos' })).toBeVisible();
      await expect(page.getByRole('link', { name: DREAM }).first()).toBeVisible();
    },
  },
  {
    name: 'realizados',
    path: () => '/sonhos/realizados',
    online: false,
    ready: async (page) => {
      await expect(page.getByText('1 sonho realizado')).toBeVisible();
      await expect(page.getByRole('link', { name: REALIZED })).toBeVisible();
    },
  },
  {
    name: 'seletor',
    path: () => `/sonhos/quadros/${seeded.boardId}?visao=livre`,
    online: true,
    dialog: true,
    ready: async (page) => {
      await page.getByRole('button', { name: 'Adicionar imagem' }).click();
      const dialog = page.getByRole('dialog', { name: 'Escolher imagem' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('tab', { name: 'Buscar online' }).click();
      await dialog.getByLabel('Buscar imagens').fill('lighthouse');
      await dialog.getByRole('button', { name: 'Buscar', exact: true }).click();
      await expect(dialog.getByRole('list', { name: 'Resultados da busca' })).toBeVisible();
    },
    target: (page) =>
      page
        .getByRole('dialog', { name: 'Escolher imagem' })
        .getByRole('heading', { name: 'Escolher imagem' })
        .locator('xpath=../..'),
  },
  {
    name: 'fundo-veu',
    path: () => `/sonhos/quadros/${seeded.corridorBoardId}?visao=livre`,
    online: false,
    ready: async (page) => {
      await expect(page.getByRole('img', { name: 'Fundo do quadro' })).toBeVisible();
      const region = page.getByRole('region', { name: 'Área livre do quadro' });
      await expect(region.locator('canvas').first()).toBeVisible();
    },
  },
  {
    name: 'inicio-cartao',
    path: () => '/',
    online: false,
    arrange: makeOnlyDreamEligible,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Do Quadro dos Sonhos' })).toBeVisible();
    },
    target: (page) => page.getByRole('region', { name: 'Do Quadro dos Sonhos' }),
  },
  {
    name: 'exportar',
    path: () => `/sonhos/quadros/${seeded.boardId}?visao=livre`,
    online: false,
    dialog: true,
    ready: async (page) => {
      await page.getByRole('button', { name: 'Exportar' }).click();
      const dialog = page.getByRole('dialog', { name: 'Exportar o quadro' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('radio', { name: 'Papel de parede', exact: true }).check();
      await dialog.getByRole('radio', { name: '9:16' }).check();
      await expect(dialog).toContainText('2160 × 3840');
    },
    target: (page) =>
      page
        .getByRole('dialog', { name: 'Exportar o quadro' })
        .getByRole('heading', { name: 'Exportar o quadro' })
        .locator('xpath=../..'),
  },
];

function defineShots(width: 1280 | 360): void {
  for (const theme of THEMES) {
    for (const screen of screens) {
      test(`${screen.name} no tema ${theme}`, async ({ page }) => {
        if (screen.dialog === true) {
          await page.setViewportSize({ width, height: 1_400 });
        }
        await freezeClockAt(page, '2026-11-22T13:00:00.000Z');
        await signIn(page);
        await patchSettings(page, {
          theme,
          density: 'comfortable',
          online: { enabled: screen.online },
        });

        const restore = screen.arrange === undefined ? null : await screen.arrange(page.request);
        try {
          await page.goto(screen.path());
          await screen.ready(page);
          await settle(page);

          const name = `${screen.name}-${String(width)}-${theme}.png`;
          const mask = shellMasks(page);
          const target = screen.target?.(page);
          if (target !== undefined) {
            await expect(target).toHaveScreenshot(name, { mask });
            return;
          }
          await expect(page).toHaveScreenshot(name, { fullPage: true, mask });
        } finally {
          if (restore !== null) await restore();
        }
      });
    }
  }
}

function defineCaptures(width: 1280 | 360): void {
  defineShots(width);
}

test.describe('baselines dos Sonhos em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  defineCaptures(1280);
});

test.describe('baselines dos Sonhos em 360 px', () => {
  test.use({
    viewport: { width: 360, height: 900 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  defineCaptures(360);
});
