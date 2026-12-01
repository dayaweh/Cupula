import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { CHANGE_HEADERS, dataDir, PASSWORD } from '../support.ts';

export { BASE_URL, PASSWORD, SHORT_PASSWORD } from '../support.ts';
export { dataDir } from '../support.ts';

export function unique(base: string, projectName: string): string {
  return `${base} ${projectName}`;
}

export async function ensureTestVault(page: Page, password = PASSWORD): Promise<void> {
  const response = await page.request.get('/api/v1/status');
  expect(response.ok(), `GET /status falhou (${response.status()})`).toBe(true);
  const status: unknown = await response.json();
  if (!isRecord(status) || status['state'] !== 'uninitialized') return;

  const setup = await page.request.post('/api/v1/auth/setup', {
    headers: CHANGE_HEADERS,
    data: { password },
  });
  expect(setup.ok(), `setup do cofre falhou (${setup.status()})`).toBe(true);
}

export async function signIn(page: Page, password = PASSWORD): Promise<void> {
  const response = await page.request.post('/api/v1/auth/login', {
    headers: CHANGE_HEADERS,
    data: { password },
  });
  expect(response.ok(), `login pela API falhou (${response.status()})`).toBe(true);
}

export async function callApi(
  page: Page,
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  target: string,
  data: unknown,
): Promise<{ status: number; body: unknown }> {
  const response = await page.request.fetch(target, {
    method,
    headers: CHANGE_HEADERS,
    data,
  });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  return { status: response.status(), body };
}

export async function patchSettings(page: Page, patch: Record<string, unknown>): Promise<void> {
  const { status, body } = await callApi(page, 'PATCH', '/api/v1/settings', patch);
  expect(status, `PATCH /settings falhou: ${JSON.stringify(body)}`).toBe(200);
}

export const HOME_QUOTE = {
  text: 'A vida é o que acontece enquanto você faz planos.',
  author: 'Ana Terra',
} as const;

export async function seedHomeQuote(page: Page): Promise<void> {
  const body = await apiGet(page, '/api/v1/quotes');
  const items = body['items'];
  let found = false;
  if (Array.isArray(items)) {
    for (const item of items) {
      if (
        typeof item === 'object' &&
        item !== null &&
        Reflect.get(item, 'text') === HOME_QUOTE.text
      ) {
        found = true;
      }
    }
  }
  if (!found) {
    await apiCreate(page, '/api/v1/quotes', { text: HOME_QUOTE.text, author: HOME_QUOTE.author });
  }
  await patchSettings(page, { quotes: { builtIn: false } });
}

export async function seedReminders(
  page: Page,
  count: number,
  prefix: string,
  dueBase = Date.now() + 24 * 60 * 60_000,
): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const { status, body } = await callApi(page, 'POST', '/api/v1/reminders', {
      title: `${prefix} ${String(index + 1).padStart(2, '0')}`,
      dueAt: dueBase + index * 60_000,
    });
    expect(status, `criação de lembrete pela API falhou: ${JSON.stringify(body)}`).toBe(201);
  }
}

export interface NotificationItem {
  id: string;
  title: string;
  readAt: number | null;
}

export async function listNotifications(page: Page, limit = 10): Promise<NotificationItem[]> {
  const response = await page.request.get(`/api/v1/notifications?limit=${limit}`);
  expect(response.ok(), 'GET /notifications falhou').toBe(true);
  const parsed = (await response.json()) as { items: NotificationItem[] };
  return parsed.items;
}

export async function countOpenReminders(page: Page): Promise<number> {
  const response = await page.request.get('/api/v1/reminders?status=pending,fired&limit=100');
  expect(response.ok(), 'GET /reminders falhou').toBe(true);
  const parsed = (await response.json()) as { items: unknown[] };
  return parsed.items.length;
}

export async function countBackups(page: Page): Promise<number> {
  const response = await page.request.get('/api/v1/backups');
  expect(response.ok(), 'GET /backups falhou').toBe(true);
  const parsed = (await response.json()) as { items: unknown[] };
  return parsed.items.length;
}

export async function bellCount(page: Page): Promise<number> {
  const label = await page
    .getByRole('button', { name: /^Notificações/ })
    .getAttribute('aria-label');
  const match = /Notificações(?:, (\d+) não lidas?)?/.exec(label ?? '');
  return match?.[1] === undefined ? 0 : Number(match[1]);
}

