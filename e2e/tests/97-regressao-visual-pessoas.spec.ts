import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { BASE_URL, CHANGE_HEADERS, PASSWORD } from '../support.ts';
import { expect, test } from './fixtures.ts';
import { addDays, freezeClockAt, localDayInput, signIn } from './helpers.ts';

process.env.CUPULA_E2E_ORIGIN = BASE_URL;

const THEMES = ['light', 'dark'] as const;

const HELENA = 'Helena Prado';
const TOMAS = 'Tomás Vieira';
const ZEFA = 'Zefa Nunes';
const HOME_CIRCLE = 'Vizinhança';
const TAG_A = 'Família próxima';
const TAG_B = 'Cerâmica';
const AREA_NAME = 'Casa';
const NOTE_TITLE = 'Helena Prado';
const MENTION_TITLE = 'Almoço de sábado';

const PHOTO_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAGAAAABgCAIAAABt+uBvAAABwElEQVR4nO3QB1ZTAQBE0VmfiAVFELGgCJJC6k/vvRCSgKBiARFULOAS3cH8Dbxz7gqu/kVuwdBNZAGGbqILMHQdvQ1D17FFGPobW4ShP/E7MAgKC/odvwtDv3bvwSAoLOgqcR+GrhJLMPQzsQRDP5IPYBAUFvQ99RCGLlPLMHSZXoahi/QjGLpIr8DQt8wKDJ1nVmHoPLsKQ1+zj2HoLLsGQ2fBGgydBk9g6DS3DkNfcusw9Dn/FAZBYUGf8s9g6GPhOQyCwoJOii9g6KS4AUMfihsw9L70EgZBYUHvyq9g6Li8CUPHlU0YOqq8hqGjyhYMva1uwdBhdRuGDmvbMHRQewND89oODM3rOzA0q0dgaNaIwtC0EYWh/WYMBkFhQZNmHIb2WrswCAoLGrcTMDRuJ2Fo1E7C0LCTgkFQWNCgm4ahfjcDQ/1eBoZ6vSwM9XoBDHX7AQx1+jkY6gxyMNQe5GGoNSjAUGtYgKHmsAhDzVEJhhqjEgzVx2UYBIUF1cYVGKruVWEQFBZUmdRgqDKpw1B5Uoeh0n4DBkFhQcVpE4YK0xYMFWYtGMrP2jCUn3VgKDfvwFAw78JQcNCF8R9bluGN3ZC+owAAAABJRU5ErkJggg==';

let seedInstant = Date.now();
let anchorDay = localDayInput();
let birthdayMonth = 1;
let helenaId = '';
let tomasId = '';
let zefaId = '';
let mentionPageId = '';
let importCardPath = '';

const IMPORT_CARDS = [
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Nina Ribeiro',
  'EMAIL;TYPE=INTERNET:nina.ribeiro@exemplo.com',
  'TEL;TYPE=CELL:+55 11 91234-5678',
  `PHOTO;ENCODING=b:${Buffer.from('nao-e-imagem').toString('base64')}`,
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'FN:Helena Repetida',
  'EMAIL:helena@exemplo.com',
  'END:VCARD',
  'BEGIN:VCARD',
  'VERSION:3.0',
  'EMAIL:anonimo@exemplo.com',
  'END:VCARD',
  '',
].join('\r\n');

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function stringField(body: unknown, key: string): string {
  if (isRecord(body) && typeof body[key] === 'string') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API.`);
}

function numberField(body: unknown, key: string): number {
  if (isRecord(body) && typeof body[key] === 'number') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API.`);
}

function itemsOf(body: unknown): readonly unknown[] {
  return isRecord(body) && isList(body['items']) ? body['items'] : [];
}

async function apiPost(
  request: APIRequestContext,
  path: string,
  data: unknown,
): Promise<JsonObject> {
  const response = await request.post(path, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`POST ${path} (${response.status()}): ${JSON.stringify(body)}`);
  }
  if (!isRecord(body)) throw new Error(`POST ${path} não devolveu um objeto.`);
  return body;
}

async function apiPatch(
  request: APIRequestContext,
  path: string,
  data: unknown,
): Promise<JsonObject> {
  const response = await request.patch(path, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`PATCH ${path} (${response.status()}): ${JSON.stringify(body)}`);
  }
  if (!isRecord(body)) throw new Error(`PATCH ${path} não devolveu um objeto.`);
  return body;
}

async function apiGet(request: APIRequestContext, path: string): Promise<JsonObject> {
  const response = await request.get(path);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`GET ${path} (${response.status()}): ${JSON.stringify(body)}`);
  }
  if (!isRecord(body)) throw new Error(`GET ${path} não devolveu um objeto.`);
  return body;
}

