import type { APIRequestContext, Page } from '@playwright/test';
import { startGoogleFakeServer } from '../../test-support/google-fake-server.ts';
import type { GoogleFakeServer } from '../../test-support/google-fake-server.ts';
import { expect, test } from './fixtures.ts';
import { freezeClockAt, isList, isRecord } from './helpers.ts';
import { PASSWORD } from '../support.ts';

/**
 * Baselines visuais da fase 3 (contrato, seções 7.3 e 9.6/F2): o cartão de Integrações em três
 * estados — **não configurado**, **conectado** e **com erro de sincronização** —, nos temas claro
 * e escuro, a 1280 px e a 360 px.
 *
 * Projeto e servidores próprios (`playwright.config.ts`): o cartão "não configurado" só existe
 * num processo sem `GOOGLE_CLIENT_*`, e o cartão conectado precisa de uma conta sincronizada sem
 * depender do que as outras suítes deixaram no cofre principal. Tudo contra o servidor falso do
 * Google (porta 4454) em loopback: nenhuma conta real e nenhuma rede externa.
 *
 * Dados determinísticos, como em `91`: o conteudo do cofre é montado por API no `beforeAll`
 * (idempotente) e o relógio da página é congelado **duas horas depois da semeadura**. O status
 * mostra "última sincronização há 2 horas" em qualquer dia; a data absoluta da conexão, que é do
 * relógio do servidor, vai mascarada.
 */

const THEMES = ['light', 'dark'] as const;
type Theme = (typeof THEMES)[number];

/** Servidor com as credenciais fictícias do falso: cartões conectado e com erro. */
const VISUAL_URL = 'http://cupula.localhost:4453';
/** Servidor sem credencial: o estado "sem .env" da seção 7.3. */
const SEM_CREDENCIAL_URL = 'http://cupula.localhost:4455';
const FAKE_PORT = 4454;

const PRIMARY_ID = 'pessoal.cupula@exemplo.com';
const WORK_ID = 'trabalho.cupula@exemplo.com';
const TIME_ZONE = 'America/Sao_Paulo';

/** Instante fixo dos eventos semeados no falso (não aparece na captura, mas não varia). */
const FAKE_NOW = Date.UTC(2027, 2, 8, 12, 0, 0);

/** Relógio da captura: duas horas depois da semeadura (ver `FROZEN_OFFSET_MS`). */
const FROZEN_OFFSET_MS = 2 * 60 * 60_000;

let fake: GoogleFakeServer | null = null;
let api: APIRequestContext | null = null;
let seedInstant = Date.now();

function frozenNow(): string {
  return new Date(seedInstant + FROZEN_OFFSET_MS).toISOString();
}

function changeHeaders(origin: string): Record<string, string> {
  return { Origin: origin, 'X-Cupula-Request': '1' };
}

/** `AAAA-MM-DD` somado de dias. */
function addDays(day: string, amount: number): string {
  const parts = day.split('-');
  const date = new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  );
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** Dia de calendário de um instante no fuso do app. */
function dayKeyOf(instant: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(instant));
  const value = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function isoAt(day: string, time: string): string {
  return new Date(`${day}T${time}:00-03:00`).toISOString();
}

/* ------------------------------------------------------------------------------------------------
 * API do cofre das baselines
 * ---------------------------------------------------------------------------------------------- */

function request(): APIRequestContext {
  if (api === null) throw new Error('O contexto de API das baselines não foi criado.');
  return api;
}