export function resetPasswordThrottle(): void {
  writeFileSync(
    path.join(dataDir(), 'auth-state.json'),
    JSON.stringify({ version: 1, failures: 0, lockedUntil: 0 }),
    'utf8',
  );
}

export async function chooseInUserMenu(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'Sessão' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

export async function expectHome(page: Page): Promise<void> {
  await expect(
    page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
  ).toBeVisible();
  await expect(page.getByText(/^Hoje é /)).toBeVisible();
}

export function addDays(day: string, amount: number): string {
  const parts = day.split('-');
  const date = new Date(
    Date.UTC(
      Number(parts[0] ?? '0'),
      Number(parts[1] ?? '1') - 1,
      Number(parts[2] ?? '1') + amount,
    ),
  );
  return date.toISOString().slice(0, 10);
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

export function localDateTimeInput(offsetMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(Date.now() + offsetMs));
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`;
}

export async function freezeClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-11-14T13:00:00.000Z'));
}

export async function freezeClockAt(page: Page, iso: string): Promise<void> {
  await page.clock.setFixedTime(new Date(iso));
}

export function localDayInput(offsetMs = 0): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(Date.now() + offsetMs));
  const get = (type: string): string => parts.find((part) => part.type === type)?.value ?? '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function expectRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Resposta inesperada de ${what}: não é um objeto JSON.`);
  }
  const record: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) record[key] = item;
  return record;
}

function expectArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`Resposta inesperada de ${what}: não é uma lista JSON.`);
  }
  return value;
}

export function idFrom(body: Record<string, unknown>, what: string): string {
  const id = body['id'];
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error(`Resposta de ${what} sem id.`);
  }
  return id;
}

export async function apiGet(page: Page, target: string): Promise<Record<string, unknown>> {
  const response = await page.request.get(target);
  expect(response.ok(), `GET ${target} falhou (${response.status()})`).toBe(true);
  return expectRecord(await response.json(), `GET ${target}`);
}

export async function apiCreate(
  page: Page,
  target: string,
  data: unknown,
): Promise<Record<string, unknown>> {
  const response = await page.request.post(target, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json();
  expect(response.status(), `POST ${target} falhou: ${JSON.stringify(body)}`).toBe(201);
  return expectRecord(body, `POST ${target}`);
}

export async function apiPatch(
  page: Page,
  target: string,
  data: unknown,
): Promise<Record<string, unknown>> {
  const response = await page.request.patch(target, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json();
  expect(response.status(), `PATCH ${target} falhou: ${JSON.stringify(body)}`).toBe(200);
  return expectRecord(body, `PATCH ${target}`);
}

export async function apiPut(
  page: Page,
  target: string,
  data: unknown,
): Promise<Record<string, unknown>> {
  const response = await page.request.put(target, { headers: CHANGE_HEADERS, data });
  const body: unknown = await response.json();
  expect(response.status(), `PUT ${target} falhou: ${JSON.stringify(body)}`).toBe(200);
  return expectRecord(body, `PUT ${target}`);
}

export async function defaultCalendarId(page: Page): Promise<string> {
  const body = await apiGet(page, '/api/v1/calendars');
  const items = expectArray(body['items'], 'GET /calendars');
  const first = items[0];
  if (first === undefined) throw new Error('O cofre não tem calendário nenhum.');
  return idFrom(expectRecord(first, 'GET /calendars (item)'), 'GET /calendars (item)');
}

export interface AccountRow {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

export function accountRows(body: Record<string, unknown>): AccountRow[] {
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /finance/accounts sem lista de itens.');
  const rows: AccountRow[] = [];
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

export async function ensureAccount(
  page: Page,
  rows: readonly AccountRow[],
  input: Record<string, unknown>,
): Promise<AccountRow> {
  const name = input['name'];
  if (typeof name !== 'string') throw new Error('Conta semeada sem nome.');
  const found = rows.find((row) => row.name === name);
  if (found !== undefined) return found;
  const created = await apiCreate(page, '/api/v1/finance/accounts', input);
  const id = created['id'];
  const kind = created['kind'];
  if (typeof id !== 'string' || typeof kind !== 'string') {
    throw new Error('POST /finance/accounts sem id ou tipo.');
  }
  return { id, name, kind };
}
