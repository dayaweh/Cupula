import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Locator, Page } from '@playwright/test';
import { CHANGE_HEADERS, PASSWORD, VIAGENS_VISUAL_BASE_URL } from '../support.ts';
import { expect, test } from './fixtures.ts';
import { freezeClockAt, localDayInput, signIn } from './helpers.ts';

process.env.CUPULA_E2E_ORIGIN = VIAGENS_VISUAL_BASE_URL;

const THEMES = ['light', 'dark'] as const;

const TRIP = 'Lisboa e Porto 2027';
const FLIGHT = 'Voo TP 123';
const DREAM = 'Kyoto na primavera';
const ARCHIVED = 'Serra do Douro 2026';
const CUPOLA = 'Casa';
const AREA = 'Lazer';
const TAG_A = 'Família';
const TAG_B = 'Portugal';
const ACCOUNT = 'Conta corrente';
const GOAL = 'Viagem';
const COMPANION = 'Helena Prado';

const WISHES = [
  {
    name: 'Sintra',
    city: 'Sintra',
    country: 'Portugal',
    countryCode: 'PT',
    lat: 38.8029,
    lon: -9.3817,
  },
  {
    name: 'Marrakech',
    city: 'Marrakech',
    country: 'Marrocos',
    countryCode: 'MA',
    lat: 31.6295,
    lon: -7.9811,
  },
  {
    name: 'Buenos Aires',
    city: 'Buenos Aires',
    country: 'Argentina',
    countryCode: 'AR',
    lat: -34.6037,
    lon: -58.3816,
  },
];

const VISITED = [
  {
    name: 'Kyoto',
    city: 'Kyoto',
    country: 'Japão',
    countryCode: 'JP',
    lat: 35.0116,
    lon: 135.7681,
    visitedDay: '2024-11-03',
  },
  {
    name: 'São Paulo',
    city: 'São Paulo',
    country: 'Brasil',
    countryCode: 'BR',
    lat: -23.5505,
    lon: -46.6333,
    visitedDay: '2023-07-02',
  },
  {
    name: 'Lisboa',
    city: 'Lisboa',
    country: 'Portugal',
    countryCode: 'PT',
    lat: 38.7223,
    lon: -9.1393,
    visitedDay: '2025-04-12',
  },
  {
    name: 'Porto',
    city: 'Porto',
    country: 'Portugal',
    countryCode: 'PT',
    lat: 41.1579,
    lon: -8.6291,
    visitedDay: '2025-04-16',
  },
];

const ITINERARY = [
  { day: '2027-03-03', time: '14:00', title: 'Alfama a pé', place: 'Lisboa' },
  { day: '2027-03-04', time: null, title: 'Miradouro de Santa Luzia', place: 'Lisboa' },
  { day: '2027-03-05', time: '09:30', title: 'Café no Bolhão', place: 'Porto' },
  { day: '2027-03-06', time: null, title: 'Ribeira do Porto', place: 'Porto' },
  { day: null, time: null, title: 'Comprar o cartão de transporte', place: null },
];

const PHOTO = readFileSync(path.join(import.meta.dirname, 'fixtures', 'imagem-viagem.png'));

let tripId = '';

