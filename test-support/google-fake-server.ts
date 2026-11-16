/**
 * Servidor falso do Google — contrato da fase 3 (`docs/contratos/fase-3.md`, seção 6.9).
 *
 * Um único servidor HTTP em `127.0.0.1` que implementa **só** o subconjunto do Google que a
 * Cúpula usa: OAuth 2.0 (authorize/token/revoke, com PKCE S256 conferido de verdade) e Calendar v3
 * (calendarList; events list/insert/patch/delete/instances/move). Sem rede externa, sem
 * dependência nova (`node:http`) e determinístico: o relógio é injetado e nenhuma resposta depende
 * do relógio real. Nenhum teste chama o Google de verdade.
 *
 * Este arquivo é contrato para as pistas B, C e F. Mudança nele é avisada a todos (seção 9.7).
 *
 * ## Como subir e derrubar
 *
 * ```ts
 * import { startGoogleFakeServer } from '../../../test-support/google-fake-server.ts';
 *
 * const fake = await startGoogleFakeServer();                  // porta 0, escolhida pelo SO
 * const e2e = await startGoogleFakeServer({ port: 4452 });    // e2e: porta fixa (6.9)
 * fake.url;       // http://127.0.0.1:<porta>
 * fake.endpoints; // { auth, token, revoke, api } já apontando para o falso
 * await fake.close();
 * ```
 *
 * `fake.endpoints` tem o formato de `GoogleEndpoints` (contrato 4.1). A URL pública é sempre
 * `127.0.0.1` (nunca `localhost`, nunca outro host): o servidor recusa `redirect_uri` que não seja
 * loopback, para servir a testes de OAuth sem nenhuma chance de redirecionar para fora.
 *
 * ## OAuth de mentira, PKCE de verdade
 *
 * - `GET  /o/oauth2/v2/auth` — valida `client_id`, `response_type=code`, `redirect_uri` loopback,
 *   `code_challenge` e `code_challenge_method=S256`, e responde `302` para o `redirect_uri` com
 *   `code` + `state`.
 * - `POST /token` — `grant_type=authorization_code` (confere `code`, `code_verifier` S256,
 *   `redirect_uri` e `client_id`) ou `grant_type=refresh_token`. Recusa verifier que não casa com
 *   o challenge (`400 invalid_grant`), que é o que prova que o fluxo usa PKCE e não só o parâmetro.
 * - `POST /revoke?token=…` — `200` para token conhecido, `400 invalid_token` caso contrário; revoga
 *   todos os tokens (comportamento documentado do Google).
 *
 * Tokens são fixos e falsos: `test-access-1`, `test-refresh-1` (as constantes abaixo). O primeiro
 * `authorization_code` devolve `test-refresh-1`; reconectar devolve `test-refresh-2`, etc.
 *
 * Para pular o navegador num teste de domínio:
 *
 * ```ts
 * const code = fake.authorize({ codeVerifier, redirectUri }); // registra o par PKCE e devolve code
 * ```
 *
 * ## Fixtures
 *
 * ```ts
 * const cal = fake.addCalendar({ id: 'primary@exemplo.com', primary: true });
 * const evento = fake.addEvent(cal.id, {
 *   summary: 'Reunião',
 *   start: { dateTime: '2026-11-16T09:00:00-03:00', timeZone: 'America/Sao_Paulo' },
 *   end: { dateTime: '2026-11-16T10:00:00-03:00', timeZone: 'America/Sao_Paulo' },
 * });
 * fake.addSeries(cal.id, { summary: 'Diária', start: ..., end: ..., recurrence: ['RRULE:FREQ=DAILY'] });
 * fake.addException(cal.id, serie.id, { originalStartTime: { dateTime: '2026-11-17T09:00:00-03:00' } });
 * fake.deleteEvent(cal.id, evento.id);
 * ```
 *
 * `addException` cria a exceção/instância com id no formato do Google
 * (`<idDaSérie>_<originalStart em UTC>`, ex.: `evt_1_20261116T120000Z`), que é o id que o envio
 * usa em `PATCH`. `status` padrão da exceção é `cancelled`; para uma ocorrência alterada, passe
 * `status: 'confirmed'` com `start`/`end`. O falso **não expande RRULE**: `/instances` devolve as
 * exceções/instâncias criadas por fixture (o espelho de série da pista B5 monta as ocorrências
 * assim).
 *
 * ## Falhas injetáveis
 *
 * ```ts
 * fake.failNext({ status: 403, reason: 'rateLimitExceeded' }); // próxima requisição
 * fake.failNext({ status: 500, times: 2 });                    // duas seguidas
 * fake.failNext({ status: 200, body: 'x'.repeat(2 * 1024 * 1024) }); // corpo hostil (S21)
 * fake.failNext({ status: 403, reason: 'insufficientPermissions', pathIncludes: '/events' });
 * fake.delay(120);                                             // atrasa a próxima requisição
 * fake.expireSyncToken(calendarId);                            // próximo syncToken → 410
 * fake.expireAccessToken();                                    // próximo Bearer → 401
 * fake.setAccessTokenTtl(1_000);                               // expiração curta, no relógio injetado
 * fake.invalidateRefreshToken();                               // próximo refresh → 400 invalid_grant
 * fake.setConsent('denied');                                   // authorize volta error=access_denied
 * fake.failNext({ status: 400, reason: 'invalid_grant', pathIncludes: '/token' }); // erro OAuth
 * ```
 *
 * Erros do Calendar saem no formato do Google (`{ error: { code, message, errors: [{ reason }] } }`);
 * erros do OAuth saem como `{ error, error_description }`.
 *
 * ## Estado e relógio
 *
 * ```ts
 * fake.requests;                 // log de todas as requisições (método, caminho, query, headers, corpo cru)
 * fake.countRequests({ method: 'POST', pathIncludes: '/events' });
 * fake.listCalendars();          // cópias das fixtures
 * fake.listEvents(calendarId);   // eventos vivos (sem tombstones)
 * fake.getEvent(calendarId, id); // null quando não existe ou foi apagado
 * fake.getTokens();              // { access: ['test-access-1'], refresh: ['test-refresh-1'] }
 * fake.revokedTokens;            // tokens que passaram pelo /revoke
 * fake.now(); fake.setNow(ms); fake.advance(ms); // relógio injetado
 * fake.reset(); fake.clearRequests();            // zera fixtures/log entre cenários
 * fake.codeChallenge(verifier);  // BASE64URL(SHA256(code_verifier)), sem padding
 * ```
 *
 * O relógio começa em `FAKE_GOOGLE_DEFAULT_NOW` e **avança `tickMs` (1 s por padrão) a cada
 * mutação**; `updated`/`created` saem sempre dele, nunca de `Date.now()`. `created` é congelado na
 * criação e `updated` muda a cada `PATCH`/`DELETE`. `setNow` fixa a base e `advance` move o relógio
 * (usado no teste de "vence o mais recente"). `tickMs: 0` deixa o relógio parado.
 *
 * ## Regras do falso que os testes podem assumir
 *
 * - `syncToken` = `sync.<geração>.<revisão>`; só vale para o calendário da URL. `410` quando a
 *   geração muda (`expireSyncToken`), quando o token é malformado ou de outra geração.
 * - `etag` = `"r<revisão>"`; `If-Match` divergente → `412`; `If-Match: *` é aceito se o recurso
 *   existe; `PATCH` sem `If-Match` também é aceito (como no Google, o cabeçalho não é documentado).
 * - `PATCH` é mescla rasa: campo enviado substitui o valor inteiro (objetos e arrays incluídos);
 *   campo não enviado permanece — `attendees`, `conferenceData` e `attachments` sobrevivem.
 * - `POST /events` com `iCalUID` repetido → `409 duplicate`; `events.list?iCalUID=` acha o evento.
 * - `updated` e `etag` são determinísticos; não há `Date.now()` no caminho de resposta.
 * - Paginação por `maxResults` (padrão 250, teto 2 500); `nextSyncToken` **só na última página**.
 * - Parâmetros congelados: a sincronização incremental precisa repetir `showDeleted`, `eventTypes`
 *   e `maxResults` da primeira; divergência → `400` (regra do contrato 2.5). `timeMin`, `timeMax`,
 *   `orderBy`, `updatedMin`, `q` e `iCalUID` junto de `syncToken` → `400`.
 * - `singleEvents=true` → `400`: o falso não expande regra (a expansão é do domínio, ADR 0009).
 * - Item apagado ou `status='cancelled'` volta na listagem só com `id`, `status` e, quando a
 *   fixture pedir, `recurringEventId` + `originalStartTime` (regra de 6.9).
 */

