import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { freezeClock, patchSettings, signIn } from './helpers.ts';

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

async function hideTodayDream(page: Page): Promise<void> {
  await page.route('**/api/v1/dreams/today', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }),
  );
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
    prepare: hideTodayDream,
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Lembretes' })).toBeVisible();
      await expect(page.getByText(/^\d+\+? pendentes?$/)).toBeVisible();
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
    fullPage: true,
    mobileFullPage: false,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Atividades' })).toBeVisible();
      await expect(page.getByRole('listitem').first()).toBeVisible();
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
