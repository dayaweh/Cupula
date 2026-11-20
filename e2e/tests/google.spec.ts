import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { startGoogleFakeServer } from '../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../test-support/google-fake-server.ts';
import { expect, test } from './fixtures.ts';
import { freezeClockAt, isList, isRecord, localDayInput } from './helpers.ts';
import { CHANGE_HEADERS, PASSWORD } from '../support.ts';

const FAKE_PORT = 4452;
const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
const WEB_DIST = path.join(REPO_ROOT, 'apps', 'web', 'dist');
const TIME_ZONE = 'America/Sao_Paulo';
const DAY_MS = 24 * 60 * 60_000;

const PRIMARY_ID = 'pessoal.cupula@exemplo.com';
const WORK_ID = 'trabalho.cupula@exemplo.com';
const SHARED_ID = 'equipe.cupula@exemplo.com';

const CONSULTA = 'Consulta médica';
const CONFLITO = 'Reunião de conflito';
const SERIES = 'Standup semanal';

const CONSULTA_REMOTA = 'Consulta médica (remarcada)';
const CONFLITO_LOCAL = `${CONFLITO} (Cúpula)`;
const CONFLITO_REMOTO = `${CONFLITO} (Google)`;

let fake: GoogleFakeServer | null = null;
let today = '';
let seriesId = '';
let consultaId = '';
let conflitoId = '';

function server(): GoogleFakeServer {
  if (fake === null) throw new Error('O servidor falso do Google não foi iniciado neste projeto.');
  return fake;
}

function instantOf(day: string, time: string): number {
  return Date.parse(`${day}T${time}:00-03:00`);
}

function isoAt(day: string, time: string): string {
  return new Date(instantOf(day, time)).toISOString();
}

function addDays(day: string, amount: number): string {
  const parts = day.split('-');
  const date = new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  );
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

function weekdayCode(day: string): string {
  const parts = day.split('-');
  const weekday = new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  ).getUTCDay();
  const codes = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;
  return codes[weekday] ?? 'MO';
}

