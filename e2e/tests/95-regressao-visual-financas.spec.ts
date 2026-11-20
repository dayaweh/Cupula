import type { Locator, Page } from '@playwright/test';
import { CHANGE_HEADERS } from '../support.ts';
import { expect, test } from './fixtures.ts';
import {
  accountRows,
  apiCreate,
  apiGet,
  apiPut,
  ensureAccount,
  freezeClockAt,
  isList,
  isRecord,
  patchSettings,
  signIn,
} from './helpers.ts';

const FROZEN_NOW = '2026-02-10T13:00:00.000Z';
const STATEMENT_MONTH = '2026-03';

const ACCOUNTS = {
  corrente: 'Conta corrente',
  carteira: 'Carteira',
  poupanca: 'Poupança',
  visa: 'Visa',
} as const;

const CARD_PURCHASE_CENTS = 24_590;
const CARD_CLOSING_DAY = 3;
const CARD_DUE_DAY = 10;

type Theme = 'light' | 'dark';

interface Seeded {
  readonly visaId: string;
}

async function postOk(page: Page, target: string, data: unknown): Promise<Record<string, unknown>> {
  const response = await page.request.post(target, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json();
  expect(response.status(), `POST ${target} falhou: ${JSON.stringify(body)}`).toBe(200);
  if (!isRecord(body)) throw new Error(`Resposta de ${target} não é um objeto JSON.`);
  return body;
}

interface CategoryIds {
  readonly mercado: string;
  readonly restaurante: string;
  readonly salario: string;
  readonly moradia: string;
  readonly transporte: string;
  readonly lazer: string;
  readonly alimentacao: string;
}

async function categoryIds(page: Page): Promise<CategoryIds> {
  const body = await apiGet(page, '/api/v1/finance/categories');
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /finance/categories sem lista de itens.');
  const ids = new Map<string, string>();
  for (const item of items) {
    if (!isRecord(item)) continue;
    const name = item['name'];
    const kind = item['kind'];
    const id = item['id'];
    if (typeof name !== 'string' || typeof kind !== 'string' || typeof id !== 'string') continue;
    ids.set(`${kind}:${name}`, id);
    const children = item['children'];
    if (!isList(children)) continue;
    for (const child of children) {
      if (!isRecord(child)) continue;
      const childName = child['name'];
      const childId = child['id'];
      if (typeof childName === 'string' && typeof childId === 'string') {
        ids.set(`${kind}:${name} > ${childName}`, childId);
      }
    }
  }
  const read = (key: string): string => {
    const value = ids.get(key);
    if (value === undefined) throw new Error(`Categoria "${key}" não encontrada.`);
    return value;
  };
  return {
    mercado: read('expense:Alimentação > Mercado'),
    restaurante: read('expense:Alimentação > Restaurante'),
    salario: read('income:Salário'),
    moradia: read('expense:Moradia'),
    transporte: read('expense:Transporte'),
    lazer: read('expense:Lazer'),
    alimentacao: read('expense:Alimentação'),
  };
}

async function seedVisualData(page: Page): Promise<Seeded> {
  const existing = accountRows(await apiGet(page, '/api/v1/finance/accounts?archived=true'));
  const found = existing.find((row) => row.name === ACCOUNTS.visa);
  if (found !== undefined) {
    const statement = await apiGet(
      page,
      `/api/v1/finance/cards/${found.id}/statements/${STATEMENT_MONTH}`,
    );
    if (statement['state'] === 'paid') return { visaId: found.id };
  }

  const openingDay = '2026-01-05';
  const corrente = await ensureAccount(page, existing, {
    name: ACCOUNTS.corrente,
    kind: 'checking',
    openingBalanceCents: 325_000,
    openingDay,
  });
  const carteira = await ensureAccount(page, existing, {
    name: ACCOUNTS.carteira,
    kind: 'cash',
    openingBalanceCents: 12_000,
    openingDay,
  });
  await ensureAccount(page, existing, {
    name: ACCOUNTS.poupanca,
    kind: 'savings',
    openingBalanceCents: 840_000,
    openingDay,
  });
  const visa = await ensureAccount(page, existing, {
    name: ACCOUNTS.visa,
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay,
    closingDay: CARD_CLOSING_DAY,
    dueDay: CARD_DUE_DAY,
    creditLimitCents: 800_000,
  });

  const categories = await categoryIds(page);

  const expense = (
    description: string,
    day: string,
    amountCents: number,
    categoryId: string,
    accountId = corrente.id,
  ): Promise<Record<string, unknown>> =>
    apiCreate(page, '/api/v1/finance/transactions', {
      kind: 'expense',
      day,
      amountCents,
      accountId,
      categoryId,
      description,
    });

  await apiCreate(page, '/api/v1/finance/transactions', {
    kind: 'income',
    day: '2026-02-05',
    amountCents: 620_000,
    accountId: corrente.id,
    categoryId: categories.salario,
    description: 'Salário de fevereiro',
  });
  await expense('Mercado da semana', '2026-02-03', 18_745, categories.mercado);
  await expense('Almoço de domingo', '2026-02-06', 9_200, categories.restaurante);
  await expense('Conta de luz', '2026-02-07', 21_030, categories.moradia);
  await expense('Combustível', '2026-02-08', 26_000, categories.transporte);
  await expense('Cinema', '2026-02-09', 7_000, categories.lazer);
  await apiCreate(page, '/api/v1/finance/transactions', {
    kind: 'transfer',
    day: '2026-02-10',
    amountCents: 30_000,
    accountId: corrente.id,
    transferAccountId: carteira.id,
    description: 'Para a carteira',
  });
  await expense('Feira da esquina', '2026-02-10', 4_590, categories.mercado);

  await apiPut(page, `/api/v1/finance/budgets/default/${categories.alimentacao}`, {
    amountCents: 80_000,
    startMonth: '2026-01',
  });

  await apiCreate(page, '/api/v1/finance/transactions', {
    kind: 'expense',
    day: '2026-02-05',
    amountCents: CARD_PURCHASE_CENTS,
    accountId: visa.id,
    categoryId: categories.lazer,
    description: 'Presente de aniversário',
  });
  await postOk(page, `/api/v1/finance/cards/${visa.id}/statements/${STATEMENT_MONTH}/pay`, {
    fromAccountId: corrente.id,
    amountCents: CARD_PURCHASE_CENTS,
    day: '2026-02-06',
  });

  return { visaId: visa.id };
}

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, 2);
}