import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

/** Relógio inicial do falso: 16/11/2026 12:00 UTC. */
export const FAKE_GOOGLE_DEFAULT_NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
/** Cliente OAuth de fixture (Desktop app de mentira). */
export const FAKE_GOOGLE_CLIENT_ID = 'test-client-id';
export const FAKE_GOOGLE_CLIENT_SECRET = 'test-client-secret'; // scan-secrets: allow (valor fictício só do servidor falso)
/** Escopos que a Cúpula pede (contrato 2.1), na ordem do pedido. */
export const FAKE_GOOGLE_SCOPES =
  'https://www.googleapis.com/auth/calendar.events.owned https://www.googleapis.com/auth/calendar.calendarlist.readonly';
/** Primeiro access token emitido. */
export const FAKE_GOOGLE_ACCESS_TOKEN = 'test-access-1';
/** Primeiro refresh token emitido. */
export const FAKE_GOOGLE_REFRESH_TOKEN = 'test-refresh-1';
/** `redirect_uri` de fixture usado nos testes de OAuth (loopback). */
export const FAKE_GOOGLE_REDIRECT_URI = 'http://127.0.0.1:4317/api/v1/integrations/google/callback';

const ACCESS_TOKEN_TTL_MS = 3_600_000;
const CODE_TTL_MS = 600_000;
const DEFAULT_MAX_RESULTS = 250;
const MAX_RESULTS_CAP = 2_500;
const MAX_CALENDAR_LIST_RESULTS = 250;
const MAX_REQUEST_BYTES = 2 * 1024 * 1024;
const FORBIDDEN_WITH_SYNC_TOKEN = [
  'timeMin',
  'timeMax',
  'orderBy',
  'updatedMin',
  'q',
  'iCalUID',
  'privateExtendedProperty',
  'sharedExtendedProperty',
];

/** Endpoints no formato de `GoogleEndpoints` (contrato 4.1). */
export interface FakeGoogleEndpoints {
  readonly auth: string;
  readonly token: string;
  readonly revoke: string;
  readonly api: string;
}

export type FakeAccessRole =
  'owner' | 'writer' | 'reader' | 'freeBusyReader' | 'writerWithoutPrivateAccess';

export interface FakeCalendarInput {
  id?: string;
  summary?: string;
  accessRole?: FakeAccessRole;
  primary?: boolean;
  backgroundColor?: string;
  timeZone?: string;
}

export interface FakeCalendar {
  id: string;
  summary: string;
  accessRole: FakeAccessRole;
  primary: boolean;
  backgroundColor: string;
  timeZone: string;
}

/** `start`/`end` do Google: `date` (dia inteiro) ou `dateTime` (com offset) + `timeZone`. */
export interface FakeEventTime {
  date?: string;
  dateTime?: string;
  timeZone?: string;
}

export interface FakeEventInput {
  id?: string;
  summary?: string;
  description?: string | null;
  location?: string | null;
  status?: string;
  eventType?: string;
  start: FakeEventTime;
  end: FakeEventTime;
  recurrence?: string[];
  iCalUID?: string;
  recurringEventId?: string;
  originalStartTime?: FakeEventTime;
  [campo: string]: unknown;
}

export interface FakeExceptionInput {
  originalStartTime: FakeEventTime;
  status?: string;
  summary?: string;
  start?: FakeEventTime;
  end?: FakeEventTime;
  [campo: string]: unknown;
}

/** Recurso de evento devolvido pelas fixtures e pelas respostas do falso. */
export interface FakeEventResource {
  kind: 'calendar#event';
  id: string;
  etag: string;
  status: string;
  htmlLink: string;
  created: string;
  updated: string;
  summary: string;
  description?: string | null;
  location?: string | null;
  start: FakeEventTime;
  end: FakeEventTime;
  eventType: string;
  iCalUID: string;
  sequence: number;
  recurrence?: string[];
  recurringEventId?: string;
  originalStartTime?: FakeEventTime;
  [campo: string]: unknown;
}

export interface FakeRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  /** Corpo cru (formulário ou JSON), exatamente como chegou. */
  body: string;
  /** Relógio injetado no momento da requisição. */
  at: number;
}

export interface FakeFailure {
  status: number;
  reason?: string;
  message?: string;
  /** Corpo cru (usado para simular resposta gigante/hostil). Sem isso, sai JSON de erro do Google. */
  body?: string;
  headers?: Record<string, string>;
  /** Só falha requisições deste método. */
  method?: string;
  /** Só falha caminhos que contenham este trecho. */
  pathIncludes?: string;
  /** Quantas requisições falham seguidas (padrão 1). */
  times?: number;
}

export interface FakeAuthorizeInput {
  codeVerifier: string;
  redirectUri: string;
  scopes?: string;
  clientId?: string;
}

export interface GoogleFakeServerOptions {
  /** Porta fixa (e2e usa 4452); padrão 0, escolhida pelo SO. */
  port?: number;
  /** Base do relógio injetado; padrão `FAKE_GOOGLE_DEFAULT_NOW`. */
  startAt?: number;
  /** Quanto o relógio avança a cada mutação; padrão 1 000 ms. `0` congela. */
  tickMs?: number;
  /** `maxResults` quando a requisição não manda; padrão 250. */
  defaultMaxResults?: number;
  /** Validade do access token no relógio injetado; padrão 1 h. */
  accessTokenTtlMs?: number;
  /** Validade do `code`; padrão 10 min. */
  codeTtlMs?: number;
  clientId?: string;
  clientSecret?: string;
  scopes?: string;
  /** Consentimento inicial do `/o/oauth2/v2/auth`. */
  consent?: 'granted' | 'denied';
}

export interface GoogleFakeServer {
  readonly url: string;
  readonly port: number;
  readonly endpoints: FakeGoogleEndpoints;
  /** Log de requisições, em ordem de chegada. */
  readonly requests: readonly FakeRequest[];
  /** Tokens que passaram pelo `/revoke`. */
  readonly revokedTokens: readonly string[];

  close(): Promise<void>;
  /** Zera fixtures, falhas, log, tokens e o relógio (mantém porta e cliente OAuth). */
  reset(): void;
  clearRequests(): void;

  addCalendar(input?: FakeCalendarInput): FakeCalendar;
  addEvent(calendarId: string, input: FakeEventInput): FakeEventResource;
  addSeries(calendarId: string, input: FakeEventInput): FakeEventResource;
  addException(calendarId: string, masterId: string, input: FakeExceptionInput): FakeEventResource;
  deleteEvent(calendarId: string, eventId: string): void;

  listCalendars(): FakeCalendar[];
  listEvents(calendarId: string): FakeEventResource[];
  getEvent(calendarId: string, eventId: string): FakeEventResource | null;
  getTokens(): { access: string[]; refresh: string[] };
  countRequests(filter?: { method?: string; pathIncludes?: string }): number;

  failNext(failure: FakeFailure): void;
  delay(ms: number): void;
  expireSyncToken(calendarId: string): void;
  expireAccessToken(): void;
  setAccessTokenTtl(ms: number): void;
  invalidateRefreshToken(): void;
  setConsent(result: 'granted' | 'denied'): void;

  setNow(ms: number): void;
  advance(ms: number): void;
  now(): number;

