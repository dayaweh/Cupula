import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { CHANGE_HEADERS } from '../support.ts';
import { expect, test } from './fixtures.ts';
import {
  addDays,
  apiCreate,
  apiGet,
  callApi,
  defaultCalendarId,
  escapeRegExp,
  idFrom,
  isList,
  isRecord,
  listNotifications,
  localDayInput,
  signIn,
  unique,
} from './helpers.ts';

type Viewport = 'desktop' | 'mobile';

interface Names {
  readonly homeCircle: string;
  readonly tempCircle: string;
  readonly helena: string;
  readonly tomas: string;
  readonly note: string;
  readonly mentionNote: string;
  readonly task: string;
  readonly event: string;
  readonly area: string;
  readonly tagA: string;
  readonly tagB: string;
}

function namesOf(viewport: Viewport): Names {
  return {
    homeCircle: unique('Vizinhança', viewport),
    tempCircle: unique('Bairro', viewport),
    helena: unique('Helena Prado', viewport),
    tomas: unique('Tomás Vieira', viewport),
    note: unique('Helena', viewport),
    mentionNote: unique('Almoço de sábado', viewport),
    task: unique('Ligar para a Helena', viewport),
    event: unique('Jantar na casa da Helena', viewport),
    area: unique('Casa', viewport),
    tagA: unique('Família próxima', viewport),
    tagB: unique('Trabalho antigo', viewport),
  };
}

interface CircleRow {
  readonly id: string;
  readonly name: string;
  readonly palette: string;
  readonly personCount: number;
}

function circleRows(body: unknown): CircleRow[] {
  if (!isRecord(body)) return [];
  const items = body['items'];
  if (!isList(items)) return [];
  const rows: CircleRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    const name = item['name'];
    const palette = item['palette'];
    if (typeof id !== 'string' || typeof name !== 'string' || typeof palette !== 'string') continue;
    rows.push({
      id,
      name,
      palette,
      personCount: typeof item['personCount'] === 'number' ? item['personCount'] : 0,
    });
  }
  return rows;
}

async function circlesOf(page: Page): Promise<CircleRow[]> {
  return circleRows(await apiGet(page, '/api/v1/circles'));
}

async function circleByName(page: Page, name: string): Promise<CircleRow | undefined> {
  return (await circlesOf(page)).find((row) => row.name === name);
}

async function ensureCircle(page: Page, name: string, palette: string): Promise<string> {
  const found = await circleByName(page, name);
  if (found !== undefined) return found.id;
  const created = await apiCreate(page, '/api/v1/circles', { name, palette });
  return idFrom(created, 'POST /circles');
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/u).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return `${first}${last}`.toLocaleUpperCase('pt-BR');
}

async function ensureTag(page: Page, name: string): Promise<string> {
  const body = await apiGet(page, '/api/v1/tags');
  const items = isRecord(body) ? body['items'] : undefined;
  if (isList(items)) {
    for (const item of items) {
      if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
        return item['id'];
      }
    }
  }
  const created = await apiCreate(page, '/api/v1/tags', { name });
  return idFrom(created, 'POST /tags');
}

async function ensureArea(page: Page, name: string): Promise<string> {
  const body = await apiGet(page, '/api/v1/life-areas');
  const items = isRecord(body) ? body['items'] : undefined;
  if (isList(items)) {
    for (const item of items) {
      if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
        return item['id'];
      }
    }
  }
  const created = await apiCreate(page, '/api/v1/life-areas', { name });
  return idFrom(created, 'POST /life-areas');
}

interface PersonRow {
  readonly id: string;
  readonly name: string;
  readonly revision: number;
}

function personRows(body: unknown): PersonRow[] {
  if (!isRecord(body)) return [];
  const items = body['items'];
  if (!isList(items)) return [];
  const rows: PersonRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    const name = item['name'];
    if (typeof id !== 'string' || typeof name !== 'string') continue;
    rows.push({ id, name, revision: typeof item['revision'] === 'number' ? item['revision'] : 1 });
  }
  return rows;
}

async function personByName(page: Page, name: string): Promise<PersonRow | undefined> {
  const body = await apiGet(page, `/api/v1/people?q=${encodeURIComponent(name)}&limit=50`);
  return personRows(body).find((row) => row.name === name);
}

async function ensurePerson(
  page: Page,
  name: string,
  input: Record<string, unknown> = {},
): Promise<PersonRow> {
  const found = await personByName(page, name);
  if (found !== undefined) return found;
  const created = await apiCreate(page, '/api/v1/people', { name, ...input });
  return {
    id: idFrom(created, 'POST /people'),
    name,
    revision: typeof created['revision'] === 'number' ? created['revision'] : 1,
  };
}

async function personDetail(page: Page, id: string): Promise<Record<string, unknown>> {
  return apiGet(page, `/api/v1/people/${encodeURIComponent(id)}`);
}

function numberField(body: Record<string, unknown>, key: string): number {
  const value = body[key];
  if (typeof value !== 'number') throw new Error(`Campo "${key}" ausente na pessoa.`);
  return value;
}

async function openCirclesDialog(page: Page): Promise<Locator> {
  await page.goto('/pessoas');
  await expect(page.getByRole('heading', { level: 1, name: 'Pessoas' })).toBeVisible();
  await page.getByRole('button', { name: 'Círculos', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Círculos' });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function createCircle(
  page: Page,
  dialog: Locator,
  name: string,
  palette: string,
): Promise<void> {
  await dialog.getByLabel('Novo círculo').fill(name);
  await dialog.getByLabel('Cor', { exact: true }).selectOption(palette);
  await dialog.getByRole('button', { name: 'Criar círculo' }).click();
  await expect(page.getByText('Círculo criado').first()).toBeVisible();
  await expect(dialog.getByLabel(`Nome do círculo ${name}`)).toHaveValue(name);
}

function quickCreateDialog(page: Page): Locator {
  return page.getByRole('dialog', { name: 'Nova pessoa' });
}

function saveStatus(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: /^(Salvo|Salvando…|Não salvo)$/ });
}

async function waitSaved(page: Page): Promise<void> {
  await expect(saveStatus(page)).toHaveText('Salvo', { timeout: 20_000 });
}