interface Screen {
  readonly name: string;
  readonly path: (seeded: Seeded) => string;
  readonly fullPage: boolean;
  readonly ready: (page: Page, seeded: Seeded) => Promise<void>;
  readonly target?: (page: Page, seeded: Seeded) => Locator;
  readonly extraMask?: (page: Page) => Locator[];
}

const screens: readonly Screen[] = [
  {
    name: 'visao-geral',
    path: () => '/financas',
    fullPage: false,
    target: (page) => page.getByRole('region', { name: 'Saldos e patrimônio', exact: true }),
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
      await expect(page.getByText('Patrimônio líquido')).toBeVisible();
      await expect(page.getByText(ACCOUNTS.corrente, { exact: true })).toBeVisible();
      await expect(page.getByText(ACCOUNTS.visa, { exact: true })).toBeVisible();
    },
  },
  {
    name: 'lancamentos',
    path: () => '/financas/lancamentos',
    fullPage: true,
    extraMask: (page) => [page.getByRole('banner'), page.locator('#barra-lateral')],
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
      await expect(page.getByText('Mercado da semana', { exact: true })).toBeVisible();
      await expect(page.getByText('Salário de fevereiro', { exact: true })).toBeVisible();
    },
  },
  {
    name: 'fatura',
    path: (seeded) => `/financas/contas/${seeded.visaId}?mes=${STATEMENT_MONTH}`,
    fullPage: false,
    target: (page) => page.getByRole('region', { name: 'Faturas', exact: true }),
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: ACCOUNTS.visa })).toBeVisible();
      await expect(page.getByText('Presente de aniversário', { exact: true })).toBeVisible();
      await expect(page.getByText('Paga').first()).toBeVisible();
      await expect(page.getByText('Falta pagar R$ 0,00')).toBeVisible();
    },
  },
  {
    name: 'orcamento',
    path: () => '/financas/orcamento',
    fullPage: true,
    extraMask: (page) => [page.getByRole('banner'), page.locator('#barra-lateral')],
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
      await expect(page.getByText('fevereiro de 2026').first()).toBeVisible();
      await expect(page.getByText('Abaixo de 80 %').first()).toBeVisible();
      await expect(page.getByText('R$ 800,00').first()).toBeVisible();
    },
  },
  {
    name: 'relatorios-gastos',
    path: () => '/financas/relatorios',
    fullPage: false,
    target: (page) => page.getByRole('region', { name: 'Gastos por categoria', exact: true }),
    ready: async (page) => {
      await expect(page.getByText('fevereiro de 2026').first()).toBeVisible();
      await expect(page.getByText('Mercado', { exact: true }).first()).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ver como tabela' }).first()).toBeVisible();
    },
  },
  {
    name: 'relatorios-maiores',
    path: () => '/financas/relatorios',
    fullPage: false,
    target: (page) => page.getByRole('region', { name: 'Maiores gastos', exact: true }),
    ready: async (page) => {
      const panel = page.getByRole('region', { name: 'Maiores gastos', exact: true });
      await expect(
        panel.getByRole('img', { name: /^Maiores gastos de 01\/02\/2026 a 10\/02\/2026\.$/u }),
      ).toBeVisible();
      await expect(panel.getByText('03/02 · Mercado da semana')).toBeVisible();
    },
  },
];

function defineShots(width: 1280 | 360): void {
  for (const theme of ['light', 'dark'] as const satisfies readonly Theme[]) {
    for (const screen of screens) {
      test(`${screen.name} no tema ${theme}`, async ({ page }) => {
        await freezeClockAt(page, FROZEN_NOW);
        await signIn(page);
        await patchSettings(page, { theme, density: 'comfortable' });
        const seeded = await seedVisualData(page);

        await page.goto(screen.path(seeded));
        await screen.ready(page, seeded);
        await settle(page);

        const mask = [page.locator('time'), ...(screen.extraMask?.(page) ?? [])];
        const name = `${screen.name}-${String(width)}-${theme}.png`;
        if (screen.target !== undefined) {
          await expect(screen.target(page, seeded)).toHaveScreenshot(name, { mask });
        } else {
          await expect(page).toHaveScreenshot(name, { fullPage: screen.fullPage, mask });
        }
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

test.describe('baselines de Finanças em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineCaptures(1280);
});

test.describe('baselines de Finanças em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineCaptures(360);
});
