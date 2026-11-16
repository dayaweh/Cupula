import { z } from 'zod';
import { calendarPaletteSchema } from './calendar.ts';
import { idSchema, timestampSchema } from './common.ts';

/**
 * Integração com o Google Calendar (contrato da fase 3, seções 2.1, 5.1, 5.2 e 6.8).
 *
 * Este arquivo é o contrato da API da integração. Nenhum schema daqui tem campo de token:
 * nem o nome, nem o valor (2.3). O `access_token` vive só na memória do processo e o
 * `refresh_token` só existe cifrado no banco; a resposta de `GET …/status` não os enxerga.
 *
 * `GOOGLE_SCOPES` é a lista fechada de permissões pedidas (2.1) e `GOOGLE_LIMITS` reúne os
 * tetos usados pelo domínio, pelas rotas e pelo front, para os três lados lerem o mesmo
 * número.
 */

// ---------------------------------------------------------------------------------------
// Escopos, códigos e listas fechadas
// ---------------------------------------------------------------------------------------

/**
 * Os **dois únicos** escopos pedidos, nesta ordem (2.1). Pedir um terceiro é erro: o
 * `calendar` autoriza apagar calendário, o `calendar.events` alcança calendário de
 * terceiros e `openid`/`email`/`profile` não são necessários (o e-mail sai do
 * calendário `primary`).
 */
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events.owned',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
] as const;
export type GoogleScope = (typeof GOOGLE_SCOPES)[number];

/** Um escopo concedido ou pedido. Qualquer outro valor está fora do contrato. */
export const googleScopeSchema = z.enum(GOOGLE_SCOPES);

/**
 * Códigos fechados de erro da integração (2.5, 4.3 e 5.2). A tela traduz; a mensagem do
 * Google nunca chega ao usuário e nenhum código carrega texto de resposta.
 */
export const GOOGLE_ERROR_CODES = [
  'not_configured',
  'unauthorized',
  'insufficient_permissions',
  'not_found',
  'rate_limited',
  'quota',
  'sync_token_expired',
  'invalid_request',
  'network',
  'timeout',
  'revoked',
  'server_error',
  'full_sync_incomplete',
] as const;
export const googleErrorCodeSchema = z.enum(GOOGLE_ERROR_CODES);
export type GoogleErrorCode = z.infer<typeof googleErrorCodeSchema>;

/** Estados da conexão (`calendar_accounts.status`, 3.1). */
export const GOOGLE_ACCOUNT_STATUSES = ['disconnected', 'connected', 'reconnect_required'] as const;
export const googleAccountStatusSchema = z.enum(GOOGLE_ACCOUNT_STATUSES);
export type GoogleAccountStatus = z.infer<typeof googleAccountStatusSchema>;

/** Resultado da última rodada (`calendar_accounts.last_sync_result`, 3.1). */
export const GOOGLE_SYNC_OUTCOMES = ['ok', 'partial', 'error'] as const;
export const googleSyncOutcomeSchema = z.enum(GOOGLE_SYNC_OUTCOMES);
export type GoogleSyncOutcome = z.infer<typeof googleSyncOutcomeSchema>;

/**
 * Papéis de acesso do `calendarList` (3.1). Só `owner` pode ser escolhido (2.1); os outros
 * aparecem na tela de escolha desabilitados, com o motivo.
 */
export const GOOGLE_ACCESS_ROLES = [
  'owner',
  'writer',
  'reader',
  'freeBusyReader',
  'writerWithoutPrivateAccess',
] as const;
export const googleAccessRoleSchema = z.enum(GOOGLE_ACCESS_ROLES);
export type GoogleAccessRole = z.infer<typeof googleAccessRoleSchema>;

/** Único papel que a sincronização aceita (escopo mínimo, 2.1). */
export const GOOGLE_SELECTABLE_ACCESS_ROLE: GoogleAccessRole = 'owner';

/** Vencedor de um conflito (2.6): a alteração mais recente, com empate para o local. */
export const GOOGLE_CONFLICT_WINNERS = ['local', 'remote'] as const;
export const googleConflictWinnerSchema = z.enum(GOOGLE_CONFLICT_WINNERS);
export type GoogleConflictWinner = z.infer<typeof googleConflictWinnerSchema>;

