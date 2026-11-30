import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import { importExport } from '@cupula/domain';
import { CHANGE_HEADERS, PASSWORD } from '../support.ts';
import { expect, test } from './fixtures.ts';
import {
  addDays,
  apiGet,
  apiPut,
  callApi,
  escapeRegExp,
  localDayInput,
  signIn,
} from './helpers.ts';

const AREA = 'Lar';
const HABIT = 'Alongar';
const QUOTE_TEXT = 'A vida é o que acontece enquanto você faz planos.';
const QUOTE_AUTHOR = 'Ana Terra';
const SEARCH_NOTE = 'Caderno de busca';
const SEARCH_TASK = 'Revisar a busca';
const DREAM = 'Casa de praia';
const TRIP = 'Sintra de novembro';
const REVIEW_HIGHLIGHT = 'Destaque: o mar pela janela.';
const ANSWER_GOOD = 'Uma semana de mar e caderno.';
const FOCUS_TASK = 'Fechar o mês';
const NEW_FOCUS_TASK = 'Escrever a revisão';
const OTHER_TASK = 'Comprar café';
const FIXED_YEAR = 2026;
const FIXED_REVIEW_WEEK = '2026-11-16';
const YEAR_TEST_REVIEW_WEEK = '2026-10-05';
const FIXED_JOURNAL_DAY = '2026-11-19';
const FIXED_JOURNAL_HIGHLIGHT = 'O dia em que o mar virou rotina.';

type Json = Record<string, unknown>;

interface Seeded {
  readonly areaId: string;
  readonly habitId: string;
  readonly noteId: string;
  readonly dreamId: string;
  readonly tripId: string;
}

let seeded: Seeded = {
  areaId: '',
  habitId: '',
  noteId: '',
  dreamId: '',
  tripId: '',
};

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

async function reqGet(request: APIRequestContext, target: string): Promise<Json> {
  const response = await request.get(target);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`GET ${target} (${response.status()}): ${JSON.stringify(body)}`);
  }
  if (!isRecord(body)) throw new Error(`GET ${target} não devolveu um objeto.`);
  return body;
}

async function reqSend(
  request: APIRequestContext,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  target: string,
  data?: unknown,
): Promise<Json> {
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

async function ensureSession(request: APIRequestContext): Promise<void> {
  const status = await reqGet(request, '/api/v1/status');
  if (textOf(status, 'state') === 'uninitialized') {
    await reqSend(request, 'POST', '/api/v1/auth/setup', { password: PASSWORD });
    return;
  }
  await reqSend(request, 'POST', '/api/v1/auth/login', { password: PASSWORD });
}

async function ensureNamed(
  request: APIRequestContext,
  target: string,
  name: string,
  input: Record<string, unknown> = {},
): Promise<string> {
  const body = await reqGet(request, target);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await reqSend(request, 'POST', target, { name, ...input });
  return textOf(created, 'id');
}

async function ensureHabit(
  request: APIRequestContext,
  title: string,
  input: Record<string, unknown>,
): Promise<string> {
  const body = await reqGet(request, '/api/v1/habits');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['title'] === title && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await reqSend(request, 'POST', '/api/v1/habits', { title, ...input });
  return textOf(created, 'id');
}

async function ensureTask(
  request: APIRequestContext,
  title: string,
  extra: Record<string, unknown> = {},
): Promise<Json> {
  const body = await reqGet(request, '/api/v1/tasks?view=all&limit=100');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['title'] === title && typeof item['id'] === 'string') {
      return item;
    }
  }
  return reqSend(request, 'POST', '/api/v1/tasks', { title, ...extra });
}

async function ensureQuote(request: APIRequestContext): Promise<void> {
  const body = await reqGet(request, '/api/v1/quotes');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['text'] === QUOTE_TEXT) return;
  }
  await reqSend(request, 'POST', '/api/v1/quotes', { text: QUOTE_TEXT, author: QUOTE_AUTHOR });
}

async function ensurePage(request: APIRequestContext, title: string): Promise<string> {
  const body = await reqGet(
    request,
    `/api/v1/search?q=${encodeURIComponent(title)}&entityTypes=page&limit=50`,
  );
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['title'] === title && typeof item['entityId'] === 'string') {
      return item['entityId'];
    }
  }
  const created = await reqSend(request, 'POST', '/api/v1/pages', { title });
  return textOf(created, 'id');
}

async function ensureDream(request: APIRequestContext): Promise<string> {
  const body = await reqGet(request, `/api/v1/dreams?limit=100&q=${encodeURIComponent(DREAM)}`);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['title'] === DREAM && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await reqSend(request, 'POST', '/api/v1/dreams', {
    title: DREAM,
    lifeAreaId: seeded.areaId,
    horizon: { kind: 'someday' },
  });
  return textOf(created, 'id');
}