async function ensureVault(request: APIRequestContext): Promise<void> {
  const status = await apiGet(request, '/api/v1/status');
  const state = stringField(status, 'state');
  if (state === 'uninitialized') {
    await apiPost(request, '/api/v1/auth/setup', { password: PASSWORD });
    return;
  }
  await apiPost(request, '/api/v1/auth/login', { password: PASSWORD });
}

async function ensureCircle(
  request: APIRequestContext,
  name: string,
  palette: string,
): Promise<string> {
  const body = await apiGet(request, '/api/v1/circles');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiPost(request, '/api/v1/circles', { name, palette });
  return stringField(created, 'id');
}

async function ensureTag(request: APIRequestContext, name: string): Promise<string> {
  const body = await apiGet(request, '/api/v1/tags');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiPost(request, '/api/v1/tags', { name });
  return stringField(created, 'id');
}

async function ensureArea(request: APIRequestContext, name: string): Promise<string> {
  const body = await apiGet(request, '/api/v1/life-areas');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiPost(request, '/api/v1/life-areas', { name });
  return stringField(created, 'id');
}

async function personByName(
  request: APIRequestContext,
  name: string,
): Promise<JsonObject | undefined> {
  const body = await apiGet(request, `/api/v1/people?q=${encodeURIComponent(name)}&limit=50`);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name) return item;
  }
  return undefined;
}

async function ensurePerson(
  request: APIRequestContext,
  name: string,
  input: Record<string, unknown>,
): Promise<JsonObject> {
  const found = await personByName(request, name);
  if (found !== undefined) return found;
  return apiPost(request, '/api/v1/people', { name, ...input });
}

async function ensurePhoto(request: APIRequestContext, person: JsonObject): Promise<JsonObject> {
  if (typeof person['photoFileId'] === 'string') return person;
  const response = await request.put(`/api/v1/people/${stringField(person, 'id')}/photo`, {
    headers: CHANGE_HEADERS,
    multipart: {
      file: {
        name: 'foto.png',
        mimeType: 'image/png',
        buffer: Buffer.from(PHOTO_BASE64, 'base64'),
      },
      baseRevision: String(numberField(person, 'revision')),
    },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok() || !isRecord(body)) {
    throw new Error(`PUT /people/:id/photo (${response.status()}): ${JSON.stringify(body)}`);
  }
  return body;
}

async function ensureContactInteraction(
  request: APIRequestContext,
  personId: string,
  day: string,
): Promise<void> {
  const body = await apiGet(request, `/api/v1/people/${personId}/interactions?limit=50`);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['occurredOn'] === day && item['derived'] === false) return;
  }
  await apiPost(request, `/api/v1/people/${personId}/interactions`, {
    kind: 'call',
    occurredOn: day,
    summary: 'Conversa longa sobre a mudança de casa.',
  });
}

async function ensureNote(request: APIRequestContext, title: string): Promise<string> {
  const targets = await apiGet(
    request,
    `/api/v1/pages/link-targets?q=${encodeURIComponent(title)}`,
  );
  for (const item of itemsOf(targets)) {
    if (isRecord(item) && item['title'] === title && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiPost(request, '/api/v1/pages', {
    title,
    icon: '📝',
    doc: {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: crypto.randomUUID() },
          content: [{ type: 'text', text: 'Nossa história começa na feira da praça.' }],
        },
      ],
    },
  });
  return stringField(created, 'id');
}

async function ensureMentionNote(
  request: APIRequestContext,
  title: string,
  personId: string,
  personName: string,
): Promise<string> {
  const pageId = await ensureNote(request, title);
  const detail = await apiGet(request, `/api/v1/pages/${pageId}`);
  const doc = {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: crypto.randomUUID() },
        content: [
          { type: 'text', text: 'Almocei com ' },
          { type: 'personMention', attrs: { personId, name: personName } },
          { type: 'text', text: ' no sábado e falamos da mudança.' },
        ],
      },
    ],
  };
  const response = await request.patch(`/api/v1/pages/${pageId}/content`, {
    headers: CHANGE_HEADERS,
    data: { baseRevision: numberField(detail, 'revision'), doc },
  });
  if (!response.ok()) {
    throw new Error(`PATCH /pages/:id/content (${response.status()}): ${await response.text()}`);
  }
  return pageId;
}

function monthOf(day: string): number {
  return Number(day.slice(5, 7));
}

function birthDayOf(day: string): { readonly month: number; readonly day: number } {
  return { month: monthOf(day), day: Number(day.slice(8, 10)) };
}

