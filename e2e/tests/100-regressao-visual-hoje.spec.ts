import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { HOME_CARD_IDS } from '@cupula/contracts';
import { BASE_URL, CHANGE_HEADERS, PASSWORD } from '../support.ts';
import { expect, test } from './fixtures.ts';
import { freezeClockAt, patchSettings, signIn } from './helpers.ts';

process.env.CUPULA_E2E_ORIGIN = BASE_URL;

const THEMES = ['light', 'dark'] as const;

const AREA = 'Lar';
const QUOTE_TEXT = 'A vida é o que acontece enquanto você faz planos.';
const QUOTE_AUTHOR = 'Ana Terra';
const FOCUS_TASK = 'Fechar o mês';
const NEW_FOCUS_TASK = 'Escrever a revisão';
const GOAL = 'Reserva de emergência';
const NOTE = 'Ideias para a revisão';
const REVIEW_WEEK = '2026-11-16';
const JOURNAL_DAY = '2026-11-18';
const JOURNAL_HIGHLIGHT = 'O mar entrou pela janela e ficou.';
const REVIEW_HIGHLIGHT = 'Destaque: o mar pela janela.';
const YEAR = 2025;
const YEAR_REVIEW_WEEK = '2025-11-17';
const YEAR_JOURNAL_DAY = '2025-11-19';
const YEAR_JOURNAL_HIGHLIGHT = 'A casa e o mar no mesmo dia.';
const YEAR_REVIEW_HIGHLIGHT = 'Destaque: um ano de casa e mar.';
const FROZEN = '2026-11-22T13:00:00.000Z';

const HIDDEN_CARDS: readonly string[] = [
  'agenda',
  'habits',
  'finance',
  'projects',
  'people',
  'trip',
  'dream',
  'reminders',
];

interface Seeded {
  readonly areaId: string;
  readonly taskIds: readonly string[];
  readonly goalId: string;
}

