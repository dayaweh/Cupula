import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { CHANGE_HEADERS, PASSWORD } from '../support.ts';
import { expect, test } from './fixtures.ts';
import { freezeClockAt, signIn } from './helpers.ts';

/**
 * Baselines visuais da fase 6 (contrato, seções 1, 7 e 9.5/F2): quadro, lista, detalhe com
 * nota, editor da nota de projeto, arquivo e cúpulas, nos temas claro e escuro, a 1280 px e a
 * 360 px.
 *
 * O conjunto é montado pela API num `beforeAll` idempotente e vive na cúpula "Casa", como no
 * spec `95`: a captura não depende do que os fluxos deixaram no cofre (os fluxos rodam no
 * projeto `mobile`, depois destas capturas). Datas fixas: o projeto ativo não tem prazo, o
 * projeto "Pintura da sala" tem prazo no passado de propósito (o atraso é estável em qualquer
 * dia) e o cancelado tem prazo fixo no arquivo. O relógio da página é ancorado na semeadura,
 * como em `91`, para o painel de versões da nota dizer sempre "há 4 horas".
 */

const THEMES = ['light', 'dark'] as const;

const CUPOLA_NAME = 'Casa';
const PROJECT_NAME = 'Reforma da cozinha';
const PAINT_NAME = 'Pintura da sala';
const ARCHIVED_NAME = 'Mudança de armários';
const NOTE_TITLE = 'Notas da reforma';
const MILESTONE_TITLE = 'Orçamento';
const TASKS = ['Comprar piso', 'Escolher a bancada', 'Falar com o pedreiro'] as const;

const FROZEN_OFFSET_MS = 4 * 60 * 60_000;

let seedInstant = Date.now();
let cupolaId = '';
let projectId = '';
let notePageId = '';

function frozenNow(): string {
  return new Date(seedInstant + FROZEN_OFFSET_MS).toISOString();
}

/* ------------------------------------------------------------------------------------------------
 * API e documentos
 * ---------------------------------------------------------------------------------------------- */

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

async function apiDelete(request: APIRequestContext, path: string): Promise<void> {
  const response = await request.delete(path, { headers: CHANGE_HEADERS });
  if (!response.ok()) {
    throw new Error(`DELETE ${path} (${response.status()}): ${await response.text()}`);
  }
}

let blockCounter = 0;

function nextBlockId(): string {
  blockCounter += 1;
  return `00000000-0000-4000-8000-${String(blockCounter).padStart(12, '0')}`;
}

function text(value: string): JsonObject {
  return { type: 'text', text: value };
}

function paragraph(value: string): JsonObject {
  return { type: 'paragraph', attrs: { blockId: nextBlockId() }, content: [text(value)] };
}

function heading(level: 1 | 2, value: string): JsonObject {
  return { type: 'heading', attrs: { blockId: nextBlockId(), level }, content: [text(value)] };
}

function bulletList(items: readonly string[]): JsonObject {
  return {
    type: 'bulletList',
    attrs: { blockId: nextBlockId() },
    content: items.map((item) => ({ type: 'listItem', content: [paragraph(item)] })),
  };
}

function taskList(items: readonly { readonly text: string; readonly checked?: boolean }[]) {
  return {
    type: 'taskList',
    attrs: { blockId: nextBlockId() },
    content: items.map((item) => ({
      type: 'taskItem',
      attrs: { checked: item.checked === true },
      content: [paragraph(item.text)],
    })),
  };
}

function doc(...content: readonly JsonObject[]): JsonObject {
  return { type: 'doc', attrs: { version: 1 }, content };
}

/* ------------------------------------------------------------------------------------------------
 * Semeadura
 * ---------------------------------------------------------------------------------------------- */

async function ensureVault(request: APIRequestContext): Promise<void> {
  const status = await apiGet(request, '/api/v1/status');
  const state = stringField(status, 'state');
  if (state === 'uninitialized') {
    await apiPost(request, '/api/v1/auth/setup', { password: PASSWORD });
    return;
  }
  await apiPost(request, '/api/v1/auth/login', { password: PASSWORD });
}