/** Motivo registrado do conflito (2.6 e 3.1). */
export const GOOGLE_CONFLICT_REASONS = [
  'both_changed',
  'precondition_failed',
  'remote_deleted',
  'tie',
] as const;
export const googleConflictReasonSchema = z.enum(GOOGLE_CONFLICT_REASONS);
export type GoogleConflictReason = z.infer<typeof googleConflictReasonSchema>;

// ---------------------------------------------------------------------------------------
// Tetos (5.2)
// ---------------------------------------------------------------------------------------

/**
 * Tetos da integração, iguais aos do contrato. Nada aqui é preferência de tela: são os
 * números que o motor, as rotas e o front conferem.
 */
export const GOOGLE_LIMITS = Object.freeze({
  /** Uma conta Google por usuário (2.2). */
  accounts: 1,
  /** Calendários remotos conhecidos por conta e teto de uma página de `calendarList`. */
  calendarsPerAccount: 250,
  /** Calendários escolhidos para sincronizar (2.9). */
  calendarsSelected: 20,
  /** `maxResults` de `events.list` (2.5): o máximo que o Google aceita. */
  remotePageSize: 2_500,
  /** Páginas da sincronização completa antes de suspender a rodada (2.5). */
  fullSyncPages: 40,
  /** Itens de uma sincronização completa por calendário (2.5). */
  fullSyncItems: 100_000,
  /** Timeout de cada requisição ao Google (2.4). */
  requestTimeoutMs: 8_000,
  /** Orçamento de relógio de uma rodada inteira (2.5 e 4.3). */
  runBudgetMs: 90_000,
  /** Orçamento de relógio por calendário na puxada (2.5). */
  calendarBudgetMs: 20_000,
  /** Envios por rodada (2.5). */
  outboxBatch: 25,
  /** Intervalo do job `google.sync_poll` (2.5). */
  pollIntervalMs: 300_000,
  /** Trava de 10 s entre dois "sincronizar agora" (2.5). */
  manualSyncGapMs: 10_000,
  /** Validade do `state`/PKCE (2.2). */
  oauthStateTtlMs: 600_000,
  /** Conflitos guardados (2.6). */
  conflictsKept: 500,
  /** Séries em modo espelho por conta (2.8). */
  unsupportedSeries: 20,
  /** Ocorrências materializadas por série espelho (2.8). */
  mirrorOccurrences: 50,
  /** Janela materializada do espelho: dias atrás e dias à frente (2.8). */
  mirrorDaysBack: 7,
  mirrorDaysAhead: 120,
  /** Eventos lidos pela varredura de estado por rodada (2.5). */
  scanBatch: 300,
} as const);

// ---------------------------------------------------------------------------------------
// Textos e identificadores de fora (6.3)
// ---------------------------------------------------------------------------------------

/** Teto de qualquer URL devolvida ou recebida nesta integração. */
const MAX_URL_LENGTH = 2_048;
/** Teto do e-mail da conta no `calendarList` (3.1). */
const MAX_ACCOUNT_EMAIL = 320;
/** Teto do nome do calendário remoto, já em texto puro (3.1 e 4.2). */
const MAX_REMOTE_SUMMARY = 200;
/** Tetos da lista de escopos concedidos: dois pedidos, margem para o Google. */
const MAX_SCOPES = 5;
const MAX_SCOPE_LENGTH = 200;
/** Teto de campos divergentes em um conflito, e de cada nome (3.1). */
const MAX_CONFLICT_FIELDS = 24;
const MAX_CONFLICT_FIELD_LENGTH = 40;
/** `GET …/conflicts` devolve no máximo 50 linhas, com ou sem `limit` maior (5.1). */
const MAX_CONFLICTS = 50;

/**
 * Id remoto de calendário ou de evento (6.3): só ASCII imprimível do conjunto que o Google
 * usa. `/`, `..`, `?` e `#` nunca passam, então o id só entra no caminho da URL depois
 * desta conferência (e ainda com `encodeURIComponent`).
 */
const GOOGLE_ID_PATTERN = /^[A-Za-z0-9_@.+-]{1,320}$/;

export const googleCalendarIdSchema = z
  .string()
  .regex(GOOGLE_ID_PATTERN, 'Identificador do Google inválido.');

/** O mesmo formato de id vale para evento, série e instância remota. */
export const googleEventIdSchema = googleCalendarIdSchema;

/**
 * Hosts de loopback aceitos em `http` na URL de autorização. O Google real é sempre `https`;
 * o servidor falso do contrato (6.9) é `http://127.0.0.1:<porta>` e precisa passar pelo mesmo
 * schema do front, senão nenhum e2e do fluxo de conexão funciona pelo botão (QA-3-01).
 */