type JsonObject = Record<string, unknown>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function stringField(body: unknown, key: string): string {
  if (isRecord(body) && typeof body[key] === 'string') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API.`);
}

function numberField(body: unknown, key: string): number {
  if (isRecord(body) && typeof body[key] === 'number') return body[key];
  throw new Error(`Campo "${key}" ausente na resposta da API.`);
}

function itemsOf(body: unknown): readonly unknown[] {
  return isRecord(body) && isList(body['items']) ? body['items'] : [];
}

async function apiGet(request: APIRequestContext, target: string): Promise<JsonObject> {
  const response = await request.get(target);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok()) {
    throw new Error(`GET ${target} (${response.status()}): ${JSON.stringify(body)}`);
  }
  if (!isRecord(body)) throw new Error(`GET ${target} não devolveu um objeto.`);
  return body;
}

async function apiSend(
  request: APIRequestContext,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  target: string,
  data?: unknown,
): Promise<JsonObject> {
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

async function ensureVault(request: APIRequestContext): Promise<void> {
  const status = await apiGet(request, '/api/v1/status');
  if (stringField(status, 'state') === 'uninitialized') {
    await apiSend(request, 'POST', '/api/v1/auth/setup', { password: PASSWORD });
    return;
  }
  await apiSend(request, 'POST', '/api/v1/auth/login', { password: PASSWORD });
}

async function ensureNamed(
  request: APIRequestContext,
  target: string,
  name: string,
  input: Record<string, unknown> = {},
): Promise<string> {
  const body = await apiGet(request, target);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiSend(request, 'POST', target, { name, ...input });
  return stringField(created, 'id');
}

async function ensurePerson(request: APIRequestContext, name: string): Promise<string> {
  const body = await apiGet(request, `/api/v1/people?q=${encodeURIComponent(name)}&limit=20`);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiSend(request, 'POST', '/api/v1/people', { name });
  return stringField(created, 'id');
}

async function ensureGoal(request: APIRequestContext, title: string): Promise<string> {
  const body = await apiGet(request, '/api/v1/goals?archived=true');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['title'] === title && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiSend(request, 'POST', '/api/v1/goals', {
    title,
    kind: 'numeric',
    startValue: 0,
    targetValue: 15_000,
    startDay: localDayInput(),
  });
  return stringField(created, 'id');
}

async function ensureAccount(request: APIRequestContext, name: string): Promise<string> {
  const body = await apiGet(request, '/api/v1/finance/accounts?archived=true');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiSend(request, 'POST', '/api/v1/finance/accounts', {
    name,
    kind: 'checking',
    openingDay: '2026-01-02',
    openingBalanceCents: 0,
  });
  return stringField(created, 'id');
}

async function findTrip(request: APIRequestContext, name: string): Promise<JsonObject | null> {
  const body = await apiGet(request, `/api/v1/travel/trips?q=${encodeURIComponent(name)}&limit=50`);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name) return item;
  }
  return null;
}

async function ensureTrip(
  request: APIRequestContext,
  input: Record<string, unknown>,
): Promise<string> {
  const found = await findTrip(request, String(input['name']));
  if (found !== null) return stringField(found, 'id');
  const created = await apiSend(request, 'POST', '/api/v1/travel/trips', input);
  return stringField(created, 'id');
}

async function ensureFlight(
  request: APIRequestContext,
  id: string,
  accountId: string,
): Promise<void> {
  const reservations = await apiGet(request, `/api/v1/travel/trips/${id}/reservations`);
  const found = itemsOf(reservations).find((item) => isRecord(item) && item['title'] === FLIGHT);
  const reservation =
    found === undefined
      ? await apiSend(request, 'POST', `/api/v1/travel/trips/${id}/reservations`, {
          type: 'flight',
          title: FLIGHT,
          startAt: Date.UTC(2027, 2, 3, 22, 40),
          endAt: Date.UTC(2027, 2, 4, 1, 0),
          timeZone: 'Europe/Lisbon',
          place: 'Lisboa',
          confirmationCode: 'ABC123',
          amountMinor: 42_000,
          currency: 'EUR',
          status: 'confirmed',
          airline: 'TAP',
          flightNumber: 'TP123',
          origin: 'GRU',
          destination: 'LIS',
        })
      : (found as JsonObject);
  const reservationId = stringField(reservation, 'id');
  if (reservation['paid'] !== true) {
    await apiSend(request, 'PUT', `/api/v1/travel/trips/${id}/reservations/${reservationId}/paid`, {
      paid: true,
      baseRevision: numberField(reservation, 'revision'),
      accountId,
    });
  }
  const expenses = await apiGet(request, `/api/v1/travel/trips/${id}/expenses`);
  const expense = itemsOf(expenses).find(
    (item) => isRecord(item) && item['reservationId'] === reservationId,
  );
  if (isRecord(expense) && expense['day'] !== '2026-11-21') {
    await apiSend(
      request,
      'PATCH',
      `/api/v1/travel/trips/${id}/expenses/${stringField(expense, 'id')}`,
      {
        baseRevision: numberField(expense, 'revision'),
        day: '2026-11-21',
      },
    );
  }
}

async function ensurePhotos(request: APIRequestContext, id: string): Promise<void> {
  let photos = await apiGet(request, `/api/v1/travel/trips/${id}/photos`);
  while (itemsOf(photos).length < 2) {
    const response = await request.post(`/api/v1/travel/trips/${id}/photos`, {
      headers: CHANGE_HEADERS,
      multipart: {
        file: {
          name: `foto-${String(itemsOf(photos).length + 1)}.png`,
          mimeType: 'image/png',
          buffer: PHOTO,
        },
      },
    });
    if (!response.ok()) throw new Error(`POST /photos (${response.status()})`);
    photos = await apiGet(request, `/api/v1/travel/trips/${id}/photos`);
  }
  const items = itemsOf(photos).filter((item): item is JsonObject => isRecord(item));
  const last = items.at(-1);
  if (last === undefined) return;
  const detail = await apiGet(request, `/api/v1/travel/trips/${id}`);
  if (detail['coverFileId'] === last['fileId']) return;
  await apiSend(request, 'PUT', `/api/v1/travel/trips/${id}/cover`, {
    photoId: stringField(last, 'id'),
    baseRevision: numberField(detail, 'revision'),
  });
}

async function ensureItinerary(request: APIRequestContext, id: string): Promise<void> {
  const body = await apiGet(request, `/api/v1/travel/trips/${id}/itinerary`);
  const existing = new Set<string>();
  const days = body['days'];
  if (isList(days)) {
    for (const entry of days) {
      if (!isRecord(entry) || !isList(entry['items'])) continue;
      for (const item of entry['items']) {
        if (isRecord(item) && typeof item['title'] === 'string') existing.add(item['title']);
      }
    }
  }
  const undated = body['undated'];
  if (isRecord(undated) && isList(undated['items'])) {
    for (const item of undated['items']) {
      if (isRecord(item) && typeof item['title'] === 'string') existing.add(item['title']);
    }
  }
  for (const item of ITINERARY) {
    if (existing.has(item.title)) continue;
    await apiSend(request, 'POST', `/api/v1/travel/trips/${id}/itinerary`, {
      day: item.day,
      title: item.title,
      ...(item.time === null ? {} : { time: item.time }),
      ...(item.place === null ? {} : { place: item.place }),
    });
  }
}

async function ensureChecklist(request: APIRequestContext, id: string): Promise<void> {
  const body = await apiGet(request, `/api/v1/travel/trips/${id}/checklists`);
  const mala = itemsOf(body).find((item) => isRecord(item) && item['name'] === 'Mala');
  if (!isRecord(mala) || !isList(mala['items'])) return;
  const items = mala['items'].filter((item): item is JsonObject => isRecord(item));
  let checked = items.filter((item) => item['checked'] === true).length;
  for (const item of items) {
    if (checked >= 3) break;
    if (item['checked'] === true) continue;
    await apiSend(
      request,
      'PATCH',
      `/api/v1/travel/trips/${id}/checklists/${stringField(mala, 'id')}/items/${stringField(item, 'id')}`,
      { baseRevision: numberField(item, 'revision'), checked: true },
    );
    checked += 1;
  }
}

async function ensurePlace(
  request: APIRequestContext,
  kind: 'wish' | 'visited',
  place: JsonObject,
): Promise<void> {
  const body = await apiGet(request, `/api/v1/travel/places?kind=${kind}`);
  const found = itemsOf(body).some((item) => isRecord(item) && item['name'] === place['name']);
  if (found) return;
  await apiSend(request, 'POST', '/api/v1/travel/places', { ...place, kind });
}

async function resetTravelData(request: APIRequestContext): Promise<void> {
  const places = await apiGet(request, '/api/v1/travel/places');
  for (const item of itemsOf(places)) {
    if (!isRecord(item) || typeof item['id'] !== 'string') continue;
    await request.delete(`/api/v1/travel/places/${item['id']}`, { headers: CHANGE_HEADERS });
  }
  const trips = await apiGet(request, '/api/v1/travel/trips?limit=100');
  for (const item of itemsOf(trips)) {
    if (!isRecord(item) || typeof item['id'] !== 'string') continue;
    await request.delete(`/api/v1/travel/trips/${item['id']}`, { headers: CHANGE_HEADERS });
  }
}

async function seedVisualData(request: APIRequestContext): Promise<void> {
  await resetTravelData(request);
  const cupolaId = await ensureNamed(request, '/api/v1/cupolas', CUPOLA);
  const areaId = await ensureNamed(request, '/api/v1/life-areas', AREA);
  const tagA = await ensureNamed(request, '/api/v1/tags', TAG_A);
  const tagB = await ensureNamed(request, '/api/v1/tags', TAG_B);
  const accountId = await ensureAccount(request, ACCOUNT);
  const goalId = await ensureGoal(request, GOAL);
  const personId = await ensurePerson(request, COMPANION);

  const existing = await findTrip(request, TRIP);
  tripId = await ensureTrip(request, {
    name: TRIP,
    cupolaId,
    lifeAreaId: areaId,
    tagIds: [tagA, tagB],
    defaultAccountId: accountId,
    goalId,
    budgetTotalCents: 1_200_000,
    stops: [
      {
        city: 'Lisboa',
        country: 'Portugal',
        countryCode: 'PT',
        startDay: '2027-03-03',
        endDay: '2027-03-06',
        lat: 38.7223,
        lon: -9.1393,
      },
      {
        city: 'Porto',
        country: 'Portugal',
        countryCode: 'PT',
        startDay: '2027-03-06',
        endDay: '2027-03-09',
        lat: 41.1579,
        lon: -8.6291,
      },
    ],
  });

  if (existing === null) {
    await apiSend(request, 'PUT', `/api/v1/travel/trips/${tripId}/budget`, {
      totalCents: 1_200_000,
      categories: [
        { category: 'transport', plannedCents: 120_000 },
        { category: 'stay', plannedCents: 420_000 },
        { category: 'food', plannedCents: 180_000 },
        { category: 'tours', plannedCents: 60_000 },
        { category: 'shopping', plannedCents: 30_000 },
        { category: 'other', plannedCents: 30_000 },
      ],
    });
  }

  const detail = await apiGet(request, `/api/v1/travel/trips/${tripId}`);
  if (detail['goalId'] !== goalId) {
    await apiSend(request, 'PUT', `/api/v1/travel/trips/${tripId}/goal`, { goalId });
  }
  const companions = detail['companions'];
  if (
    !isList(companions) ||
    !companions.some((item) => isRecord(item) && item['id'] === personId)
  ) {
    await apiSend(request, 'POST', `/api/v1/travel/trips/${tripId}/companions`, { personId });
  }

  await ensureFlight(request, tripId, accountId);
  await ensurePhotos(request, tripId);
  await ensureItinerary(request, tripId);
  await ensureChecklist(request, tripId);

  await ensureTrip(request, {
    name: DREAM,
    status: 'dream',
    lifeAreaId: areaId,
    tagIds: [tagB],
    defaultAccountId: accountId,
  });

  const archivedId = await ensureTrip(request, {
    name: ARCHIVED,
    lifeAreaId: areaId,
    tagIds: [tagA],
    defaultAccountId: accountId,
    startDay: '2026-05-15',
    endDay: '2026-05-20',
  });
  const archived = await apiGet(request, `/api/v1/travel/trips/${archivedId}`);
  if (archived['status'] !== 'cancelled') {
    await apiSend(request, 'PATCH', `/api/v1/travel/trips/${archivedId}`, {
      baseRevision: numberField(archived, 'revision'),
      status: 'cancelled',
    });
  }

  for (const place of WISHES) await ensurePlace(request, 'wish', place);
  for (const place of VISITED) await ensurePlace(request, 'visited', place);
}

test.beforeAll(async ({ request }) => {
  await ensureVault(request);
  await seedVisualData(request);
});

test.afterAll(async ({ request }) => {
  await ensureVault(request);
  await resetTravelData(request);
});

async function settle(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.mouse.move(2, 2);
}

function shellMasks(page: Page): Locator[] {
  return [page.locator('time'), page.locator('header').first(), page.locator('#barra-lateral')];
}

interface Screen {
  readonly name: string;
  readonly path: (id: string) => string;
  readonly online: boolean;
  readonly ready: (page: Page) => Promise<void>;
  readonly target?: (page: Page) => Locator;
  readonly extraMask?: (page: Page) => Locator[];
}

const screens: readonly Screen[] = [
  {
    name: 'lista',
    path: () => '/viagens',
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Viagens' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Sonhos' })).toContainText(DREAM);
      await expect(page.getByRole('article', { name: TRIP })).toBeVisible();
      await expect(page.getByRole('article', { name: ARCHIVED })).toBeVisible();
    },
  },
  {
    name: 'detalhe-visao',
    path: (id) => `/viagens/${id}?aba=visao`,
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: TRIP })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Resumo' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Paradas' })).toContainText('Lisboa');
      await expect(page.getByRole('region', { name: 'Companheiros' })).toContainText(COMPANION);
      await expect(page.getByRole('region', { name: 'Diário' })).toContainText(TRIP);
    },
  },
  {
    name: 'detalhe-roteiro',
    path: (id) => `/viagens/${id}?aba=roteiro`,
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Roteiro' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Dia 04/03/2027' })).toContainText(
        'Miradouro de Santa Luzia',
      );
      await expect(page.getByRole('region', { name: 'Sem dia' })).toContainText(
        'Comprar o cartão de transporte',
      );
    },
  },
  {
    name: 'detalhe-reservas',
    path: (id) => `/viagens/${id}?aba=reservas`,
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Reservas' })).toBeVisible();
      await expect(page.getByRole('article', { name: FLIGHT })).toContainText('Confirmada');
    },
  },
  {
    name: 'detalhe-orcamento',
    path: (id) => `/viagens/${id}?aba=orcamento`,
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('table', { name: 'Orçamento por categoria' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Meta ligada' })).toBeVisible();
    },
  },
  {
    name: 'detalhe-checklists',
    path: (id) => `/viagens/${id}?aba=checklists`,
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Mala' })).toContainText('3 de 5');
      await expect(page.getByRole('region', { name: 'Antes de sair' })).toBeVisible();
    },
  },
  {
    name: 'detalhe-fotos',
    path: (id) => `/viagens/${id}?aba=fotos`,
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Fotos' })).toContainText('2 de 200 fotos');
      await expect(page.getByRole('button', { name: 'Ações de Foto 2 de 2' })).toBeVisible();
    },
  },
  {
    name: 'detalhe-mapa',
    path: (id) => `/viagens/${id}?aba=mapa`,
    online: false,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Mapa da viagem' })).toBeVisible();
      await expect(page.getByText('Mapa detalhado desligado nos Ajustes')).toBeVisible();
      await expect(page.getByText('Não foi possível carregar o globo')).toHaveCount(0);
      await expect(page.getByTestId('globe-canvas').locator('canvas')).toBeVisible();
      await page.waitForTimeout(1_200);
    },
  },
  {
    name: 'quero-conhecer',
    path: () => '/viagens/quero-conhecer',
    online: false,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Quero conhecer' })).toBeVisible();
      await expect(page.getByRole('region', { name: 'Quero conhecer' })).toContainText('Sintra');
      await expect(page.getByText('Não foi possível carregar o globo')).toHaveCount(0);
      await expect(page.getByTestId('globe-canvas').locator('canvas')).toBeVisible();
      await page.waitForTimeout(1_200);
    },
  },
  {
    name: 'por-onde-andei',
    path: () => '/viagens/por-onde-andei',
    online: false,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Por onde andei' })).toBeVisible();
      await expect(page.getByText('3 países, 4 cidades')).toBeVisible();
      await expect(page.getByRole('region', { name: 'Linha do tempo' })).toContainText('Kyoto');
      await expect(page.getByText('Não foi possível carregar o globo')).toHaveCount(0);
      await expect(page.getByTestId('globe-canvas').locator('canvas')).toBeVisible();
      await page.waitForTimeout(1_200);
    },
  },
  {
    name: 'inicio-cartao',
    path: () => '/',
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Próxima viagem' })).toBeVisible();
    },
    target: (page) => page.getByRole('region', { name: 'Próxima viagem' }),
    extraMask: (page) => [page.locator('p[role="img"] span.inline-flex')],
  },
  {
    name: 'ajustes-online',
    path: () => '/configuracoes/online',
    online: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Recursos online' })).toBeVisible();
      await expect(page.getByText('Recursos online: ligado')).toBeVisible();
    },
  },
];

function defineShots(width: 1280 | 360): void {
  for (const theme of THEMES) {
    for (const screen of screens) {
      test(`${screen.name} no tema ${theme}`, async ({ page }) => {
        await freezeClockAt(page, '2026-11-22T13:00:00.000Z');
        await signIn(page);
        await apiSend(page.request, 'PATCH', '/api/v1/settings', {
          theme,
          density: 'comfortable',
          online: { enabled: screen.online },
        });

        await page.goto(screen.path(tripId));
        await screen.ready(page);
        await settle(page);

        const name = `${screen.name}-${String(width)}-${theme}.png`;
        const mask = [...shellMasks(page), ...(screen.extraMask?.(page) ?? [])];
        const target = screen.target?.(page);
        if (target !== undefined) {
          await expect(target).toHaveScreenshot(name, { mask });
          return;
        }
        await expect(page).toHaveScreenshot(name, { fullPage: true, mask });
      });
    }
  }
}

function defineCaptures(width: 1280 | 360): void {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'viagens-visual',
      'as duas larguras são capturadas no projeto de computador, com `test.use` próprio.',
    );
  });
  defineShots(width);
}

test.describe('baselines de Viagens em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  defineCaptures(1280);
});

test.describe('baselines de Viagens em 360 px', () => {
  test.use({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  defineCaptures(360);
});
