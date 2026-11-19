import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { CHANGE_HEADERS } from '../support.ts';
import { expect, test } from './fixtures.ts';
import {
  addDays,
  apiCreate,
  apiGet,
  apiPatch,
  callApi,
  escapeRegExp,
  idFrom,
  isList,
  isRecord,
  listNotifications,
  localDayInput,
  signIn,
  unique,
} from './helpers.ts';

/**
 * Fluxo do critério de pronto de Projetos (contrato da fase 6, seções 1, 7 e 9.5/F2).
 *
 * A jornada cria a cúpula "Casa", um status novo e o projeto "Reforma da cozinha" com ícone,
 * cor, prazo e o marco "Orçamento"; vincula e abre a nota pelo projeto; arrasta o card de
 * coluna e desfaz; move pelo teclado com "Mover para…"; conclui uma tarefa do marco e vê o
 * progresso; confere prazo e marco no calendário com a fonte "Projetos" ligando e desligando;
 * arrasta a tarefa para a grade e cria o bloco de tempo; vê a meta de fonte Projeto subir;
 * recebe o aviso do sino semeado pela API; vê o cartão na Início; acha o projeto no Ctrl+K;
 * e confere `/calendario/tarefas` redirecionando para a visão "Tarefas" com "Avulsas".
 *
 * O que é pré-requisito de outra prova entra pela API (`ensureProject`); o que o teste precisa
 * provar — os diálogos, o arrasto, o teclado, a nota pelo projeto e o redirecionamento — é
 * feito na tela, com os mesmos controles que a pessoa usa. Datas relativas ao dia de hoje
 * (`localDayInput`), como em `financas.spec.ts`: o servidor decide atraso e agenda pelo dia
 * local, então um dia fixo no passado mudaria o resultado.
 *
 * Os fluxos rodam no projeto `mobile` (o último da configuração), como `financas.spec.ts`: eles
 * criam cúpulas e projetos, e as baselines visuais de `90` a `96` não podem vê-los. As duas
 * larguras (360 e 1280) rodam aqui, com `test.use`; o arrasto de card e de tarefa usa ponteiro
 * fino e roda só na largura de computador.
 */

type Viewport = 'desktop' | 'mobile';

const TIME_ZONE = 'America/Sao_Paulo';
const MILESTONE_TITLE = 'Orçamento';

interface Names {
  readonly cupola: string;
  readonly status: string;
  readonly project: string;
  readonly note: string;
  readonly task: string;
  readonly calendarTask: string;
  readonly goalTask: string;
  readonly blockTask: string;
  readonly goal: string;
  readonly avulsa: string;
}

function namesOf(viewport: Viewport): Names {
  return {
    cupola: unique('Casa', viewport),
    status: unique('Mãos à obra', viewport),
    project: unique('Reforma da cozinha', viewport),
    note: unique('Notas da reforma', viewport),
    task: unique('Comprar piso', viewport),
    calendarTask: unique('Escolher a bancada', viewport),
    goalTask: unique('Lavar a louça da obra', viewport),
    blockTask: unique('Falar com o pedreiro', viewport),
    goal: unique('Concluir 10 tarefas da reforma', viewport),
    avulsa: unique('Tarefa avulsa da mudança', viewport),
  };
}

/* ------------------------------------------------------------------------------------------------
 * Datas, rótulos e documentos
 * ---------------------------------------------------------------------------------------------- */

function dayText(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
}

function weekdayOf(day: string): number {
  const parts = day.split('-');
  return new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  ).getUTCDay();
}

/** Próxima quarta-feira (a do critério), inclusive hoje quando hoje é quarta. */
function nextWednesday(day: string): string {
  return addDays(day, (3 - weekdayOf(day) + 7) % 7);
}

/** Hora de parede de um instante no fuso do app. */
function wallClockAsUtc(instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const value = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
}

/** Instante UTC de um dia e hora de parede em São Paulo. */
function instantOf(day: string, time: string): number {
  const dayParts = day.split('-');
  const timeParts = time.split(':');
  const year = Number(dayParts[0] ?? '0');
  const month = Number(dayParts[1] ?? '1');
  const dayOfMonth = Number(dayParts[2] ?? '1');
  const hour = Number(timeParts[0] ?? '0');
  const minute = Number(timeParts[1] ?? '0');
  const target = Date.UTC(year, month - 1, dayOfMonth, hour, minute);
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = target - wallClockAsUtc(guess);
    if (offset === 0) break;
    guess += offset;
  }
  return guess;
}

interface JsonObject {
  readonly [key: string]: unknown;
}

function blockId(): string {
  return randomUUID();
}

function text(value: string): JsonObject {
  return { type: 'text', text: value };
}

function paragraph(value: string): JsonObject {
  return { type: 'paragraph', attrs: { blockId: blockId() }, content: [text(value)] };
}

function doc(...content: readonly JsonObject[]): JsonObject {
  return { type: 'doc', attrs: { version: 1 }, content };
}