async function ensureTrip(request: APIRequestContext): Promise<string> {
  const body = await reqGet(request, '/api/v1/travel/trips');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === TRIP && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await reqSend(request, 'POST', '/api/v1/travel/trips', {
    name: TRIP,
    lifeAreaId: seeded.areaId,
    startDay: FIXED_REVIEW_WEEK,
    endDay: addDays(FIXED_REVIEW_WEEK, 6),
  });
  return textOf(created, 'id');
}

async function seedJourney(request: APIRequestContext): Promise<void> {
  await reqSend(request, 'PATCH', '/api/v1/settings', {
    online: { enabled: true },
    home: { cards: [] },
    quotes: { builtIn: false },
  });
  seeded = {
    areaId: await ensureNamed(request, '/api/v1/life-areas', AREA),
    habitId: await ensureHabit(request, HABIT, {
      kind: 'check',
      frequency: 'daily',
      startDay: '2026-01-01',
    }),
    noteId: await ensurePage(request, SEARCH_NOTE),
    dreamId: '',
    tripId: '',
  };
  seeded = {
    ...seeded,
    dreamId: await ensureDream(request),
    tripId: await ensureTrip(request),
  };
  await ensureQuote(request);
  await ensureTask(request, SEARCH_TASK);
  await ensureTask(request, FOCUS_TASK);
  await ensureTask(request, NEW_FOCUS_TASK);
  await ensureTask(request, OTHER_TASK);
}

function weekdayOf(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, date ?? 1, 12)).getUTCDay();
}

function weekStartOf(day: string): string {
  const shift = (weekdayOf(day) + 6) % 7;
  return addDays(day, -shift);
}

function pendingWeekOf(day: string): string {
  const current = weekStartOf(day);
  return weekdayOf(day) === 0 ? current : addDays(current, -7);
}

function isoWeekOf(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  const target = new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, date ?? 1));
  const weekday = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - weekday + 3);
  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstWeekday = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstWeekday + 3);
  return 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 86_400_000));
}

function longDayPt(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(Date.UTC(year ?? 2000, (month ?? 1) - 1, date ?? 1, 12)));
}

async function serverPending(page: Page): Promise<string | null> {
  const response = await page.request.get('/api/v1/reviews/pending');
  if (response.status() !== 200) return null;
  const body: unknown = await response.json();
  return isRecord(body) && typeof body['weekStart'] === 'string' ? body['weekStart'] : null;
}

async function pendingWeek(page: Page): Promise<string> {
  return (await serverPending(page)) ?? pendingWeekOf(localDayInput());
}

async function ensurePending(page: Page): Promise<string> {
  const week = await pendingWeek(page);
  const response = await page.request.get(`/api/v1/reviews/${week}`);
  if (response.status() === 404) return week;
  if (!response.ok()) throw new Error(`GET /reviews/${week} falhou (${response.status()})`);
  const review: unknown = await response.json();
  if (!isRecord(review)) throw new Error('A revisão pendente não voltou.');
  let cursor: string | null = null;
  for (let round = 0; round < 10; round += 1) {
    const query =
      cursor === null
        ? '/api/v1/activity?limit=100'
        : `/api/v1/activity?limit=100&cursor=${encodeURIComponent(cursor)}`;
    const activity = await apiGet(page, query);
    for (const item of itemsOf(activity)) {
      if (!isRecord(item)) continue;
      if (item['entityId'] !== week) continue;
      if (item['entityType'] !== 'review_skip' && item['entityType'] !== 'review_complete')
        continue;
      if (item['undoneAt'] !== null) continue;
      const undo = await callApi(page, 'POST', `/api/v1/activity/${String(item['id'])}/undo`, {});
      expect(undo.status, 'desfazer a revisão da semana').toBe(200);
      return week;
    }
    cursor = typeof activity['nextCursor'] === 'string' ? activity['nextCursor'] : null;
    if (cursor === null) break;
  }
  throw new Error(`A revisão ${week} existe e não tem atividade para desfazer.`);
}

async function setFocus(page: Page, taskId: string, weekStart: string): Promise<void> {
  await apiPut(page, `/api/v1/tasks/${taskId}/focus`, { weekStart });
}

async function exportNow(page: Page): Promise<string> {
  const { status, body } = await callApi(page, 'POST', '/api/v1/export', { password: PASSWORD });
  expect(status, `POST /export: ${JSON.stringify(body)}`).toBe(201);
  if (!isRecord(body) || typeof body['path'] !== 'string') {
    throw new Error('POST /export sem caminho.');
  }
  return body['path'];
}

