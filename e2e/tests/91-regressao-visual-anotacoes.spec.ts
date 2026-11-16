import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { freezeClockAt } from './helpers.ts';
import { NOTES_VISUAL_BASE_URL, PASSWORD } from '../support.ts';

/**
 * Baselines visuais de Anotações (fase 1, F4/regressão visual).
 *
 * Cada tela é fotografada em claro e escuro, nas duas larguras dos projetos `notas-*`
 * (`notas-desktop` em 1280 px e `notas-360` em 360 px). O cofre é próprio (segundo servidor,
 * `notesVisualDataDir`) e o conteúdo é montado pela API num `beforeAll` idempotente: assim as
 * telas não dependem do que os testes de fluxo criaram nem do histórico de Atividades, e a
 * segunda execução encontra exatamente os mesmos títulos, ordem e contagens.
 *
 * O que ainda varia por natureza — datas e horas (relativas nos cartões e `time`, absolutas no
 * painel de versões) — é congelado com o relógio fixo e mascarado na captura, como já acontece
 * na regressão visual da fundação. Nada de dados aleatórios: os `blockId`s são fixos e cada
 * criação espera alguns milissegundos da anterior para que a ordenação no servidor seja estável.
 */

const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

const VISUAL_HEADERS = {
  Origin: NOTES_VISUAL_BASE_URL,
  'X-Cupula-Request': '1',
} as const;

const NOTE_TITLE = 'Rotina da manhã';
const FAVORITE_TITLE = 'Leituras';
const PROJECTS_TITLE = 'Projetos';
const CHILD_TITLE = 'Cúpula';

/** Nomes de modelos embutidos que aparecem na tela de Modelos e na tela inicial. */
const BUILTIN_TEMPLATE = 'Reunião';
const OWN_TEMPLATE = 'Revisão do dia';

/* ------------------------------------------------------------------------------------------------
 * Utilidades de API e de tipos
 * ---------------------------------------------------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringField(body: unknown, key: string): string {
  if (isRecord(body) && typeof body[key] === 'string') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API: ${JSON.stringify(body)}`);
}

function numberField(body: unknown, key: string): number {
  if (isRecord(body) && typeof body[key] === 'number') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API: ${JSON.stringify(body)}`);
}

function itemsOf(body: unknown): readonly unknown[] {
  return isRecord(body) && Array.isArray(body['items']) ? body['items'] : [];
}

function titlesOf(body: unknown): readonly string[] {
  return itemsOf(body).flatMap((item) =>
    isRecord(item) && typeof item['title'] === 'string' ? [item['title']] : [],
  );
}

/** Espera curta entre escritas: dá ordem estável às listas por `created_at`/`updated_at`. */
function pause(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 25);
  });
}

/**
 * Relógio congelado da captura: **quatro horas depois da semeadura**, e não uma data absoluta.
 *
 * O cofre das baselines é semeado pela API, com o relógio real do servidor; a lixeira e as
 * versões mostram rótulos relativos ("há 4 horas") calculados entre esse instante e o relógio da
 * página. Com uma data fixa (14/11/2026) o rótulo mudava a cada dia — e a 360 px ele quebrava em
 * duas linhas, mudando a altura da linha. Ancorado na semeadura, o texto sai igual em qualquer
 * dia, sem afrouxar a tolerância nem mascarar a linha inteira.
 */
const FROZEN_OFFSET_MS = 4 * 60 * 60_000;

/** Instante da semeadura deste projeto (`beforeAll`); a captura acontece 4 h depois dele. */
let seedInstant = Date.now();

/** Relógio da página, relativo à semeadura (ver `FROZEN_OFFSET_MS`). */
function frozenNow(): string {
  return new Date(seedInstant + FROZEN_OFFSET_MS).toISOString();
}

/* ------------------------------------------------------------------------------------------------
 * Construtores do documento de exemplo (blockIds fixos = versão de tamanho fixo)
 * ---------------------------------------------------------------------------------------------- */

let blockCounter = 0;

function nextBlockId(): string {
  blockCounter += 1;
  return `00000000-0000-4000-8000-${String(blockCounter).padStart(12, '0')}`;
}

type JsonObject = Record<string, unknown>;

function text(value: string): JsonObject {
  return { type: 'text', text: value };
}

function paragraph(value?: string): JsonObject {
  const node: JsonObject = { type: 'paragraph', attrs: { blockId: nextBlockId() } };
  if (value !== undefined) node['content'] = [text(value)];
  return node;
}