function compactUtc(instant: number): string {
  return new Date(instant)
    .toISOString()
    .replace(/[-:]/gu, '')
    .replace(/\.\d{3}Z$/u, 'Z');
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

async function openVault(page: Page): Promise<void> {
  const status = await page.request.get('/api/v1/status');
  const body: unknown = await status.json();
  const state = isRecord(body) && typeof body['state'] === 'string' ? body['state'] : '';
  const response = await page.request.post(
    state === 'uninitialized' ? '/api/v1/auth/setup' : '/api/v1/auth/login',
    { headers: CHANGE_HEADERS, data: { password: PASSWORD } },
  );
  expect(response.ok(), `abertura do cofre falhou (${response.status()})`).toBe(true);
}

function googleCard(page: Page) {
  return page.getByRole('group', { name: 'Google Calendar' });
}

function statusLine(page: Page) {
  return page.getByRole('status', { name: 'Status da sincronização' });
}

let lastManualSyncAt = 0;

async function waitForSyncWindow(page: Page): Promise<void> {
  const remaining = lastManualSyncAt + 10_500 - Date.now();
  if (remaining > 0) await page.waitForTimeout(remaining);
}

async function syncNowFromSettings(page: Page): Promise<void> {
  await page.goto('/configuracoes/integracoes');
  const button = googleCard(page).getByRole('button', { name: 'Sincronizar agora' });
  await expect(button).toBeEnabled();

  for (let attempt = 0; attempt < 3; attempt += 1) {
    await waitForSyncWindow(page);
    const responsePromise = page.waitForResponse(
      (candidate) =>
        candidate.url().endsWith('/api/v1/integrations/google/sync') &&
        candidate.request().method() === 'POST',
    );
    await button.click();
    lastManualSyncAt = Date.now();
    const response = await responsePromise;
    if (response.status() === 200) {
      await expect(page.getByText('Sincronização concluída').first()).toBeVisible();
      return;
    }
    if (response.status() !== 429) {
      throw new Error(`POST /integrations/google/sync respondeu ${response.status()}`);
    }
    const body: unknown = await response.json().catch(() => null);
    const error = isRecord(body) ? body['error'] : undefined;
    const details = isRecord(error) ? error['details'] : undefined;
    const raw = isRecord(details) ? details['retryAfterMs'] : undefined;
    const retryAfterMs = typeof raw === 'number' ? raw : 10_500;
    await page.waitForTimeout(retryAfterMs + 250);
    lastManualSyncAt = 0;
  }
  throw new Error('A sincronização não passou da trava de 10 s.');
}

async function openCalendar(
  page: Page,
  view: 'month' | 'week' | 'day' | 'agenda',
  day: string,
): Promise<void> {
  await page.goto(`/calendario?view=${view}&data=${day}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Agenda' })).toBeVisible();
}

function feedItem(page: Page, title: string) {
  return page.getByRole('button', { name: new RegExp(escapeRegExp(title)) });
}

async function feedTitles(page: Page, from: number, to: number): Promise<string[]> {
  const response = await page.request.get(
    `/api/v1/agenda/feed?from=${String(from)}&to=${String(to)}&sources=events&limit=100`,
  );
  expect(response.ok(), 'GET /agenda/feed falhou').toBe(true);
  const body: unknown = await response.json();
  if (!isRecord(body)) return [];
  const items = body['items'];
  if (!isList(items)) return [];
  const titles: string[] = [];
  for (const item of items) {
    if (isRecord(item) && typeof item['title'] === 'string') titles.push(item['title']);
  }
  return titles;
}

async function chooseScope(page: Page, scope: 'Só este' | 'Este e os próximos' | 'Todos') {
  const dialog = page.getByRole('alertdialog', { name: 'Apagar da repetição' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: new RegExp(`^${scope}`) }).check();
  await dialog.getByRole('button', { name: 'Apagar' }).click();
}

function fakeAccessToken(): string {
  const access = server().getTokens().access;
  const token = access.at(-1);
  if (token === undefined) throw new Error('O servidor falso não tem token de acesso emitido.');
  return token;
}

async function patchRemote(
  calendarId: string,
  eventId: string,
  patch: Record<string, string>,
): Promise<void> {
  const response = await fetch(
    `${server().endpoints.api}/calendars/${encodeURIComponent(
      calendarId,
    )}/events/${encodeURIComponent(eventId)}`,
    {
      method: 'PATCH',
      headers: {
        authorization: `Bearer ${fakeAccessToken()}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(patch),
    },
  );
  expect(response.status, 'PATCH no servidor falso').toBe(200);
  await response.text();
}

async function startFixtureServer(): Promise<void> {
  const started = await startGoogleFakeServer({ port: FAKE_PORT });
  fake = started;
  started.setNow(Date.now());

  started.addCalendar({
    id: PRIMARY_ID,
    summary: 'Pessoal QA',
    primary: true,
    backgroundColor: '#039be5',
  });
  started.addCalendar({ id: WORK_ID, summary: 'Trabalho QA', backgroundColor: '#f6bf26' });
  started.addCalendar({
    id: SHARED_ID,
    summary: 'Equipe compartilhada',
    accessRole: 'writer',
    backgroundColor: '#7cb342',
  });

  today = localDayInput();

  const consulta = started.addEvent(PRIMARY_ID, {
    summary: CONSULTA,
    location: 'Clínica do Centro',
    start: { dateTime: isoAt(today, '10:00'), timeZone: TIME_ZONE },
    end: { dateTime: isoAt(today, '11:00'), timeZone: TIME_ZONE },
  });
  consultaId = consulta.id;

  const conflito = started.addEvent(WORK_ID, {
    summary: CONFLITO,
    start: { dateTime: isoAt(today, '15:00'), timeZone: TIME_ZONE },
    end: { dateTime: isoAt(today, '16:00'), timeZone: TIME_ZONE },
  });
  conflitoId = conflito.id;

  const series = started.addSeries(WORK_ID, {
    summary: SERIES,
    start: { dateTime: isoAt(today, '09:00'), timeZone: TIME_ZONE },
    end: { dateTime: isoAt(today, '09:15'), timeZone: TIME_ZONE },
    recurrence: [`RRULE:FREQ=WEEKLY;BYDAY=${weekdayCode(today)};COUNT=8`],
  });
  seriesId = series.id;
}