test.describe('Início, diário, revisão, Meu ano, busca e importação', () => {
  test.describe.configure({ mode: 'serial' });

  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'a jornada roda uma vez, no projeto de computador, e muda o viewport por dentro.',
    );
  });

  test.beforeAll(async ({ request }) => {
    if (test.info().project.name !== 'desktop') return;
    await ensureSession(request);
    await seedJourney(request);
  });

  test('esconde e move cartões no Editar Início e relê a ordem depois de recarregar', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Lembretes' })).toBeVisible();

    await page.getByRole('button', { name: 'Editar Início' }).click();
    const editor = page.getByRole('region', { name: 'Editar Início' });
    await expect(editor).toBeVisible();
    await expect(editor.getByRole('status')).toBeAttached();

    await editor.getByRole('switch', { name: 'Mostrar Lembretes' }).click();
    await expect(editor.getByRole('status')).toHaveText(
      'Lembretes escondida. 14 cartões visíveis.',
    );

    await editor.getByRole('button', { name: 'Mover Tarefas do dia para cima' }).click();
    await expect(editor.getByRole('status')).toHaveText(
      'Tarefas do dia movida para a posição 3 de 15. 14 cartões visíveis.',
    );

    await editor.getByRole('button', { name: 'Concluir' }).click();
    await expect(page.getByText('Início salva').first()).toBeVisible();
    await expect(editor).toBeHidden();

    const settings = await apiGet(page, '/api/v1/settings');
    const home = settings['home'];
    const cards = isRecord(home) && isList(home['cards']) ? home['cards'] : [];
    const ids = cards.filter(isRecord).map((card) => String(card['id']));
    expect(ids.indexOf('tasks')).toBe(2);
    expect(ids.indexOf('agenda')).toBe(3);
    const reminders = cards.find((card) => isRecord(card) && card['id'] === 'reminders');
    expect(isRecord(reminders) ? reminders['visible'] : null).toBe(false);

    await page.reload();
    await expect(page.getByRole('region', { name: 'Lembretes' })).toHaveCount(0);
    const tasksCard = page.getByRole('region', { name: 'Tarefas e rotinas do dia' });
    const agendaCard = page.getByRole('region', { name: 'Agenda de hoje' });
    await expect(tasksCard).toBeVisible();
    await expect(agendaCard).toBeVisible();
    const tasksBox = await tasksCard.boundingBox();
    const agendaBox = await agendaCard.boundingBox();
    if (tasksBox === null || agendaBox === null) throw new Error('Cartões sem caixa.');
    const sameRow = Math.abs(tasksBox.y - agendaBox.y) <= 1;
    expect(sameRow ? tasksBox.x < agendaBox.x : tasksBox.y < agendaBox.y).toBe(true);
  });

  test('restaura o padrão do Início com todos os cartões visíveis', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Editar Início' }).click();
    const editor = page.getByRole('region', { name: 'Editar Início' });
    await editor.getByRole('button', { name: 'Restaurar padrão' }).click();
    await expect(editor.getByRole('status')).toHaveText(
      'Ordem padrão restaurada. 15 cartões visíveis.',
    );
    await editor.getByRole('button', { name: 'Concluir' }).click();
    await expect(page.getByText('Início salva').first()).toBeVisible();

    const settings = await apiGet(page, '/api/v1/settings');
    const home = settings['home'];
    const cards = isRecord(home) && isList(home['cards']) ? home['cards'].filter(isRecord) : [];
    expect(cards.map((card) => card['id'])).toEqual([
      'capture',
      'journal',
      'agenda',
      'tasks',
      'focus',
      'habits',
      'finance',
      'goals',
      'projects',
      'people',
      'trip',
      'dream',
      'weather',
      'quote',
      'reminders',
    ]);
    expect(cards.every((card) => card['visible'] === true)).toBe(true);
    await page.reload();
    await expect(page.getByRole('region', { name: 'Lembretes' })).toBeVisible();
  });

  test('usa a grade de três colunas no computador e de uma coluna em 360 px', async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/');
    const group = page.getByRole('group', { name: 'Cartões da Início' });
    await expect(group).toBeVisible();
    const wide = await group.evaluate(
      (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
    );
    expect(wide).toBe(3);

    await page.setViewportSize({ width: 360, height: 800 });
    const narrow = await group.evaluate(
      (element) => getComputedStyle(element).gridTemplateColumns.split(' ').length,
    );
    expect(narrow).toBe(1);
  });

  test('mostra o clima da cidade escolhida nos Ajustes, pelo fake', async ({ page }) => {
    await signIn(page);
    await page.goto('/configuracoes/clima');
    await expect(page.getByRole('heading', { level: 2, name: 'Clima' })).toBeVisible();
    await page.getByLabel('Buscar cidade').fill('Lisboa');
    const results = page.getByRole('list', { name: 'Buscar cidade' });
    await expect(results).toBeVisible();
    await results.getByRole('button', { name: /^Lisboa, Portugal/ }).click();
    await expect(page.getByText('Clima salvo').first()).toBeVisible();
    await expect(page.getByText(/^Lisboa · Lisboa · Portugal$/)).toBeVisible();

    await page.goto('/');
    const card = page.getByRole('region', { name: 'Clima' });
    await expect(card).toBeVisible();
    await expect(card).toContainText('Lisboa');
    await expect(card).toContainText('23°');
    await expect(card).toContainText('Chuva');
    await expect(card).toContainText('18° / 27°');
    await expect(card.getByText(/^atualizado há /)).toHaveCount(0);
  });

  test('mostra a frase do dia própria com o autor', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    const card = page.getByRole('region', { name: 'Frase do dia' });
    await expect(card).toBeVisible();
    await expect(card).toContainText(QUOTE_TEXT);
    await expect(card).toContainText(`— ${QUOTE_AUTHOR}`);

    const today = await apiGet(page, '/api/v1/quotes/today');
    expect(today['text']).toBe(QUOTE_TEXT);
  });

  test('marca o humor no cartão sem criar a nota do dia', async ({ page }) => {
    await signIn(page);
    const day = localDayInput();
    const before = await apiGet(page, `/api/v1/journal/${day}`);
    expect(before['pageId']).toBeNull();

    await page.goto('/');
    const card = page.getByRole('region', { name: 'Diário de hoje' });
    await expect(card).toBeVisible();
    await card.getByText('Bom', { exact: true }).click();
    await expect(page.getByText('Humor do dia salvo').first()).toBeVisible();

    await expect.poll(async () => (await apiGet(page, `/api/v1/journal/${day}`))['mood']).toBe(4);
    const after = await apiGet(page, `/api/v1/journal/${day}`);
    expect(after['pageId']).toBeNull();
  });

  test('abre o diário pelo cartão e cria a nota na coleção Diário', async ({ page }) => {
    await signIn(page);
    const day = localDayInput();
    await page.goto('/');
    await page
      .getByRole('region', { name: 'Diário de hoje' })
      .getByRole('link', { name: 'Abrir diário' })
      .click();
    await expect(page).toHaveURL(new RegExp(`/diario/${day}$`, 'u'));
    const title = `Diário: ${longDayPt(day)}`;
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

    const record = await apiGet(page, `/api/v1/journal/${day}`);
    const pageId = textOf(record, 'pageId');
    const note = await apiGet(page, `/api/v1/pages/${pageId}`);
    expect(note['title']).toBe(title);
    const ancestors = isList(note['ancestors']) ? note['ancestors'] : [];
    expect(ancestors.some((item) => isRecord(item) && item['title'] === 'Diário')).toBe(true);
  });

  test('marca humor, estrela e destaque no dia', async ({ page }) => {
    await signIn(page);
    const day = localDayInput();
    await page.goto(`/diario/${day}`);
    const picker = page.getByRole('radiogroup', { name: 'Humor do dia' });
    await expect(picker).toBeVisible();
    await picker.getByText('ótimo', { exact: true }).click();
    await expect(page.getByText('ótimo', { exact: true }).first()).toBeVisible();

    await page.getByRole('button', { name: 'Com estrela' }).click();
    const highlight = page.getByLabel('Frase de destaque');
    await highlight.fill('O mar entrou pela janela e ficou.');
    await page.getByRole('heading', { level: 1 }).click();

    await expect
      .poll(async () => (await apiGet(page, `/api/v1/journal/${day}`))['starred'])
      .toBe(true);
    const record = await apiGet(page, `/api/v1/journal/${day}`);
    expect(record['mood']).toBe(5);
    expect(record['highlight']).toBe('O mar entrou pela janela e ficou.');
  });

  test('escreve na nota, insere o resumo e desfaz com Ctrl+Z', async ({ page }) => {
    await signIn(page);
    const day = localDayInput();
    const today = await apiGet(page, `/api/v1/journal/${day}`);
    const pageId = textOf(today, 'pageId');
    await callApi(page, 'PUT', `/api/v1/habits/${seeded.habitId}/logs/${day}`, { value: 1 });
    const done = await ensureTask(page.request, `Feito no dia ${day}`);
    await callApi(page, 'POST', `/api/v1/tasks/${String(done['id'])}/complete`, {
      baseRevision: done['revision'],
    });

    await page.goto(`/diario/${day}`);
    const title = `Diário: ${longDayPt(day)}`;
    const editor = page.getByRole('textbox', { name: title });
    await expect(editor).toBeVisible();
    await editor.click();
    await page.keyboard.type('Primeira linha do dia.');
    const status = page.getByRole('status').filter({ hasText: /^(Salvo|Salvando…)$/u });
    await expect(status).toHaveText('Salvo', { timeout: 20_000 });

    const panel = page.getByRole('complementary', { name: 'O dia' });
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('region', { name: 'Hábitos marcados' })).toContainText(HABIT);
    await panel.getByRole('button', { name: 'Inserir resumo' }).click();
    await expect(page.getByText('Resumo inserido na nota').first()).toBeVisible();
    await expect(editor).toContainText('Resumo do dia');
    await expect(editor).toContainText(HABIT);
    await expect(status).toHaveText('Salvo', { timeout: 20_000 });

    await editor.click();
    await page.keyboard.press('Control+z');
    await expect(editor).not.toContainText('Resumo do dia');
    await expect(status).toHaveText('Salvo', { timeout: 20_000 });
    await page.reload();
    await expect(page.getByRole('textbox', { name: title })).not.toContainText('Resumo do dia');
    await expect(page.getByRole('textbox', { name: title })).toContainText(
      'Primeira linha do dia.',
    );

    const note = await apiGet(page, `/api/v1/pages/${pageId}`);
    expect(JSON.stringify(note['doc'])).not.toContain('Resumo do dia');
  });

  test('o calendário do diário mostra o dia com humor e estrela', async ({ page }) => {
    await signIn(page);
    const day = localDayInput();
    await page.goto('/diario');
    await expect(page.getByRole('heading', { level: 1, name: 'Diário' })).toBeVisible();
    const link = page.locator(`[data-journal-day="${day}"]`);
    await expect(link).toHaveAttribute(
      'aria-label',
      new RegExp(
        `${escapeRegExp(longDayPt(day))}, hoje, tem diário, humor ótimo, com estrela`,
        'u',
      ),
    );
    await expect(link).toHaveAttribute('href', `/diario/${day}`);
    await expect(page.getByRole('group', { name: 'Resumo do mês' })).toBeVisible();
  });

  test('o aviso da Início abre a revisão com os cinco passos', async ({ page }) => {
    await signIn(page);
    const week = await ensurePending(page);
    expect(week).toBe(pendingWeekOf(localDayInput()));
    const weekNumber = isoWeekOf(week);
    await page.goto('/');
    const banner = page.getByRole('region', { name: 'Revisão da semana pendente' });
    await expect(banner).toBeVisible();
    await banner.getByRole('link', { name: 'Fazer agora' }).click();
    await expect(page).toHaveURL(new RegExp(`/revisao/${week}$`, 'u'));
    await expect(
      page.getByRole('heading', { level: 1, name: `Revisão: semana ${String(weekNumber)}` }),
    ).toBeVisible();

    const nav = page.getByRole('navigation', { name: 'Passos da revisão' });
    await expect(nav.getByRole('button')).toHaveCount(5);
    await expect(nav.getByRole('button', { name: /A semana em números/ })).toHaveAttribute(
      'aria-current',
      'step',
    );
    await expect(
      page.getByRole('heading', { level: 2, name: 'A semana em números' }),
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Tarefas concluídas' })).toBeVisible();

    await nav.getByRole('button', { name: /Dinheiro/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Dinheiro' })).toBeVisible();
    await expect(nav.getByRole('button', { name: /Dinheiro/ })).toHaveAttribute(
      'aria-current',
      'step',
    );

    await nav.getByRole('button', { name: /Metas, sonhos e viagens/ }).click();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Metas, sonhos e viagens' }),
    ).toBeVisible();

    await nav.getByRole('button', { name: /Perguntas/ }).click();
    await expect(page.getByLabel('O que foi bom?')).toBeVisible();
    await expect(page.getByLabel('Destaque da semana')).toBeVisible();

    await nav.getByRole('button', { name: /Próxima semana/ }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Próxima semana' })).toBeVisible();
    await expect(page.getByText('Foco que sobrou')).toBeVisible();
    await expect(nav.getByRole('button', { name: /Próxima semana/ })).toHaveAttribute(
      'aria-current',
      'step',
    );
  });

  test('pula a semana pelo aviso e desfaz o pulo', async ({ page }) => {
    await signIn(page);
    const week = await ensurePending(page);
    await page.goto('/');
    const banner = page.getByRole('region', { name: 'Revisão da semana pendente' });
    await expect(banner).toBeVisible();
    await banner.getByRole('button', { name: 'Pular esta semana' }).click();
    await expect(page.getByText('Revisão pulada').first()).toBeVisible();

    const skipped = await apiGet(page, `/api/v1/reviews/${week}`);
    expect(skipped['status']).toBe('skipped');
    expect(await serverPending(page)).toBeNull();

    await page.getByRole('button', { name: 'Desfazer', exact: true }).click();
    await expect(page.getByText('Pulo desfeito').first()).toBeVisible();
    await expect(banner).toBeVisible();
    expect(await serverPending(page)).toBe(week);
    const response = await page.request.get(`/api/v1/reviews/${week}`);
    expect(response.status()).toBe(404);
  });

  test('conclui a revisão com respostas e foco, e cria a nota em Revisões', async ({ page }) => {
    await signIn(page);
    const week = await ensurePending(page);
    const keep = await ensureTask(page.request, FOCUS_TASK);
    const fresh = await ensureTask(page.request, NEW_FOCUS_TASK);
    await setFocus(page, String(keep['id']), week);

    await page.goto('/');
    await page
      .getByRole('region', { name: 'Revisão da semana pendente' })
      .getByRole('link', { name: 'Fazer agora' })
      .click();
    const nav = page.getByRole('navigation', { name: 'Passos da revisão' });
    await nav.getByRole('button', { name: /Perguntas/ }).click();
    await page.getByLabel('O que foi bom?').fill(ANSWER_GOOD);
    await page.getByLabel('O que travou?').fill('Pouco tempo para ler.');
    await page.getByLabel('Aprendizado').fill('Acordar cedo rende.');
    await page.getByLabel('Destaque da semana').fill(REVIEW_HIGHLIGHT);

    await nav.getByRole('button', { name: /Próxima semana/ }).click();
    await expect(page.getByText(FOCUS_TASK)).toBeVisible();
    await page.getByPlaceholder('Buscar tarefas abertas').fill(NEW_FOCUS_TASK);
    await page.getByRole('button', { name: `Adicionar ${NEW_FOCUS_TASK} ao foco` }).click();
    await page.getByRole('button', { name: 'Concluir revisão' }).click();
    await expect(page.getByText('Revisão concluída').first()).toBeVisible();

    const review = await apiGet(page, `/api/v1/reviews/${week}`);
    expect(review['status']).toBe('done');
    expect(review['highlight']).toBe(REVIEW_HIGHLIGHT);
    const pageId = textOf(review, 'pageId');
    const note = await apiGet(page, `/api/v1/pages/${pageId}`);
    expect(String(note['title'])).toMatch(/^Revisão: semana \d+ /u);
    const ancestors = isList(note['ancestors']) ? note['ancestors'] : [];
    expect(ancestors.some((item) => isRecord(item) && item['title'] === 'Revisões')).toBe(true);

    const target = addDays(week, 7);
    const focus = await apiGet(page, `/api/v1/tasks/focus?weekStart=${target}`);
    const titles = itemsOf(focus)
      .filter(isRecord)
      .map((item) => String(item['title']));
    expect(titles).toEqual(expect.arrayContaining([FOCUS_TASK, NEW_FOCUS_TASK]));
    expect(String(fresh['id'])).not.toBe(String(keep['id']));

    await page.goto(`/anotacoes/${pageId}`);
    await expect(
      page.getByRole('heading', { level: 1, name: /^Revisão: semana \d+ /u }),
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: /^Revisão: semana \d+ /u })).toContainText(
      ANSWER_GOOD,
    );
    expect(await serverPending(page)).toBeNull();
  });

  test('o foco aparece em Tarefas com o filtro e no cartão da Início', async ({ page }) => {
    await signIn(page);
    const today = localDayInput();
    const currentWeek = weekStartOf(today);
    const focus = await ensureTask(page.request, FOCUS_TASK);
    await setFocus(page, String(focus['id']), currentWeek);

    await page.goto('/');
    const card = page.getByRole('region', { name: 'Foco da semana' });
    await expect(card).toBeVisible();
    await expect(card).toContainText(FOCUS_TASK);
    await expect(card).toContainText(`Semana ${String(isoWeekOf(currentWeek))}`);
    await expect(card.getByRole('link', { name: 'Ver o foco em Tarefas' })).toBeVisible();

    await card.getByRole('link', { name: 'Ver o foco em Tarefas' }).click();
    await expect(page).toHaveURL(/\/projetos\/tarefas\?foco=1$/u);
    const filter = page.getByRole('checkbox', { name: 'Foco da semana' });
    await expect(filter).toBeChecked();
    await expect(page.getByRole('region', { name: 'Tarefas por projeto' })).toContainText(
      FOCUS_TASK,
    );
    await expect(page.getByRole('region', { name: 'Tarefas por projeto' })).not.toContainText(
      OTHER_TASK,
    );
    await expect(page.getByText('Foco', { exact: true }).first()).toBeVisible();
  });

  test('escreve e remove a frase de abertura do Meu ano', async ({ page }) => {
    await signIn(page);
    const phrase = 'Um ano de casa, mar e caderno.';
    await page.goto(`/meu-ano/${String(FIXED_YEAR)}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Meu ano' })).toBeAttached();
    await page.getByLabel('Frase de abertura do ano').fill(phrase);
    await page.getByRole('button', { name: 'Salvar frase' }).click();
    await expect(page.getByText('Frase do ano salva').first()).toBeVisible();
    await page.reload();
    await expect(page.getByText(phrase, { exact: true })).toBeVisible();
    const settings = await apiGet(page, '/api/v1/settings');
    const year = settings['year'];
    const titles = isRecord(year) && isRecord(year['titles']) ? year['titles'] : {};
    expect(titles[String(FIXED_YEAR)]).toBe(phrase);

    await page.getByLabel('Frase de abertura do ano').fill('');
    await page.getByRole('button', { name: 'Salvar frase' }).click();
    await expect(page.getByText('Frase do ano removida').first()).toBeVisible();
    await expect(page.getByText(phrase, { exact: true })).toHaveCount(0);
  });

  test('mostra os destaques das revisões e das estrelas no Meu ano', async ({ page }) => {
    await signIn(page);
    const highlight = 'Semana de vento e mar.';
    const completed = await callApi(
      page,
      'POST',
      `/api/v1/reviews/${YEAR_TEST_REVIEW_WEEK}/complete`,
      {
        answers: { good: 'Mar.', blocked: 'Vento.', learning: 'Casaco.', highlight },
        keepFocus: [],
        newFocus: [],
      },
    );
    expect(completed.status, JSON.stringify(completed.body)).toBe(200);
    await callApi(page, 'POST', `/api/v1/journal/${FIXED_JOURNAL_DAY}/open`, {});
    await callApi(page, 'PUT', `/api/v1/journal/${FIXED_JOURNAL_DAY}`, {
      starred: true,
      highlight: FIXED_JOURNAL_HIGHLIGHT,
      mood: 5,
    });

    await page.goto(`/meu-ano/${String(FIXED_YEAR)}`);
    const highlights = page.getByRole('region', { name: 'Destaques' });
    await expect(highlights).toBeVisible();
    await expect(highlights).toContainText(highlight);
    await expect(highlights).toContainText(FIXED_JOURNAL_HIGHLIGHT);
    await expect(highlights).toContainText('revisão da semana');
    await expect(highlights).toContainText('diário');
    const summary = await apiGet(page, `/api/v1/year/${String(FIXED_YEAR)}`);
    const listed = isList(summary['highlights']) ? summary['highlights'] : [];
    const summaryTexts = listed.filter(isRecord).map((item) => String(item['text']));
    expect(summaryTexts).toEqual(expect.arrayContaining([highlight, FIXED_JOURNAL_HIGHLIGHT]));
    const reviews = await apiGet(page, `/api/v1/reviews?year=${String(FIXED_YEAR)}`);
    expect(itemsOf(reviews).some((item) => isRecord(item) && item['highlight'] === highlight)).toBe(
      true,
    );
  });

  test('exporta o Meu ano em PNG sem pedir nada fora do servidor de teste', async ({
    page,
    pageHealth,
  }) => {
    await signIn(page);
    await page.goto(`/meu-ano/${String(FIXED_YEAR)}`);
    await page.getByRole('button', { name: 'Exportar imagem' }).click();
    const group = page.getByRole('group', { name: 'Exportar o Meu ano' });
    await expect(group).toBeVisible();
    await expect(group.getByRole('button', { name: 'História 1080 × 1920' })).toBeVisible();
    await expect(group.getByRole('button', { name: 'Quadrada 2160 × 2160' })).toBeVisible();

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      group.getByRole('button', { name: 'História 1080 × 1920' }).click(),
    ]);
    expect(download.suggestedFilename()).toBe(`meu-ano-${String(FIXED_YEAR)}-historia.png`);
    const filePath = await download.path();
    const bytes = readFileSync(filePath);
    expect(bytes.subarray(1, 4).toString('latin1')).toBe('PNG');
    expect(bytes.readUInt32BE(16)).toBe(1_080);
    expect(bytes.readUInt32BE(20)).toBe(1_920);
    await expect(page.getByText('Imagem exportada').first()).toBeVisible();
    expect(pageHealth.foreignRequests, 'requisições para fora do app').toEqual([]);
  });

  test('abre o painel da área pela Roda da Vida', async ({ page }) => {
    await signIn(page);
    await page.goto('/metas/roda-da-vida');
    const link = page
      .getByRole('navigation', { name: 'Ver área' })
      .getByRole('link', { name: `Ver área de ${AREA}` });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/areas/${seeded.areaId}$`, 'u'));
    await expect(page.getByRole('heading', { level: 1, name: AREA })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Sonhos' })).toContainText(DREAM);
    await expect(page.getByRole('region', { name: 'Viagens' })).toContainText(TRIP);
    await expect(page.getByRole('region', { name: 'Roda da Vida' })).toBeVisible();

    const evaluate = page.getByRole('link', { name: 'Avaliar este mês' });
    await expect(evaluate).toHaveAttribute(
      'href',
      `/metas/roda-da-vida?area=${encodeURIComponent(seeded.areaId)}`,
    );
    await evaluate.click();
    await expect(page).toHaveURL(
      new RegExp(`/metas/roda-da-vida\\?area=${escapeRegExp(seeded.areaId)}$`, 'u'),
    );
  });

  test('o Ctrl+K busca em tudo e abre a /busca com grupos e filtros', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Diário de hoje' })).toBeVisible();
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await expect(palette).toBeVisible();
    await palette.getByPlaceholder('Para onde vamos?').fill('busca');
    const all = page.getByRole('option', { name: 'Buscar em tudo' });
    await expect(all).toBeVisible();
    await all.click();
    await expect(page).toHaveURL(/\/busca\?q=busca$/u);

    await expect(page.getByLabel('Tipo', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Área', { exact: true })).toBeVisible();
    await expect(page.getByLabel('De', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Até', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Escopo', { exact: true })).toBeVisible();

    const pages = page.getByRole('region', { name: 'Notas' });
    const tasks = page.getByRole('region', { name: 'Tarefas' });
    await expect(pages).toContainText(SEARCH_NOTE);
    await expect(tasks).toContainText(SEARCH_TASK);

    await page.getByLabel('Tipo', { exact: true }).selectOption('tasks');
    await expect(page).toHaveURL(/tipo=tasks/u);
    await expect(page.getByRole('region', { name: 'Tarefas' })).toContainText(SEARCH_TASK);
    await expect(page.getByRole('region', { name: 'Notas' })).toHaveCount(0);

    await page.getByRole('button', { name: 'Limpar filtros' }).click();
    await expect(page.getByRole('region', { name: 'Notas' })).toContainText(SEARCH_NOTE);
  });

  test('guarda a busca recente e limpa a lista', async ({ page }) => {
    await signIn(page);
    await callApi(page, 'DELETE', '/api/v1/search/recents', {});
    await page.goto('/busca');
    await page.getByPlaceholder('Digite o que procurar').fill('busca');
    await page.getByRole('button', { name: 'Buscar', exact: true }).click();
    await expect(page).toHaveURL(/\/busca\?q=busca$/u);

    await page.goto('/busca');
    const recents = page.getByRole('region', { name: 'Buscas recentes' });
    await expect(recents).toBeVisible();
    await expect(recents.getByRole('link', { name: 'busca' })).toBeVisible();

    await recents.getByRole('button', { name: 'Limpar' }).click();
    await expect(page.getByText('Nenhuma busca recente').first()).toBeVisible();
    const after = await apiGet(page, '/api/v1/search/recents');
    expect(itemsOf(after)).toHaveLength(0);
  });

  test('a importação recusa nota de diário marcada em cúpula', async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page);
    const day = localDayInput();
    await callApi(page, 'POST', `/api/v1/journal/${day}/open`, {});
    const record = await apiGet(page, `/api/v1/journal/${day}`);
    const pageId = textOf(record, 'pageId');
    const cupola = await reqSend(page.request, 'POST', '/api/v1/cupolas', {
      name: 'Casa da fase 10',
    });

    const exportDir = await exportNow(page);
    const dataFile = path.join(exportDir, 'data.json');
    const data = JSON.parse(readFileSync(dataFile, 'utf8')) as {
      tables: Record<string, Record<string, unknown>[]>;
    };
    const pageRow = (data.tables.pages ?? []).find((row) => row['id'] === pageId);
    if (pageRow === undefined) throw new Error('A página do diário não está na exportação.');
    pageRow['cupola_id'] = textOf(cupola, 'id');
    writeFileSync(dataFile, JSON.stringify(data));

    const target = mkdtempSync(path.join(os.tmpdir(), 'cupula-import-recusa-'));
    try {
      await expect(
        importExport({ dataDir: target, exportDir, password: PASSWORD }),
      ).rejects.toThrow(/página de diário ou revisão marcada em cúpula/);
      await expect
        .poll(() => {
          try {
            readFileSync(path.join(target, 'keystore.json'));
            return true;
          } catch {
            return false;
          }
        })
        .toBe(false);
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });

  test('a importação corrige o dia de diário cuja página não veio', async ({ page }) => {
    test.setTimeout(180_000);
    await signIn(page);
    const day = localDayInput();
    await callApi(page, 'POST', `/api/v1/journal/${day}/open`, {});
    const exportDir = await exportNow(page);
    const dataFile = path.join(exportDir, 'data.json');
    const data = JSON.parse(readFileSync(dataFile, 'utf8')) as {
      tables: Record<string, Record<string, unknown>[]>;
    };
    const journalRow = (data.tables.journal_days ?? [])[0];
    if (journalRow === undefined) throw new Error('O dia do diário não está na exportação.');
    journalRow['page_id'] = '00000000-0000-4000-8000-000000000000';
    writeFileSync(dataFile, JSON.stringify(data));

    const warnings: {
      message: string;
      fields?: Readonly<Record<string, string | number | boolean>>;
    }[] = [];
    const target = mkdtempSync(path.join(os.tmpdir(), 'cupula-import-corrige-'));
    try {
      const result = await importExport({
        dataDir: target,
        exportDir,
        password: PASSWORD,
        logger: {
          info: () => undefined,
          warn: (message, fields) => {
            warnings.push({ message, ...(fields === undefined ? {} : { fields }) });
          },
          error: () => undefined,
        },
      });
      expect(result.tables).toBeGreaterThan(0);
      expect(result.rows).toBeGreaterThan(0);
      const adjusted = warnings.find((entry) =>
        entry.message.includes('Ligações do diário, da revisão e do foco'),
      );
      expect(adjusted, JSON.stringify(warnings)).toBeDefined();
      expect(Number(adjusted?.fields?.['detachedJournalDays'])).toBeGreaterThanOrEqual(1);
    } finally {
      rmSync(target, { recursive: true, force: true });
    }
  });

  test('a jornada não faz nenhum pedido fora do servidor de teste', async ({
    page,
    pageHealth,
  }) => {
    await signIn(page);
    await page.goto('/');
    await expect(page.getByRole('region', { name: 'Clima' })).toContainText('23°');
    await page.goto(`/diario/${localDayInput()}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.goto(`/meu-ano/${String(FIXED_YEAR)}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Meu ano' })).toBeAttached();

    expect(pageHealth.foreignRequests, 'requisições para fora do app').toEqual([]);
    expect(pageHealth.consoleErrors, 'erros no console').toEqual([]);
    expect(pageHealth.cspViolations, 'violações de CSP').toEqual([]);
    expect(pageHealth.pageErrors, 'erros de JavaScript').toEqual([]);
  });
});