  /** Registra um par PKCE e devolve o `code` sem passar pelo navegador. */
  authorize(input: FakeAuthorizeInput): string;
  /** `BASE64URL(SHA256(verifier))` sem padding — o mesmo cálculo do cliente real. */
  codeChallenge(codeVerifier: string): string;
}

interface StoredEvent {
  resource: FakeEventResource;
  revision: number;
  deletedRevision: number | null;
}

interface StoredCalendar {
  calendar: FakeCalendar;
  revision: number;
  generation: number;
  events: Map<string, StoredEvent>;
  fullSyncParams: string | null;
}

interface PendingCode {
  challenge: string;
  redirectUri: string;
  scopes: string;
  clientId: string;
  createdAt: number;
  used: boolean;
}

interface FailureEntry extends FakeFailure {
  remaining: number;
}

interface FakeState {
  url: string;
  port: number;
  clockMs: number;
  startAt: number;
  tickMs: number;
  defaultMaxResults: number;
  accessTokenTtlMs: number;
  codeTtlMs: number;
  clientId: string;
  clientSecret: string;
  scopes: string;
  consent: 'granted' | 'denied';
  initialConsent: 'granted' | 'denied';
  calendars: Map<string, StoredCalendar>;
  calendarCounter: number;
  eventCounter: number;
  tokenCounter: number;
  refreshCounter: number;
  codeCounter: number;
  requests: FakeRequest[];
  failures: FailureEntry[];
  delays: number[];
  revoked: string[];
  accessTokens: Map<string, number>;
  refreshTokens: Set<string>;
  codes: Map<string, PendingCode>;
}

class FakeHttpError extends Error {
  readonly status: number;
  readonly reason: string;

  constructor(status: number, reason: string, message: string) {
    super(message);
    this.name = 'FakeHttpError';
    this.status = status;
    this.reason = reason;
  }
}

class OAuthError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(code: string, description: string, status = 400) {
    super(description);
    this.name = 'OAuthError';
    this.code = code;
    this.status = status;
  }
}

// ---------------------------------------------------------------------------------------------
// Helpers de forma (nada de `any`: tudo entra por `unknown` e é estreitado)
// ---------------------------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(source: Record<string, unknown>, key: string): string | null {
  const value = source[key];
  return typeof value === 'string' ? value : null;
}

function readStringArray(source: Record<string, unknown>, key: string): string[] | null {
  const value = source[key];
  if (!Array.isArray(value)) return null;
  const items: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') return null;
    items.push(item);
  }
  return items;
}

function parseEventTime(value: unknown): FakeEventTime | null {
  if (!isRecord(value)) return null;
  const date = readString(value, 'date');
  const dateTime = readString(value, 'dateTime');
  const timeZone = readString(value, 'timeZone');
  if (date === null && dateTime === null) return null;
  if (date !== null && !/^\d{4}-\d{2}-\d{2}$/u.test(date)) return null;
  if (dateTime !== null && Number.isNaN(Date.parse(dateTime))) return null;
  const time: FakeEventTime = {};
  if (date !== null) time.date = date;
  if (dateTime !== null) time.dateTime = dateTime;
  if (timeZone !== null) time.timeZone = timeZone;
  return time;
}

function instanceSuffix(time: FakeEventTime): string {
  if (time.dateTime !== undefined) {
    const instant = new Date(time.dateTime);
    return instant
      .toISOString()
      .replace(/[-:]/gu, '')
      .replace(/\.\d{3}Z$/u, 'Z');
  }
  return (time.date ?? '').replace(/-/gu, '');
}

function parseJsonBody(body: string): unknown {
  if (body.trim().length === 0) {
    throw new FakeHttpError(400, 'invalid', 'corpo vazio');
  }
  try {
    const value: unknown = JSON.parse(body);
    return value;
  } catch {
    throw new FakeHttpError(400, 'invalid', 'JSON inválido');
  }
}

function requireRecord(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) {
    throw new FakeHttpError(400, 'invalid', 'corpo deve ser um objeto JSON');
  }
  return value;
}

function googleErrorBody(
  code: number,
  message: string,
  reason: string,
): {
  error: {
    code: number;
    message: string;
    errors: { domain: string; reason: string; message: string }[];
  };
} {
  return {
    error: {
      code,
      message,
      errors: [{ domain: 'global', reason, message }],
    },
  };
}

function etagFor(revision: number): string {
  return `"r${String(revision)}"`;
}

function byRevisionThenId(left: StoredEvent, right: StoredEvent): number {
  const leftRevision = left.deletedRevision ?? left.revision;
  const rightRevision = right.deletedRevision ?? right.revision;
  if (leftRevision !== rightRevision) return leftRevision - rightRevision;
  return left.resource.id.localeCompare(right.resource.id);
}

function effectiveRevision(event: StoredEvent): number {
  return event.deletedRevision ?? event.revision;
}

function base64Url(buffer: Buffer): string {
  return buffer.toString('base64url');
}

/** `BASE64URL(SHA256(verifier))` sem padding (RFC 7636, S256). */
function pkceS256(codeVerifier: string): string {
  return base64Url(createHash('sha256').update(codeVerifier).digest());
}

function isLoopbackRedirect(redirectUri: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(redirectUri);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:') return false;
  return (
    parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost' || parsed.hostname === '::1'
  );
}

// ---------------------------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------------------------

function createState(options: GoogleFakeServerOptions): FakeState {
  return {
    url: '',
    port: 0,
    clockMs: options.startAt ?? FAKE_GOOGLE_DEFAULT_NOW,
    startAt: options.startAt ?? FAKE_GOOGLE_DEFAULT_NOW,
    tickMs: options.tickMs ?? 1_000,
    defaultMaxResults: options.defaultMaxResults ?? DEFAULT_MAX_RESULTS,
    accessTokenTtlMs: options.accessTokenTtlMs ?? ACCESS_TOKEN_TTL_MS,
    codeTtlMs: options.codeTtlMs ?? CODE_TTL_MS,
    clientId: options.clientId ?? FAKE_GOOGLE_CLIENT_ID,
    clientSecret: options.clientSecret ?? FAKE_GOOGLE_CLIENT_SECRET, // scan-secrets: allow (constante do servidor falso)
    scopes: options.scopes ?? FAKE_GOOGLE_SCOPES,
    consent: options.consent ?? 'granted',
    initialConsent: options.consent ?? 'granted',
    calendars: new Map<string, StoredCalendar>(),
    calendarCounter: 0,
    eventCounter: 0,
    tokenCounter: 0,
    refreshCounter: 0,
    codeCounter: 0,
    requests: [],
    failures: [],
    delays: [],
    revoked: [],
    accessTokens: new Map<string, number>(),
    refreshTokens: new Set<string>(),
    codes: new Map<string, PendingCode>(),
  };
}

function resetState(state: FakeState): void {
  state.clockMs = state.startAt;
  state.calendars.clear();
  state.calendarCounter = 0;
  state.eventCounter = 0;
  state.tokenCounter = 0;
  state.refreshCounter = 0;
  state.codeCounter = 0;
  state.requests.length = 0;
  state.failures.length = 0;
  state.delays.length = 0;
  state.revoked.length = 0;
  state.accessTokens.clear();
  state.refreshTokens.clear();
  state.codes.clear();
  state.consent = state.initialConsent;
}

function nextClockIso(state: FakeState): string {
  state.clockMs += state.tickMs;
  return new Date(state.clockMs).toISOString();
}

function issueAccessToken(state: FakeState): string {
  state.tokenCounter += 1;
  const token = `test-access-${String(state.tokenCounter)}`;
  state.accessTokens.set(token, state.clockMs + state.accessTokenTtlMs);
  return token;
}

function issueRefreshToken(state: FakeState): string {
  state.refreshCounter += 1;
  const token = `test-refresh-${String(state.refreshCounter)}`;
  state.refreshTokens.add(token);
  return token;
}

// ---------------------------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------------------------

