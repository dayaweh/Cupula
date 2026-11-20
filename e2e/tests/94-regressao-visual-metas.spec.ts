import type { Locator, Page } from '@playwright/test';
import { CHANGE_HEADERS } from '../support.ts';
import { expect, test } from './fixtures.ts';
import {
  apiCreate,
  apiGet,
  apiPatch,
  apiPut,
  freezeClockAt,
  idFrom,
  isList,
  isRecord,
  patchSettings,
  signIn,
} from './helpers.ts';

const FROZEN_NOW = '2026-02-10T13:00:00.000Z';
const WATER = 'Beber água';
const READING = 'Ler';
const GOAL_READING = 'Ler 600 páginas até março';
const GOAL_REMODEL = 'Reformar a varanda';
const WHEEL_MONTH = '2026-02';

type Theme = 'light' | 'dark';

const WATER_LOGS: readonly (readonly [string, number])[] = [
  ['2026-02-01', 3],
  ['2026-02-02', 1.5],
  ['2026-02-03', 3],
  ['2026-02-04', 3],
  ['2026-02-05', 3],
  ['2026-02-06', 3],
  ['2026-02-07', 3],
  ['2026-02-08', 2.5],
  ['2026-02-09', 3],
  ['2026-02-10', 1.5],
];

const READING_LOGS: readonly (readonly [string, number])[] = [
  ['2026-02-09', 25],
  ['2026-02-10', 20],
];

const READING_CHECKINS: readonly (readonly [string, number])[] = [
  ['2026-01-10', 120],
  ['2026-01-24', 250],
  ['2026-02-07', 420],
  ['2026-02-09', 600],
];

const REMODEL_MILESTONES = ['Orçamento', 'Obra', 'Material'] as const;
const DONE_MILESTONES = ['Orçamento', 'Obra'] as const;

const WHEEL_SCORES = [8, 7, 6, 5] as const;

interface Seeded {
  readonly waterId: string;
  readonly readingGoalId: string;
}

interface NamedRow {
  readonly id: string;
  readonly title: string;
}

function namedRows(body: Record<string, unknown>, what: string): NamedRow[] {
  const items = body['items'];
  if (!isList(items)) throw new Error(`Resposta de ${what} sem lista de itens.`);
  const rows: NamedRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    const title = item['title'];
    if (typeof id === 'string' && typeof title === 'string') rows.push({ id, title });
  }
  return rows;
}

