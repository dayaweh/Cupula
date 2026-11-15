import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { freezeClock, patchSettings, signIn } from './helpers.ts';

type Theme = 'light' | 'dark';

interface Screen {
  name: string;
  path: string;
  /** Só as telas de dentro da casca precisam de sessão e das preferências salvas. */
  signedIn: boolean;
  ready: (page: Page) => Promise<void>;
  fullPage: boolean;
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
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Lembretes' })).toBeVisible();
      // "20+ pendentes" enquanto houver mais páginas; o total exato depois.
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

/** A fonte precisa ter carregado antes da foto, senão o texto muda de largura. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  // As horas relativas mudam de largura a cada execução (ex.: "hoje, 9:05" × "hoje, 19:45") e a
  // máscara acompanha a caixa do `<time>`, então a própria máscara mudava de tamanho. Um texto
  // fixo deixa a caixa (e a máscara) igual em toda execução; o conteúdo continua mascarado.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('time')) {
      el.textContent = '00:00';
    }
  });
  // Sai de cima de qualquer controle: hover não entra na captura.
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
        // A tela de login lê o tema do armazenamento local antes do React montar.
        await page.addInitScript((chosen: string) => {
          window.localStorage.setItem('cupula.theme', chosen);
        }, theme);
      }

      await page.goto(screen.path);
      await screen.ready(page);
      await settle(page);

      await expect(page).toHaveScreenshot(`${screen.name}-${theme}.png`, {
        fullPage: screen.fullPage,
        mask: [page.locator('time')],
      });
    });
  }
}