function richParagraph(content: readonly JsonObject[]): JsonObject {
  return { type: 'paragraph', attrs: { blockId: nextBlockId() }, content };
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

interface TaskSeed {
  readonly text: string;
  readonly checked?: boolean;
}

function taskList(items: readonly TaskSeed[]): JsonObject {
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

function blockquote(value: string): JsonObject {
  return { type: 'blockquote', attrs: { blockId: nextBlockId() }, content: [paragraph(value)] };
}

function callout(tone: string, emoji: string, value: string): JsonObject {
  return {
    type: 'callout',
    attrs: { blockId: nextBlockId(), tone, emoji },
    content: [paragraph(value)],
  };
}

function table(headers: readonly string[], rows: readonly (readonly string[])[]): JsonObject {
  const headerRow = {
    type: 'tableRow',
    content: headers.map((header) => ({ type: 'tableHeader', content: [paragraph(header)] })),
  };
  const bodyRows = rows.map((row) => ({
    type: 'tableRow',
    content: row.map((cell) => ({ type: 'tableCell', content: [paragraph(cell)] })),
  }));
  return {
    type: 'table',
    attrs: { blockId: nextBlockId() },
    content: [headerRow, ...bodyRows],
  };
}

function wikilink(target: string, pageId: string): JsonObject {
  return { type: 'wikilink', attrs: { target, pageId } };
}

function doc(...content: readonly JsonObject[]): JsonObject {
  return { type: 'doc', attrs: { version: 1 }, content };
}

/* ------------------------------------------------------------------------------------------------
 * Montagem do cofre das baselines
 * ---------------------------------------------------------------------------------------------- */

interface CreatedPage {
  readonly id: string;
  readonly revision: number;
}

async function ensureVault(request: APIRequestContext): Promise<void> {
  const statusResponse = await request.get('/api/v1/status');
  const state = stringField(await statusResponse.json(), 'state');

  const response =
    state === 'uninitialized'
      ? await request.post('/api/v1/auth/setup', {
          headers: VISUAL_HEADERS,
          data: { password: PASSWORD },
        })
      : await request.post('/api/v1/auth/login', {
          headers: VISUAL_HEADERS,
          data: { password: PASSWORD },
        });

  if (!response.ok()) {
    throw new Error(
      `Não abri o cofre das baselines (${response.status()}): ${await response.text()}`,
    );
  }
}

async function createPage(request: APIRequestContext, input: JsonObject): Promise<CreatedPage> {
  const response = await request.post('/api/v1/pages', { headers: VISUAL_HEADERS, data: input });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`POST /pages (${response.status()}): ${JSON.stringify(body)}`);
  }
  return { id: stringField(body, 'id'), revision: numberField(body, 'revision') };
}

async function saveContent(
  request: APIRequestContext,
  page: CreatedPage,
  content: JsonObject,
): Promise<number> {
  const response = await request.patch(`/api/v1/pages/${page.id}/content`, {
    headers: VISUAL_HEADERS,
    data: { baseRevision: page.revision, doc: content },
  });
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(
      `PATCH /pages/${page.id}/content (${response.status()}): ${JSON.stringify(body)}`,
    );
  }
  return numberField(body, 'revision');
}

async function createVersion(
  request: APIRequestContext,
  pageId: string,
  label: string,
): Promise<void> {
  const response = await request.post(`/api/v1/pages/${pageId}/versions`, {
    headers: VISUAL_HEADERS,
    data: { label },
  });
  if (!response.ok()) {
    throw new Error(`POST /pages/${pageId}/versions (${response.status()})`);
  }
}

async function patchPage(
  request: APIRequestContext,
  pageId: string,
  input: JsonObject,
): Promise<void> {
  const response = await request.patch(`/api/v1/pages/${pageId}`, {
    headers: VISUAL_HEADERS,
    data: input,
  });
  if (!response.ok()) {
    throw new Error(`PATCH /pages/${pageId} (${response.status()})`);
  }
}

async function trashPage(request: APIRequestContext, pageId: string): Promise<void> {
  const response = await request.delete(`/api/v1/pages/${pageId}`, { headers: VISUAL_HEADERS });
  if (!response.ok()) {
    throw new Error(`DELETE /pages/${pageId} (${response.status()})`);
  }
}

async function createTemplate(request: APIRequestContext, input: JsonObject): Promise<void> {
  const response = await request.post('/api/v1/templates', {
    headers: VISUAL_HEADERS,
    data: input,
  });
  if (!response.ok()) {
    throw new Error(`POST /templates (${response.status()}): ${await response.text()}`);
  }
}

