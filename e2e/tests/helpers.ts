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

/**
 * Cria o cofre de teste quando ele ainda não existe.
 *
 * Os specs de Finanças rodam sozinhos (`npx playwright test e2e/tests/financas.spec.ts
 * e2e/tests/95-regressao-visual-financas.spec.ts`) e, sem a suíte inteira, ninguém passou pelo
 * primeiro acesso: o servidor sobe com o cofre `uninitialized` e o `signIn` recusaria. É
 * idempotente — com o cofre criado, não faz nada — e usa a mesma senha dos outros specs.
 */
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

/** `AAAA-MM-DD` mais `amount` dias (dias de calendário, sem fuso e sem horário de verão). */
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

/** Texto literal para `RegExp` (nomes de conta e de meta têm espaço, acento e parêntese). */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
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

/** Relógio fixo num instante escolhido (as baselines do calendário usam um mês só delas). */
export async function freezeClockAt(page: Page, iso: string): Promise<void> {
  await page.clock.setFixedTime(new Date(iso));
}

/** `AAAA-MM-DD` no fuso de São Paulo para daqui a `offsetMs` (prazo e dia do feed). */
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

/* ------------------------------------------------------------------------------------------------
 * Semeadura pela API
 *
 * Os fluxos visíveis (diálogo, arrasto, escopo, checklist, paleta) são feitos na tela; o que é
 * só pré-requisito — um segundo calendário, uma série com `COUNT`, os passos da rotina — entra
 * pela API para o teste falhar no que ele se propõe a provar, e não em dez cliques de preparação.
 * Toda resposta é conferida campo a campo: nada de `any` nem de ler JSON sem forma.
 * ---------------------------------------------------------------------------------------------- */

/** Objeto JSON simples (nem `null`, nem lista) — guarda de tipo para respostas e itens. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Lista JSON — guarda de tipo que evita `any` do `Array.isArray`. */
export function isList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** Objeto JSON simples (nem `null`, nem lista). */
function expectRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`Resposta inesperada de ${what}: não é um objeto JSON.`);
  }
  const record: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) record[key] = item;
  return record;
}

/** Lista JSON de uma resposta da API, conferida em tempo de execução. */
function expectArray(value: unknown, what: string): unknown[] {
  if (!Array.isArray(value)) {
    throw new Error(`Resposta inesperada de ${what}: não é uma lista JSON.`);
  }
  return value;
}

/** `id` de um corpo já criado (evento, tarefa, rotina, lembrete ou página). */
export function idFrom(body: Record<string, unknown>, what: string): string {
  const id = body['id'];
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error(`Resposta de ${what} sem id.`);
  }
  return id;
}

/** `GET` autenticado pelo cookie da página; devolve o corpo como objeto. */
export async function apiGet(page: Page, target: string): Promise<Record<string, unknown>> {
  const response = await page.request.get(target);
  expect(response.ok(), `GET ${target} falhou (${response.status()})`).toBe(true);
  return expectRecord(await response.json(), `GET ${target}`);
}

/** `POST` autenticado (com os cabeçalhos de alteração); espera `201` e devolve o corpo. */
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

/** `PATCH` autenticado; espera `200` e devolve o corpo (usado para a lista de passos). */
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

/** `PUT` autenticado; espera `200` e devolve o corpo. */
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

/** Id do calendário padrão ("Pessoal"), criado na abertura do cofre. */
export async function defaultCalendarId(page: Page): Promise<string> {
  const body = await apiGet(page, '/api/v1/calendars');
  const items = expectArray(body['items'], 'GET /calendars');
  const first = items[0];
  if (first === undefined) throw new Error('O cofre não tem calendário nenhum.');
  return idFrom(expectRecord(first, 'GET /calendars (item)'), 'GET /calendars (item)');
}

/* ------------------------------------------------------------------------------------------------
 * Contas de Finanças
 *
 * As duas suítes de Finanças (`financas` e `95`) precisam das mesmas contas: uma lê a lista para
 * saber o que já existe e cria só o que falta, sem uma leitura por conta. A lista vem de fora
 * porque quem semeia já a tem em mãos (uma chamada por teste, não quatro).
 * ---------------------------------------------------------------------------------------------- */

/** Uma linha de `GET /finance/accounts`, conferida em tempo de execução. */
export interface AccountRow {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

/** Itens `{ id, name, kind }` de `GET /finance/accounts`, sem `any` na leitura. */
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

/**
 * Conta pelo nome, criada pela API quando ainda não está na lista já lida.
 *
 * `rows` é a lista que o teste buscou uma vez: a busca é do chamador para que quatro contas
 * custem uma leitura só. Nome e tipo do corpo criado são conferidos, para o retorno não mentir.
 */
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