const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost']);

/**
 * URL de autorização do OAuth: `https` em qualquer host, `http` **só** em loopback (6.9).
 * Sem usuário/senha e sem esquema exótico. O `http` de loopback não abre a porta para a
 * internet: `accounts.google.com` continua exigindo `https`, e um host como
 * `127.0.0.1.evil.com` é recusado.
 */
function isAuthorizationUrl(value: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '') return false;
  if (parsed.protocol === 'https:') return parsed.hostname !== '';
  return parsed.protocol === 'http:' && LOOPBACK_HOSTS.has(parsed.hostname);
}

// ---------------------------------------------------------------------------------------
// Respostas
// ---------------------------------------------------------------------------------------

/**
 * `GET /integrations/google/status` (5.2).
 *
 * Sem campo de token: nem o `refresh_token` nem o `access_token` têm lugar na resposta, e
 * o schema de saída não os lista (2.3). `scopes` são os **concedidos**, não os pedidos.
 */
export const googleStatusSchema = z.object({
  /** `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` presentes no `.env` (2.2). */
  configured: z.boolean(),
  connected: z.boolean(),
  status: googleAccountStatusSchema,
  accountEmail: z.string().max(MAX_ACCOUNT_EMAIL).nullable(),
  connectedAt: timestampSchema.nullable(),
  scopes: z.array(z.string().max(MAX_SCOPE_LENGTH)).max(MAX_SCOPES),
  lastSyncAt: timestampSchema.nullable(),
  lastSyncResult: googleSyncOutcomeSchema.nullable(),
  error: z
    .object({
      code: googleErrorCodeSchema,
      at: timestampSchema,
    })
    .nullable(),
  calendars: z.object({
    total: z.int().min(0).max(GOOGLE_LIMITS.calendarsPerAccount),
    selected: z.int().min(0).max(GOOGLE_LIMITS.calendarsSelected),
    readOnly: z.int().min(0).max(GOOGLE_LIMITS.calendarsPerAccount),
  }),
  /** Linhas pendentes em `calendar_outbox` (2.5). */
  pendingPushes: z.int().min(0),
  /** Séries do Google em modo espelho (2.8). */
  unsupportedSeries: z.int().min(0).max(GOOGLE_LIMITS.unsupportedSeries),
  nextPollAt: timestampSchema.nullable(),
});
export type GoogleStatus = z.infer<typeof googleStatusSchema>;

/** `POST /integrations/google/connect`: para onde navegar e até quando o `state` vale. */
export const googleConnectResultSchema = z.object({
  authorizationUrl: z
    .string()
    .max(MAX_URL_LENGTH)
    .refine(isAuthorizationUrl, 'Endereço de autorização inválido.'),
  expiresAt: timestampSchema,
});
export type GoogleConnectResult = z.infer<typeof googleConnectResultSchema>;

/**
 * Calendário remoto como a API devolve (2.9 e 4.2). A cor é sempre a nossa paleta, nunca
 * `#RRGGBB`; o Google manda `backgroundColor` e o domínio converte.
 */
export const googleCalendarSchema = z.object({
  googleCalendarId: googleCalendarIdSchema,
  /** Nome em texto puro, até 200 (SEG-2-04). */
  summary: z.string().max(MAX_REMOTE_SUMMARY),
  accessRole: googleAccessRoleSchema,
  isPrimary: z.boolean(),
  /** Falso fora de `owner`: aparece desabilitado na escolha (2.1). */
  selectable: z.boolean(),
  isSelected: z.boolean(),
  palette: calendarPaletteSchema,
  /** Calendário-espelho local já ligado; nulo enquanto o calendário não foi escolhido. */
  localCalendarId: idSchema.nullable(),
});
export type GoogleCalendar = z.infer<typeof googleCalendarSchema>;

/** `GET` e `PUT /integrations/google/calendars` (5.1), com o teto de 250 (3.1). */
export const googleCalendarListSchema = z.object({
  items: z.array(googleCalendarSchema).max(GOOGLE_LIMITS.calendarsPerAccount),
});
export type GoogleCalendarList = z.infer<typeof googleCalendarListSchema>;