function requireCalendar(state: FakeState, calendarId: string): StoredCalendar {
  const stored = state.calendars.get(calendarId);
  if (stored === undefined) {
    throw new FakeHttpError(404, 'notFound', `calendário não encontrado: ${calendarId}`);
  }
  return stored;
}

function addCalendar(state: FakeState, input: FakeCalendarInput = {}): FakeCalendar {
  state.calendarCounter += 1;
  const id = input.id ?? `cal_${String(state.calendarCounter)}`;
  if (state.calendars.has(id)) {
    throw new Error(`fixture inválida: calendário já existe (${id})`);
  }
  const calendar: FakeCalendar = {
    id,
    summary: input.summary ?? id,
    accessRole: input.accessRole ?? 'owner',
    primary: input.primary ?? false,
    backgroundColor: input.backgroundColor ?? '#039be5',
    timeZone: input.timeZone ?? 'America/Sao_Paulo',
  };
  state.calendars.set(id, {
    calendar,
    revision: 0,
    generation: 0,
    events: new Map<string, StoredEvent>(),
    fullSyncParams: null,
  });
  return { ...calendar };
}

const RESOURCE_RESERVED_KEYS = new Set([
  'id',
  'kind',
  'etag',
  'htmlLink',
  'created',
  'updated',
  'sequence',
  'status',
  'summary',
  'start',
  'end',
  'eventType',
  'iCalUID',
  'recurrence',
  'recurringEventId',
  'originalStartTime',
]);

function createEventResource(
  state: FakeState,
  calendar: StoredCalendar,
  payload: Record<string, unknown>,
  forcedId?: string,
): FakeEventResource {
  const start = parseEventTime(payload['start']);
  const end = parseEventTime(payload['end']);
  if (start === null || end === null) {
    throw new FakeHttpError(400, 'invalid', 'start/end ausentes ou inválidos');
  }
  const requestedId = forcedId ?? readString(payload, 'id');
  const id = requestedId ?? `evt_${String(++state.eventCounter)}`;
  if (calendar.events.has(id)) {
    throw new FakeHttpError(409, 'duplicate', `id já existe neste calendário: ${id}`);
  }
  const recurrence = readStringArray(payload, 'recurrence');
  if (payload['recurrence'] !== undefined && recurrence === null) {
    throw new FakeHttpError(400, 'invalid', 'recurrence deve ser lista de strings');
  }
  calendar.revision += 1;
  const updated = nextClockIso(state);
  const resource: FakeEventResource = {
    kind: 'calendar#event',
    id,
    etag: etagFor(calendar.revision),
    status: readString(payload, 'status') ?? 'confirmed',
    htmlLink: `https://www.google.com/calendar/event?eid=${encodeURIComponent(id)}`,
    created: updated,
    updated,
    summary: readString(payload, 'summary') ?? '',
    start,
    end,
    eventType: readString(payload, 'eventType') ?? 'default',
    iCalUID: readString(payload, 'iCalUID') ?? `${id}@fake.google.local`,
    sequence: 0,
  };
  if (recurrence !== null) resource.recurrence = recurrence;
  const recurringEventId = readString(payload, 'recurringEventId');
  if (recurringEventId !== null) resource.recurringEventId = recurringEventId;
  const originalStartTime = parseEventTime(payload['originalStartTime']);
  if (originalStartTime !== null) resource.originalStartTime = originalStartTime;
  for (const [key, value] of Object.entries(payload)) {
    if (RESOURCE_RESERVED_KEYS.has(key)) continue;
    resource[key] = value;
  }
  return resource;
}

function storeEvent(
  state: FakeState,
  calendar: StoredCalendar,
  payload: Record<string, unknown>,
  forcedId?: string,
): StoredEvent {
  const resource = createEventResource(state, calendar, payload, forcedId);
  const stored: StoredEvent = {
    resource,
    revision: calendar.revision,
    deletedRevision: null,
  };
  calendar.events.set(resource.id, stored);
  return stored;
}

function addEvent(state: FakeState, calendarId: string, input: FakeEventInput): FakeEventResource {
  const calendar = requireCalendar(state, calendarId);
  const stored = storeEvent(state, calendar, { ...input });
  return structuredClone(stored.resource);
}

function addSeries(state: FakeState, calendarId: string, input: FakeEventInput): FakeEventResource {
  const recurrence = readStringArray({ ...input }, 'recurrence');
  if (recurrence === null || recurrence.length === 0) {
    throw new Error('fixture inválida: addSeries exige `recurrence` com pelo menos uma linha');
  }
  return addEvent(state, calendarId, input);
}

function addException(
  state: FakeState,
  calendarId: string,
  masterId: string,
  input: FakeExceptionInput,
): FakeEventResource {
  const calendar = requireCalendar(state, calendarId);
  const masterEntry = calendar.events.get(masterId);
  if (masterEntry === undefined || masterEntry.deletedRevision !== null) {
    throw new Error(`fixture inválida: série não existe (${masterId})`);
  }
  const originalStartTime = parseEventTime(input.originalStartTime);
  if (originalStartTime === null) {
    throw new Error('fixture inválida: originalStartTime ausente ou inválido');
  }
  const id = `${masterId}_${instanceSuffix(originalStartTime)}`;
  const payload: Record<string, unknown> = { ...input };
  payload['summary'] = input.summary ?? masterEntry.resource.summary;
  payload['start'] = input.start ?? originalStartTime;
  payload['end'] = input.end ?? originalStartTime;
  payload['status'] = input.status ?? 'cancelled';
  payload['recurringEventId'] = masterId;
  payload['originalStartTime'] = originalStartTime;
  const stored = storeEvent(state, calendar, payload, id);
  return structuredClone(stored.resource);
}

function deleteEventFixture(state: FakeState, calendarId: string, eventId: string): void {
  const calendar = requireCalendar(state, calendarId);
  const stored = calendar.events.get(eventId);
  if (stored === undefined) {
    throw new Error(`fixture inválida: evento não existe (${eventId})`);
  }
  if (stored.deletedRevision !== null) {
    throw new Error(`fixture inválida: evento já apagado (${eventId})`);
  }
  calendar.revision += 1;
  stored.deletedRevision = calendar.revision;
  nextClockIso(state);
}

// ---------------------------------------------------------------------------------------------
// Leitura/escrita de eventos por HTTP
// ---------------------------------------------------------------------------------------------

function listedEvent(event: StoredEvent): Record<string, unknown> {
  if (event.deletedRevision !== null || event.resource.status === 'cancelled') {
    const truncated: Record<string, unknown> = {
      id: event.resource.id,
      status: 'cancelled',
    };
    if (event.resource.recurringEventId !== undefined) {
      truncated['recurringEventId'] = event.resource.recurringEventId;
    }
    if (event.resource.originalStartTime !== undefined) {
      truncated['originalStartTime'] = event.resource.originalStartTime;
    }
    return truncated;
  }
  return structuredClone(event.resource);
}

function isCancelledOrDeleted(event: StoredEvent): boolean {
  return event.deletedRevision !== null || event.resource.status === 'cancelled';
}

function readBooleanParam(url: URL, name: string, fallback: boolean): boolean {
  const raw = url.searchParams.get(name);
  if (raw === null) return fallback;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new FakeHttpError(400, 'invalid', `parâmetro ${name} inválido: ${raw}`);
}

function readMaxResults(url: URL, fallback: number, cap: number): number {
  const raw = url.searchParams.get('maxResults');
  if (raw === null) return Math.min(fallback, cap);
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > cap) {
    throw new FakeHttpError(400, 'invalid', `maxResults inválido: ${raw}`);
  }
  return parsed;
}

function readPageOffset(url: URL): number {
  const raw = url.searchParams.get('pageToken');
  if (raw === null) return 0;
  const match = /^page\.(\d+)$/u.exec(raw);
  if (match === null || match[1] === undefined) {
    throw new FakeHttpError(400, 'invalid', `pageToken inválido: ${raw}`);
  }
  const offset = Number.parseInt(match[1], 10);
  if (!Number.isInteger(offset) || offset < 0) {
    throw new FakeHttpError(400, 'invalid', `pageToken inválido: ${raw}`);
  }
  return offset;
}