function textField(body: unknown, key: string): string {
  if (isRecord(body) && typeof body[key] === 'string') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API: ${JSON.stringify(body)}`);
}

/** Abre o cofre (setup ou login) mantendo a sessão do contexto. */
async function ensureVault(origin: string): Promise<void> {
  const status = await request().get(`${origin}/api/v1/status`);
  const body: unknown = await status.json();
  const state = isRecord(body) && typeof body['state'] === 'string' ? body['state'] : '';
  const response =
    state === 'uninitialized'
      ? await request().post(`${origin}/api/v1/auth/setup`, {
          headers: changeHeaders(origin),
          data: { password: PASSWORD },
        })
      : await request().post(`${origin}/api/v1/auth/login`, {
          headers: changeHeaders(origin),
          data: { password: PASSWORD },
        });
  if (!response.ok()) {
    throw new Error(`Não abri o cofre de ${origin} (${response.status()})`);
  }
}

/** Conecta a conta pelo mesmo caminho do navegador, sem tela: authorize do falso → callback. */
async function connectAccount(): Promise<void> {
  const started = await request().post(`${VISUAL_URL}/api/v1/integrations/google/connect`, {
    headers: changeHeaders(VISUAL_URL),
  });
  const body: unknown = await started.json();
  const authorizationUrl = textField(body, 'authorizationUrl');
  const navigation = await request().get(authorizationUrl);
  if (!navigation.ok()) {
    throw new Error(`A volta do OAuth no falso falhou (${navigation.status()})`);
  }
}

interface RemoteCalendar {
  readonly googleCalendarId: string;
  readonly selectable: boolean;
}

async function remoteCalendars(): Promise<RemoteCalendar[]> {
  const response = await request().get(`${VISUAL_URL}/api/v1/integrations/google/calendars`);
  const body: unknown = await response.json();
  if (!isRecord(body)) throw new Error('GET /integrations/google/calendars sem objeto.');
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /integrations/google/calendars sem lista.');
  const calendars: RemoteCalendar[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['googleCalendarId'];
    const selectable = item['selectable'];
    if (typeof id === 'string' && typeof selectable === 'boolean') {
      calendars.push({ googleCalendarId: id, selectable });
    }
  }
  return calendars;
}

/** Escolhe os dois calendários próprios, um em cada paleta, como a tela faria. */
async function selectTwoCalendars(): Promise<void> {
  const calendars = await remoteCalendars();
  const ownerIds = calendars
    .filter((calendar) => calendar.selectable)
    .map((calendar) => calendar.googleCalendarId);
  const chosen = [ownerIds[0], ownerIds[1]];
  const palettes = ['blue', 'amber'] as const;
  const items = calendars.map((calendar) => {
    const index = chosen.indexOf(calendar.googleCalendarId);
    if (index === -1) return { googleCalendarId: calendar.googleCalendarId, isSelected: false };
    return {
      googleCalendarId: calendar.googleCalendarId,
      isSelected: true,
      palette: palettes[index] ?? 'blue',
    };
  });
  const response = await request().put(`${VISUAL_URL}/api/v1/integrations/google/calendars`, {
    headers: changeHeaders(VISUAL_URL),
    data: { items },
  });
  if (!response.ok()) throw new Error(`PUT /integrations/google/calendars (${response.status()})`);
}

/** Uma rodada de sincronização; respeita a trava de 10 s do "sincronizar agora" (2.5). */
async function syncOnce(): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await request().post(`${VISUAL_URL}/api/v1/integrations/google/sync`, {
      headers: changeHeaders(VISUAL_URL),
    });
    if (response.ok()) return;
    const body: unknown = await response.json().catch(() => null);
    if (response.status() !== 429) {
      throw new Error(
        `POST /integrations/google/sync (${response.status()}): ${JSON.stringify(body)}`,
      );
    }
    const error = isRecord(body) ? body['error'] : undefined;
    const details = isRecord(error) ? error['details'] : undefined;
    const raw = isRecord(details) ? details['retryAfterMs'] : undefined;
    const retryAfterMs = typeof raw === 'number' ? raw : 10_500;
    await new Promise((resolve) => {
      setTimeout(resolve, retryAfterMs + 250);
    });
  }
  throw new Error('A sincronização não passou da trava de 10 s.');
}

/* ------------------------------------------------------------------------------------------------
 * Semeadura e captura
 * ---------------------------------------------------------------------------------------------- */

async function startFixtures(): Promise<void> {
  fake = await startGoogleFakeServer({ port: FAKE_PORT, startAt: FAKE_NOW, tickMs: 0 });
  fake.addCalendar({ id: PRIMARY_ID, summary: 'Pessoal QA', primary: true });
  fake.addCalendar({ id: WORK_ID, summary: 'Trabalho QA', backgroundColor: '#f6bf26' });

  const today = dayKeyOf(FAKE_NOW);
  fake.addEvent(PRIMARY_ID, {
    summary: 'Consulta médica',
    start: { dateTime: isoAt(today, '10:00'), timeZone: TIME_ZONE },
    end: { dateTime: isoAt(today, '11:00'), timeZone: TIME_ZONE },
  });
  fake.addEvent(WORK_ID, {
    summary: 'Reunião de equipe',
    start: { dateTime: isoAt(addDays(today, 1), '09:00'), timeZone: TIME_ZONE },
    end: { dateTime: isoAt(addDays(today, 1), '10:00'), timeZone: TIME_ZONE },
  });
}

/** Assinatura e preferências de um dos servidores, sem passar pela tela. */
async function signIn(page: Page, origin: string, theme: Theme): Promise<void> {
  const login = await page.request.post(`${origin}/api/v1/auth/login`, {
    headers: changeHeaders(origin),
    data: { password: PASSWORD },
  });
  expect(login.ok(), `login em ${origin}`).toBe(true);
  const settings = await page.request.patch(`${origin}/api/v1/settings`, {
    headers: changeHeaders(origin),
    data: { theme, density: 'comfortable' },
  });
  expect(settings.ok(), `preferências em ${origin}`).toBe(true);
}

/** A fonte precisa ter carregado antes da foto, senão o texto muda de largura. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, 2);
}

function googleCard(page: Page) {
  return page.getByRole('group', { name: 'Google Calendar' });
}

/** O que muda por natureza na captura: a data absoluta em que a conta foi conectada. */
function dateMasks(page: Page) {
  return [page.getByText(/^Conectada em /u)];
}

test.beforeAll(async ({ playwright }) => {
  await startFixtures();

  api = await playwright.request.newContext();
  // O servidor sem credencial é o único lugar onde o cartão "não configurado" existe; o cofre
  // dele é aberto aqui e usado pelas capturas daquele estado.
  await ensureVault(SEM_CREDENCIAL_URL);
  await ensureVault(VISUAL_URL);
  await connectAccount();
  await selectTwoCalendars();
  await syncOnce();

  // Ancora o relógio das capturas no fim da semeadura: a idade da última sincronização vira
  // "há 2 horas" em qualquer dia (ver `FROZEN_OFFSET_MS`).
  seedInstant = Date.now();
});

test.afterAll(async () => {
  await api?.dispose();
  api = null;
  await fake?.close();
  fake = null;
});

/* ------------------------------------------------------------------------------------------------
 * Capturas
 * ---------------------------------------------------------------------------------------------- */

const STATE_LABELS = {
  'sem-credencial': 'não configurado',
  conectado: 'conectado',
  erro: 'com erro de sincronização',
} as const;

type StateName = keyof typeof STATE_LABELS;

function snapshotName(state: StateName, width: 1280 | 360, theme: Theme): string {
  return `integracoes-google-${state}-${String(width)}-${theme}.png`;
}

/** Deixa a conta no estado de erro uma vez só; se outra largura já deixou, não faz nada. */
async function ensureSyncError(): Promise<void> {
  const status = await request().get(`${VISUAL_URL}/api/v1/integrations/google/status`);
  const body: unknown = await status.json();
  const error = isRecord(body) ? body['error'] : null;
  if (error !== null && error !== undefined) return;
  if (fake === null) throw new Error('O servidor falso não foi iniciado.');
  fake.failNext({ status: 500, pathIncludes: '/events' });
  await syncOnce();
}

function defineSemCredencial(width: 1280 | 360): void {
  for (const theme of THEMES) {
    test(`cartão ${STATE_LABELS['sem-credencial']} no tema ${theme}`, async ({ page }) => {
      await freezeClockAt(page, frozenNow());
      await signIn(page, SEM_CREDENCIAL_URL, theme);
      await page.goto(`${SEM_CREDENCIAL_URL}/configuracoes/integracoes`);
      await expect(page.getByRole('heading', { level: 2, name: 'Integrações' })).toBeVisible();

      const card = googleCard(page);
      await expect(
        card.getByText(/^Faltam GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET/u),
      ).toBeVisible();
      await expect(card.getByRole('button', { name: 'Conectar Google' })).toBeDisabled();

      await settle(page);
      await expect(card).toHaveScreenshot(snapshotName('sem-credencial', width, theme));
    });
  }
}

function defineConectado(width: 1280 | 360): void {
  for (const theme of THEMES) {
    test(`cartão conectado no tema ${theme}`, async ({ page }) => {
      await freezeClockAt(page, frozenNow());
      await signIn(page, VISUAL_URL, theme);
      await page.goto(`${VISUAL_URL}/configuracoes/integracoes`);

      const card = googleCard(page);
      await expect(card.getByText(PRIMARY_ID)).toBeVisible();
      const chosen = card.getByRole('list', { name: 'Calendários do Google escolhidos' });
      await expect(chosen.getByRole('listitem')).toHaveCount(2);
      await expect(card.getByRole('status', { name: 'Status da sincronização' })).toContainText(
        'Última sincronização há 2 horas',
      );

      await settle(page);
      await expect(card).toHaveScreenshot(snapshotName('conectado', width, theme), {
        mask: dateMasks(page),
      });
    });
  }
}

function defineErro(width: 1280 | 360): void {
  test.beforeAll(async () => {
    // Uma falha transitória do Google deixa o cartão no estado de erro (7.3), com texto fechado
    // e igual em qualquer dia — nada do que o falso tenha respondido antes chega à tela.
    await ensureSyncError();
  });

  for (const theme of THEMES) {
    test(`cartão com erro no tema ${theme}`, async ({ page }) => {
      await freezeClockAt(page, frozenNow());
      await signIn(page, VISUAL_URL, theme);
      await page.goto(`${VISUAL_URL}/configuracoes/integracoes`);

      const card = googleCard(page);
      await expect(card.getByText('Erro na sincronização')).toBeVisible();
      await expect(card.getByRole('status', { name: 'Status da sincronização' })).toContainText(
        'O Google teve um problema',
      );

      await settle(page);
      await expect(card).toHaveScreenshot(snapshotName('erro', width, theme), {
        mask: dateMasks(page),
      });
    });
  }
}

// A ordem é por estado: o erro fica no cofre até a próxima rodada boa, então ele é sempre o
// último bloco das duas larguras.
test.describe('Integrações não configuradas em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineSemCredencial(1280);
});

test.describe('Integrações não configuradas em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineSemCredencial(360);
});

test.describe('Integrações conectadas em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineConectado(1280);
});

test.describe('Integrações conectadas em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineConectado(360);
});

test.describe('Integrações com erro em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineErro(1280);
});

test.describe('Integrações com erro em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineErro(360);
});