interface StatusIds {
  readonly active: string;
  readonly notStarted: string;
  readonly cancelled: string;
}

async function statusIds(request: APIRequestContext, cupola: string): Promise<StatusIds> {
  const body = await apiGet(request, `/api/v1/projects/statuses?cupolaId=${cupola}`);
  const byName = new Map<string, string>();
  for (const item of itemsOf(body)) {
    if (isRecord(item) && typeof item['name'] === 'string' && typeof item['id'] === 'string') {
      byName.set(item['name'], item['id']);
    }
  }
  const active = byName.get('Em andamento');
  const notStarted = byName.get('Ideia');
  const cancelled = byName.get('Cancelado');
  if (active === undefined || notStarted === undefined || cancelled === undefined) {
    throw new Error('A cúpula das baselines não tem os status padrão.');
  }
  return { active, notStarted, cancelled };
}

async function ensureCupola(request: APIRequestContext): Promise<string> {
  const body = await apiGet(request, '/api/v1/cupolas');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === CUPOLA_NAME && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiPost(request, '/api/v1/cupolas', { name: CUPOLA_NAME });
  return stringField(created, 'id');
}

async function pruneStatuses(
  request: APIRequestContext,
  cupola: string,
  keep: StatusIds,
): Promise<void> {
  const body = await apiGet(request, `/api/v1/projects/statuses?cupolaId=${cupola}`);
  for (const item of itemsOf(body)) {
    if (!isRecord(item) || typeof item['id'] !== 'string' || typeof item['name'] !== 'string') {
      continue;
    }
    if (item['name'] !== 'Planejado' && item['name'] !== 'Pausado') continue;
    await apiDelete(
      request,
      `/api/v1/projects/statuses/${item['id']}?moveTo=${encodeURIComponent(keep.notStarted)}`,
    );
  }
}

async function listProjects(
  request: APIRequestContext,
  cupola: string,
  view: 'list' | 'archive',
): Promise<readonly JsonObject[]> {
  const body = await apiGet(request, `/api/v1/projects?cupolaId=${cupola}&view=${view}`);
  return itemsOf(body).filter((item): item is JsonObject => isRecord(item));
}

async function projectByName(
  request: APIRequestContext,
  cupola: string,
  name: string,
  view: 'list' | 'archive' = 'list',
): Promise<JsonObject | undefined> {
  return (await listProjects(request, cupola, view)).find((item) => item['name'] === name);
}