function readEventTypes(url: URL): string[] | null {
  const raw = url.searchParams.get('eventTypes');
  if (raw === null || raw.length === 0) return null;
  const types = raw
    .split(',')
    .map((type) => type.trim())
    .filter((type) => type.length > 0);
  return types.length === 0 ? null : types;
}

function parseSyncToken(token: string): { generation: number; revision: number } | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'sync') return null;
  const generation = Number.parseInt(parts[1] ?? '', 10);
  const revision = Number.parseInt(parts[2] ?? '', 10);
  if (!Number.isInteger(generation) || !Number.isInteger(revision)) return null;
  if (generation < 0 || revision < 0) return null;
  return { generation, revision };
}

function canonicalSyncParams(
  showDeleted: boolean,
  eventTypes: string[] | null,
  maxResults: number,
): string {
  return [
    `showDeleted=${String(showDeleted)}`,
    `eventTypes=${eventTypes === null ? '' : eventTypes.join(',')}`,
    `maxResults=${String(maxResults)}`,
  ].join(';');
}

interface EventsPage {
  items: Record<string, unknown>[];
  nextPageToken: string | null;
  nextSyncToken: string | null;
}

function listEventsPage(state: FakeState, calendar: StoredCalendar, url: URL): EventsPage {
  const showDeleted = readBooleanParam(url, 'showDeleted', false);
  const singleEvents = readBooleanParam(url, 'singleEvents', false);
  if (singleEvents) {
    throw new FakeHttpError(
      400,
      'invalid',
      'singleEvents=true não é suportado pelo servidor falso: a expansão de série é do domínio (ADR 0009)',
    );
  }
  const eventTypes = readEventTypes(url);
  const maxResults = readMaxResults(url, state.defaultMaxResults, MAX_RESULTS_CAP);
  const syncTokenRaw = url.searchParams.get('syncToken');
  const iCalUid = url.searchParams.get('iCalUID');

  if (syncTokenRaw !== null) {
    for (const forbidden of FORBIDDEN_WITH_SYNC_TOKEN) {
      if (url.searchParams.has(forbidden)) {
        throw new FakeHttpError(
          400,
          'invalid',
          `${forbidden} não pode ser enviado junto de syncToken`,
        );
      }
    }
    if (calendar.fullSyncParams !== null) {
      const current = canonicalSyncParams(showDeleted, eventTypes, maxResults);
      if (current !== calendar.fullSyncParams) {
        throw new FakeHttpError(
          400,
          'invalid',
          'parâmetros diferentes da sincronização inicial (showDeleted/eventTypes/maxResults)',
        );
      }
    }
  }

  const matchesType = (event: StoredEvent): boolean =>
    eventTypes === null || eventTypes.includes(event.resource.eventType);

  let candidates: StoredEvent[];
  if (iCalUid !== null) {
    candidates = [...calendar.events.values()].filter(
      (event) =>
        !isCancelledOrDeleted(event) && matchesType(event) && event.resource.iCalUID === iCalUid,
    );
  } else if (syncTokenRaw !== null) {
    const parsed = parseSyncToken(syncTokenRaw);
    if (parsed === null || parsed.generation !== calendar.generation) {
      throw new FakeHttpError(
        410,
        'fullSyncRequired',
        'syncToken inválido ou expirado; faça uma sincronização completa',
      );
    }
    candidates = [...calendar.events.values()].filter((event) => {
      if (!matchesType(event)) return false;
      if (effectiveRevision(event) <= parsed.revision) return false;
      if (!showDeleted && isCancelledOrDeleted(event)) return false;
      return true;
    });
  } else {
    candidates = [...calendar.events.values()].filter((event) => {
      if (!matchesType(event)) return false;
      if (!showDeleted && isCancelledOrDeleted(event)) return false;
      return true;
    });
    calendar.fullSyncParams = canonicalSyncParams(showDeleted, eventTypes, maxResults);
  }

  candidates.sort(byRevisionThenId);

  if (iCalUid !== null) {
    return {
      items: candidates.slice(0, maxResults).map(listedEvent),
      nextPageToken: null,
      nextSyncToken: null,
    };
  }

  const offset = readPageOffset(url);
  const page = candidates.slice(offset, offset + maxResults);
  const nextOffset = offset + maxResults;
  const nextPageToken = nextOffset < candidates.length ? `page.${String(nextOffset)}` : null;
  const nextSyncToken =
    nextPageToken === null
      ? `sync.${String(calendar.generation)}.${String(calendar.revision)}`
      : null;
  return {
    items: page.map(listedEvent),
    nextPageToken,
    nextSyncToken,
  };
}

function patchEventResource(
  state: FakeState,
  calendar: StoredCalendar,
  stored: StoredEvent,
  patch: Record<string, unknown>,
): FakeEventResource {
  const merged: FakeEventResource = { ...stored.resource };
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'etag' || key === 'updated' || key === 'created' || key === 'htmlLink') continue;
    if (key === 'sequence' || key === 'kind') continue;
    if (key === 'start' || key === 'end' || key === 'originalStartTime') continue;
    merged[key] = value;
  }
  if (Object.hasOwn(patch, 'start')) {
    const start = parseEventTime(patch['start']);
    if (start === null) throw new FakeHttpError(400, 'invalid', 'start inválido');
    merged.start = start;
  }
  if (Object.hasOwn(patch, 'end')) {
    const end = parseEventTime(patch['end']);
    if (end === null) throw new FakeHttpError(400, 'invalid', 'end inválido');
    merged.end = end;
  }
  if (Object.hasOwn(patch, 'originalStartTime')) {
    const originalStartTime = parseEventTime(patch['originalStartTime']);
    if (originalStartTime === null) {
      throw new FakeHttpError(400, 'invalid', 'originalStartTime inválido');
    }
    merged.originalStartTime = originalStartTime;
  }
  for (const field of ['summary', 'description', 'location', 'status', 'eventType'] as const) {
    if (!Object.hasOwn(patch, field)) continue;
    const value = patch[field];
    if (value !== null && typeof value !== 'string') {
      throw new FakeHttpError(400, 'invalid', `${field} deve ser string ou null`);
    }
  }
  if (typeof patch['summary'] === 'string') merged.summary = patch['summary'];
  if (typeof patch['status'] === 'string') merged.status = patch['status'];
  if (typeof patch['eventType'] === 'string') merged.eventType = patch['eventType'];
  if (typeof patch['iCalUID'] === 'string') merged.iCalUID = patch['iCalUID'];
  if (Object.hasOwn(patch, 'recurrence')) {
    const recurrence = readStringArray(patch, 'recurrence');
    if (recurrence === null) {
      throw new FakeHttpError(400, 'invalid', 'recurrence deve ser lista de strings');
    }
    merged.recurrence = recurrence;
  }
  merged.id = stored.resource.id;
  merged.created = stored.resource.created;
  merged.sequence = stored.resource.sequence + 1;
  calendar.revision += 1;
  merged.etag = etagFor(calendar.revision);
  merged.updated = nextClockIso(state);
  return merged;
}

// ---------------------------------------------------------------------------------------------
// OAuth
// ---------------------------------------------------------------------------------------------

function checkClient(state: FakeState, params: URLSearchParams): void {
  const clientId = params.get('client_id');
  if (clientId === null) {
    throw new OAuthError('invalid_request', 'client_id ausente');
  }
  if (clientId !== state.clientId) {
    throw new OAuthError('invalid_client', 'client_id desconhecido', 401);
  }
  const secret = params.get('client_secret');
  if (secret !== null && state.clientSecret.length > 0 && secret !== state.clientSecret) {
    throw new OAuthError('invalid_client', 'client_secret inválido', 401);
  }
}