async function createNote(page: Page, title: string): Promise<Locator> {
  await page.goto('/anotacoes');
  await page.getByRole('button', { name: 'Criar nota' }).first().click();
  const titleField = page.getByLabel('Título da nota');
  await expect(titleField).toBeVisible();
  await titleField.fill(title);
  await titleField.press('Enter');
  const editor = page.getByRole('textbox', { name: title });
  await expect(editor).toBeVisible();
  return editor;
}

function defineFlows(viewport: Viewport): void {
  test.describe('Pessoas', () => {
    test.beforeEach(async ({ page }) => {
      await signIn(page);
    });

    test('cria o círculo Vizinhança, recolorir e apagar outro sem perder ninguém', async ({
      page,
      pageHealth,
    }) => {
      const names = namesOf(viewport);
      const dialog = await openCirclesDialog(page);
      await expect(dialog.getByLabel(`Nome do círculo ${names.homeCircle}`)).toHaveCount(0);

      await createCircle(page, dialog, names.homeCircle, 'teal');
      const home = await circleByName(page, names.homeCircle);
      expect(home?.palette).toBe('teal');

      await dialog.getByLabel('Cor de Trabalho').selectOption('green');
      await expect.poll(async () => (await circleByName(page, 'Trabalho'))?.palette).toBe('green');

      await createCircle(page, dialog, names.tempCircle, 'amber');

      await dialog.getByRole('button', { name: 'Fechar', exact: true }).click();
      await expect(dialog).toBeHidden();

      await page.getByRole('button', { name: 'Nova pessoa' }).click();
      const quick = quickCreateDialog(page);
      await expect(quick).toBeVisible();
      await quick.getByLabel('Nome', { exact: true }).fill(names.tomas);
      await quick.getByLabel('Círculo', { exact: true }).selectOption({ label: names.tempCircle });
      await quick.getByRole('button', { name: 'Criar pessoa' }).click();
      await expect(page.getByText('Pessoa criada').first()).toBeVisible();
      await expect(quick).toBeHidden();
      await expect(page.getByRole('article', { name: names.tomas })).toBeVisible();

      const temp = await circleByName(page, names.tempCircle);
      expect(temp?.personCount).toBe(1);

      await page.getByRole('button', { name: 'Círculos', exact: true }).click();
      const again = page.getByRole('dialog', { name: 'Círculos' });
      await expect(again).toBeVisible();
      await again.getByRole('button', { name: `Apagar ${names.tempCircle}` }).click();
      const confirm = page.getByRole('alertdialog', { name: `Apagar ${names.tempCircle}?` });
      await expect(confirm).toBeVisible();
      await expect(confirm).toContainText('1 pessoa sairá deste círculo; ela não será apagada.');
      await confirm.getByRole('button', { name: 'Apagar círculo' }).click();
      await expect(page.getByText('Círculo apagado').first()).toBeVisible();

      expect(await circleByName(page, names.tempCircle)).toBeUndefined();
      const tomas = await personByName(page, names.tomas);
      expect(tomas).toBeDefined();
      if (tomas !== undefined) {
        const detail = await personDetail(page, tomas.id);
        expect(detail['circles']).toEqual([]);
      }

      await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click();
      await expect(page.getByText('Ação desfeita').first()).toBeVisible();
      await expect
        .poll(async () => (await circleByName(page, names.tempCircle))?.personCount)
        .toBe(1);

      expect(pageHealth.cspViolations, 'violações de CSP em Círculos').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console em Círculos').toEqual([]);
    });

    test('cria a Helena com foto, círculos, tags, datas e cadência, e o Tomás sem foto', async ({
      page,
      pageHealth,
    }) => {
      const names = namesOf(viewport);
      const areaId = await ensureArea(page, names.area);
      const tagA = await ensureTag(page, names.tagA);
      const tagB = await ensureTag(page, names.tagB);
      const homeCircle = await ensureCircle(page, names.homeCircle, 'teal');
      const family = await circleByName(page, 'Família');
      if (family === undefined) throw new Error('O cofre não tem o círculo Família.');

      await page.goto('/pessoas');
      await expect(page.getByRole('heading', { level: 1, name: 'Pessoas' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova pessoa' }).click();
      const quick = page.getByRole('dialog', { name: 'Nova pessoa' });
      await expect(quick).toBeVisible();
      await quick.getByRole('button', { name: 'Mais campos' }).click();

      const form = page.getByRole('form', { name: 'Nova pessoa' });
      await expect(form).toBeVisible();
      await form.getByLabel('Nome', { exact: true }).fill(names.helena);
      await form.getByLabel('Apelido', { exact: true }).fill('Lena');
      await form.getByLabel('Empresa', { exact: true }).fill('Ateliê Prado');
      await form.getByLabel('Cargo', { exact: true }).fill('Ceramista');
      await form
        .getByLabel('Como nos conhecemos', { exact: true })
        .fill('Na feira da praça, numa manhã de sábado.');

      await form
        .getByLabel('Enviar foto')
        .setInputFiles(path.join(import.meta.dirname, 'fixtures', 'imagem-e2e.png'));
      const crop = page.getByRole('dialog', { name: 'Recortar foto' });
      await expect(crop).toBeVisible();
      await crop.getByRole('button', { name: 'Usar foto' }).click();
      await expect(crop).toBeHidden();

      await form.getByRole('button', { name: 'Adicionar e-mail' }).click();
      await form.getByRole('button', { name: 'Adicionar e-mail' }).click();
      await form.getByLabel('E-mail', { exact: true }).nth(0).fill('helena@exemplo.com');
      await form.getByLabel('E-mail', { exact: true }).nth(1).fill('helena.prado@trabalho.com');
      await form.getByLabel('Rótulo do e-mail', { exact: true }).nth(1).fill('Trabalho');

      await form.getByRole('button', { name: 'Adicionar telefone' }).click();
      await form.getByRole('button', { name: 'Adicionar telefone' }).click();
      await form.getByLabel('Telefone', { exact: true }).nth(0).fill('(11) 98765-4321');
      await form.getByLabel('Telefone', { exact: true }).nth(1).fill('(11) 3456-7890');
      await form.getByLabel('Rótulo do telefone', { exact: true }).nth(1).fill('Casa');

      await form.getByRole('button', { name: 'Adicionar rede' }).click();
      await form.getByLabel('Rótulo da rede', { exact: true }).fill('Instagram');
      await form
        .getByLabel('Link (http ou https)', { exact: true })
        .fill('https://instagram.com/helena');

      await form.getByLabel('Mês de nascimento', { exact: true }).selectOption('11');
      await form.getByLabel('Dia de nascimento', { exact: true }).selectOption('12');
      await form.getByLabel('Ano de nascimento', { exact: true }).fill('1992');

      await form.getByRole('button', { name: 'Adicionar data' }).click();
      await form.getByLabel('Rótulo da data', { exact: true }).fill('Casamento');
      await form.getByLabel('Mês', { exact: true }).selectOption('5');
      await form.getByLabel('Dia', { exact: true }).fill('3');
      await form.getByLabel('Ano (opcional)', { exact: true }).fill('2018');

      await form.getByLabel('Área da vida', { exact: true }).selectOption({ label: names.area });
      await form.getByLabel('Falar a cada N dias', { exact: true }).fill('30');
      await form.getByRole('checkbox', { name: 'Família', exact: true }).check();
      await form.getByRole('checkbox', { name: names.homeCircle, exact: true }).check();
      await form.getByRole('checkbox', { name: names.tagA, exact: true }).check();
      await form.getByRole('checkbox', { name: names.tagB, exact: true }).check();

      await form.getByRole('button', { name: 'Criar pessoa' }).click();
      await expect(page.getByText('Pessoa criada').first()).toBeVisible();
      await expect(form).toBeHidden();

      const row = page.getByRole('article', { name: names.helena });
      await expect(row).toBeVisible();
      await expect(row.getByText('Aniversário 12/11')).toBeVisible();
      await expect(row.getByText('Vence em 30 dias')).toBeVisible();
      await expect(row.getByText(names.homeCircle)).toBeVisible();

      const helena = await personByName(page, names.helena);
      expect(helena).toBeDefined();
      if (helena === undefined) return;
      const detail = await personDetail(page, helena.id);
      expect(detail['nickname']).toBe('Lena');
      expect(detail['company']).toBe('Ateliê Prado');
      expect(detail['role']).toBe('Ceramista');
      expect(detail['metWhere']).toBe('Na feira da praça, numa manhã de sábado.');
      expect(detail['birthday']).toEqual({ month: 11, day: 12, year: 1992 });
      expect(detail['contactEveryDays']).toBe(30);
      expect(detail['lifeAreaId']).toBe(areaId);
      expect(detail['photoFileId']).toEqual(expect.any(String));
      expect(detail['tagIds']).toEqual(expect.arrayContaining([tagA, tagB]));
      const circles = detail['circles'];
      if (!isList(circles)) throw new Error('Pessoa sem lista de círculos.');
      const circleIds = circles
        .filter((item): item is Record<string, unknown> => isRecord(item))
        .map((item) => item['id']);
      expect(circleIds).toEqual(expect.arrayContaining([family.id, homeCircle]));
      const dates = detail['dates'];
      expect(isList(dates) ? dates.length : 0).toBe(1);
      if (isList(dates) && isRecord(dates[0])) {
        expect(dates[0]['label']).toBe('Casamento');
        expect(dates[0]['month']).toBe(5);
        expect(dates[0]['day']).toBe(3);
        expect(dates[0]['year']).toBe(2018);
        expect(dates[0]['yearly']).toBe(true);
      }
      const emails = detail['emails'];
      expect(isList(emails) ? emails.length : 0).toBe(2);
      const phones = detail['phones'];
      expect(isList(phones) ? phones.length : 0).toBe(2);
      const links = detail['links'];
      expect(isList(links) ? links.length : 0).toBe(1);

      await row.getByRole('link', { name: names.helena }).click();
      await expect(page.getByRole('heading', { level: 1, name: names.helena })).toBeVisible();
      const avatar = page.getByRole('img', { name: names.helena }).first();
      await expect(avatar).toHaveAttribute('alt', names.helena);
      expect(await avatar.getAttribute('src')).toMatch(/^\/api\/v1\/files\//u);
      await expect(page.getByText('Aniversário 12/11 de 1992')).toBeVisible();
      await expect(page.getByText('Falar a cada 30 dias')).toBeVisible();
      await expect(page.getByText('Ateliê Prado · Ceramista')).toBeVisible();
      await expect(page.getByText(names.homeCircle, { exact: true }).first()).toBeVisible();
      await expect(page.getByText(names.tagA, { exact: true }).first()).toBeVisible();

      await ensurePerson(page, names.tomas);
      await page.goto('/pessoas');
      const tomasRow = page.getByRole('article', { name: names.tomas });
      await expect(tomasRow).toBeVisible();
      const initials = tomasRow.getByRole('img', { name: names.tomas });
      await expect(initials).toContainText(initialsOf(names.tomas));

      expect(pageHealth.cspViolations, 'violações de CSP no formulário').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console no formulário').toEqual([]);
    });

    test('liga a nota "Helena" e menciona a pessoa com @, achando a nota na aba', async ({
      page,
      pageHealth,
    }) => {
      const names = namesOf(viewport);
      const helena = await ensurePerson(page, names.helena);

      const noteEditor = await createNote(page, names.note);
      await noteEditor.click();
      await page.keyboard.type('Nossa história começa na feira.');
      await waitSaved(page);

      await page.goto(`/pessoas/${helena.id}`);
      await expect(page.getByRole('heading', { level: 1, name: names.helena })).toBeVisible();
      await page.getByRole('button', { name: 'Escolher nota', exact: true }).click();
      const picker = page.getByRole('dialog', { name: 'Ligar a uma nota' });
      await expect(picker).toBeVisible();
      await picker.getByLabel('Buscar nota').fill(names.note);
      await picker.getByRole('button', { name: names.note, exact: true }).click();
      await expect(picker).toBeHidden();
      await expect(page.getByRole('link', { name: 'Abrir nota' })).toBeVisible();

      await page.getByRole('tab', { name: 'Notas e menções' }).click();
      const notes = page.getByRole('region', { name: 'Notas e menções' });
      await expect(notes.getByText(names.note, { exact: true })).toBeVisible();

      const mentionEditor = await createNote(page, names.mentionNote);
      await mentionEditor.click();
      await page.keyboard.type('Almocei com @Hel');
      const suggestions = page.getByRole('listbox', { name: 'Sugestões de pessoas' });
      await expect(suggestions).toBeVisible();
      const option = suggestions.getByRole('option').filter({ hasText: names.helena }).first();
      await expect(option).toBeVisible();
      await option.click();
      const chip = page.getByRole('link', { name: `Abrir ${names.helena}`, exact: true });
      await expect(chip).toBeVisible();
      await page.keyboard.type(' e foi ótimo.');
      await waitSaved(page);

      await chip.click();
      await expect(page).toHaveURL(new RegExp(`/pessoas/${helena.id}$`, 'u'));
      await expect(page.getByRole('heading', { level: 1, name: names.helena })).toBeVisible();
      await page.getByRole('tab', { name: 'Notas e menções' }).click();
      const mentions = page.getByRole('region', { name: 'Notas e menções' });
      await expect(
        mentions.getByRole('link', { name: `Abrir ${names.mentionNote}`, exact: true }),
      ).toBeVisible();

      const fresh = unique(`Zefa ${viewport}`, 'nova');
      const newPersonEditor = await createNote(page, unique('Encontro com a Zefa', viewport));
      await newPersonEditor.click();
      await page.keyboard.type(`Conheci @${fresh}`);
      const createOption = page.getByRole('option', { name: `Criar pessoa "${fresh}"` });
      await expect(createOption).toBeVisible();
      await page.keyboard.press('Enter');
      const createDialog = page.getByRole('dialog', { name: 'Criar pessoa' });
      await expect(createDialog).toBeVisible();
      await expect(createDialog.getByLabel('Nome', { exact: true })).toHaveValue(fresh);
      await createDialog.getByRole('button', { name: 'Criar e mencionar' }).click();
      await expect(page.getByRole('link', { name: `Abrir ${fresh}`, exact: true })).toBeVisible();
      await waitSaved(page);
      expect(await personByName(page, fresh)).toBeDefined();

      expect(pageHealth.cspViolations, 'violações de CSP na menção').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console na menção').toEqual([]);
    });
    test('liga tarefa e evento às duas pessoas, e o evento passado vira encontro derivado', async ({
      page,
      pageHealth,
    }) => {
      const names = namesOf(viewport);
      const helena = await ensurePerson(page, names.helena);
      const tomas = await ensurePerson(page, names.tomas);
      const yesterday = addDays(localDayInput(), -1);

      await page.goto('/projetos/tarefas');
      await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova tarefa' }).click();
      const taskDialog = page.getByRole('dialog', { name: 'Nova tarefa' });
      await expect(taskDialog).toBeVisible();
      await taskDialog.getByLabel('Título', { exact: true }).fill(names.task);
      const taskPicker = taskDialog.getByLabel('Buscar pessoas para adicionar');
      await taskPicker.fill(names.helena);
      await taskDialog.getByRole('button', { name: names.helena }).click();
      await taskPicker.fill(names.tomas);
      await taskDialog.getByRole('button', { name: names.tomas }).click();
      await taskDialog.getByRole('button', { name: 'Salvar', exact: true }).click();
      await expect(page.getByText('Tarefa criada').first()).toBeVisible();
      await expect(taskDialog).toBeHidden();

      const tasksBody = await apiGet(page, '/api/v1/projects/tasks?limit=100');
      const taskItems = isRecord(tasksBody) ? tasksBody['items'] : undefined;
      let taskId = '';
      if (isList(taskItems)) {
        for (const item of taskItems) {
          if (isRecord(item) && item['title'] === names.task && typeof item['id'] === 'string') {
            taskId = item['id'];
          }
        }
      }
      expect(taskId).not.toBe('');
      const taskDetail = await apiGet(page, `/api/v1/tasks/${taskId}`);
      const taskPeople = taskDetail['people'];
      const taskPersonIds = isList(taskPeople)
        ? taskPeople
            .filter((item): item is Record<string, unknown> => isRecord(item))
            .map((item) => item['id'])
        : [];
      expect(taskPersonIds).toEqual(expect.arrayContaining([helena.id, tomas.id]));

      await page.goto(`/pessoas/${helena.id}`);
      const overview = page.getByRole('region', { name: 'Visão geral' });
      await expect(overview.getByText(names.task, { exact: true })).toBeVisible();
      const beforeComplete = await personDetail(page, helena.id);
      expect(beforeComplete['lastContactDay']).toBeNull();

      await callApi(page, 'POST', `/api/v1/tasks/${taskId}/complete`, {
        baseRevision: numberField(taskDetail, 'revision'),
      }).then((result) => {
        expect(result.status, `concluir tarefa: ${JSON.stringify(result.body)}`).toBe(200);
      });
      await page.reload();
      await expect(overview.getByText(names.task, { exact: true })).toHaveCount(0);
      const afterComplete = await personDetail(page, helena.id);
      expect(afterComplete['lastContactDay']).toBeNull();

      const day = `?view=agenda&data=${yesterday}`;
      await page.goto(`/calendario${day}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      await page.getByRole('button', { name: 'Novo evento' }).first().click();
      const eventDialog = page.getByRole('dialog', { name: 'Novo evento' });
      await expect(eventDialog).toBeVisible();
      await eventDialog.getByLabel('Título', { exact: true }).fill(names.event);
      await eventDialog.getByRole('checkbox', { name: 'Dia inteiro', exact: true }).check();
      await eventDialog.getByLabel('Data de início', { exact: true }).fill(yesterday);
      await eventDialog.getByLabel('Data de fim', { exact: true }).fill(yesterday);
      const eventPicker = eventDialog.getByLabel('Buscar pessoas para adicionar');
      await eventPicker.fill(names.helena);
      await eventDialog.getByRole('button', { name: names.helena }).click();
      await eventPicker.fill(names.tomas);
      await eventDialog.getByRole('button', { name: names.tomas }).click();
      await eventDialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText('Evento criado').first()).toBeVisible();
      await expect(eventDialog).toBeHidden();

      const from = Date.now() - 3 * 24 * 60 * 60_000;
      const to = Date.now() + 24 * 60 * 60_000;
      const eventsBody = await apiGet(
        page,
        `/api/v1/events?from=${String(from)}&to=${String(to)}&limit=50`,
      );
      const eventItems = isRecord(eventsBody) ? eventsBody['items'] : undefined;
      let eventId = '';
      if (isList(eventItems)) {
        for (const item of eventItems) {
          if (isRecord(item) && item['title'] === names.event && typeof item['id'] === 'string') {
            eventId = item['id'];
          }
        }
      }
      expect(eventId).not.toBe('');
      const eventDetail = await apiGet(page, `/api/v1/events/${eventId}?from=${from}&to=${to}`);
      const eventPeople = eventDetail['people'];
      const eventPersonIds = isList(eventPeople)
        ? eventPeople
            .filter((item): item is Record<string, unknown> => isRecord(item))
            .map((item) => item['id'])
        : [];
      expect(eventPersonIds).toEqual(expect.arrayContaining([helena.id, tomas.id]));

      await page.goto(`/pessoas/${helena.id}?aba=interacoes`);
      const interactions = page.getByRole('region', { name: 'Interações' });
      await expect(interactions.getByText('Do calendário').first()).toBeVisible();
      await expect(interactions.getByText(names.event, { exact: true })).toBeVisible();
      const afterEvent = await personDetail(page, helena.id);
      expect(afterEvent['lastContactDay']).toBe(yesterday);
      const interactionsBody = await apiGet(
        page,
        `/api/v1/people/${helena.id}/interactions?limit=50`,
      );
      const interactionItems = isRecord(interactionsBody) ? interactionsBody['items'] : undefined;
      expect(isList(interactionItems) ? interactionItems.length : 0).toBe(1);
      if (isList(interactionItems) && isRecord(interactionItems[0])) {
        expect(interactionItems[0]['derived']).toBe(true);
        expect(interactionItems[0]['occurredOn']).toBe(yesterday);
      }

      expect(pageHealth.cspViolations, 'violações de CSP em tarefa e evento').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console em tarefa e evento').toEqual([]);
    });
    test('registra interação, liga a cadência, vê em A contatar e na Início, contata, adia e o sino avisa', async ({
      page,
      pageHealth,
    }) => {
      test.setTimeout(180_000);
      const contactName = unique('Helena Para Contatar', viewport);
      const helena = await ensurePerson(page, contactName);
      const daysAgo = addDays(localDayInput(), -40);

      await page.goto(`/pessoas/${helena.id}?aba=interacoes`);
      const interactions = page.getByRole('region', { name: 'Interações' });
      await expect(
        interactions.getByRole('heading', { name: 'Registrar interação' }),
      ).toBeVisible();
      await interactions.getByLabel('Tipo', { exact: true }).selectOption('call');
      await interactions.getByLabel('Data', { exact: true }).fill(daysAgo);
      await interactions
        .getByLabel('Nota curta', { exact: true })
        .fill('Conversa longa sobre a mudança.');
      await interactions.getByRole('button', { name: 'Registrar', exact: true }).click();
      await expect(page.getByText('Interação registrada').first()).toBeVisible();
      await expect(interactions.getByText('Conversa longa sobre a mudança.')).toBeVisible();

      await page.getByRole('button', { name: 'Editar', exact: true }).click();
      const form = page.getByRole('form', { name: 'Editar pessoa' });
      await expect(form).toBeVisible();
      await form.getByLabel('Falar a cada N dias', { exact: true }).fill('30');
      const birthdayDay = addDays(localDayInput(), 3);
      const birthMonth = String(Number(birthdayDay.slice(5, 7)));
      const birthDayOfMonth = String(Number(birthdayDay.slice(8, 10)));
      await form.getByLabel('Mês de nascimento', { exact: true }).selectOption(birthMonth);
      await form.getByLabel('Dia de nascimento', { exact: true }).selectOption(birthDayOfMonth);
      await form.getByLabel('Ano de nascimento', { exact: true }).fill('1992');
      await form.getByRole('button', { name: 'Salvar pessoa' }).click();
      await expect(page.getByText('Pessoa salva').first()).toBeVisible();
      await expect(form).toBeHidden();

      const due = await personDetail(page, helena.id);
      expect(due['lastContactDay']).toBe(daysAgo);
      expect(due['nextDueDay']).toBe(addDays(daysAgo, 30));
      expect(due['isDue']).toBe(true);

      await page.goto(`/pessoas/aniversarios?mes=${birthMonth}`);
      const birthdays = page.getByRole('region', { name: 'Aniversários' });
      const birthdayItem = birthdays.getByRole('article', { name: contactName });
      await expect(birthdayItem).toBeVisible();
      const birthdayLabel = `${birthDayOfMonth.padStart(2, '0')}/${birthMonth.padStart(2, '0')}`;
      await expect(birthdayItem.getByText(birthdayLabel, { exact: true })).toBeVisible();
      await expect(birthdayItem.getByText('Faltam 3 dias')).toBeVisible();

      await page.goto(`/calendario?view=agenda&data=${birthdayDay}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      await expect(
        page.getByRole('button', {
          name: new RegExp(
            `^dia inteiro, ${escapeRegExp(contactName)} · \\d+ anos, aniversário$`,
            'u',
          ),
        }),
      ).toBeVisible();

      await page.goto('/pessoas/a-contatar');
      const toContact = page.getByRole('region', { name: 'Pessoas a contatar' });
      const card = toContact.getByRole('article', { name: contactName });
      await expect(card).toBeVisible();
      await expect(card.getByText('Sem contato há 40 dias')).toBeVisible();
      await expect(card.getByText('Atrasada há 10 dias')).toBeVisible();

      await page.goto('/');
      const homeCard = page.getByRole('region', { name: 'Pessoas', exact: true });
      await expect(homeCard).toBeVisible();
      await expect(homeCard.getByRole('heading', { name: 'Aniversários próximos' })).toBeVisible();
      await expect(homeCard.getByRole('heading', { name: 'A contatar' })).toBeVisible();
      await expect(homeCard.getByText(contactName, { exact: true }).first()).toBeVisible();

      await homeCard.getByRole('button', { name: `Falei com ela, ${contactName}` }).click();
      await expect(page.getByText(`Falei com ${contactName}`).first()).toBeVisible();
      const contacted = await personDetail(page, helena.id);
      expect(contacted['lastContactDay']).toBe(localDayInput());
      expect(contacted['nextDueDay']).toBe(addDays(localDayInput(), 30));
      expect(contacted['isDue']).toBe(false);

      await page.goto('/pessoas/a-contatar');
      await expect(
        page.getByRole('region', { name: 'Pessoas a contatar' }).getByRole('article', {
          name: contactName,
        }),
      ).toHaveCount(0);

      await page.goto(`/pessoas/${helena.id}`);
      await page.getByRole('button', { name: `Adiar contato com ${contactName}` }).click();
      await page.getByRole('menuitem', { name: '3 dias', exact: true }).click();
      await expect(page.getByText(`Contato com ${contactName} adiado`).first()).toBeVisible();
      const snoozed = await personDetail(page, helena.id);
      expect(snoozed['nextDueDay']).toBe(addDays(localDayInput(), 30));
      expect(snoozed['cadence']).toMatchObject({ snoozedUntil: addDays(localDayInput(), 30) });

      await page.getByRole('button', { name: 'Editar', exact: true }).click();
      const again = page.getByRole('form', { name: 'Editar pessoa' });
      await again.getByLabel('Falar a cada N dias', { exact: true }).fill('1');
      await again.getByRole('button', { name: 'Salvar pessoa' }).click();
      await expect(page.getByText('Pessoa salva').first()).toBeVisible();
      await expect(again).toBeHidden();

      await page.getByRole('button', { name: `Adiar contato com ${contactName}` }).click();
      await page.getByRole('menuitem', { name: '3 dias', exact: true }).click();
      await expect(page.getByText('Vence em 3 dias').first()).toBeVisible();
      const resnoozed = await personDetail(page, helena.id);
      expect(resnoozed['nextDueDay']).toBe(addDays(localDayInput(), 3));

      const created = await callApi(page, 'POST', '/api/v1/reminders', {
        title: `Falar com ${contactName}`,
        dueAt: Date.now() - 60_000,
        entityType: 'person',
        entityId: helena.id,
      });
      expect(created.status, JSON.stringify(created.body)).toBe(201);
      await expect
        .poll(
          async () => {
            const items = await listNotifications(page, 100);
            return items.filter((item) => item.title === `Falar com ${contactName}`).length;
          },
          { timeout: 150_000, intervals: [1_000] },
        )
        .toBe(1);

      expect(pageHealth.cspViolations, 'violações de CSP na cadência').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console na cadência').toEqual([]);
    });
    test('acha a pessoa no Ctrl+K só pelos dígitos do telefone e abre o detalhe', async ({
      page,
      pageHealth,
    }) => {
      const names = namesOf(viewport);
      const helena = await ensurePerson(page, names.helena);
      const current = await personDetail(page, helena.id);
      await callApi(page, 'PATCH', `/api/v1/people/${helena.id}`, {
        baseRevision: numberField(current, 'revision'),
        phones: [{ label: 'Celular', number: '(11) 98765-4321' }],
      }).then((result) => {
        expect(result.status, JSON.stringify(result.body)).toBe(200);
      });
      await expect
        .poll(async () => {
          const response = await page.request.get('/api/v1/search?q=98765&limit=20');
          if (!response.ok()) return 0;
          const body: unknown = await response.json();
          if (!isRecord(body) || !isList(body['items'])) return 0;
          return body['items'].filter((item) => isRecord(item) && item['entityType'] === 'person')
            .length;
        })
        .toBeGreaterThan(0);

      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
      ).toBeVisible();
      await page.keyboard.press('Control+k');
      const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
      await expect(palette).toBeVisible();
      const search = palette.getByPlaceholder('Para onde vamos?');
      await expect(search).toBeFocused();
      await search.fill('98765');
      const option = palette
        .getByRole('option')
        .filter({ hasText: names.helena })
        .filter({ hasText: 'Pessoa' })
        .first();
      await expect(option).toBeVisible();
      await option.click();
      await expect(page).toHaveURL(new RegExp(`/pessoas/${helena.id}$`, 'u'));
      await expect(page.getByRole('heading', { level: 1, name: names.helena })).toBeVisible();

      expect(pageHealth.cspViolations, 'violações de CSP no Ctrl+K').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console no Ctrl+K').toEqual([]);
    });
    test('exporta pela tela, importa com duplicado pulado, cria mesmo assim e desfaz o lote', async ({
      page,
      pageHealth,
    }) => {
      const names = namesOf(viewport);
      const helena = await ensurePerson(page, names.helena);
      const email = `duplicada.${viewport}@exemplo.com`;
      const phone = '(11) 98765-4321';
      const current = await personDetail(page, helena.id);
      const patched = await callApi(page, 'PATCH', `/api/v1/people/${helena.id}`, {
        baseRevision: numberField(current, 'revision'),
        emails: [{ label: 'Pessoal', address: email }],
        phones: [{ label: 'Celular', number: phone }],
        birthday: { month: 11, day: 12, year: 1992 },
      });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);

      await page.goto('/pessoas');
      await expect(page.getByRole('heading', { level: 1, name: 'Pessoas' })).toBeVisible();
      await page.getByRole('button', { name: 'Importar e exportar contatos' }).click();
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('menuitem', { name: 'Exportar todas as pessoas (.vcf)' }).click();
      const download = await downloadPromise;
      expect(download.suggestedFilename()).toBe('pessoas.vcf');
      const downloadedPath = await download.path();
      const exported = readFileSync(downloadedPath, 'utf8');
      const lines = exported.replace(/\r\n[ \t]/gu, '').split(/\r\n|\n|\r/u);
      expect(lines).toContain('BEGIN:VCARD');
      expect(lines).toContain(`FN:${names.helena}`);
      expect(lines).toContain(`EMAIL;TYPE=Pessoal:${email}`);
      expect(lines).toContain(`TEL;TYPE=Celular:${phone}`);
      expect(lines).toContain('BDAY:1992-11-12');
      await expect(page.getByText('Exportação pronta').first()).toBeVisible();
      await expect(page.getByRole('menu')).toBeHidden();

      const photo = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 64;
        const context = canvas.getContext('2d');
        if (context === null) return '';
        context.fillStyle = '#b06a4a';
        context.fillRect(0, 0, 64, 64);
        return canvas.toDataURL('image/png').split(',')[1] ?? '';
      });
      expect(photo.length).toBeGreaterThan(0);
      const nina = unique('Nina Ribeiro', viewport);
      const repeated = unique('Helena repetida', viewport);
      const cards = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${nina}`,
        `EMAIL;TYPE=INTERNET:nina.${viewport}@exemplo.com`,
        `TEL;TYPE=CELL:+55 11 91234-5678`,
        `PHOTO;ENCODING=b;TYPE=PNG:${photo}`,
        'END:VCARD',
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${repeated}`,
        `EMAIL:${email}`,
        'END:VCARD',
        '',
      ];
      const cardPath = path.join(
        os.tmpdir(),
        `cupula-pessoas-${viewport}-${String(Date.now())}.vcf`,
      );
      writeFileSync(cardPath, cards.join('\r\n'), 'utf8');

      const importTrigger = page.getByRole('button', { name: 'Importar e exportar contatos' });
      await importTrigger.click();
      if (!(await page.getByRole('menu').isVisible())) {
        await importTrigger.click();
      }
      await expect(page.getByRole('menu')).toBeVisible();
      await page.getByRole('menuitem', { name: 'Importar contatos (.vcf)' }).click();
      let dialog = page.getByRole('dialog', { name: 'Importar contatos' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Arquivo .vcf').setInputFiles(cardPath);
      await dialog.getByRole('button', { name: 'Ver prévia' }).click();
      await expect(
        dialog.getByText('2 cartões · 1 duplicado · nenhum erro · nenhuma foto ignorada'),
      ).toBeVisible();
      await expect(dialog.getByText('Foto será importada')).toBeVisible();
      await expect(dialog.getByText(`Duplicado: mesmo e-mail de ${names.helena}`)).toBeVisible();
      await expect(dialog.getByLabel(/^Importar a linha \d+$/u)).toBeChecked();
      await expect(dialog.getByLabel(/^Criar mesmo assim a linha \d+$/u)).not.toBeChecked();

      await dialog.getByRole('button', { name: 'Importar 1 contato' }).click();
      await expect(page.getByText('Contatos importados').first()).toBeVisible();
      dialog = page.getByRole('dialog', { name: 'Importar contatos' });
      await expect(dialog).toBeHidden();
      await expect(page.getByRole('article', { name: nina })).toBeVisible();
      const imported = await personByName(page, nina);
      expect(imported).toBeDefined();
      if (imported !== undefined) {
        const detail = await personDetail(page, imported.id);
        expect(detail['photoFileId']).toEqual(expect.any(String));
        expect(detail['importBatchId']).toEqual(expect.any(String));
      }
      expect(await personByName(page, repeated)).toBeUndefined();

      await page.getByRole('button', { name: 'Desfazer', exact: true }).last().click();
      await expect(page.getByText('Lote desfeito').first()).toBeVisible();
      await expect(page.getByRole('article', { name: nina })).toHaveCount(0);
      expect(await personByName(page, nina)).toBeUndefined();

      await page.getByRole('button', { name: 'Importar e exportar contatos' }).click();
      await page.getByRole('menuitem', { name: 'Importar contatos (.vcf)' }).click();
      dialog = page.getByRole('dialog', { name: 'Importar contatos' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Arquivo .vcf').setInputFiles(cardPath);
      await dialog.getByRole('button', { name: 'Ver prévia' }).click();
      await expect(dialog.getByText('1 de 2 marcados para importar')).toBeVisible();
      await dialog.getByLabel(/^Criar mesmo assim a linha \d+$/u).click();
      await expect(dialog.getByText('2 de 2 marcados para importar')).toBeVisible();
      await dialog.getByRole('button', { name: 'Importar 2 contatos' }).click();
      await expect(page.getByText('Contatos importados').last()).toBeVisible();
      await expect(page.getByRole('article', { name: nina })).toBeVisible();
      await expect(page.getByRole('article', { name: repeated })).toBeVisible();
      expect(await personByName(page, repeated)).toBeDefined();

      await page.getByRole('button', { name: 'Desfazer', exact: true }).last().click();
      await expect(page.getByText('Lote desfeito').last()).toBeVisible();
      await expect(page.getByRole('article', { name: nina })).toHaveCount(0);
      await expect(page.getByRole('article', { name: repeated })).toHaveCount(0);
      expect(await personByName(page, repeated)).toBeUndefined();

      expect(pageHealth.cspViolations, 'violações de CSP no vCard').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console no vCard').toEqual([]);
    });
    test('apaga a pessoa com o diálogo de impacto, a menção vira texto e o desfazer devolve tudo', async ({
      page,
    }) => {
      const cspViolations: string[] = [];
      const pageErrors: string[] = [];
      page.on('console', (message) => {
        if (message.type() !== 'error') return;
        if (
          /content security policy|refused to (load|apply|execute|connect)/iu.test(message.text())
        ) {
          cspViolations.push(message.text());
        }
      });
      page.on('pageerror', (error) => {
        pageErrors.push(error.message);
      });
      const nina = unique('Nina Excluída', viewport);
      const noteTitle = unique('Lembranças da Nina', viewport);
      const taskTitle = unique('Devolver o livro da Nina', viewport);
      const eventTitle = unique('Café com a Nina', viewport);
      const today = localDayInput();

      const created = await apiCreate(page, '/api/v1/people', {
        name: nina,
        nickname: 'Ni',
        birthday: { month: 3, day: 8, year: 1990 },
      });
      const personId = idFrom(created, 'POST /people');
      const photoBase64 = await page.evaluate(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 96;
        canvas.height = 96;
        const context = canvas.getContext('2d');
        if (context === null) return '';
        context.fillStyle = '#4a7ab0';
        context.fillRect(0, 0, 96, 96);
        return canvas.toDataURL('image/png').split(',')[1] ?? '';
      });
      const photoResponse = await page.request.put(`/api/v1/people/${personId}/photo`, {
        headers: CHANGE_HEADERS,
        multipart: {
          file: {
            name: 'foto.png',
            mimeType: 'image/png',
            buffer: Buffer.from(photoBase64, 'base64'),
          },
          baseRevision: String(numberField(created, 'revision')),
        },
      });
      expect(photoResponse.status(), await photoResponse.text()).toBe(200);

      const pageCreated = await apiCreate(page, '/api/v1/pages', {
        title: noteTitle,
        icon: '📝',
      });
      const noteId = idFrom(pageCreated, 'POST /pages');
      const noteDetail = await apiGet(page, `/api/v1/pages/${noteId}`);
      const noteDoc = {
        type: 'doc',
        attrs: { version: 1 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: crypto.randomUUID() },
            content: [
              { type: 'text', text: 'Almocei com ' },
              { type: 'personMention', attrs: { personId, name: nina } },
              { type: 'text', text: ' ontem.' },
            ],
          },
        ],
      };
      const savedNote = await callApi(page, 'PATCH', `/api/v1/pages/${noteId}/content`, {
        baseRevision: numberField(noteDetail, 'revision'),
        doc: noteDoc,
      });
      expect(savedNote.status, JSON.stringify(savedNote.body)).toBe(200);
      const notesBody = await apiGet(page, `/api/v1/people/${personId}/notes?limit=10`);
      expect(isList(notesBody['items']) ? notesBody['items'].length : 0).toBe(1);

      const linked = await callApi(page, 'PUT', `/api/v1/people/${personId}/note`, {
        pageId: noteId,
        baseRevision: numberField(await personDetail(page, personId), 'revision'),
      });
      expect(linked.status, JSON.stringify(linked.body)).toBe(200);

      const task = await apiCreate(page, '/api/v1/tasks', {
        title: taskTitle,
        personIds: [personId],
      });
      const taskId = idFrom(task, 'POST /tasks');
      const calendarId = await defaultCalendarId(page);
      const event = await apiCreate(page, '/api/v1/events', {
        calendarId,
        title: eventTitle,
        allDay: true,
        startDate: today,
        endDate: today,
        timeZone: 'America/Sao_Paulo',
        personIds: [personId],
      });
      const eventId = idFrom(event, 'POST /events');
      const interaction = await apiCreate(page, `/api/v1/people/${personId}/interactions`, {
        kind: 'meeting',
        occurredOn: today,
        summary: 'Café na esquina.',
      });
      expect(interaction['id']).toEqual(expect.any(String));

      const impact = await apiGet(page, `/api/v1/people/${personId}/impact`);
      expect(impact).toMatchObject({ mentions: 1, notes: 1, events: 1, tasks: 1, interactions: 1 });

      await page.goto(`/pessoas/${personId}`);
      await expect(page.getByRole('heading', { level: 1, name: nina })).toBeVisible();
      await page.getByRole('button', { name: 'Apagar pessoa', exact: true }).click();
      const confirm = page.getByRole('alertdialog', { name: `Apagar ${nina}?` });
      await expect(confirm).toBeVisible();
      await expect(confirm.getByText('1 menção em 1 nota vira texto simples.')).toBeVisible();
      await expect(confirm.getByText('1 evento será desvinculado.')).toBeVisible();
      await expect(confirm.getByText('1 tarefa será desvinculada.')).toBeVisible();
      await expect(confirm.getByText('1 interação será apagada.')).toBeVisible();
      await expect(confirm.getByText('A nota ligada continua, sem vínculo.')).toBeVisible();
      await confirm.getByRole('button', { name: 'Apagar pessoa' }).click();
      await expect(page.getByText('Pessoa apagada').first()).toBeVisible();
      await expect(page).toHaveURL(new RegExp('/pessoas$', 'u'));

      const gone = await page.request.get(`/api/v1/people/${personId}`);
      expect(gone.status()).toBe(404);
      const deletedTask = await apiGet(page, `/api/v1/tasks/${taskId}`);
      expect(deletedTask['people']).toEqual([]);
      const deletedEvent = await apiGet(
        page,
        `/api/v1/events/${eventId}?from=${String(Date.now() - 86_400_000)}&to=${String(
          Date.now() + 86_400_000,
        )}`,
      );
      expect(deletedEvent['people']).toEqual([]);
      const trashNote = await apiGet(page, `/api/v1/pages/${noteId}`);
      expect(JSON.stringify(trashNote['doc'])).toContain(personId);
      const resolved = await apiGet(page, `/api/v1/pages/${noteId}/mentions`);
      const resolvedItems = resolved['items'];
      if (!isList(resolvedItems) || !isRecord(resolvedItems[0])) {
        throw new Error('GET /pages/:id/mentions sem a menção.');
      }
      expect(resolvedItems[0]['deleted']).toBe(true);
      const resave = await callApi(page, 'PATCH', `/api/v1/pages/${noteId}/content`, {
        baseRevision: numberField(trashNote, 'revision'),
        doc: trashNote['doc'],
      });
      expect(resave.status, JSON.stringify(resave.body)).toBe(200);

      await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click();
      await expect(page.getByText('Ação desfeita').first()).toBeVisible();
      const restored = await personDetail(page, personId);
      expect(restored['photoFileId']).toEqual(expect.any(String));
      expect(restored['nickname']).toBe('Ni');
      const restoredPage = restored['page'];
      expect(isRecord(restoredPage) ? restoredPage['id'] : null).toBe(noteId);
      const counters = restored['counters'];
      expect(isRecord(counters) ? counters['mentions'] : null).toBe(1);
      expect(isRecord(counters) ? counters['interactions'] : null).toBe(1);

      const restoredMentions = await apiGet(page, `/api/v1/pages/${noteId}/mentions`);
      const restoredItems = restoredMentions['items'];
      if (!isList(restoredItems) || !isRecord(restoredItems[0])) {
        throw new Error('Menção não voltou depois do desfazer.');
      }
      expect(restoredItems[0]['deleted']).toBe(false);

      await page.goto(`/anotacoes/${noteId}`);
      const editor = page.getByRole('textbox', { name: noteTitle });
      await expect(editor).toContainText(nina);
      await expect(page.getByRole('link', { name: `Abrir ${nina}`, exact: true })).toBeVisible();

      expect(cspViolations, 'violações de CSP na exclusão').toEqual([]);
      expect(pageErrors, 'erros de JavaScript na exclusão').toEqual([]);
    });
  });
}

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    'os fluxos criam pessoas e atividades; a visão de computador roda aqui com viewport próprio.',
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
