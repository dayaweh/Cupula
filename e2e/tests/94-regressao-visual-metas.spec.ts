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

/**
 * Baselines visuais da fase 4 (contrato, seções 1, 7 e 9.5/F2): aba **Hoje**, detalhe de
 * hábito com calor, detalhe de meta com real × ritmo ideal e **Roda da Vida**, nos temas claro
 * e escuro, a 1280 px e a 360 px.
 *
 * Relógio e dados fixos, como no spec `92`: o instante `2026-02-10T13:00:00Z` é terça-feira,
 * 10:00 em São Paulo, e **todo** o conjunto semeado é relativo a ele — hábito começando em
 * 2026-01-05, registros de 1 a 10 de fevereiro, meta de 1 de janeiro a 31 de março, Roda de
 * fevereiro de 2026. Semear é idempotente: a primeira captura cria o conjunto, as outras o
 * encontram pronto.
 *
 * O dia congelado está no **passado** de propósito: o servidor recusa registro futuro (4.2) e
 * a estatística de hábito é calculada entre o início e o dia pedido (2.5 e 5.1). O que o
 * servidor calcula com o "hoje" real fica estável do jeito que a tela desenha: a meta está
 * concluída (100 %, "Concluída") e a data de chegada projetada é o único texto que muda de um
 * dia para o outro — ele é mascarado, como o `<time>` das outras baselines.
 *
 * A Roda é fotografada pelo cartão do radar: a página inteira traria as áreas da vida criadas
 * pelos testes anteriores de Configurações, que não são o que esta baseline mede.
 *
 * Como no spec `92`, estas capturas rodam no projeto `desktop` **antes** dos fluxos (que só
 * rodam no `mobile`). O cofre do projeto `mobile`, que roda depois, encontra os dois hábitos
 * semeados aqui: as baselines de `90` mostram o cartão "Hábitos de hoje" da Início com eles e
 * com valor zero — determinístico, porque os registros são de fevereiro e o relógio de `90`
 * é outro dia congelado sem registro nenhum.
 */

const FROZEN_NOW = '2026-02-10T13:00:00.000Z';
const WATER = 'Beber água';
const READING = 'Ler';
const GOAL_READING = 'Ler 600 páginas até março';
const GOAL_REMODEL = 'Reformar a varanda';
const WHEEL_MONTH = '2026-02';

type Theme = 'light' | 'dark';

/** Registros do hábito de água: sete dias cumpridos e três parciais (recorde de 5 seguidos). */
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

/** Registros do hábito de leitura: dois dias cumpridos na semana de 8 a 14 de fevereiro. */
const READING_LOGS: readonly (readonly [string, number])[] = [
  ['2026-02-09', 25],
  ['2026-02-10', 20],
];

/** Registros da meta manual: chega ao alvo em 9 de fevereiro (meta concluída). */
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

/* ------------------------------------------------------------------------------------------------
 * Semeadura pela API
 * ---------------------------------------------------------------------------------------------- */

interface NamedRow {
  readonly id: string;
  readonly title: string;
}

/** Itens `{ id, title }` de uma lista da API, conferidos em tempo de execução. */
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

/** `POST` que responde `200` (marco e registro de progresso devolvem a meta inteira). */
async function postOk(page: Page, target: string, data: unknown): Promise<Record<string, unknown>> {
  const response = await page.request.post(target, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json();
  expect(response.status(), `POST ${target} falhou: ${JSON.stringify(body)}`).toBe(200);
  if (!isRecord(body)) throw new Error(`Resposta de ${target} não é um objeto JSON.`);
  return body;
}

/** Cria o hábito pela API quando ele ainda não existe e devolve o id. */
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

/** Grava os valores do dia (absolutos, idempotentes) de um hábito semeado. */
async function setLogs(
  page: Page,
  habitId: string,
  logs: readonly (readonly [string, number])[],
): Promise<void> {
  for (const [day, value] of logs) {
    await apiPut(page, `/api/v1/habits/${habitId}/logs/${day}`, { value });
  }
}

/** Meta numérica concluída, com os registros de progresso que a levam ao alvo. */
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

/** Meta por marcos com dois de três marcos concluídos (67 %, sem prazo). */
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

/** Roda da Vida de fevereiro de 2026 nas quatro primeiras áreas da vida do usuário. */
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

/** O conjunto fixo das quatro telas fotografadas; idempotente por título. */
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
  // A meta por marcos aparece na aba Hoje; o id não é usado nas capturas.
  await ensureRemodelGoal(page, goalRows);
  await seedWheel(page);

  return { waterId, readingGoalId };
}

/* ------------------------------------------------------------------------------------------------
 * Capturas
 * ---------------------------------------------------------------------------------------------- */

/** A fonte precisa ter carregado antes da foto, senão o texto muda de largura. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, 2);
}

interface Screen {
  readonly name: string;
  readonly path: (seeded: Seeded) => string;
  readonly fullPage: boolean;
  /** Espera o conteúdo da tela estar desenhado. */
  readonly ready: (page: Page, seeded: Seeded) => Promise<void>;
  /** Elemento fotografado em vez da página inteira. */
  readonly target?: (page: Page) => Locator;
  /** Além do `<time>` de sempre: texto que o servidor calcula com o dia real de hoje. */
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
    // A chegada prevista é o dia de hoje do servidor (2.6): muda a cada dia, então é mascarada.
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

// As duas larguras rodam no projeto `desktop`, antes dos fluxos de `calendario.spec.ts` e
// `metas-habitos.spec.ts` (que só rodam no projeto `mobile`): o cofre das capturas tem apenas o
// que os testes de telas das fases 0 a 3 deixaram — nada de hábito, meta ou Roda.
test.describe('baselines de Metas e Hábitos em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineCaptures(1280);
});

test.describe('baselines de Metas e Hábitos em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineCaptures(360);
});