function registerCode(
  state: FakeState,
  input: { challenge: string; redirectUri: string; scopes: string; clientId: string },
): string {
  if (!isLoopbackRedirect(input.redirectUri)) {
    throw new FakeHttpError(
      400,
      'invalid_request',
      'redirect_uri deve ser loopback (http://127.0.0.1:…)',
    );
  }
  state.codeCounter += 1;
  const code = `code_${String(state.codeCounter)}`;
  state.codes.set(code, {
    challenge: input.challenge,
    redirectUri: input.redirectUri,
    scopes: input.scopes,
    clientId: input.clientId,
    createdAt: state.clockMs,
    used: false,
  });
  return code;
}

function authorizeWithCode(state: FakeState, input: FakeAuthorizeInput): string {
  const clientId = input.clientId ?? state.clientId;
  if (clientId !== state.clientId) {
    throw new Error(`fixture inválida: client_id desconhecido (${clientId})`);
  }
  return registerCode(state, {
    challenge: pkceS256(input.codeVerifier),
    redirectUri: input.redirectUri,
    scopes: input.scopes ?? state.scopes,
    clientId,
  });
}

function exchangeToken(state: FakeState, url: URL, body: string): Record<string, unknown> {
  const params = new URLSearchParams();
  for (const [key, value] of url.searchParams) params.append(key, value);
  if (body.trim().length > 0) {
    for (const [key, value] of new URLSearchParams(body)) params.set(key, value);
  }
  checkClient(state, params);
  const grantType = params.get('grant_type');
  if (grantType === 'authorization_code') {
    const codeValue = params.get('code');
    if (codeValue === null) throw new OAuthError('invalid_request', 'code ausente');
    const pending = state.codes.get(codeValue);
    if (pending === undefined || pending.used) {
      throw new OAuthError('invalid_grant', 'código inválido ou já usado');
    }
    if (state.clockMs > pending.createdAt + state.codeTtlMs) {
      state.codes.delete(codeValue);
      throw new OAuthError('invalid_grant', 'código expirado');
    }
    const verifier = params.get('code_verifier');
    if (verifier === null) {
      throw new OAuthError('invalid_request', 'code_verifier ausente');
    }
    if (pkceS256(verifier) !== pending.challenge) {
      throw new OAuthError('invalid_grant', 'code_verifier não confere com o code_challenge');
    }
    const redirectUri = params.get('redirect_uri');
    if (redirectUri !== null && redirectUri !== pending.redirectUri) {
      throw new OAuthError(
        'redirect_uri_mismatch',
        'redirect_uri diferente do usado na autorização',
      );
    }
    pending.used = true;
    const accessToken = issueAccessToken(state);
    const refreshToken = issueRefreshToken(state);
    return {
      access_token: accessToken,
      expires_in: Math.floor(state.accessTokenTtlMs / 1_000),
      refresh_token: refreshToken,
      scope: pending.scopes,
      token_type: 'Bearer',
    };
  }
  if (grantType === 'refresh_token') {
    const refreshToken = params.get('refresh_token');
    if (refreshToken === null || !state.refreshTokens.has(refreshToken)) {
      throw new OAuthError('invalid_grant', 'refresh_token inválido ou revogado');
    }
    return {
      access_token: issueAccessToken(state),
      expires_in: Math.floor(state.accessTokenTtlMs / 1_000),
      scope: state.scopes,
      token_type: 'Bearer',
    };
  }
  throw new OAuthError(
    'unsupported_grant_type',
    'grant_type deve ser authorization_code ou refresh_token',
  );
}

// ---------------------------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------------------------

function headerValue(req: IncomingMessage, name: string): string | null {
  const value = req.headers[name];
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.join(', ');
  return null;
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(payload)),
    ...headers,
  });
  res.end(payload);
}

function sendEmpty(res: ServerResponse, status: number): void {
  res.writeHead(status, { 'content-length': '0' });
  res.end();
}

function sendRedirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { location, 'content-length': '0' });
  res.end();
}

const OAUTH_ERROR_REASONS = new Set([
  'invalid_request',
  'invalid_client',
  'invalid_grant',
  'invalid_token',
  'unsupported_grant_type',
  'redirect_uri_mismatch',
]);

function sendFailure(res: ServerResponse, failure: FailureEntry, request: FakeRequest): void {
  if (failure.body !== undefined) {
    const headers: Record<string, string> = {
      'content-type': 'text/plain; charset=utf-8',
      'content-length': String(Buffer.byteLength(failure.body)),
      ...failure.headers,
    };
    res.writeHead(failure.status, headers);
    res.end(failure.body);
    return;
  }
  const reason = failure.reason ?? 'backendError';
  const message = failure.message ?? `falha injetada pelo servidor falso (${reason})`;
  if (
    failure.reason !== undefined &&
    OAUTH_ERROR_REASONS.has(failure.reason) &&
    (request.path === '/token' || request.path === '/revoke')
  ) {
    sendJson(res, failure.status, { error: failure.reason, error_description: message });
    return;
  }
  sendJson(res, failure.status, googleErrorBody(failure.status, message, reason), failure.headers);
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_REQUEST_BYTES) {
        tooLarge = true;
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) {
        reject(new FakeHttpError(413, 'requestTooLarge', 'corpo da requisição grande demais'));
        return;
      }
      resolve(Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (error: Error) => {
      reject(error);
    });
  });
}

function recordRequest(
  state: FakeState,
  req: IncomingMessage,
  url: URL,
  body: string,
): FakeRequest {
  const headers: Record<string, string> = {};
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers[key] = value;
    else if (Array.isArray(value)) headers[key] = value.join(', ');
  }
  const query: Record<string, string> = {};
  for (const [key, value] of url.searchParams) query[key] = value;
  const request: FakeRequest = {
    method: req.method ?? 'GET',
    path: url.pathname,
    query,
    headers,
    body,
    at: state.clockMs,
  };
  state.requests.push(request);
  return request;
}

function takeFailure(state: FakeState, request: FakeRequest): FailureEntry | null {
  for (let index = 0; index < state.failures.length; index += 1) {
    const entry = state.failures[index];
    if (entry === undefined) continue;
    if (entry.method !== undefined && entry.method !== request.method) continue;
    if (entry.pathIncludes !== undefined && !request.path.includes(entry.pathIncludes)) continue;
    entry.remaining -= 1;
    if (entry.remaining <= 0) state.failures.splice(index, 1);
    return entry;
  }
  return null;
}

function requireAuth(state: FakeState, req: IncomingMessage): void {
  const header = headerValue(req, 'authorization');
  const prefix = 'Bearer ';
  if (header === null || !header.startsWith(prefix)) {
    throw new FakeHttpError(401, 'authError', 'credenciais ausentes');
  }
  const token = header.slice(prefix.length);
  const expiresAt = state.accessTokens.get(token);
  if (expiresAt === undefined) {
    throw new FakeHttpError(401, 'authError', 'token de acesso inválido');
  }
  if (state.clockMs >= expiresAt) {
    state.accessTokens.delete(token);
    throw new FakeHttpError(401, 'authError', 'token de acesso expirado');
  }
}

function checkIfMatch(req: IncomingMessage, etag: string): void {
  const ifMatch = headerValue(req, 'if-match');
  if (ifMatch === null || ifMatch === '*') return;
  if (ifMatch !== etag) {
    throw new FakeHttpError(412, 'conditionNotMet', 'If-Match não confere com o etag atual');
  }
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    throw new FakeHttpError(400, 'invalid', 'caminho com escape inválido');
  }
}

function findStoredEvent(calendar: StoredCalendar, eventId: string): StoredEvent {
  const stored = calendar.events.get(eventId);
  if (stored === undefined) {
    throw new FakeHttpError(404, 'notFound', `evento não encontrado: ${eventId}`);
  }
  if (stored.deletedRevision !== null) {
    throw new FakeHttpError(410, 'deleted', `evento apagado: ${eventId}`);
  }
  return stored;
}