async function seedVisualData(request: APIRequestContext): Promise<void> {
  seedInstant = Date.now();
  anchorDay = localDayInput(seedInstant - Date.now());
  const homeCircle = await ensureCircle(request, HOME_CIRCLE, 'teal');
  const friends = await ensureCircle(request, 'Amigos', 'teal');
  const tagA = await ensureTag(request, TAG_A);
  const tagB = await ensureTag(request, TAG_B);
  const areaId = await ensureArea(request, AREA_NAME);
  const family = await ensureCircle(request, 'Família', 'magenta');
  const birthday = birthDayOf(addDays(anchorDay, 10));
  birthdayMonth = birthday.month;

  const helena = await ensurePerson(request, HELENA, {
    nickname: 'Lena',
    company: 'Ateliê Prado',
    role: 'Ceramista',
    metWhere: 'Na feira da praça, numa manhã de sábado.',
    birthday: { month: birthday.month, day: birthday.day, year: 1992 },
    emails: [
      { label: 'Pessoal', address: 'helena@exemplo.com' },
      { label: 'Trabalho', address: 'helena.prado@atelie.com' },
    ],
    phones: [
      { label: 'Celular', number: '(11) 98765-4321' },
      { label: 'Casa', number: '(11) 3456-7890' },
    ],
    links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
    circleIds: [family, homeCircle],
    tagIds: [tagA, tagB],
    lifeAreaId: areaId,
    contactEveryDays: 30,
  });
  helenaId = stringField(helena, 'id');
  await ensurePhoto(request, helena);
  await ensureContactInteraction(request, helenaId, addDays(anchorDay, -40));
  const dates = await apiGet(request, `/api/v1/people/${helenaId}/dates`);
  if (itemsOf(dates).length === 0) {
    await apiPost(request, `/api/v1/people/${helenaId}/dates`, {
      label: 'Casamento',
      month: 5,
      day: 3,
      year: 2018,
      yearly: true,
    });
  }
  const notePageId = await ensureNote(request, NOTE_TITLE);
  const detail = await apiGet(request, `/api/v1/people/${helenaId}`);
  const linkedPage = detail['page'];
  if (!isRecord(linkedPage) || linkedPage['id'] !== notePageId) {
    await apiPatch(request, `/api/v1/people/${helenaId}`, {
      baseRevision: numberField(detail, 'revision'),
      pageId: notePageId,
    });
  }
  mentionPageId = await ensureMentionNote(request, MENTION_TITLE, helenaId, HELENA);

  await ensurePerson(request, TOMAS, {
    company: 'Marcenaria Vieira',
    role: 'Marceneiro',
    circleIds: [friends],
    birthday: { month: 8, day: 21 },
  }).then((person) => {
    tomasId = stringField(person, 'id');
  });
  await ensurePerson(request, ZEFA, {
    company: 'Floricultura da esquina',
    birthday: { month: 1, day: 9, year: 1978 },
  }).then((person) => {
    zefaId = stringField(person, 'id');
  });

  const work = await ensureCircle(request, 'Trabalho', 'blue');
  const circles = await apiGet(request, '/api/v1/circles');
  for (const item of itemsOf(circles)) {
    if (isRecord(item) && item['name'] === 'Trabalho' && item['palette'] !== 'green') {
      await apiPatch(request, `/api/v1/circles/${work}`, {
        baseRevision: numberField(item, 'revision'),
        palette: 'green',
      });
    }
    if (isRecord(item) && item['name'] === 'Conhecidos') {
      await request.delete(`/api/v1/circles/${stringField(item, 'id')}`, {
        headers: CHANGE_HEADERS,
      });
      break;
    }
  }
}

test.beforeAll(async ({ request }) => {
  await ensureVault(request);
  await seedVisualData(request);
  importCardPath = path.join(os.tmpdir(), 'contatos-baseline.vcf');
  writeFileSync(importCardPath, IMPORT_CARDS, 'utf8');
});

test.afterAll(async ({ request }) => {
  await ensureVault(request);
  for (const id of [helenaId, tomasId, zefaId]) {
    if (id === '') continue;
    await request.delete(`/api/v1/people/${id}`, { headers: CHANGE_HEADERS });
  }
});

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.mouse.move(2, 2);
}

function shellMasks(page: Page): Locator[] {
  return [page.locator('time'), page.locator('header').first(), page.locator('#barra-lateral')];
}

interface Screen {
  readonly name: string;
  readonly path: () => string;
  readonly ready: (page: Page) => Promise<void>;
  readonly dialog?: boolean;
  readonly extraMask?: (page: Page) => Locator[];
}

function screenMasks(page: Page, width: 1280 | 360, screen: Screen): Locator[] {
  const extra = screen.extraMask?.(page) ?? [];
  if (screen.dialog === true) {
    if (width === 360) return extra;
    return [
      page.locator('button[aria-label^="Notificações"]'),
      page.locator('#barra-lateral'),
      ...extra,
    ];
  }
  return [...shellMasks(page), ...extra];
}