/** `true` quando o cofre já tem o conjunto de exemplo (segundo projeto não recria nada). */
async function seedExists(request: APIRequestContext): Promise<boolean> {
  const response = await request.get('/api/v1/pages/recent?limit=50');
  return titlesOf(await response.json()).includes(NOTE_TITLE);
}

async function seedVisualVault(request: APIRequestContext): Promise<void> {
  // 1. Páginas de apoio, criadas em ordem fixa (a árvore segue `position`, o grafo `created_at`).
  const readings = await createPage(request, {
    title: FAVORITE_TITLE,
    icon: '📚',
    doc: doc(
      paragraph('O que está na mesa de cabeceira neste mês.'),
      bulletList(['Um romance para as noites', 'Um ensaio para as manhãs']),
    ),
  });
  await pause();

  const projects = await createPage(request, {
    title: PROJECTS_TITLE,
    icon: '🎯',
    doc: doc(paragraph('O que está em andamento agora.')),
  });
  await pause();

  const cupula = await createPage(request, {
    parentId: projects.id,
    title: CHILD_TITLE,
    icon: '🏡',
    doc: doc(paragraph('A casa digital da nossa vida.')),
  });
  await pause();

  await createPage(request, {
    parentId: projects.id,
    title: 'Viagem de dezembro',
    icon: '✈️',
    doc: doc(
      heading(1, 'Roteiro'),
      taskList([
        { text: 'Reservar a hospedagem', checked: true },
        { text: 'Separar os documentos' },
      ]),
    ),
  });
  await pause();

  // Vínculo Projetos → Cúpula, com `created_at` próprio para o grafo.
  await saveContent(
    request,
    projects,
    doc(
      paragraph('O que está em andamento agora.'),
      bulletList(['Cúpula', 'Viagem de dezembro']),
      richParagraph([text('Detalhes em '), wikilink(CHILD_TITLE, cupula.id), text('.')]),
    ),
  );
  await pause();

  await createPage(request, {
    title: 'Ideias soltas',
    icon: '💡',
    doc: doc(paragraph('Um lugar para o que ainda não tem forma.')),
  });
  await pause();

  await createPage(request, {
    title: 'Comprar café de origem',
    icon: '☕',
    inbox: true,
    doc: doc(paragraph('Procurar o torrefador da esquina.')),
  });
  await pause();

  await createPage(request, {
    title: 'Ideia para o fim de semana',
    icon: '🌿',
    inbox: true,
    doc: doc(paragraph('Caminhada cedo e almoço em casa.')),
  });
  await pause();

  const trashedOne = await createPage(request, {
    title: 'Rascunho de domingo',
    doc: doc(paragraph('Ideias que ficaram para depois.')),
  });
  await pause();
  await trashPage(request, trashedOne.id);
  await pause();

  const trashedTwo = await createPage(request, {
    title: 'Lista antiga de compras',
    doc: doc(paragraph('Mercado da semana passada.')),
  });
  await pause();
  await trashPage(request, trashedTwo.id);
  await pause();

  // 2. Modelo próprio: a tela de Modelos mostra embutidos e um modelo da pessoa.
  await createTemplate(request, {
    name: OWN_TEMPLATE,
    description: 'Três perguntas para fechar o dia.',
    icon: '🌙',
    doc: doc(
      heading(1, 'O que foi bem'),
      paragraph('Uma coisa boa de hoje.'),
      heading(1, 'O que pode melhorar'),
      taskList([{ text: 'Escolher uma melhoria para amanhã' }]),
    ),
  });
  await pause();

  // 3. A nota aberta: criação + duas revisões manuais. A primeira gravação também gera a
  //    versão automática do conteúdo inicial (comportamento do serviço, não do teste).
  const note = await createPage(request, {
    title: NOTE_TITLE,
    icon: '☕',
    doc: doc(paragraph('Primeira ideia do dia.')),
  });
  await pause();

  const noteRevision = await saveContent(
    request,
    note,
    doc(
      richParagraph([
        text('Rascunho: acordar cedo, café e uma página de leitura. Continuar em '),
        wikilink(PROJECTS_TITLE, projects.id),
        text('.'),
      ]),
      taskList([{ text: 'Café' }, { text: 'Leitura' }]),
    ),
  );
  await pause();
  await createVersion(request, note.id, 'Rascunho');
  await pause();

  await saveContent(
    request,
    { id: note.id, revision: noteRevision },
    doc(
      heading(1, 'O que importa hoje'),
      paragraph('Começar o dia com calma, uma coisa de cada vez.'),
      bulletList(['Regar as plantas', 'Ler dez páginas', 'Escrever sem pressa']),
      heading(1, 'Checklist da manhã'),
      taskList([
        { text: 'Café e caderno', checked: true },
        { text: 'Revisar a agenda' },
        { text: 'Caminhar 20 minutos' },
      ]),
      blockquote('Devagar também é caminho.'),
      callout('info', '☀️', 'A luz da manhã é o melhor lugar para pensar.'),
      table(
        ['Bloco', 'Quando'],
        [
          ['Leitura', '8h'],
          ['Projetos', '10h'],
        ],
      ),
      richParagraph([
        text('Continuar em '),
        wikilink(PROJECTS_TITLE, projects.id),
        text(' e '),
        wikilink(FAVORITE_TITLE, readings.id),
        text('.'),
      ]),
    ),
  );
  await pause();
  await createVersion(request, note.id, 'Revisão final');
  await pause();

  await patchPage(request, readings.id, { isFavorite: true });
  await patchPage(request, note.id, { isPinned: true });
}