test.use({ externalHosts: ['127.0.0.1'] });

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'desktop',
    'o fluxo cria eventos e sincroniza: roda uma vez, na visão de 1280 px.',
  );
});

test.beforeAll(async ({}, testInfo) => {
  if (testInfo.project.name !== 'desktop') return;
  await startFixtureServer();
});

test.afterAll(async ({}, testInfo) => {
  if (testInfo.project.name !== 'desktop') return;
  await fake?.close();
  fake = null;
});

test('S28 — nenhum arquivo de apps/web/dist cita o Google', () => {
  const files: string[] = [];
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory)) {
      const absolute = path.join(directory, entry);
      if (statSync(absolute).isDirectory()) walk(absolute);
      else files.push(absolute);
    }
  };
  walk(WEB_DIST);

  expect(files.length, 'apps/web/dist precisa existir: o e2e roda o build antes').toBeGreaterThan(
    0,
  );

  const offenders: string[] = [];
  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    if (content.includes('accounts.google.com') || content.includes('googleapis.com')) {
      offenders.push(path.relative(WEB_DIST, file));
    }
  }
  expect(offenders, 'arquivos do build com domínio do Google').toEqual([]);
});

test('conecta pelo botão, escolhe dois calendários e vê os eventos com a marca de espelhado', async ({
  page,
}) => {
  await openVault(page);
  await page.goto('/configuracoes/integracoes');
  await expect(page.getByRole('heading', { level: 2, name: 'Integrações' })).toBeVisible();

  const card = googleCard(page);
  await expect(
    card.getByText('Conecte a conta para espelhar os eventos dos calendários que você escolher.'),
  ).toBeVisible();

  await card.getByRole('button', { name: 'Conectar Google' }).click();
  await page.waitForURL(/\/configuracoes\/integracoes\?google=conectado/u);
  await expect(page.getByRole('status', { name: 'Resultado da conexão' })).toContainText(
    'Google conectado.',
  );
  await expect(card.getByText(PRIMARY_ID)).toBeVisible();
  await expect(card.getByText('Ainda não sincronizou')).toBeVisible();

  await card.getByRole('button', { name: 'Escolher calendários' }).click();
  const picker = page.getByRole('dialog', { name: 'Calendários do Google' });
  await expect(picker).toBeVisible();
  await expect(picker.getByText(/^0 de 3 escolhid/u)).toBeVisible();

  const personal = picker.getByRole('checkbox', { name: 'Pessoal QA' });
  await personal.click();
  await expect(personal).toHaveAttribute('aria-checked', 'true');
  const work = picker.getByRole('checkbox', { name: 'Trabalho QA' });
  await work.click();
  await expect(work).toHaveAttribute('aria-checked', 'true');
  await expect(picker.getByText(/^2 de 3 escolhid/u)).toBeVisible();

  const shared = picker.getByRole('checkbox', { name: 'Equipe compartilhada' });
  await expect(shared).toBeDisabled();
  await expect(picker.getByText('Compartilhado: o escopo mínimo não dá acesso.')).toBeVisible();

  await picker.getByRole('button', { name: 'Salvar escolha' }).click();
  await expect(page.getByText('Escolha de calendários salva').first()).toBeVisible();
  const chosen = card.getByRole('list', { name: 'Calendários do Google escolhidos' });
  await expect(chosen.getByRole('listitem')).toHaveCount(2);

  await syncNowFromSettings(page);
  await expect(statusLine(page)).toContainText('Última sincronização');

  await openCalendar(page, 'week', today);
  await expect(feedItem(page, CONSULTA).first()).toBeVisible();
  await expect(page.locator('.fc-event [data-google-mark]').first()).toBeVisible();

  await openCalendar(page, 'agenda', today);
  await expect(feedItem(page, CONSULTA).first()).toBeVisible();
  await expect(page.locator('[data-google-mark]').first()).toBeVisible();
});