function routeRequest(
  state: FakeState,
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  body: string,
): void {
  const method = req.method ?? 'GET';
  const segments = url.pathname
    .split('/')
    .filter((part) => part.length > 0)
    .map(decodeSegment);
  const [root, version, third, fourth, fifth, sixth, seventh] = segments;

  if (segments.length === 1 && root === 'token') {
    if (method !== 'POST') throw new FakeHttpError(404, 'notFound', 'rota não encontrada');
    sendJson(res, 200, exchangeToken(state, url, body));
    return;
  }

  if (segments.length === 1 && root === 'revoke') {
    if (method !== 'POST') throw new FakeHttpError(404, 'notFound', 'rota não encontrada');
    const params = new URLSearchParams(url.search);
    if (body.trim().length > 0) {
      for (const [key, value] of new URLSearchParams(body)) params.set(key, value);
    }
    const token = params.get('token');
    if (token === null) throw new OAuthError('invalid_token', 'token ausente');
    const known = state.accessTokens.has(token) || state.refreshTokens.has(token);
    if (!known) throw new OAuthError('invalid_token', 'token desconhecido');
    state.accessTokens.clear();
    state.refreshTokens.clear();
    state.codes.clear();
    state.revoked.push(token);
    sendEmpty(res, 200);
    return;
  }

  if (
    segments.length === 4 &&
    root === 'o' &&
    version === 'oauth2' &&
    third === 'v2' &&
    fourth === 'auth'
  ) {
    if (method !== 'GET') throw new FakeHttpError(404, 'notFound', 'rota não encontrada');
    const redirectUri = url.searchParams.get('redirect_uri');
    if (redirectUri === null || !isLoopbackRedirect(redirectUri)) {
      throw new FakeHttpError(400, 'invalid_request', 'redirect_uri ausente ou não-loopback');
    }
    const stateValue = url.searchParams.get('state');
    if (state.consent === 'denied') {
      const target = new URL(redirectUri);
      target.searchParams.set('error', 'access_denied');
      if (stateValue !== null) target.searchParams.set('state', stateValue);
      sendRedirect(res, target.toString());
      return;
    }
    const clientId = url.searchParams.get('client_id');
    if (clientId === null || clientId !== state.clientId) {
      throw new OAuthError('invalid_client', 'client_id desconhecido', 401);
    }
    if (url.searchParams.get('response_type') !== 'code') {
      throw new OAuthError('unsupported_response_type', 'response_type deve ser code');
    }
    const challenge = url.searchParams.get('code_challenge');
    if (challenge === null) {
      throw new OAuthError('invalid_request', 'code_challenge ausente');
    }
    if (url.searchParams.get('code_challenge_method') !== 'S256') {
      throw new OAuthError('invalid_request', 'code_challenge_method deve ser S256');
    }
    const scopes = url.searchParams.get('scope') ?? state.scopes;
    const code = registerCode(state, {
      challenge,
      redirectUri,
      scopes,
      clientId,
    });
    const target = new URL(redirectUri);
    target.searchParams.set('code', code);
    if (stateValue !== null) target.searchParams.set('state', stateValue);
    sendRedirect(res, target.toString());
    return;
  }

  if (
    segments.length === 5 &&
    root === 'calendar' &&
    version === 'v3' &&
    third === 'users' &&
    fourth === 'me' &&
    fifth === 'calendarList'
  ) {
    if (method !== 'GET') throw new FakeHttpError(404, 'notFound', 'rota não encontrada');
    requireAuth(state, req);
    const maxResults = readMaxResults(url, MAX_CALENDAR_LIST_RESULTS, MAX_CALENDAR_LIST_RESULTS);
    const offset = readPageOffset(url);
    const calendars = [...state.calendars.values()].map((stored) => stored.calendar);
    const page = calendars.slice(offset, offset + maxResults);
    const nextOffset = offset + maxResults;
    const response: Record<string, unknown> = {
      kind: 'calendar#calendarList',
      etag: etagFor(state.calendars.size),
      items: page.map((calendar) => ({
        kind: 'calendar#calendarListEntry',
        etag: etagFor(state.calendars.size),
        id: calendar.id,
        summary: calendar.summary,
        accessRole: calendar.accessRole,
        primary: calendar.primary,
        backgroundColor: calendar.backgroundColor,
        timeZone: calendar.timeZone,
      })),
    };
    if (nextOffset < calendars.length) response['nextPageToken'] = `page.${String(nextOffset)}`;
    sendJson(res, 200, response);
    return;
  }

  const isCalendarPath =
    segments.length >= 5 &&
    root === 'calendar' &&
    version === 'v3' &&
    third === 'calendars' &&
    fourth !== undefined &&
    fifth === 'events';
  if (!isCalendarPath) {
    throw new FakeHttpError(404, 'notFound', 'rota não encontrada no servidor falso');
  }

  requireAuth(state, req);
  const calendarId = fourth;
  const calendar = requireCalendar(state, calendarId);

  if (segments.length === 5) {
    if (method === 'GET') {
      const page = listEventsPage(state, calendar, url);
      const response: Record<string, unknown> = {
        kind: 'calendar#events',
        etag: etagFor(calendar.revision),
        summary: calendar.calendar.summary,
        timeZone: calendar.calendar.timeZone,
        updated: new Date(state.clockMs).toISOString(),
        items: page.items,
      };
      if (page.nextPageToken !== null) response['nextPageToken'] = page.nextPageToken;
      if (page.nextSyncToken !== null) response['nextSyncToken'] = page.nextSyncToken;
      sendJson(res, 200, response);
      return;
    }
    if (method === 'POST') {
      const payload = requireRecord(parseJsonBody(body));
      const iCalUid = readString(payload, 'iCalUID');
      if (iCalUid !== null) {
        const duplicate = [...calendar.events.values()].some(
          (event) =>
            event.deletedRevision === null &&
            event.resource.status !== 'cancelled' &&
            event.resource.iCalUID === iCalUid,
        );
        if (duplicate) {
          throw new FakeHttpError(
            409,
            'duplicate',
            `já existe evento com iCalUID ${iCalUid} neste calendário`,
          );
        }
      }
      const stored = storeEvent(state, calendar, payload);
      sendJson(res, 200, stored.resource);
      return;
    }
    throw new FakeHttpError(404, 'notFound', 'método não suportado');
  }

  if (segments.length === 6 && sixth !== undefined) {
    if (method === 'GET') {
      sendJson(res, 200, listedEvent(findStoredEvent(calendar, sixth)));
      return;
    }
    if (method === 'PATCH') {
      const stored = findStoredEvent(calendar, sixth);
      checkIfMatch(req, stored.resource.etag);
      const patch = requireRecord(parseJsonBody(body));
      const merged = patchEventResource(state, calendar, stored, patch);
      stored.resource = merged;
      stored.revision = calendar.revision;
      sendJson(res, 200, merged);
      return;
    }
    if (method === 'DELETE') {
      const stored = findStoredEvent(calendar, sixth);
      checkIfMatch(req, stored.resource.etag);
      calendar.revision += 1;
      stored.deletedRevision = calendar.revision;
      nextClockIso(state);
      sendEmpty(res, 204);
      return;
    }
    throw new FakeHttpError(404, 'notFound', 'método não suportado');
  }

  if (segments.length === 7 && sixth !== undefined && seventh === 'instances') {
    if (method !== 'GET') throw new FakeHttpError(404, 'notFound', 'método não suportado');
    const master = findStoredEvent(calendar, sixth);
    const showDeleted = readBooleanParam(url, 'showDeleted', false);
    const maxResults = readMaxResults(url, state.defaultMaxResults, MAX_RESULTS_CAP);
    const offset = readPageOffset(url);
    const instances = [...calendar.events.values()]
      .filter((event) => event.resource.recurringEventId === master.resource.id)
      .filter((event) => showDeleted || !isCancelledOrDeleted(event))
      .sort(byRevisionThenId);
    const page = instances.slice(offset, offset + maxResults);
    const nextOffset = offset + maxResults;
    const response: Record<string, unknown> = {
      kind: 'calendar#events',
      etag: etagFor(calendar.revision),
      summary: calendar.calendar.summary,
      timeZone: calendar.calendar.timeZone,
      updated: new Date(state.clockMs).toISOString(),
      items: page.map(listedEvent),
    };
    if (nextOffset < instances.length) response['nextPageToken'] = `page.${String(nextOffset)}`;
    sendJson(res, 200, response);
    return;
  }

  if (segments.length === 7 && sixth !== undefined && seventh === 'move') {
    if (method !== 'POST') throw new FakeHttpError(404, 'notFound', 'método não suportado');
    const destinationId = url.searchParams.get('destination');
    if (destinationId === null) {
      throw new FakeHttpError(400, 'required', 'destination é obrigatório');
    }
    const destination = requireCalendar(state, destinationId);
    const stored = findStoredEvent(calendar, sixth);
    if (destination.events.has(stored.resource.id)) {
      throw new FakeHttpError(409, 'duplicate', 'evento já existe no calendário de destino');
    }
    calendar.revision += 1;
    stored.deletedRevision = calendar.revision;
    nextClockIso(state);
    destination.revision += 1;
    const moved: FakeEventResource = {
      ...structuredClone(stored.resource),
      etag: etagFor(destination.revision),
      updated: nextClockIso(state),
    };
    destination.events.set(moved.id, {
      resource: moved,
      revision: destination.revision,
      deletedRevision: null,
    });
    sendJson(res, 200, moved);
    return;
  }

  throw new FakeHttpError(404, 'notFound', 'rota não encontrada no servidor falso');
}