async function ensureNote(request: APIRequestContext): Promise<string> {
  const targets = await apiGet(
    request,
    `/api/v1/pages/link-targets?q=${encodeURIComponent(NOTE_TITLE)}`,
  );
  for (const item of itemsOf(targets)) {
    if (isRecord(item) && item['title'] === NOTE_TITLE && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiPost(request, '/api/v1/pages', {
    title: NOTE_TITLE,
    icon: '📝',
    doc: doc(
      heading(2, 'O que já está decidido'),
      paragraph('Piso porcelanato claro e bancada de quartzo.'),
      bulletList(['Medir a cozinha', 'Fechar o orçamento', 'Escolher os armários']),
      taskList([{ text: 'Aprovar a planta', checked: true }, { text: 'Comprar os metais' }]),
    ),
  });
  return stringField(created, 'id');
}

async function ensureTask(
  request: APIRequestContext,
  project: string,
  title: string,
  milestoneId: string | null,
): Promise<void> {
  const body = await apiGet(request, `/api/v1/projects/${project}/tasks`);
  const groups = isRecord(body) ? body['groups'] : undefined;
  let found: JsonObject | undefined;
  if (isList(groups)) {
    for (const group of groups) {
      if (!isRecord(group) || !isList(group['tasks'])) continue;
      for (const task of group['tasks']) {
        if (isRecord(task) && task['title'] === title) found = task;
      }
    }
  }
  const task =
    found === undefined
      ? await apiPost(request, '/api/v1/tasks', {
          title,
          projectId: project,
          ...(milestoneId === null ? {} : { milestoneId }),
        })
      : found;
  const status = typeof task['status'] === 'string' ? task['status'] : 'open';
  if (title === TASKS[0] && status !== 'done') {
    await apiPost(request, `/api/v1/tasks/${stringField(task, 'id')}/complete`, {
      baseRevision: numberField(task, 'revision'),
    });
  }
}

async function ensureProject(
  request: APIRequestContext,
  input: {
    readonly cupola: string;
    readonly statusId: string;
    readonly name: string;
    readonly palette: string;
    readonly priority: string;
    readonly startDay: string | null;
    readonly dueDay: string | null;
  },
  view: 'list' | 'archive' = 'list',
): Promise<JsonObject> {
  const found = await projectByName(request, input.cupola, input.name, view);
  if (found !== undefined) return found;
  return apiPost(request, '/api/v1/projects', {
    cupolaId: input.cupola,
    name: input.name,
    palette: input.palette,
    priority: input.priority,
    statusId: input.statusId,
    ...(input.startDay === null ? {} : { startDay: input.startDay }),
    ...(input.dueDay === null ? {} : { dueDay: input.dueDay }),
  });
}

async function seedVisualData(request: APIRequestContext): Promise<void> {
  cupolaId = await ensureCupola(request);
  const statuses = await statusIds(request, cupolaId);
  await pruneStatuses(request, cupolaId, statuses);
  notePageId = await ensureNote(request);

  const reform = await ensureProject(request, {
    cupola: cupolaId,
    statusId: statuses.active,
    name: PROJECT_NAME,
    palette: 'violet',
    priority: 'high',
    startDay: '2026-01-12',
    dueDay: null,
  });
  projectId = stringField(reform, 'id');

  let detail = await apiGet(request, `/api/v1/projects/${projectId}`);
  const milestones = isRecord(detail) ? detail['milestones'] : undefined;
  let milestone: JsonObject | undefined;
  if (isList(milestones)) {
    for (const item of milestones) {
      if (isRecord(item) && item['title'] === MILESTONE_TITLE) milestone = item;
    }
  }
  if (milestone === undefined) {
    detail = await apiPost(request, `/api/v1/projects/${projectId}/milestones`, {
      title: MILESTONE_TITLE,
      day: '2026-02-01',
    });
    const updated = detail['milestones'];
    if (isList(updated)) {
      for (const item of updated) {
        if (isRecord(item) && item['title'] === MILESTONE_TITLE) milestone = item;
      }
    }
  }
  if (milestone === undefined) throw new Error('O marco das baselines não foi criado.');
  const milestoneId = stringField(milestone, 'id');

  await ensureTask(request, projectId, TASKS[0], milestoneId);
  await ensureTask(request, projectId, TASKS[1], milestoneId);
  await ensureTask(request, projectId, TASKS[2], null);

  if (detail['pageId'] !== notePageId) {
    await apiPatch(request, `/api/v1/projects/${projectId}`, {
      baseRevision: numberField(detail, 'revision'),
      pageId: notePageId,
    });
  }

  await ensureProject(request, {
    cupola: cupolaId,
    statusId: statuses.notStarted,
    name: PAINT_NAME,
    palette: 'amber',
    priority: 'medium',
    startDay: '2026-01-20',
    dueDay: '2026-02-10',
  });

  await ensureProject(
    request,
    {
      cupola: cupolaId,
      statusId: statuses.cancelled,
      name: ARCHIVED_NAME,
      palette: 'blue',
      priority: 'low',
      startDay: '2026-01-05',
      dueDay: '2026-01-31',
    },
    'archive',
  );
}

test.beforeAll(async ({ request }) => {
  await ensureVault(request);
  await seedVisualData(request);
  seedInstant = Date.now();
});

/* ------------------------------------------------------------------------------------------------
 * Capturas
 * ---------------------------------------------------------------------------------------------- */

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, 2);
}