test('cria evento na Cúpula escolhendo o calendário espelho e ele chega ao Google', async ({
  page,
}) => {
  await openVault(page);
  const title = 'Planejamento da semana';
  await openCalendar(page, 'agenda', today);

  await page.getByRole('button', { name: 'Novo evento' }).click();
  const dialog = page.getByRole('dialog', { name: 'Novo evento' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Título').fill(title);
  await dialog.getByRole('radio', { name: /Trabalho QA/u }).click();
  await dialog.getByLabel('Início', { exact: true }).fill(`${today}T14:00`);
  await dialog.getByLabel('Fim', { exact: true }).fill(`${today}T15:00`);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Evento criado').first()).toBeVisible();

  await syncNowFromSettings(page);
  const remote = server()
    .listEvents(WORK_ID)
    .find((event) => event.summary === title);
  expect(remote, 'o evento criado na Cúpula precisa existir no Google').toBeDefined();
  expect(Date.parse(remote?.start.dateTime ?? ''), 'início enviado ao Google').toBe(
    instantOf(today, '14:00'),
  );
  expect(Date.parse(remote?.end.dateTime ?? ''), 'fim enviado ao Google').toBe(
    instantOf(today, '15:00'),
  );
  expect(server().countRequests({ method: 'POST', pathIncludes: '/events' })).toBeGreaterThan(0);

  await openCalendar(page, 'day', today);
  await expect(feedItem(page, title).first()).toBeVisible();
});

test('mudar o título no Google aparece depois de "sincronizar agora" e o status mostra a idade', async ({
  page,
}) => {
  await openVault(page);
  await patchRemote(PRIMARY_ID, consultaId, { summary: CONSULTA_REMOTA });

  await syncNowFromSettings(page);
  await openCalendar(page, 'agenda', today);
  await expect(feedItem(page, CONSULTA_REMOTA).first()).toBeVisible();

  const twoMinutesLater = new Date(Date.now() + 2 * 60_000).toISOString();
  await freezeClockAt(page, twoMinutesLater);
  await page.goto('/configuracoes/integracoes');
  await expect(statusLine(page)).toContainText('Última sincronização há 2 minutos');
});

test('apagar uma ocorrência de série nos dois lados', async ({ page }) => {
  await openVault(page);

  await openCalendar(page, 'agenda', today);
  await feedItem(page, SERIES).first().click();
  const dialog = page.getByRole('dialog', { name: 'Editar evento' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Espelhado do Google')).toBeVisible();
  await dialog.getByRole('button', { name: 'Excluir evento' }).click();
  await chooseScope(page, 'Só este');
  await expect(page.getByText('Evento excluído').first()).toBeVisible();

  await syncNowFromSettings(page);
  const master = server().getEvent(WORK_ID, seriesId);
  expect(master?.recurrence ?? []).toContain(`EXDATE:${compactUtc(instantOf(today, '09:00'))}`);

  const nextWeek = addDays(today, 7);
  server().addException(WORK_ID, seriesId, {
    originalStartTime: { dateTime: isoAt(nextWeek, '09:00'), timeZone: TIME_ZONE },
  });
  await syncNowFromSettings(page);

  const from = instantOf(nextWeek, '00:00');
  const titles = await feedTitles(page, from, from + DAY_MS - 1);
  expect(titles.filter((title) => title === SERIES)).toHaveLength(0);

  const fortnight = instantOf(addDays(today, 14), '00:00');
  const others = await feedTitles(page, fortnight, fortnight + 7 * DAY_MS);
  expect(others).toContain(SERIES);
});

test('erro de sincronização vira aviso no sino que abre as Configurações', async ({ page }) => {
  await openVault(page);
  await page.goto('/configuracoes/integracoes');
  const card = googleCard(page);
  await expect(card.getByRole('button', { name: 'Sincronizar agora' })).toBeEnabled();

  server().failNext({ status: 500, method: 'GET', pathIncludes: '/events' });
  await waitForSyncWindow(page);
  await card.getByRole('button', { name: 'Sincronizar agora' }).click();
  lastManualSyncAt = Date.now();

  await expect(statusLine(page)).toContainText('O Google teve um problema');
  await expect(card.getByText('Erro na sincronização')).toBeVisible();

  await page.getByRole('button', { name: /^Notificações/u }).click();
  const notice = page.getByRole('link', { name: /Falha ao sincronizar com o Google/u });
  await expect(notice).toBeVisible();
  await notice.click();
  await page.waitForURL(/\/configuracoes\/integracoes/u);
  await expect(page.getByRole('heading', { level: 2, name: 'Integrações' })).toBeVisible();
  await expect(statusLine(page)).toContainText('O Google teve um problema');
});

test('conflito resolvido: o Google vence e o resultado aparece na tela', async ({ page }) => {
  await openVault(page);
  await openCalendar(page, 'agenda', today);
  await feedItem(page, CONFLITO).first().click();
  const dialog = page.getByRole('dialog', { name: 'Editar evento' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Título').fill(CONFLITO_LOCAL);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Evento salvo').first()).toBeVisible();

  server().setNow(Date.now() + 10 * 60_000);
  await patchRemote(WORK_ID, conflitoId, { summary: CONFLITO_REMOTO });

  await syncNowFromSettings(page);
  const badge = page.getByText(/^1 conflito resolvido nas últimas 24 h$/u);
  await expect(badge).toBeVisible();
  await page.getByText('Ver detalhes', { exact: true }).click();
  const list = page.getByRole('list', { name: 'Conflitos resolvidos nas últimas 24 h' });
  await expect(list).toContainText(CONFLITO_REMOTO);
  await expect(list).toContainText('o Google venceu');

  await openCalendar(page, 'agenda', today);
  await expect(feedItem(page, CONFLITO_REMOTO).first()).toBeVisible();
});

test('desconectar mantendo os eventos e seguir usando o calendário local sem rede', async ({
  page,
}) => {
  await openVault(page);
  await page.goto('/configuracoes/integracoes');
  const card = googleCard(page);
  await expect(card.getByRole('button', { name: 'Desconectar' })).toBeVisible();

  await card.getByRole('button', { name: 'Desconectar' }).click();
  const dialog = page.getByRole('alertdialog', { name: 'Desconectar o Google?' });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole('checkbox', { name: 'Apagar também os eventos importados' }),
  ).not.toBeChecked();
  await dialog.getByRole('button', { name: 'Desconectar' }).click();

  await expect(page.getByText(/eventos? mantidos? como cópia local\./u)).toBeVisible();
  await expect(
    card.getByText('Conecte a conta para espelhar os eventos dos calendários que você escolher.'),
  ).toBeVisible();
  expect(server().countRequests({ method: 'POST', pathIncludes: '/revoke' })).toBeGreaterThan(0);

  await openCalendar(page, 'agenda', today);
  await expect(feedItem(page, CONSULTA_REMOTA).first()).toBeVisible();
  await expect(page.locator('[data-google-mark]').first()).toBeVisible();
  await expect(page.getByText('não sincronizando').first()).toBeVisible();

  const before = server().requests.length;
  await page.getByRole('button', { name: 'Novo evento' }).click();
  const create = page.getByRole('dialog', { name: 'Novo evento' });
  await expect(create).toBeVisible();
  await create.getByLabel('Título').fill('Compromisso sem Google');
  await create.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Evento criado').first()).toBeVisible();
  await expect(feedItem(page, 'Compromisso sem Google').first()).toBeVisible();
  expect(server().requests.length, 'nenhuma requisição ao Google depois de desconectar').toBe(
    before,
  );
});