/** `POST` que responde `200` com o recurso alterado (marco devolve o projeto inteiro). */
async function postOk(page: Page, target: string, data: unknown): Promise<Record<string, unknown>> {
  const response = await page.request.post(target, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json();
  expect(response.status(), `POST ${target} falhou: ${JSON.stringify(body)}`).toBe(200);
  if (!isRecord(body)) throw new Error(`Resposta de ${target} não é um objeto JSON.`);
  return body;
}

/* ------------------------------------------------------------------------------------------------
 * Leitura e semeadura pela API
 * ---------------------------------------------------------------------------------------------- */

function stringField(body: Record<string, unknown>, key: string, what: string): string {
  const value = body[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${what} sem "${key}".`);
  }
  return value;
}

function numberField(body: Record<string, unknown>, key: string, what: string): number {
  const value = body[key];
  if (typeof value !== 'number') throw new Error(`${what} sem "${key}".`);
  return value;
}

interface CupolaRow {
  readonly id: string;
  readonly name: string;
  readonly isPersonal: boolean;
}

function cupolaRows(body: Record<string, unknown>): CupolaRow[] {
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /cupolas sem lista de itens.');
  const rows: CupolaRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    const name = item['name'];
    const isPersonal = item['isPersonal'];
    if (typeof id === 'string' && typeof name === 'string') {
      rows.push({ id, name, isPersonal: isPersonal === true });
    }
  }
  return rows;
}

async function ensureCupola(page: Page, name: string): Promise<string> {
  const rows = cupolaRows(await apiGet(page, '/api/v1/cupolas'));
  const found = rows.find((row) => row.name === name);
  if (found !== undefined) return found.id;
  const created = await apiCreate(page, '/api/v1/cupolas', { name });
  return idFrom(created, 'POST /cupolas');
}

interface StatusRow {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

function statusRows(body: Record<string, unknown>): StatusRow[] {
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /projects/statuses sem lista de itens.');
  const rows: StatusRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    const name = item['name'];
    const kind = item['kind'];
    if (typeof id === 'string' && typeof name === 'string' && typeof kind === 'string') {
      rows.push({ id, name, kind });
    }
  }
  return rows;
}

async function statusesOf(page: Page, cupolaId: string): Promise<StatusRow[]> {
  return statusRows(
    await apiGet(page, `/api/v1/projects/statuses?cupolaId=${encodeURIComponent(cupolaId)}`),
  );
}

async function ensureStatus(page: Page, cupolaId: string, name: string): Promise<string> {
  const found = (await statusesOf(page, cupolaId)).find((row) => row.name === name);
  if (found !== undefined) return found.id;
  const created = await apiCreate(page, '/api/v1/projects/statuses', {
    cupolaId,
    name,
    kind: 'active',
    palette: 'teal',
  });
  return idFrom(created, 'POST /projects/statuses');
}

interface TaskRow {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly revision: number;
  readonly dueDate: string | null;
  readonly milestoneId: string | null;
}

function taskRows(body: Record<string, unknown>): TaskRow[] {
  const groups = body['groups'];
  if (!isList(groups)) return [];
  const rows: TaskRow[] = [];
  for (const group of groups) {
    if (!isRecord(group)) continue;
    const tasks = group['tasks'];
    if (!isList(tasks)) continue;
    for (const item of tasks) {
      if (!isRecord(item)) continue;
      const id = item['id'];
      const title = item['title'];
      if (typeof id !== 'string' || typeof title !== 'string') continue;
      rows.push({
        id,
        title,
        status: typeof item['status'] === 'string' ? item['status'] : 'open',
        revision: typeof item['revision'] === 'number' ? item['revision'] : 1,
        dueDate: typeof item['dueDate'] === 'string' ? item['dueDate'] : null,
        milestoneId: typeof item['milestoneId'] === 'string' ? item['milestoneId'] : null,
      });
    }
  }
  return rows.filter((row) => row.title.length > 0);
}

async function projectTasks(page: Page, projectId: string): Promise<TaskRow[]> {
  return taskRows(await apiGet(page, `/api/v1/projects/${encodeURIComponent(projectId)}/tasks`));
}

async function taskDetail(page: Page, taskId: string): Promise<Record<string, unknown>> {
  return apiGet(page, `/api/v1/tasks/${encodeURIComponent(taskId)}`);
}

async function reopenTask(page: Page, taskId: string): Promise<void> {
  const detail = await taskDetail(page, taskId);
  const { status, body } = await callApi(page, 'POST', `/api/v1/tasks/${taskId}/reopen`, {
    baseRevision: numberField(detail, 'revision', 'GET /tasks/:id'),
  });
  expect(status, `reabrir a tarefa falhou: ${JSON.stringify(body)}`).toBe(200);
}

async function ensureTask(
  page: Page,
  projectId: string,
  title: string,
  extra: Record<string, unknown>,
): Promise<TaskRow> {
  const found = (await projectTasks(page, projectId)).find((row) => row.title === title);
  if (found !== undefined) return found;
  const created = await apiCreate(page, '/api/v1/tasks', {
    title,
    projectId,
    ...extra,
  });
  return {
    id: idFrom(created, 'POST /tasks'),
    title,
    status: typeof created['status'] === 'string' ? created['status'] : 'open',
    revision: numberField(created, 'revision', 'POST /tasks'),
    dueDate: typeof created['dueDate'] === 'string' ? created['dueDate'] : null,
    milestoneId: typeof created['milestoneId'] === 'string' ? created['milestoneId'] : null,
  };
}

async function ensureNote(page: Page, title: string): Promise<string> {
  const body = await apiGet(page, `/api/v1/pages/link-targets?q=${encodeURIComponent(title)}`);
  const items = body['items'];
  if (isList(items)) {
    for (const item of items) {
      if (!isRecord(item)) continue;
      if (item['title'] === title && typeof item['id'] === 'string') return item['id'];
    }
  }
  const created = await apiCreate(page, '/api/v1/pages', {
    title,
    icon: '📝',
    doc: doc(
      paragraph('O que já está decidido para a reforma.'),
      paragraph('Medir a cozinha, escolher o piso e fechar o orçamento.'),
    ),
  });
  return idFrom(created, 'POST /pages');
}

interface Fixture {
  readonly cupolaId: string;
  readonly statusId: string;
  readonly projectId: string;
  readonly notePageId: string;
  readonly milestoneId: string;
  readonly milestoneDay: string;
  readonly dueDay: string;
  readonly startDay: string;
}

/**
 * O conjunto do critério, encontrado ou criado pela API. Roda no começo de cada prova que não
 * é a jornada de criação pela tela; também devolve o projeto ao status ativo, para um teste
 * não depender da ordem do outro.
 */
async function ensureProject(page: Page, viewport: Viewport): Promise<Fixture> {
  const names = namesOf(viewport);
  const today = localDayInput();
  const startDay = today;
  const dueDay = addDays(today, 14);
  const milestoneDay = addDays(today, 7);

  const cupolaId = await ensureCupola(page, names.cupola);
  const statusId = await ensureStatus(page, cupolaId, names.status);

  const list = await apiGet(
    page,
    `/api/v1/projects?cupolaId=${encodeURIComponent(cupolaId)}&view=list`,
  );
  const items = list['items'];
  if (!isList(items)) throw new Error('GET /projects sem lista de itens.');
  let projectId: string | null = null;
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item['name'] === names.project && typeof item['id'] === 'string') {
      projectId = item['id'];
      break;
    }
  }
  if (projectId === null) {
    const created = await apiCreate(page, '/api/v1/projects', {
      cupolaId,
      name: names.project,
      description: 'Piso, bancada e armários da cozinha.',
      icon: '🍳',
      palette: 'violet',
      priority: 'high',
      statusId,
      startDay,
      dueDay,
    });
    projectId = idFrom(created, 'POST /projects');
  }

  let detail = await apiGet(page, `/api/v1/projects/${projectId}`);
  const status = detail['status'];
  const currentKind = isRecord(status) ? status['kind'] : undefined;
  if (currentKind !== 'active' && currentKind !== 'paused' && currentKind !== 'not_started') {
    await apiPatch(page, `/api/v1/projects/${projectId}`, {
      baseRevision: numberField(detail, 'revision', 'GET /projects/:id'),
      statusId,
    });
    detail = await apiGet(page, `/api/v1/projects/${projectId}`);
  }

  const milestones = detail['milestones'];
  let milestone: Record<string, unknown> | undefined;
  if (isList(milestones)) {
    for (const item of milestones) {
      if (isRecord(item) && item['title'] === MILESTONE_TITLE) milestone = item;
    }
  }
  let milestoneId: string;
  if (milestone === undefined) {
    const updated = await postOk(page, `/api/v1/projects/${projectId}/milestones`, {
      title: MILESTONE_TITLE,
      day: milestoneDay,
    });
    const updatedMilestones = updated['milestones'];
    let created: Record<string, unknown> | undefined;
    if (isList(updatedMilestones)) {
      for (const item of updatedMilestones) {
        if (isRecord(item) && item['title'] === MILESTONE_TITLE) created = item;
      }
    }
    if (created === undefined) throw new Error('O marco criado não voltou no projeto.');
    milestoneId = stringField(created, 'id', 'marco');
  } else {
    milestoneId = stringField(milestone, 'id', 'marco');
  }

  let notePageId = typeof detail['pageId'] === 'string' ? detail['pageId'] : null;
  if (notePageId === null) {
    notePageId = await ensureNote(page, names.note);
    detail = await apiPatch(page, `/api/v1/projects/${projectId}`, {
      baseRevision: numberField(detail, 'revision', 'GET /projects/:id'),
      pageId: notePageId,
    });
  }

  return {
    cupolaId,
    statusId,
    projectId,
    notePageId,
    milestoneId,
    milestoneDay,
    dueDay,
    startDay,
  };
}

async function goalProgress(page: Page, goalId: string): Promise<number> {
  const body = await apiGet(page, `/api/v1/goals/${encodeURIComponent(goalId)}/progress`);
  return numberField(body, 'currentValue', 'GET /goals/:id/progress');
}

async function goalIdByTitle(page: Page, title: string): Promise<string> {
  const body = await apiGet(page, '/api/v1/goals?archived=true');
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /goals sem lista de itens.');
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item['title'] === title && typeof item['id'] === 'string') return item['id'];
  }
  throw new Error('A meta do teste não apareceu na lista.');
}

async function ensureProjectGoal(
  page: Page,
  title: string,
  projectId: string,
  startDay: string,
): Promise<string> {
  const body = await apiGet(page, '/api/v1/goals?archived=true');
  const items = body['items'];
  if (isList(items)) {
    for (const item of items) {
      if (!isRecord(item)) continue;
      if (item['title'] === title && typeof item['id'] === 'string') return item['id'];
    }
  }
  const created = await apiCreate(page, '/api/v1/goals', {
    title,
    kind: 'numeric',
    source: 'project',
    projectId,
    unit: 'tarefas',
    startValue: 0,
    targetValue: 10,
    startDay,
  });
  return idFrom(created, 'POST /goals');
}

/* ------------------------------------------------------------------------------------------------
 * Telas e diálogos (o que o teste precisa provar)
 * ---------------------------------------------------------------------------------------------- */

function boardUrl(cupolaId: string): string {
  return `/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`;
}

function column(page: Page, name: string) {
  return page.getByRole('region', { name, exact: true });
}

async function createProjectByKeyboard(
  page: Page,
  names: Names,
  statusName: string,
  startDay: string,
  dueDay: string,
): Promise<void> {
  await expect(page.getByRole('button', { name: 'Novo projeto' })).toBeVisible();
  await page.locator('body').click({ position: { x: 2, y: 2 } });
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'Novo projeto' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Nome', { exact: true }).fill(names.project);
  await dialog.getByLabel('Descrição curta', { exact: true }).fill('Piso, bancada e armários.');
  await dialog.getByLabel('Ícone ou emoji', { exact: true }).fill('🍳');
  await dialog.getByLabel('Cor', { exact: true }).selectOption('violet');
  await dialog.getByLabel('Status inicial', { exact: true }).selectOption({ label: statusName });
  await dialog.getByLabel('Início', { exact: true }).fill(startDay);
  await dialog.getByLabel('Prazo', { exact: true }).fill(dueDay);
  await dialog.getByLabel('Prioridade', { exact: true }).selectOption('high');
  await dialog.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(page.getByText('Projeto criado').first()).toBeVisible();
  await expect(dialog).toBeHidden();
}

async function dragTaskToGrid(page: Page, taskId: string, day: string): Promise<void> {
  const source = page.locator(`[data-task-drag="${taskId}"]`);
  await expect(source).toBeVisible();
  await source.scrollIntoViewIfNeeded();
  const lane = page.locator('td.fc-timegrid-slot-lane[data-time="14:00:00"]').first();
  await lane.scrollIntoViewIfNeeded();
  await expect(lane).toBeVisible();
  const header = page.locator(`.fc-col-header-cell[data-date="${day}"]`);
  await expect(header).toBeVisible();
  const from = await source.boundingBox();
  const laneBox = await lane.boundingBox();
  const headerBox = await header.boundingBox();
  if (from === null || laneBox === null || headerBox === null) {
    throw new Error('A tarefa ou o horário não foi desenhado.');
  }
  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 12, startY + 12, { steps: 6 });
  await page.mouse.move(headerBox.x + headerBox.width / 2, laneBox.y + laneBox.height / 2, {
    steps: 20,
  });
  await page.mouse.up();
}

async function ensureProjectsSourceVisible(page: Page): Promise<void> {
  const settings = await apiGet(page, '/api/v1/settings');
  const calendar = settings['calendar'];
  if (!isRecord(calendar)) return;
  const hidden = calendar['hiddenSources'];
  if (!isList(hidden)) return;
  const ids = hidden.filter((item): item is string => typeof item === 'string');
  if (!ids.includes('projects')) return;
  await apiPatch(page, '/api/v1/settings', {
    calendar: { hiddenSources: ids.filter((id) => id !== 'projects') },
  });
}

async function toggleProjectsSource(page: Page, viewport: Viewport): Promise<void> {
  if (viewport === 'mobile') {
    await page.getByRole('button', { name: 'Abrir calendários e fontes' }).click();
    await expect(page.getByRole('dialog', { name: 'Calendários e fontes' })).toBeVisible();
  }
  const sidebar =
    viewport === 'mobile'
      ? page.getByRole('dialog', { name: 'Calendários e fontes' })
      : page.locator('aside');
  await sidebar.getByRole('checkbox', { name: /^Projetos/ }).click();
  if (viewport === 'mobile') {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Calendários e fontes' })).toBeHidden();
  }
}

async function openTaskSchedule(page: Page, viewport: Viewport, taskTitle: string): Promise<void> {
  if (viewport === 'desktop') {
    await page.getByRole('button', { name: `Agendar bloco: ${taskTitle}` }).click();
    return;
  }
  await page.getByRole('button', { name: 'Abrir calendários e fontes' }).click();
  const drawer = page.getByRole('dialog', { name: 'Calendários e fontes' });
  await expect(drawer).toBeVisible();
  await drawer.getByRole('button', { name: `Agendar bloco: ${taskTitle}` }).click();
}

/* ------------------------------------------------------------------------------------------------
 * Fluxos
 * ---------------------------------------------------------------------------------------------- */

function defineFlows(viewport: Viewport): void {
  test.describe('Projetos', () => {
    test.beforeEach(async ({ page }) => {
      await signIn(page);
    });

    test('cria a cúpula, o status, o projeto e o marco, conclui a tarefa e abre a nota', async ({
      page,
    }) => {
      const names = namesOf(viewport);
      const today = localDayInput();
      const startDay = today;
      const dueDay = addDays(today, 14);
      const milestoneDay = addDays(today, 7);

      await page.goto('/projetos/cupulas');
      await expect(page.getByRole('heading', { level: 1, name: 'Cúpulas' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova cúpula' }).click();
      const cupolaDialog = page.getByRole('dialog', { name: 'Nova cúpula' });
      await expect(cupolaDialog).toBeVisible();
      await cupolaDialog.getByLabel('Nome', { exact: true }).fill(names.cupola);
      await cupolaDialog.getByRole('button', { name: 'Criar cúpula' }).click();
      await expect(page.getByText('Cúpula criada').first()).toBeVisible();
      await expect(cupolaDialog).toBeHidden();
      await expect(page.getByRole('article', { name: names.cupola })).toBeVisible();

      const cupolaId = (
        cupolaRows(await apiGet(page, '/api/v1/cupolas')).find(
          (row) => row.name === names.cupola,
        ) ?? { id: '' }
      ).id;
      expect(cupolaId.length).toBeGreaterThan(0);

      await page.goto(boardUrl(cupolaId));
      await expect(page.getByRole('heading', { level: 1, name: 'Projetos' })).toBeVisible();

      await page.getByRole('button', { name: 'Status', exact: true }).click();
      const statusDialog = page.getByRole('dialog', { name: 'Status da cúpula' });
      await expect(statusDialog).toBeVisible();
      await statusDialog.getByLabel('Nome do novo status').fill(names.status);
      await statusDialog.getByLabel('Tipo do novo status').selectOption('active');
      await statusDialog.getByLabel('Cor do novo status').selectOption('teal');
      await statusDialog.getByRole('button', { name: 'Criar status' }).click();
      await expect(page.getByText('Status criado').first()).toBeVisible();
      await expect(
        statusDialog.getByText(new RegExp(`^${escapeRegExp(names.status)} — ativo$`, 'u')),
      ).toBeVisible();
      await page.goto(boardUrl(cupolaId));
      await expect(page.getByRole('heading', { level: 1, name: 'Projetos' })).toBeVisible();

      await createProjectByKeyboard(page, names, names.status, startDay, dueDay);

      const activeColumn = column(page, `${names.status} — ativo`);
      await expect(activeColumn).toBeVisible();
      const card = activeColumn.getByRole('article', { name: names.project });
      await expect(card).toBeVisible();
      await expect(card).toContainText('Prioridade: Alta');
      await expect(card).toContainText(`Prazo: ${dayText(dueDay)}`);
      await expect(card).toContainText('0%');

      await card.getByRole('link', { name: names.project }).click();
      await expect(page.getByRole('heading', { level: 1, name: names.project })).toBeVisible();
      await expect(page.getByText('0%', { exact: true }).first()).toBeVisible();

      await page.getByRole('tab', { name: 'Marcos' }).click();
      const milestones = page.getByRole('region', { name: `Marcos de ${names.project}` });
      await milestones.getByLabel('Nome do marco').fill(MILESTONE_TITLE);
      await milestones.getByLabel('Data').fill(milestoneDay);
      await milestones.getByRole('button', { name: 'Criar marco' }).click();
      await expect(page.getByText('Marco criado').first()).toBeVisible();
      await expect(milestones.getByText(MILESTONE_TITLE, { exact: true }).first()).toBeVisible();

      await page.getByRole('tab', { name: 'Tarefas' }).click();
      await page.getByRole('button', { name: 'Nova tarefa' }).click();
      const taskDialog = page.getByRole('dialog', { name: 'Nova tarefa' });
      await expect(taskDialog).toBeVisible();
      await taskDialog.getByLabel('Título', { exact: true }).fill(names.task);
      await taskDialog.getByLabel('Prazo', { exact: true }).fill(addDays(today, 2));
      await taskDialog.getByLabel('Marco', { exact: true }).selectOption({
        label: MILESTONE_TITLE,
      });
      await taskDialog.getByRole('button', { name: 'Criar tarefa' }).click();
      await expect(page.getByText('Tarefa criada').first()).toBeVisible();
      await expect(taskDialog).toBeHidden();

      const milestoneGroup = page.getByRole('region', { name: MILESTONE_TITLE, exact: true });
      await expect(milestoneGroup.getByText(names.task, { exact: true })).toBeVisible();

      await milestoneGroup.getByRole('checkbox', { name: `Concluir ${names.task}` }).click();
      await expect(page.getByText('1 de 1 tarefas concluídas')).toBeVisible();
      await expect(page.getByText('100%', { exact: true }).first()).toBeVisible();
      await expect(milestoneGroup.getByText('Concluída', { exact: true })).toBeVisible();

      const notePageId = await ensureNote(page, names.note);
      await page.getByRole('tab', { name: 'Nota' }).click();
      const notePanel = page.getByRole('region', { name: 'Nota do projeto' });
      await expect(notePanel.getByText('Nenhuma nota ligada')).toBeVisible();
      await notePanel.getByLabel('Nota pessoal').selectOption({ label: names.note });
      await notePanel.getByRole('button', { name: 'Vincular' }).click();
      await expect(page.getByText('Nota vinculada').first()).toBeVisible();
      await notePanel.getByRole('link', { name: 'Abrir nota' }).click();
      await expect(page).toHaveURL(new RegExp(`/anotacoes/${notePageId}$`, 'u'));
      await expect(
        page.getByText(`Nota do projeto · ${names.project}`, { exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('textbox', { name: names.note })).toBeVisible();
    });

    test('arrasta o card, desfaz e move pelo teclado com "Mover para…"', async ({ page }) => {
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);
      const activeColumn = column(page, `${names.status} — ativo`);
      const pausedColumn = column(page, 'Pausado — pausado');
      const doneColumn = column(page, 'Concluído — concluído');

      await page.goto(boardUrl(fixture.cupolaId));
      await expect(activeColumn.getByRole('article', { name: names.project })).toBeVisible();

      if (viewport === 'desktop') {
        const card = activeColumn.getByRole('article', { name: names.project });
        await card.dragTo(pausedColumn);
        await expect(page.getByText('Projeto movido para Pausado.').first()).toBeVisible();
        await expect(pausedColumn.getByRole('article', { name: names.project })).toBeVisible();
        await expect(activeColumn.getByRole('article', { name: names.project })).toHaveCount(0);

        await page.getByRole('button', { name: 'Desfazer', exact: true }).click();
        await expect(page.getByText('Mudança desfeita').first()).toBeVisible();
        await expect(activeColumn.getByRole('article', { name: names.project })).toBeVisible();
      }

      await page.getByRole('button', { name: `Ações de ${names.project}`, exact: true }).focus();
      await page.keyboard.press('Enter');
      const moveItem = page.getByRole('menuitem', { name: 'Mover para…' });
      await expect(moveItem).toBeVisible();
      await moveItem.focus();
      await page.keyboard.press('Enter');

      const moveDialog = page.getByRole('dialog', { name: 'Mover para…' });
      await expect(moveDialog).toBeVisible();
      const doneOption = moveDialog.getByRole('button', { name: 'Concluído', exact: true });
      await doneOption.focus();
      await page.keyboard.press('Enter');

      await expect(page.getByText('Projeto movido para Concluído').first()).toBeVisible();
      await expect(doneColumn.getByRole('article', { name: names.project })).toBeVisible();
    });

    test('vê o prazo e o marco no calendário, liga e desliga a fonte Projetos e abre o projeto', async ({
      page,
    }) => {
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);
      await ensureProjectsSourceVisible(page);

      await page.goto(`/calendario?view=agenda&data=${fixture.dueDay}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      const deadline = page.getByRole('button', {
        name: new RegExp(`^dia inteiro, ${escapeRegExp(names.project)}, projeto$`, 'u'),
      });
      await expect(deadline).toBeVisible();

      await page.goto(`/calendario?view=agenda&data=${fixture.milestoneDay}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      const milestoneMarker = page.getByRole('button', {
        name: new RegExp(
          `^dia inteiro, ${escapeRegExp(names.project)} · ${escapeRegExp(MILESTONE_TITLE)}, projeto$`,
          'u',
        ),
      });
      await expect(milestoneMarker).toBeVisible();

      const calendarTask = await ensureTask(page, fixture.projectId, names.calendarTask, {
        milestoneId: fixture.milestoneId,
        dueDate: addDays(localDayInput(), 3),
      });
      const taskDay = addDays(localDayInput(), 3);
      await page.goto(`/calendario?view=agenda&data=${taskDay}`);
      const taskItem = page.getByRole('button', {
        name: new RegExp(
          `^dia inteiro, ${escapeRegExp(calendarTask.title)}, tarefa, projeto ${escapeRegExp(names.project)}$`,
          'u',
        ),
      });
      await expect(taskItem).toBeVisible();

      await toggleProjectsSource(page, viewport);
      await expect(taskItem).toBeVisible();
      await page.goto(`/calendario?view=agenda&data=${fixture.dueDay}`);
      await expect(
        page.getByRole('button', {
          name: new RegExp(`^dia inteiro, ${escapeRegExp(names.project)}, projeto$`, 'u'),
        }),
      ).toHaveCount(0);

      await toggleProjectsSource(page, viewport);
      const restoredDeadline = page.getByRole('button', {
        name: new RegExp(`^dia inteiro, ${escapeRegExp(names.project)}, projeto$`, 'u'),
      });
      await expect(restoredDeadline).toBeVisible();
      await restoredDeadline.click();
      await expect(page).toHaveURL(new RegExp(`/projetos/${fixture.projectId}$`, 'u'));
      await expect(page.getByRole('heading', { level: 1, name: names.project })).toBeVisible();
    });

    test('cria o bloco de tempo pelo painel de tarefas, às 14h', async ({ page }) => {
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);
      const blockTask = await ensureTask(page, fixture.projectId, names.blockTask, {
        milestoneId: fixture.milestoneId,
      });
      if (blockTask.status === 'done') await reopenTask(page, blockTask.id);
      const targetDay = nextWednesday(localDayInput());

      await page.goto(`/calendario?view=agenda&data=${targetDay}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      await openTaskSchedule(page, viewport, blockTask.title);

      const dialog = page.getByRole('dialog', { name: 'Agendar bloco' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByLabel('Tarefa')).toHaveValue(blockTask.title);
      await dialog.getByLabel('Dia').fill(targetDay);
      await dialog.getByLabel('Início').fill('14:00');
      await dialog.getByLabel('Duração (minutos)').fill('60');
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText('Bloco criado').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      const from = instantOf(targetDay, '00:00');
      const agenda = await apiGet(
        page,
        `/api/v1/projects/${fixture.projectId}/agenda?from=${from}&to=${from + 2 * 24 * 60 * 60_000}`,
      );
      const items = agenda['items'];
      if (!isList(items)) throw new Error('GET /projects/:id/agenda sem lista de itens.');
      const block = items.find((item) => {
        if (!isRecord(item)) return false;
        const meta = item['meta'];
        return item['kind'] === 'event' && isRecord(meta) && meta['taskId'] === blockTask.id;
      });
      expect(isRecord(block)).toBe(true);
      if (isRecord(block)) {
        expect(block['start']).toBe(instantOf(targetDay, '14:00'));
        expect(block['end']).toBe(instantOf(targetDay, '15:00'));
      }
    });

    test('arrasta a tarefa para a grade e cria o bloco de tempo', async ({ page }) => {
      test.skip(
        viewport === 'mobile',
        'o arrasto externo usa ponteiro fino e a grade de horários.',
      );
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);
      const blockTask = await ensureTask(page, fixture.projectId, names.blockTask, {
        milestoneId: fixture.milestoneId,
      });
      if (blockTask.status === 'done') await reopenTask(page, blockTask.id);
      const targetDay = nextWednesday(localDayInput());

      await page.goto(`/calendario?view=week&data=${targetDay}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      await expect(
        page.getByRole('heading', { name: 'Tarefas para agendar', exact: true }),
      ).toBeVisible();
      await dragTaskToGrid(page, blockTask.id, targetDay);

      const dialog = page.getByRole('dialog', { name: 'Agendar bloco' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Início').fill('14:00');
      await dialog.getByLabel('Duração (minutos)').fill('60');
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText('Bloco criado').first()).toBeVisible();
    });

    test('a meta de fonte Projeto sobe ao concluir a tarefa', async ({ page }) => {
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);
      const goalTask = await ensureTask(page, fixture.projectId, names.goalTask, {
        milestoneId: fixture.milestoneId,
      });
      if (goalTask.status === 'done') await reopenTask(page, goalTask.id);
      const goalId = await ensureProjectGoal(page, names.goal, fixture.projectId, fixture.startDay);
      const before = await goalProgress(page, goalId);

      await page.goto(`/projetos/${fixture.projectId}`);
      await expect(page.getByRole('heading', { level: 1, name: names.project })).toBeVisible();
      await page.getByRole('checkbox', { name: `Concluir ${names.goalTask}` }).click();
      await expect.poll(async () => goalProgress(page, goalId)).toBe(before + 1);

      await page.goto(`/metas/metas/${goalId}`);
      await expect(page.getByRole('heading', { level: 1, name: names.goal })).toBeVisible();
      await expect(page.getByText(`${before + 1} tarefas de 10 tarefas`)).toBeVisible();
    });

    test('o sino avisa o prazo do projeto semeado pela API', async ({ page }) => {
      test.setTimeout(150_000);
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);

      await apiCreate(page, '/api/v1/reminders', {
        title: names.project,
        dueAt: Date.now() - 60_000,
        entityType: 'project',
        entityId: fixture.projectId,
      });

      await expect
        .poll(
          async () => {
            const items = await listNotifications(page, 100);
            return items.some((notification) => notification.title === names.project);
          },
          { timeout: 120_000, intervals: [1_000] },
        )
        .toBe(true);

      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /^Notificações/ })).toHaveAccessibleName(
        /^Notificações, [1-9]\d* não lidas?$/,
      );
      await page.getByRole('button', { name: /^Notificações/ }).click();
      const popover = page.getByRole('dialog');
      await expect(popover.getByRole('heading', { name: 'Notificações' })).toBeVisible();
      await expect(popover.getByText(names.project, { exact: true })).toBeVisible();
    });

    test('vê o cartão de Projetos na Início', async ({ page }) => {
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);

      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
      ).toBeVisible();
      const card = page.getByRole('region', { name: 'Projetos', exact: true });
      await expect(card).toBeVisible();
      await expect(card.getByText('Em andamento')).toBeVisible();
      const projectLink = card.getByRole('link', { name: names.project }).first();
      await expect(projectLink).toBeVisible();
      await expect(card.getByText('Próximos prazos e marcos')).toBeVisible();
      await expect(
        card.getByRole('link', {
          name: `${names.project} · ${MILESTONE_TITLE}`,
          exact: true,
        }),
      ).toBeVisible();

      await projectLink.click();
      await expect(page).toHaveURL(new RegExp(`/projetos/${fixture.projectId}$`, 'u'));
      await expect(page.getByRole('heading', { level: 1, name: names.project })).toBeVisible();
    });

    test('a busca Ctrl+K encontra o projeto e abre o detalhe', async ({ page }) => {
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);

      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
      ).toBeVisible();
      await page.keyboard.press('Control+k');
      const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
      await expect(palette).toBeVisible();
      const search = palette.getByPlaceholder('Para onde vamos?');
      await expect(search).toBeFocused();
      await search.fill(names.project);

      const matching = palette.getByRole('option').filter({ hasText: names.project });
      await expect(matching.first()).toBeVisible();
      const option = matching.filter({ hasText: 'Projeto' }).first();
      await expect(option).toBeVisible();
      await option.click();
      await expect(page).toHaveURL(new RegExp(`/projetos/${fixture.projectId}$`, 'u'));
      await expect(page.getByRole('heading', { level: 1, name: names.project })).toBeVisible();
    });

    test('/calendario/tarefas redireciona para a visão Tarefas com "Avulsas"', async ({ page }) => {
      const names = namesOf(viewport);
      const created = await apiCreate(page, '/api/v1/tasks', { title: names.avulsa });
      const avulsaId = idFrom(created, 'POST /tasks');

      await page.goto(`/calendario/tarefas?tarefa=${avulsaId}`);
      await expect(page).toHaveURL(
        new RegExp(`/projetos/tarefas\\?tarefa=${escapeRegExp(avulsaId)}$`, 'u'),
      );
      await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
      const region = page.getByRole('region', { name: 'Tarefas por projeto' });
      await expect(region).toBeVisible();
      const avulsas = page.getByRole('region', { name: 'Avulsas', exact: true });
      await expect(avulsas).toBeVisible();
      await expect(avulsas.getByText(names.avulsa, { exact: true })).toBeVisible();
    });

    test('apaga o projeto, devolve as tarefas para Avulsas e desfaz', async ({ page }) => {
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);
      await ensureTask(page, fixture.projectId, names.task, { milestoneId: fixture.milestoneId });

      if (viewport === 'desktop') {
        await page.goto(`/projetos/${fixture.projectId}`);
        await expect(page.getByRole('heading', { level: 1, name: names.project })).toBeVisible();
        await page.getByRole('button', { name: 'Apagar projeto', exact: true }).click();
      } else {
        await page.goto(boardUrl(fixture.cupolaId));
        await page.getByRole('button', { name: `Ações de ${names.project}` }).click();
        await page.getByRole('menuitem', { name: 'Apagar projeto' }).click();
      }

      const confirm = page.getByRole('alertdialog', { name: 'Apagar o projeto?' });
      await expect(confirm).toBeVisible();
      await expect(confirm).toContainText('voltam para Avulsas');
      await expect(confirm).toContainText('nota');
      await confirm.getByRole('button', { name: 'Apagar projeto' }).click();
      await expect(page.getByText('Projeto apagado').first()).toBeVisible();

      const afterDelete = await apiGet(page, '/api/v1/projects/tasks?limit=100');
      const deletedItems = afterDelete['items'];
      if (!isList(deletedItems)) throw new Error('GET /projects/tasks sem lista de itens.');
      const avulsa = deletedItems.find((item) => isRecord(item) && item['title'] === names.task);
      expect(isRecord(avulsa) ? avulsa['projectId'] : 'ausente').toBeNull();
      expect(isRecord(avulsa) ? avulsa['projectName'] : 'ausente').toBeNull();

      await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click();
      await expect(page.getByText('Projeto restaurado').first()).toBeVisible();
      await expect
        .poll(async () => {
          const response = await page.request.get(`/api/v1/projects/${fixture.projectId}`);
          return response.status();
        })
        .toBe(200);

      const afterUndo = await apiGet(page, '/api/v1/projects/tasks?limit=100');
      const restoredItems = afterUndo['items'];
      if (!isList(restoredItems)) throw new Error('GET /projects/tasks sem lista de itens.');
      const restored = restoredItems.find((item) => isRecord(item) && item['title'] === names.task);
      expect(isRecord(restored) ? restored['projectId'] : null).toBe(fixture.projectId);
    });

    test('cria a meta de fonte Projeto pela tela', async ({ page }) => {
      const names = namesOf(viewport);
      const fixture = await ensureProject(page, viewport);

      await page.goto('/metas/metas');
      await expect(page.getByRole('heading', { level: 1, name: 'Metas e Hábitos' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova meta' }).click();
      const dialog = page.getByRole('dialog', { name: 'Nova meta' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Título', { exact: true }).fill(names.goal);
      await dialog.getByLabel('Fonte do progresso', { exact: true }).selectOption('project');
      await dialog.getByLabel('Projeto', { exact: true }).selectOption({ label: names.project });
      await dialog.getByLabel('Valor inicial', { exact: true }).fill('0');
      await dialog.getByLabel('Valor alvo', { exact: true }).fill('10');
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText('Meta criada').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      const goalId = await goalIdByTitle(page, names.goal);
      const goal = await apiGet(page, `/api/v1/goals/${goalId}`);
      expect(goal['source']).toBe('project');
      expect(goal['unit']).toBe('tarefas');
      expect(goal['projectId']).toBe(fixture.projectId);
    });
  });
}

// O projeto `mobile` é o último da configuração: os fluxos rodam nele para não mexer no cofre
// que as capturas visuais veem (as baselines de `90` a `96` são do projeto `desktop`).
test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    'os fluxos criam cúpulas e projetos que mudariam as capturas visuais; a visão de ' +
      'computador roda aqui com viewport próprio.',
  );
});

test.describe('no celular (360 px)', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineFlows('mobile');
});

test.describe('no computador', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  defineFlows('desktop');
});