/** Contadores de uma rodada de sincronização (4.2 e 5.1). */
export const googleSyncResultSchema = z.object({
  /** Eventos e exceções aplicados vindos do Google. */
  pulled: z.int().min(0),
  /** Operações resolvidas na fila de saída. */
  pushed: z.int().min(0),
  /** Conflitos resolvidos na rodada. */
  conflicts: z.int().min(0),
  /** Itens pulados com contador (tipo de evento, id inválido, teto de lembretes). */
  skipped: z.int().min(0),
  /** Itens que terminaram em erro de item (permanente) na rodada. */
  errors: z.int().min(0),
});
export type GoogleSyncResult = z.infer<typeof googleSyncResultSchema>;

/**
 * `POST /integrations/google/disconnect` (2.11). `events` é a contagem de eventos
 * importados apagados ou mantidos, conforme `kept`; `revoked` falso pede revogação manual.
 */
export const googleDisconnectResultSchema = z.object({
  revoked: z.boolean(),
  events: z.int().min(0),
  kept: z.boolean(),
});
export type GoogleDisconnectResult = z.infer<typeof googleDisconnectResultSchema>;

/** Conflito resolvido, com nomes de campo apenas — nunca valor de campo (2.6 e 3.1). */
export const googleConflictSchema = z.object({
  id: idSchema,
  calendarId: idSchema,
  eventId: idSchema,
  googleEventId: googleEventIdSchema.nullable(),
  localUpdatedAt: timestampSchema,
  remoteUpdatedAt: timestampSchema,
  winner: googleConflictWinnerSchema,
  reason: googleConflictReasonSchema,
  fields: z.array(z.string().min(1).max(MAX_CONFLICT_FIELD_LENGTH)).max(MAX_CONFLICT_FIELDS),
  resolvedAt: timestampSchema,
});
export type GoogleConflict = z.infer<typeof googleConflictSchema>;

/** `GET /integrations/google/conflicts`: lista curta, no máximo 50 (5.1). */
export const googleConflictListSchema = z.object({
  items: z.array(googleConflictSchema).max(MAX_CONFLICTS),
});
export type GoogleConflictList = z.infer<typeof googleConflictListSchema>;

// ---------------------------------------------------------------------------------------
// Entradas
// ---------------------------------------------------------------------------------------

/** Um item do `PUT /integrations/google/calendars`: escolha e cor opcional (2.9). */
export const googleCalendarChoiceSchema = z.strictObject({
  googleCalendarId: googleCalendarIdSchema,
  isSelected: z.boolean(),
  /** Ausente = preserva a paleta atual (ou a derivada da cor do Google). */
  palette: calendarPaletteSchema.optional(),
});
export type GoogleCalendarChoice = z.infer<typeof googleCalendarChoiceSchema>;

/**
 * `PUT /integrations/google/calendars`: a lista **inteira**, como `PUT /calendars/order`
 * (2.9). O serviço confere o conjunto contra a lista viva da conta; aqui só se recusa
 * repetição, lista vazia e excesso.
 */
export const googleCalendarsInputSchema = z.strictObject({
  items: z
    .array(googleCalendarChoiceSchema)
    .min(1)
    .max(GOOGLE_LIMITS.calendarsPerAccount)
    .refine(
      (items) => new Set(items.map((item) => item.googleCalendarId)).size === items.length,
      'A lista tem calendários repetidos.',
    ),
});
export type GoogleCalendarsInput = z.infer<typeof googleCalendarsInputSchema>;

/** `POST /integrations/google/disconnect`: manter os eventos é o padrão da tela (2.11). */
export const googleDisconnectInputSchema = z.strictObject({
  keepEvents: z.boolean(),
});
export type GoogleDisconnectInput = z.infer<typeof googleDisconnectInputSchema>;

/**
 * Query do `GET /integrations/google/callback` (5.1).
 *
 * Não é estrito de propósito: o navegador volta do Google e o Google pode acrescentar
 * parâmetros (`scope`, `authuser`, `hd`, `iss`). O que interessa é `code`/`state` ou
 * `error`; o resto é descartado, e `error_description` é aceito só para ser ignorado —
 * nunca ecoado na resposta (S17).
 */
export const googleCallbackQuerySchema = z.object({
  code: z.string().max(512).optional(),
  state: z.string().max(200).optional(),
  error: z.string().max(100).optional(),
  error_description: z.string().max(2_000).optional(),
});
export type GoogleCallbackQuery = z.infer<typeof googleCallbackQuerySchema>;