test.beforeAll(async ({ request }) => {
  await ensureVault(request);
  if (!(await seedExists(request))) {
    await seedVisualVault(request);
  }
  // Ancora o relógio da captura na semeadura (ver `FROZEN_OFFSET_MS`).
  seedInstant = Date.now();
});

/* ------------------------------------------------------------------------------------------------
 * Apoio da captura
 * ---------------------------------------------------------------------------------------------- */

/** O app troca de layout no ponto `lg` (1024 px), o mesmo do Tailwind. */
function isWide(page: Page): boolean {
  return (page.viewportSize()?.width ?? 0) >= 1024;
}

async function signInVisual(page: Page): Promise<void> {
  const response = await page.request.post('/api/v1/auth/login', {
    headers: VISUAL_HEADERS,
    data: { password: PASSWORD },
  });
  expect(response.ok(), 'login no cofre das baselines').toBe(true);
}

async function setVisualSettings(page: Page, theme: Theme): Promise<void> {
  const response = await page.request.patch('/api/v1/settings', {
    headers: VISUAL_HEADERS,
    data: { theme, density: 'comfortable' },
  });
  expect(response.ok(), 'preferências da baseline').toBe(true);
}

async function pageIdByTitle(page: Page, title: string): Promise<string> {
  const response = await page.request.get(
    `/api/v1/pages/link-targets?q=${encodeURIComponent(title)}`,
  );
  expect(response.ok(), `GET /pages/link-targets para ${title}`).toBe(true);
  const body: unknown = await response.json();
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['title'] === title && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  throw new Error(`Não achei a página "${title}" para a baseline.`);
}

/** Datas relativas e absolutas que mudam por natureza; o retângulo da máscara cobre o texto. */
function dateMasks(page: Page): Locator[] {
  return [
    page.locator('time'),
    page.getByText(/^\d{2}\/\d{2}\/\d{4}, \d{2}:\d{2}/),
    page.getByText(/^Conteúdo da versão de /),
  ];
}

/** Fonte carregada e ponteiro fora de qualquer controle antes da foto. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, 2);
}

async function openNote(page: Page): Promise<void> {
  const id = await pageIdByTitle(page, NOTE_TITLE);
  await page.goto(`/anotacoes/${id}`);
  await expect(page.getByRole('textbox', { name: NOTE_TITLE })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2, name: 'O que importa hoje' })).toBeVisible();
  await expect(page.getByRole('grid')).toBeVisible();
}

async function shot(
  page: Page,
  name: string,
  theme: Theme,
  options: { readonly fullPage: boolean },
): Promise<void> {
  await settle(page);
  await expect(page).toHaveScreenshot(`anotacoes-${name}-${theme}.png`, {
    fullPage: options.fullPage,
    mask: dateMasks(page),
  });
}

/* ------------------------------------------------------------------------------------------------
 * Telas
 * ---------------------------------------------------------------------------------------------- */