const screens: readonly Screen[] = [
  {
    name: 'lista',
    path: () => '/pessoas',
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Pessoas' })).toBeVisible();
      await expect(page.getByRole('article', { name: HELENA })).toBeVisible();
      await expect(page.getByRole('article', { name: TOMAS })).toBeVisible();
      await expect(page.getByRole('article', { name: ZEFA })).toBeVisible();
    },
  },
  {
    name: 'detalhe',
    path: () => `/pessoas/${helenaId}`,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: HELENA })).toBeVisible();
      await expect(page.getByText('Ateliê Prado · Ceramista')).toBeVisible();
      await expect(page.getByText('helena@exemplo.com')).toBeVisible();
      await expect(page.getByText('Último contato')).toBeVisible();
    },
  },
  {
    name: 'a-contatar',
    path: () => '/pessoas/a-contatar',
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Pessoas a contatar' })).toBeVisible();
      await expect(page.getByRole('article', { name: HELENA })).toBeVisible();
      await expect(page.getByText('Atrasada há 10 dias')).toBeVisible();
    },
  },
  {
    name: 'aniversarios',
    path: () => `/pessoas/aniversarios?mes=${String(birthdayMonth)}`,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Aniversários' })).toBeVisible();
      await expect(page.getByRole('article', { name: HELENA })).toBeVisible();
    },
    extraMask: (page) => [page.getByText(/^Faz \d+ anos?$/u)],
  },
  {
    name: 'circulos',
    path: () => '/pessoas',
    dialog: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Pessoas' })).toBeVisible();
      await page.getByRole('button', { name: 'Círculos', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'Círculos' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel(`Nome do círculo ${HOME_CIRCLE}`)).toBeVisible();
    },
  },
  {
    name: 'formulario',
    path: () => '/pessoas',
    dialog: true,
    ready: async (page) => {
      await page.getByRole('button', { name: 'Nova pessoa' }).click();
      const quick = page.getByRole('dialog', { name: 'Nova pessoa' });
      await expect(quick).toBeVisible();
      await quick.getByRole('button', { name: 'Mais campos' }).click();
      const form = page.getByRole('form', { name: 'Nova pessoa' });
      await expect(form).toBeVisible();
      await expect(form.getByText('Identidade', { exact: true })).toBeVisible();
    },
  },
  {
    name: 'importar-contatos',
    path: () => '/pessoas',
    dialog: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Pessoas' })).toBeVisible();
      await page.getByRole('button', { name: 'Importar e exportar contatos' }).click();
      await page.getByRole('menuitem', { name: 'Importar contatos (.vcf)' }).click();
      const dialog = page.getByRole('dialog', { name: 'Importar contatos' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Arquivo .vcf').setInputFiles(importCardPath);
      await dialog.getByRole('button', { name: 'Ver prévia' }).click();
      await expect(
        dialog.getByText('3 cartões · 1 duplicado · 1 com erro · 1 foto ignorada'),
      ).toBeVisible();
      await expect(dialog.getByText('1 de 3 marcados para importar')).toBeVisible();
      await expect(dialog.getByText('Duplicado: mesmo e-mail de Helena Prado')).toBeVisible();
      await expect(dialog.getByText('Foto ignorada: não é PNG, JPG ou WEBP')).toBeVisible();
      await expect(dialog.getByText('Erro: cartão sem nome')).toBeVisible();
      await dialog.evaluate((element) => {
        element.scrollTop = 0;
      });
    },
  },
  {
    name: 'nota-mencao',
    path: () => `/anotacoes/${mentionPageId}`,
    ready: async (page) => {
      await expect(page.getByRole('textbox', { name: MENTION_TITLE })).toBeVisible();
      await expect(page.getByRole('link', { name: `Abrir ${HELENA}`, exact: true })).toBeVisible();
    },
    extraMask: (page) => [page.getByText(/^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}/)],
  },
];

function defineShots(width: 1280 | 360): void {
  for (const theme of THEMES) {
    for (const screen of screens) {
      test(`${screen.name} no tema ${theme}`, async ({ page }) => {
        await freezeClockAt(page, new Date(seedInstant).toISOString());
        await signIn(page);
        await apiPatch(page.request, '/api/v1/settings', { theme, density: 'comfortable' });

        await page.goto(screen.path());
        await screen.ready(page);
        await settle(page);

        const name = `${screen.name}-${String(width)}-${theme}.png`;
        await expect(page).toHaveScreenshot(name, {
          fullPage: screen.dialog !== true,
          mask: screenMasks(page, width, screen),
        });
      });
    }
  }
}

function defineCaptures(width: 1280 | 360): void {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'as duas larguras são capturadas no projeto de computador, com `test.use` próprio.',
    );
  });
  defineShots(width);
}

test.describe('baselines de Pessoas em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineCaptures(1280);
});

test.describe('baselines de Pessoas em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineCaptures(360);
});