function shellMasks(page: Page): Locator[] {
  return [page.locator('time'), page.getByRole('banner'), page.locator('#barra-lateral')];
}

interface Screen {
  readonly name: string;
  readonly path: () => string;
  readonly ready: (page: Page) => Promise<void>;
  readonly extraMask?: (page: Page) => Locator[];
}

const screens: readonly Screen[] = [
  {
    name: 'quadro',
    path: () => `/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Projetos' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Quadro de projetos' })).toBeVisible();
      await expect(page.getByRole('article', { name: PROJECT_NAME })).toBeVisible();
      await expect(page.getByRole('article', { name: PAINT_NAME })).toBeVisible();
    },
  },
  {
    name: 'lista',
    path: () => `/projetos/lista?cupula=${encodeURIComponent(cupolaId)}`,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Projetos' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Lista de projetos' })).toBeVisible();
      await expect(page.getByRole('link', { name: PROJECT_NAME })).toBeVisible();
      await expect(page.getByRole('link', { name: PAINT_NAME })).toBeVisible();
    },
  },
  {
    name: 'detalhe',
    path: () => `/projetos/${projectId}`,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: PROJECT_NAME })).toBeVisible();
      await expect(page.getByText('1 de 3 tarefas concluídas')).toBeVisible();
      await expect(page.getByText(TASKS[0], { exact: true })).toBeVisible();
      await expect(page.getByText(TASKS[2], { exact: true })).toBeVisible();
    },
  },
  {
    name: 'nota-projeto',
    path: () => `/anotacoes/${notePageId}`,
    ready: async (page) => {
      await expect(page.getByRole('textbox', { name: NOTE_TITLE })).toBeVisible();
      await expect(
        page.getByText(`Nota do projeto · ${PROJECT_NAME}`, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 3, name: 'O que já está decidido' }),
      ).toBeVisible();
    },
    extraMask: (page) => [
      page.getByText(/^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}/),
      page.getByText(/^Conteúdo da versão de /),
    ],
  },
  {
    name: 'arquivo',
    path: () => `/projetos/arquivo?cupula=${encodeURIComponent(cupolaId)}`,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Projetos' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Arquivo de projetos' })).toBeVisible();
      await expect(page.getByText(ARCHIVED_NAME, { exact: true })).toBeVisible();
      const reopen = page.getByRole('button', { name: `Reabrir ${ARCHIVED_NAME}` });
      await expect(reopen).toBeVisible();
      const fits = await reopen.evaluate((element) => {
        const card = element.closest('[data-area]');
        if (card === null) return false;
        const buttonRect = element.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        return (
          buttonRect.left >= cardRect.left - 1 &&
          buttonRect.right <= cardRect.right + 1 &&
          buttonRect.bottom <= cardRect.bottom + 1
        );
      });
      expect(fits, 'o botão Reabrir precisa caber no cartão').toBe(true);
    },
  },
  {
    name: 'cupulas',
    path: () => '/projetos/cupulas',
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Cúpulas' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Cúpulas' })).toBeVisible();
      await expect(page.getByRole('article', { name: CUPOLA_NAME })).toBeVisible();
      await expect(page.getByRole('article', { name: 'Pessoal' })).toBeVisible();
    },
  },
];

function defineShots(width: 1280 | 360): void {
  for (const theme of THEMES) {
    for (const screen of screens) {
      test(`${screen.name} no tema ${theme}`, async ({ page }) => {
        await freezeClockAt(page, frozenNow());
        await signIn(page);
        await apiPatch(page.request, '/api/v1/settings', { theme, density: 'comfortable' });

        await page.goto(screen.path());
        await screen.ready(page);
        await settle(page);

        const name = `${screen.name}-${String(width)}-${theme}.png`;
        await expect(page).toHaveScreenshot(name, {
          fullPage: true,
          mask: [...shellMasks(page), ...(screen.extraMask?.(page) ?? [])],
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

test.describe('baselines de Projetos em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineCaptures(1280);
});

test.describe('baselines de Projetos em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineCaptures(360);
});