async function postOk(page: Page, target: string, data: unknown): Promise<Record<string, unknown>> {
  const response = await page.request.post(target, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json();
  expect(response.status(), `POST ${target} falhou: ${JSON.stringify(body)}`).toBe(200);
  if (!isRecord(body)) throw new Error(`Resposta de ${target} não é um objeto JSON.`);
  return body;
}

async function ensureHabit(
  page: Page,
  rows: readonly NamedRow[],
  input: Record<string, unknown>,
): Promise<string> {
  const title = input['title'];
  if (typeof title !== 'string') throw new Error('Hábito de captura sem título.');
  const found = rows.find((row) => row.title === title);
  if (found !== undefined) return found.id;
  const created = await apiCreate(page, '/api/v1/habits', input);
  return idFrom(created, 'POST /habits');
}

async function setLogs(
  page: Page,
  habitId: string,
  logs: readonly (readonly [string, number])[],
): Promise<void> {
  for (const [day, value] of logs) {
    await apiPut(page, `/api/v1/habits/${habitId}/logs/${day}`, { value });
  }
}

async function ensureReadingGoal(page: Page, rows: readonly NamedRow[]): Promise<string> {
  const found = rows.find((row) => row.title === GOAL_READING);
  if (found !== undefined) return found.id;

  const created = await apiCreate(page, '/api/v1/goals', {
    title: GOAL_READING,
    kind: 'numeric',
    unit: 'páginas',
    startValue: 0,
    targetValue: 600,
    startDay: '2026-01-01',
    dueDay: '2026-03-31',
  });
  const goalId = idFrom(created, 'POST /goals');
  for (const [day, value] of READING_CHECKINS) {
    await postOk(page, `/api/v1/goals/${goalId}/checkins`, { day, value });
  }
  return goalId;
}

async function ensureRemodelGoal(page: Page, rows: readonly NamedRow[]): Promise<string> {
  const found = rows.find((row) => row.title === GOAL_REMODEL);
  if (found !== undefined) return found.id;

  const created = await apiCreate(page, '/api/v1/goals', {
    title: GOAL_REMODEL,
    kind: 'milestones',
    startDay: '2026-01-05',
  });
  const goalId = idFrom(created, 'POST /goals');
  for (const title of REMODEL_MILESTONES) {
    await postOk(page, `/api/v1/goals/${goalId}/milestones`, { title });
  }

  const detail = await apiGet(page, `/api/v1/goals/${goalId}`);
  const items = detail['milestones'];
  if (!isList(items)) throw new Error('GET /goals/:id sem lista de marcos.');
  const ids = new Map<string, string>();
  for (const item of items) {
    if (!isRecord(item)) continue;
    const title = item['title'];
    const id = item['id'];
    if (typeof title === 'string' && typeof id === 'string') ids.set(title, id);
  }
  for (const title of DONE_MILESTONES) {
    const milestoneId = ids.get(title);
    if (milestoneId === undefined) throw new Error('Marco semeado não apareceu na meta.');
    await apiPatch(page, `/api/v1/goals/${goalId}/milestones/${milestoneId}`, { done: true });
  }
  return goalId;
}

async function seedWheel(page: Page): Promise<void> {
  const list = await apiGet(page, '/api/v1/life-areas');
  const items = list['items'];
  if (!isList(items)) throw new Error('GET /life-areas sem lista de itens.');
  const ids: string[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    if (typeof id === 'string') ids.push(id);
  }
  const chosen = ids.slice(0, WHEEL_SCORES.length);
  expect(chosen.length, 'o cofre precisa das áreas da vida padrão').toBe(WHEEL_SCORES.length);

  await apiPut(page, `/api/v1/life-wheel/${WHEEL_MONTH}`, {
    scores: chosen.map((lifeAreaId, index) => ({
      lifeAreaId,
      score: WHEEL_SCORES[index] ?? 0,
    })),
  });
}

async function seedVisualData(page: Page): Promise<Seeded> {
  const habitRows = namedRows(await apiGet(page, '/api/v1/habits?archived=true'), 'GET /habits');
  const waterId = await ensureHabit(page, habitRows, {
    title: WATER,
    icon: '💧',
    kind: 'quantity',
    target: 3,
    unit: 'L',
    step: 0.25,
    frequency: 'daily',
    startDay: '2026-01-05',
  });
  await setLogs(page, waterId, WATER_LOGS);

  const readingId = await ensureHabit(page, habitRows, {
    title: READING,
    icon: '📖',
    kind: 'quantity',
    target: 20,
    unit: 'páginas',
    step: 20,
    frequency: 'weekly',
    timesPerWeek: 5,
    startDay: '2026-01-08',
  });
  await setLogs(page, readingId, READING_LOGS);

  const goalRows = namedRows(await apiGet(page, '/api/v1/goals?archived=true'), 'GET /goals');
  const readingGoalId = await ensureReadingGoal(page, goalRows);
  await ensureRemodelGoal(page, goalRows);
  await seedWheel(page);

  return { waterId, readingGoalId };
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
  readonly target?: (page: Page) => Locator;
  readonly extraMask?: (page: Page) => Locator;
}

const screens: readonly Screen[] = [
  {
    name: 'metas-hoje',
    path: () => '/metas',
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Metas e Hábitos' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toBeVisible();
      await expect(page.getByText(WATER, { exact: true })).toBeVisible();
      await expect(page.getByText('1,5/3 L').first()).toBeVisible();
      await expect(page.getByText(GOAL_REMODEL, { exact: true })).toBeVisible();
    },
  },
  {
    name: 'habito',
    path: (seeded) => `/metas/habitos/${seeded.waterId}`,
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 2, name: WATER })).toBeVisible();
      await expect(
        page.getByRole('img', { name: /^Calendário de calor de Beber água/u }),
      ).toBeVisible();
      await expect(page.getByText('Recorde').locator('..')).toContainText('5 dias');
      await expect(page.getByRole('img', { name: /^Quantidade de Beber água/u })).toBeVisible();
    },
  },
  {
    name: 'meta',
    path: (seeded) => `/metas/metas/${seeded.readingGoalId}`,
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: GOAL_READING })).toBeVisible();
      await expect(
        page.getByRole('img', { name: `Progresso real e ritmo ideal de ${GOAL_READING}` }),
      ).toBeVisible();
      await expect(page.getByText('600 páginas de 600 páginas')).toBeVisible();
      await expect(page.getByText('Concluída').first()).toBeVisible();
    },
    extraMask: (page) => page.getByText('Chegada prevista').locator('..').locator('dd'),
  },
  {
    name: 'roda-da-vida',
    path: () => '/metas/roda-da-vida',
    fullPage: false,
    target: (page) => page.getByRole('region', { name: 'Radar do mês' }),
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Roda da Vida' })).toBeVisible();
      await expect(
        page.getByRole('img', {
          name: 'Roda da Vida de fevereiro de 2026: 4 áreas avaliadas, média 6,5.',
        }),
      ).toBeVisible();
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

        const mask = [page.locator('time')];
        if (screen.extraMask !== undefined) mask.push(screen.extraMask(page));
        const name = `${screen.name}-${String(width)}-${theme}.png`;
        if (screen.target !== undefined) {
          await expect(screen.target(page)).toHaveScreenshot(name, { mask });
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

test.describe('baselines de Metas e Hábitos em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineCaptures(1280);
});

test.describe('baselines de Metas e Hábitos em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineCaptures(360);
});
