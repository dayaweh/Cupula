import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  apiCreate,
  apiGet,
  apiPatch,
  callApi,
  freezeClock,
  HOME_QUOTE,
  isRecord,
  patchSettings,
  seedHomeQuote,
  signIn,
} from './helpers.ts';

type Theme = 'light' | 'dark';

interface Screen {
  name: string;
  path: string;
  signedIn: boolean;
  prepare?: (page: Page) => Promise<void>;
  ready: (page: Page) => Promise<void>;
  fullPage: boolean;
  mobileFullPage?: boolean;
}

const CAPA_REMINDERS = ['Lembrete da capa um', 'Lembrete da capa dois', 'Lembrete da capa três'];

const CAPA_DUE_AT = Date.parse('2030-01-07T12:00:00.000Z');

const CAPA_TAG = 'Tag da capa';

async function hideTodayDream(page: Page): Promise<void> {
  await page.route('**/api/v1/dreams/today', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
}

async function ensureCapaReminders(page: Page): Promise<void> {
  const body = await apiGet(page, '/api/v1/reminders?status=pending,fired&limit=100');
  const items = body['items'];
  const titles = new Set<string>();
  if (Array.isArray(items)) {
    for (const item of items) {
      if (
        typeof item === 'object' &&
        item !== null &&
        typeof Reflect.get(item, 'title') === 'string'
      ) {
        titles.add(Reflect.get(item, 'title') as string);
      }
    }
  }
  for (const [index, title] of CAPA_REMINDERS.entries()) {
    if (titles.has(title)) continue;
    await apiCreate(page, '/api/v1/reminders', {
      title,
      dueAt: CAPA_DUE_AT + index * 60_000,
    });
  }
}

async function seedCapaActivity(page: Page): Promise<void> {
  const created = await apiCreate(page, '/api/v1/tags', { name: CAPA_TAG });
  const id = created['id'];
  if (typeof id !== 'string') throw new Error('POST /tags não devolveu id.');
  await apiPatch(page, `/api/v1/tags/${id}`, { name: `${CAPA_TAG} renomeada` });
  const removed = await callApi(page, 'DELETE', `/api/v1/tags/${id}`, {});
  expect(removed.status, 'DELETE /tags falhou').toBe(200);

  const page1 = await apiGet(page, '/api/v1/activity?limit=100');
  const items = page1['items'];
  const own: unknown[] = [];
  if (Array.isArray(items)) {
    for (const item of items) {
      if (!isRecord(item)) continue;
      if (item['entityType'] === 'tag' && item['entityId'] === id) own.push(item);
    }
  }
  expect(own, 'as atividades da tag semeada').toHaveLength(3);
  await page.route('**/api/v1/activity**', (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() !== 'GET' || url.pathname !== '/api/v1/activity') {
      return route.continue();
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ items: own, nextCursor: null }),
    });
  });
}

const screens: Screen[] = [
  {
    name: 'login',
    path: '/',
    signedIn: false,
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { name: 'Que bom ver você' })).toBeVisible();
    },
  },
  {
    name: 'tela-inicial',
    path: '/',
    signedIn: true,
    prepare: async (page) => {
      await hideTodayDream(page);
      await ensureCapaReminders(page);
      await seedHomeQuote(page);
    },
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByText('Revisão da semana pendente', { exact: true })).toBeVisible();
      const reminders = page.getByRole('region', { name: 'Lembretes' });
      await expect(reminders).toBeVisible();
      await expect(reminders.getByText('3 pendentes', { exact: true })).toBeVisible();
      for (const title of CAPA_REMINDERS) {
        await expect(reminders.getByText(title, { exact: true })).toBeVisible();
      }
      const quote = page.getByRole('region', { name: 'Frase do dia' });
      await expect(quote).toContainText(HOME_QUOTE.text);
    },
  },
  {
    name: 'configuracoes',
    path: '/configuracoes',
    signedIn: true,
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'Aparência' })).toBeVisible();
      await expect(page.getByRole('radio', { name: 'Confortável' })).toBeVisible();
    },
  },
  {
    name: 'atividades',
    path: '/atividades',
    signedIn: true,
    prepare: seedCapaActivity,
    fullPage: true,
    mobileFullPage: false,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Atividades' })).toBeVisible();
      const rows = page.locator('ol').getByRole('listitem');
      await expect(rows).toHaveCount(3);
      await expect(page.getByText('Tag criada', { exact: true }).first()).toBeVisible();
      await expect(page.getByText('Tag alterada', { exact: true }).first()).toBeVisible();
      await expect(page.getByText('Tag excluída', { exact: true }).first()).toBeVisible();
    },
  },
  {
    name: 'styleguide',
    path: '/styleguide',
    signedIn: true,
    fullPage: false,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Guia de estilo' })).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 2, name: 'Cores', exact: true }),
      ).toBeVisible();
    },
  },
];

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('time')) {
      el.textContent = '00:00';
    }
  });
  await page.mouse.move(2, 2);
}

for (const theme of ['light', 'dark'] as const satisfies readonly Theme[]) {
  for (const screen of screens) {
    test(`${screen.name} no tema ${theme}`, async ({ page }) => {
      await freezeClock(page);
      if (screen.signedIn) {
        await signIn(page);
        await patchSettings(page, { theme, density: 'comfortable' });
      } else {
        await page.context().clearCookies();
        await page.addInitScript((chosen: string) => {
          window.localStorage.setItem('cupula.theme', chosen);
        }, theme);
      }

      await screen.prepare?.(page);
      await page.goto(screen.path);
      await screen.ready(page);
      await settle(page);

      const viewport = page.viewportSize();
      const fullPage =
        viewport !== null && viewport.width < 500
          ? (screen.mobileFullPage ?? screen.fullPage)
          : screen.fullPage;
      await expect(page).toHaveScreenshot(`${screen.name}-${theme}.png`, {
        fullPage,
        mask: [page.locator('time')],
      });
    });
  }
}