for (const theme of THEMES) {
  test.describe(`Anotações, tema ${theme}`, () => {
    test.beforeEach(async ({ page }) => {
      await freezeClockAt(page, frozenNow());
      await signInVisual(page);
      await setVisualSettings(page, theme);
    });

    test('tela inicial da área', async ({ page }) => {
      await page.goto('/anotacoes');
      await expect(page.getByRole('heading', { level: 1, name: 'Anotações' })).toBeVisible();
      await expect(
        page.getByRole('region', { name: 'Recentes' }).getByRole('link', { name: NOTE_TITLE }),
      ).toBeVisible();
      await expect(page.getByRole('region', { name: 'Caixa de Entrada' })).toContainText(
        'Comprar café de origem',
      );
      await expect(page.getByRole('button', { name: BUILTIN_TEMPLATE })).toBeVisible();

      await shot(page, 'inicio', theme, { fullPage: true });
    });

    test('árvore de páginas', async ({ page }) => {
      await page.goto('/anotacoes');
      await expect(page.getByRole('heading', { level: 1, name: 'Anotações' })).toBeVisible();

      if (isWide(page)) {
        await page.getByRole('button', { name: `Expandir ${PROJECTS_TITLE}` }).click();
        await expect(page.getByRole('treeitem', { name: CHILD_TITLE })).toBeVisible();
        const tree = page.getByRole('tree', { name: 'Árvore de páginas' }).locator('xpath=..');
        await settle(page);
        await expect(tree).toHaveScreenshot(`anotacoes-arvore-${theme}.png`, {
          mask: dateMasks(page),
        });
        return;
      }

      await page.getByRole('button', { name: 'Abrir a lista de páginas' }).click();
      const drawer = page.getByRole('dialog', { name: 'Páginas' });
      await expect(drawer).toBeVisible();
      await drawer.getByRole('button', { name: `Expandir ${PROJECTS_TITLE}` }).click();
      await expect(drawer.getByRole('treeitem', { name: CHILD_TITLE })).toBeVisible();
      await settle(page);
      await expect(drawer).toHaveScreenshot(`anotacoes-arvore-${theme}.png`, {
        mask: dateMasks(page),
      });
    });

    test('nota aberta com conteúdo de exemplo', async ({ page }) => {
      await openNote(page);

      if (isWide(page)) {
        // O painel de versões entra na página inteira: esperar a lista carregar evita capturar
        // um esqueleto de carregamento.
        const versions = page.getByRole('region', { name: 'Versões da nota' });
        await expect(versions.getByRole('button', { name: /Rascunho/ })).toBeVisible();
      }

      await shot(page, 'nota', theme, { fullPage: true });
    });

    test('painel de versões', async ({ page }) => {
      await openNote(page);

      if (isWide(page)) {
        const panel = page.getByRole('region', { name: 'Versões da nota' });
        await expect(panel).toBeVisible();
        await panel.getByRole('button', { name: /Rascunho/ }).click();
        await expect(panel.getByRole('textbox', { name: 'Prévia da versão' })).toContainText(
          'Rascunho:',
        );
        await settle(page);
        await expect(panel).toHaveScreenshot(`anotacoes-versoes-${theme}.png`, {
          mask: dateMasks(page),
        });
        return;
      }

      await page.getByRole('button', { name: 'Versões', exact: true }).click();
      const sheet = page.getByRole('dialog', { name: 'Histórico de versões' });
      await expect(sheet).toBeVisible();
      await sheet.getByRole('button', { name: /Rascunho/ }).click();
      await expect(sheet.getByRole('textbox', { name: 'Prévia da versão' })).toContainText(
        'Rascunho:',
      );
      await settle(page);
      await expect(sheet).toHaveScreenshot(`anotacoes-versoes-${theme}.png`, {
        mask: dateMasks(page),
      });
    });

    test('lixeira', async ({ page }) => {
      await page.goto('/anotacoes/lixeira');
      await expect(page.getByRole('heading', { level: 1, name: 'Lixeira' })).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Restaurar Rascunho de domingo' }),
      ).toBeVisible();

      await shot(page, 'lixeira', theme, { fullPage: true });
    });

    test('modelos', async ({ page }) => {
      await page.goto('/anotacoes/modelos');
      await expect(page.getByRole('heading', { level: 1, name: 'Modelos' })).toBeVisible();
      await expect(page.getByRole('listitem', { name: BUILTIN_TEMPLATE })).toBeVisible();
      await expect(page.getByRole('listitem', { name: OWN_TEMPLATE })).toBeVisible();

      await shot(page, 'modelos', theme, { fullPage: true });
    });

    test('grafo de links', async ({ page }) => {
      await page.goto('/anotacoes/grafo');
      await expect(page.getByRole('heading', { level: 1, name: 'Grafo de links' })).toBeVisible();
      await expect(
        page.getByRole('img', { name: /^Grafo com 8 páginas e 3 links$/ }),
      ).toBeVisible();
      await expect(
        page
          .getByRole('region', { name: 'Páginas do grafo' })
          .getByRole('link', { name: NOTE_TITLE }),
      ).toBeVisible();

      await shot(page, 'grafo', theme, { fullPage: true });
    });
  });
}