let seeded: Seeded = { areaId: '', taskIds: [], goalId: '' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function itemsOf(body: unknown): readonly unknown[] {
  return isRecord(body) && isList(body['items']) ? body['items'] : [];
}

function textOf(body: unknown, key: string): string {
  if (isRecord(body) && typeof body[key] === 'string') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API.`);
}

async function apiGet(
  request: APIRequestContext,
  target: string,
): Promise<Record<string, unknown>> {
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
): Promise<Record<string, unknown>> {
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
  if (textOf(status, 'state') === 'uninitialized') {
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
  return textOf(created, 'id');
}

async function ensureTask(
  request: APIRequestContext,
  title: string,
): Promise<Record<string, unknown>> {
  const body = await apiGet(request, '/api/v1/tasks?view=all&limit=100');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['title'] === title && typeof item['id'] === 'string') return item;
  }
  return apiSend(request, 'POST', '/api/v1/tasks', { title });
}

async function ensureQuote(request: APIRequestContext): Promise<void> {
  const body = await apiGet(request, '/api/v1/quotes');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['text'] === QUOTE_TEXT) return;
  }
  await apiSend(request, 'POST', '/api/v1/quotes', { text: QUOTE_TEXT, author: QUOTE_AUTHOR });
}

async function ensureNote(request: APIRequestContext): Promise<void> {
  const found = await apiGet(
    request,
    `/api/v1/search?q=${encodeURIComponent(NOTE)}&entityTypes=page&limit=50`,
  );
  for (const item of itemsOf(found)) {
    if (isRecord(item) && item['title'] === NOTE) return;
  }
  await apiSend(request, 'POST', '/api/v1/pages', { title: NOTE });
}

async function seedVisualData(request: APIRequestContext): Promise<void> {
  const cards = HOME_CARD_IDS.map((id) => ({ id, visible: !HIDDEN_CARDS.includes(id) }));
  await ensureNamed(request, '/api/v1/life-areas', 'Casa desktop');
  await ensureNamed(request, '/api/v1/life-areas', 'Trabalho desktop');
  await apiSend(request, 'PATCH', '/api/v1/settings', {
    theme: 'light',
    density: 'comfortable',
    online: { enabled: true },
    home: { cards },
    quotes: { builtIn: false },
    weather: {
      city: {
        name: 'Lisboa',
        admin: 'Lisboa',
        country: 'Portugal',
        latitude: 38.72,
        longitude: -9.14,
        timeZone: 'Europe/Lisbon',
      },
    },
    year: { titles: { [String(YEAR)]: 'Um ano de casa, mar e caderno.' } },
  });
  const areaId = await ensureNamed(request, '/api/v1/life-areas', AREA);
  const focus = await ensureTask(request, FOCUS_TASK);
  const second = await ensureTask(request, NEW_FOCUS_TASK);
  await apiSend(request, 'PUT', `/api/v1/tasks/${textOf(focus, 'id')}/focus`, {
    weekStart: REVIEW_WEEK,
  });
  const goal = await apiSend(request, 'POST', '/api/v1/goals', {
    title: GOAL,
    lifeAreaId: areaId,
    kind: 'numeric',
    startValue: 0,
    targetValue: 10_000,
    startDay: '2026-11-01',
  });
  const goalId = textOf(goal, 'id');
  await apiSend(request, 'POST', `/api/v1/goals/${goalId}/checkins`, {
    day: JOURNAL_DAY,
    value: 4_000,
  });
  await apiSend(request, 'POST', `/api/v1/journal/${JOURNAL_DAY}/open`, {});
  await apiSend(request, 'PUT', `/api/v1/journal/${JOURNAL_DAY}`, {
    mood: 4,
    starred: true,
    highlight: JOURNAL_HIGHLIGHT,
  });
  const existingReview = await request.get(`/api/v1/reviews/${REVIEW_WEEK}`);
  const review = existingReview.ok() ? ((await existingReview.json()) as unknown) : null;
  if (!isRecord(review) || review['status'] !== 'done') {
    await apiSend(request, 'POST', `/api/v1/reviews/${REVIEW_WEEK}/complete`, {
      answers: {
        good: 'Semana de mar e caderno.',
        blocked: 'O vento levou a tarde de terça.',
        learning: 'Acordar cedo rende.',
        highlight: REVIEW_HIGHLIGHT,
      },
      keepFocus: [textOf(focus, 'id')],
      newFocus: [textOf(second, 'id')],
    });
  }
  await apiSend(request, 'POST', `/api/v1/journal/${YEAR_JOURNAL_DAY}/open`, {});
  await apiSend(request, 'PUT', `/api/v1/journal/${YEAR_JOURNAL_DAY}`, {
    mood: 4,
    starred: true,
    highlight: YEAR_JOURNAL_HIGHLIGHT,
  });
  const existingYear = await request.get(`/api/v1/reviews/${YEAR_REVIEW_WEEK}`);
  const yearReview = existingYear.ok() ? ((await existingYear.json()) as unknown) : null;
  if (!isRecord(yearReview) || yearReview['status'] !== 'done') {
    await apiSend(request, 'POST', `/api/v1/reviews/${YEAR_REVIEW_WEEK}/complete`, {
      answers: {
        good: 'Casa e mar.',
        blocked: 'A pressa.',
        learning: 'Devagar.',
        highlight: YEAR_REVIEW_HIGHLIGHT,
      },
      keepFocus: [],
      newFocus: [],
    });
  }
  await ensureQuote(request);
  await ensureNote(request);
  const pending = await request.get('/api/v1/reviews/pending');
  if (pending.status() === 200) {
    const body: unknown = await pending.json();
    if (isRecord(body) && typeof body['weekStart'] === 'string') {
      await apiSend(request, 'POST', `/api/v1/reviews/${body['weekStart']}/skip`, {});
    }
  }
  seeded = { areaId, taskIds: [textOf(focus, 'id'), textOf(second, 'id')], goalId };
}

async function removeSeeded(request: APIRequestContext): Promise<void> {
  for (const id of seeded.taskIds) {
    await request.delete(`/api/v1/tasks/${id}`, { headers: CHANGE_HEADERS });
  }
  if (seeded.goalId !== '') {
    await request.delete(`/api/v1/goals/${seeded.goalId}`, { headers: CHANGE_HEADERS });
  }
  await apiSend(request, 'PATCH', '/api/v1/settings', { home: { cards: [] } });
}

test.beforeAll(async ({ request }) => {
  if (test.info().project.name !== 'desktop') return;
  await ensureVault(request);
  await seedVisualData(request);
});

test.afterAll(async ({ request }) => {
  if (test.info().project.name !== 'desktop') return;
  await ensureVault(request);
  await removeSeeded(request);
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
  readonly ready: (page: Page) => Promise<void>;
  readonly target?: (page: Page) => Locator;
}

const screens: readonly Screen[] = [
  {
    name: 'inicio',
    path: () => '/',
    ready: async (page) => {
      await expect(page.getByRole('group', { name: 'Cartões da Início' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Clima' })).toContainText('Lisboa');
      await expect(page.getByRole('region', { name: 'Frase do dia' })).toContainText(QUOTE_TEXT);
      await expect(page.getByRole('region', { name: 'Foco da semana' })).toContainText(FOCUS_TASK);
      await expect(page.getByRole('region', { name: 'Metas em andamento' })).toContainText(GOAL);
      await expect(page.getByRole('region', { name: 'Lembretes' })).toHaveCount(0);
    },
  },
  {
    name: 'editar-inicio',
    path: () => '/',
    ready: async (page) => {
      await page.getByRole('button', { name: 'Editar Início' }).click();
      const editor = page.getByRole('region', { name: 'Editar Início' });
      await expect(editor).toBeVisible();
      await expect(editor.getByRole('switch', { name: 'Mostrar Clima' })).toBeVisible();
      await expect(
        editor.getByRole('button', { name: 'Mover Tarefas do dia para cima' }),
      ).toBeVisible();
    },
  },
  {
    name: 'diario-mes',
    path: () => '/diario',
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Diário' })).toBeVisible();
      await expect(
        page.getByRole('link', { name: new RegExp('18 de novembro de 2026, tem diário', 'u') }),
      ).toBeVisible();
      await expect(page.getByRole('group', { name: 'Resumo do mês' })).toBeVisible();
    },
  },
  {
    name: 'diario-dia',
    path: () => `/diario/${JOURNAL_DAY}`,
    ready: async (page) => {
      await expect(
        page.getByRole('heading', { level: 1, name: 'Diário: 18 de novembro de 2026' }),
      ).toBeVisible();
      await expect(page.getByRole('complementary', { name: 'O dia' })).toBeVisible();
      await expect(page.getByLabel('Frase de destaque')).toHaveValue(JOURNAL_HIGHLIGHT);
    },
  },
  {
    name: 'revisao-passo-1',
    path: () => `/revisao/${REVIEW_WEEK}`,
    ready: async (page) => {
      await expect(
        page.getByRole('heading', { level: 2, name: 'A semana em números' }),
      ).toBeVisible();
      await expect(page.getByRole('group', { name: 'Hábitos' })).toBeVisible();
      await expect(page.getByText('Concluída').first()).toBeVisible();
    },
  },
  {
    name: 'revisao-passo-5',
    path: () => `/revisao/${REVIEW_WEEK}`,
    ready: async (page) => {
      await page
        .getByRole('navigation', { name: 'Passos da revisão' })
        .getByRole('button', { name: /Próxima semana/ })
        .click();
      await expect(page.getByRole('heading', { level: 2, name: 'Próxima semana' })).toBeVisible();
      await expect(page.getByText('Foco que sobrou')).toBeVisible();
      await expect(page.getByText(FOCUS_TASK)).toBeVisible();
    },
  },
  {
    name: 'meu-ano',
    path: () => `/meu-ano/${String(YEAR)}`,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Meu ano' })).toBeAttached();
      await expect(page.getByText('Um ano de casa, mar e caderno.')).toBeVisible();
      await expect(page.getByText('1 de janeiro a 31 de dezembro de 2025')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Destaques' })).toContainText(
        YEAR_REVIEW_HIGHLIGHT,
      );
      await expect(page.getByRole('region', { name: 'Destaques' })).toContainText(
        YEAR_JOURNAL_HIGHLIGHT,
      );
    },
  },
  {
    name: 'area',
    path: () => `/areas/${seeded.areaId}`,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: AREA })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Metas' })).toContainText(GOAL);
      await expect(page.getByRole('region', { name: 'Roda da Vida' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Avaliar este mês' })).toBeVisible();
    },
  },
  {
    name: 'busca',
    path: () => '/busca?q=revis%C3%A3o',
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Notas' })).toContainText(NOTE);
      await expect(page.getByRole('region', { name: 'Tarefas' })).toContainText(NEW_FOCUS_TASK);
      if (page.viewportSize()?.width === 360) {
        await expect(page.getByRole('button', { name: 'Filtros' })).toBeVisible();
      } else {
        await expect(page.getByLabel('Tipo', { exact: true })).toBeVisible();
      }
    },
  },
];

function defineShots(width: 1280 | 360): void {
  for (const theme of THEMES) {
    for (const screen of screens) {
      test(`${screen.name} no tema ${theme}`, async ({ page }) => {
        await freezeClockAt(page, FROZEN);
        await signIn(page);
        await patchSettings(page, {
          theme,
          density: 'comfortable',
          online: { enabled: true },
        });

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

test.describe('baselines da fase 10 em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  defineCaptures(1280);
});

test.describe('baselines da fase 10 em 360 px', () => {
  test.use({
    viewport: { width: 360, height: 900 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  defineCaptures(360);
});
