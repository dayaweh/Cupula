import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, type Page } from '@playwright/test';
import { CHANGE_HEADERS, dataDir, PASSWORD } from '../support.ts';

export { BASE_URL, PASSWORD, SHORT_PASSWORD } from '../support.ts';
export { dataDir } from '../support.ts';

/** Nome único por projeto (desktop/mobile) para não colidir com o mesmo teste do outro. */
export function unique(base: string, projectName: string): string {
  return `${base} ${projectName}`;
}

/** Entra pela API: mais rápido que a tela e é o mesmo caminho do app (cookie de sessão). */
export async function signIn(page: Page, password = PASSWORD): Promise<void> {
  const response = await page.request.post('/api/v1/auth/login', {
    headers: CHANGE_HEADERS,
    data: { password },
  });
  expect(response.ok(), `login pela API falhou (${response.status()})`).toBe(true);
}

/** Confere a senha mestra sem trocar de tela (usado antes da sessão existir). */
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

/** Cria lembretes direto pela API (só volume; os fluxos visíveis são feitos na tela). */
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

/** Lista as notificações mais recentes (pela API, com o cookie da página). */
export async function listNotifications(page: Page, limit = 10): Promise<NotificationItem[]> {
  const response = await page.request.get(`/api/v1/notifications?limit=${limit}`);
  expect(response.ok(), 'GET /notifications falhou').toBe(true);
  const parsed = (await response.json()) as { items: NotificationItem[] };
  return parsed.items;
}

/** Quantos lembretes ainda abertos (pendentes ou disparados) existem agora. */
export async function countOpenReminders(page: Page): Promise<number> {
  const response = await page.request.get('/api/v1/reminders?status=pending,fired&limit=100');
  expect(response.ok(), 'GET /reminders falhou').toBe(true);
  const parsed = (await response.json()) as { items: unknown[] };
  return parsed.items.length;
}

/** Quantos backups o servidor lista agora (a lista do app mostra os mesmos itens). */
export async function countBackups(page: Page): Promise<number> {
  const response = await page.request.get('/api/v1/backups');
  expect(response.ok(), 'GET /backups falhou').toBe(true);
  const parsed = (await response.json()) as { items: unknown[] };
  return parsed.items.length;
}

/** Número de não lidas no rótulo do sino (0 quando o rótulo é só "Notificações"). */
export async function bellCount(page: Page): Promise<number> {
  const label = await page
    .getByRole('button', { name: /^Notificações/ })
    .getAttribute('aria-label');
  const match = /Notificações(?:, (\d+) não lidas?)?/.exec(label ?? '');
  return match?.[1] === undefined ? 0 : Number(match[1]);
}

/**
 * Zera o limite de tentativas de senha (`auth-state.json`). Depois do teste de 429 a
 * espera de 30 s valeria para toda a suíte, então o próprio teste devolve o arquivo ao
 * estado vazio.
 */
export function resetPasswordThrottle(): void {
  writeFileSync(
    path.join(dataDir(), 'auth-state.json'),
    JSON.stringify({ version: 1, failures: 0, lockedUntil: 0 }),
    'utf8',
  );
}

/** Abre o menu da sessão no cabeçalho ("Sessão") e escolhe um item pelo nome. */
export async function chooseInUserMenu(page: Page, item: string): Promise<void> {
  await page.getByRole('button', { name: 'Sessão' }).click();
  await page.getByRole('menuitem', { name: item }).click();
}

/** Espera a casca estar pronta com a saudação da Tela Inicial. */
export async function expectHome(page: Page): Promise<void> {
  await expect(
    page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
  ).toBeVisible();
  await expect(page.getByText(/^Hoje é /)).toBeVisible();
}

/** Valor de `<input type="datetime-local">` para daqui a `offsetMs`, no relógio de São Paulo. */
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

/** Relógio fixo para as telas com data ou saudação (regressão visual). */
export async function freezeClock(page: Page): Promise<void> {
  await page.clock.setFixedTime(new Date('2026-11-14T13:00:00.000Z'));
}