async function handleRequest(
  state: FakeState,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const url = new URL(req.url ?? '/', state.url.length > 0 ? state.url : 'http://127.0.0.1');
  const body = await readBody(req);
  const request = recordRequest(state, req, url, body);
  const delayMs = state.delays.shift();
  if (delayMs !== undefined) await sleep(delayMs);
  const failure = takeFailure(state, request);
  if (failure !== null) {
    sendFailure(res, failure, request);
    return;
  }
  try {
    routeRequest(state, req, res, url, body);
  } catch (error) {
    if (error instanceof OAuthError) {
      sendJson(res, error.status, { error: error.code, error_description: error.message });
      return;
    }
    if (error instanceof FakeHttpError) {
      sendJson(res, error.status, googleErrorBody(error.status, error.message, error.reason));
      return;
    }
    throw error;
  }
}

function listen(server: Server, port: number): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      server.removeListener('error', reject);
      const address = server.address();
      if (typeof address !== 'object' || address === null) {
        reject(new Error('o servidor falso não conseguiu obter a porta escolhida pelo SO'));
        return;
      }
      resolve(address.port);
    });
  });
}

function buildEndpoints(url: string): FakeGoogleEndpoints {
  return {
    auth: `${url}/o/oauth2/v2/auth`,
    token: `${url}/token`,
    revoke: `${url}/revoke`,
    api: `${url}/calendar/v3`,
  };
}

function copyRequest(request: FakeRequest): FakeRequest {
  return {
    method: request.method,
    path: request.path,
    query: { ...request.query },
    headers: { ...request.headers },
    body: request.body,
    at: request.at,
  };
}

function liveEvents(calendar: StoredCalendar): FakeEventResource[] {
  const items: FakeEventResource[] = [];
  for (const event of calendar.events.values()) {
    if (event.deletedRevision !== null) continue;
    items.push(structuredClone(event.resource));
  }
  return items;
}

function createApi(state: FakeState, server: Server): GoogleFakeServer {
  let closed = false;
  return {
    url: state.url,
    port: state.port,
    endpoints: buildEndpoints(state.url),
    get requests(): readonly FakeRequest[] {
      return state.requests.map(copyRequest);
    },
    get revokedTokens(): readonly string[] {
      return [...state.revoked];
    },
    close(): Promise<void> {
      if (closed) return Promise.resolve();
      closed = true;
      return new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      });
    },
    reset(): void {
      resetState(state);
    },
    clearRequests(): void {
      state.requests.length = 0;
    },
    addCalendar(input?: FakeCalendarInput): FakeCalendar {
      return addCalendar(state, input);
    },
    addEvent(calendarId: string, input: FakeEventInput): FakeEventResource {
      return addEvent(state, calendarId, input);
    },
    addSeries(calendarId: string, input: FakeEventInput): FakeEventResource {
      return addSeries(state, calendarId, input);
    },
    addException(
      calendarId: string,
      masterId: string,
      input: FakeExceptionInput,
    ): FakeEventResource {
      return addException(state, calendarId, masterId, input);
    },
    deleteEvent(calendarId: string, eventId: string): void {
      deleteEventFixture(state, calendarId, eventId);
    },
    listCalendars(): FakeCalendar[] {
      return [...state.calendars.values()].map((stored) => ({ ...stored.calendar }));
    },
    listEvents(calendarId: string): FakeEventResource[] {
      return liveEvents(requireCalendar(state, calendarId));
    },
    getEvent(calendarId: string, eventId: string): FakeEventResource | null {
      const stored = state.calendars.get(calendarId);
      if (stored === undefined) return null;
      const event = stored.events.get(eventId);
      if (event === undefined || event.deletedRevision !== null) return null;
      return structuredClone(event.resource);
    },
    getTokens(): { access: string[]; refresh: string[] } {
      return {
        access: [...state.accessTokens.keys()],
        refresh: [...state.refreshTokens],
      };
    },
    countRequests(filter: { method?: string; pathIncludes?: string } = {}): number {
      return state.requests.filter((request) => {
        if (filter.method !== undefined && request.method !== filter.method) return false;
        if (filter.pathIncludes !== undefined && !request.path.includes(filter.pathIncludes)) {
          return false;
        }
        return true;
      }).length;
    },
    failNext(failure: FakeFailure): void {
      state.failures.push({ ...failure, remaining: failure.times ?? 1 });
    },
    delay(ms: number): void {
      state.delays.push(ms);
    },
    expireSyncToken(calendarId: string): void {
      const calendar = requireCalendar(state, calendarId);
      calendar.generation += 1;
      calendar.fullSyncParams = null;
    },
    expireAccessToken(): void {
      state.accessTokens.clear();
    },
    setAccessTokenTtl(ms: number): void {
      state.accessTokenTtlMs = ms;
    },
    invalidateRefreshToken(): void {
      state.refreshTokens.clear();
    },
    setConsent(result: 'granted' | 'denied'): void {
      state.consent = result;
    },
    setNow(ms: number): void {
      state.clockMs = ms;
    },
    advance(ms: number): void {
      state.clockMs += ms;
    },
    now(): number {
      return state.clockMs;
    },
    authorize(input: FakeAuthorizeInput): string {
      return authorizeWithCode(state, input);
    },
    codeChallenge(codeVerifier: string): string {
      return pkceS256(codeVerifier);
    },
  };
}

/**
 * Sobe o servidor falso em `127.0.0.1` (porta 0 por padrão) e devolve a API de teste.
 * Chame `close()` no `afterEach`/`afterAll`.
 */
export async function startGoogleFakeServer(
  options: GoogleFakeServerOptions = {},
): Promise<GoogleFakeServer> {
  const state = createState(options);
  const server = createServer();
  server.on('request', (req, res) => {
    handleRequest(state, req, res).catch((error: unknown) => {
      if (res.headersSent) {
        res.end();
        return;
      }
      const message = error instanceof Error ? error.message : 'erro interno do servidor falso';
      sendJson(res, 500, googleErrorBody(500, message, 'backendError'));
    });
  });
  const port = await listen(server, options.port ?? 0);
  state.port = port;
  state.url = `http://127.0.0.1:${String(port)}`;
  return createApi(state, server);
}
