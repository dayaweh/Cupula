import { desc, sql } from 'drizzle-orm';
import { check, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { baseColumns } from './base.ts';
import { enumCheck, notDeletedSql } from './columns.ts';
import { calendars, events } from './agenda.ts';

/**
 * Integração com o Google Calendar (fase 3, seção 3.1 do contrato). Só tabelas novas: a
 * fase 2 deixou as colunas do Google em `calendars` e `events` prontas, e a `0009` não
 * reconstrói nenhuma tabela existente (3.3).
 */

/** Hoje só o Google; o `CHECK` deixa a porta aberta para um segundo provedor. */
export const CALENDAR_ACCOUNT_PROVIDERS = ['google'] as const;
export type CalendarAccountProvider = (typeof CALENDAR_ACCOUNT_PROVIDERS)[number];

export const CALENDAR_ACCOUNT_STATUSES = [
  'connected',
  'reconnect_required',
  'disconnected',
] as const;
export type CalendarAccountStatus = (typeof CALENDAR_ACCOUNT_STATUSES)[number];

/** Resultado da última rodada de sincronização (2.5). */
export const CALENDAR_SYNC_RESULTS = ['ok', 'partial', 'error'] as const;
export type CalendarSyncResult = (typeof CALENDAR_SYNC_RESULTS)[number];

/**
 * `accessRole` do `calendarList` do Google, copiado como vem. Só `owner` pode ser
 * selecionado (2.1). Não passa por `enumCheck` porque dois valores têm maiúsculas e o
 * helper exige `snake_case` minúsculo; o `CHECK` é montado com a mesma lista constante.
 */
export const CALENDAR_ACCESS_ROLES = [
  'owner',
  'writer',
  'reader',
  'freeBusyReader',
  'writerWithoutPrivateAccess',
] as const;
export type CalendarAccessRole = (typeof CALENDAR_ACCESS_ROLES)[number];

export const CALENDAR_OUTBOX_OPERATIONS = ['upsert', 'delete'] as const;
export type CalendarOutboxOperation = (typeof CALENDAR_OUTBOX_OPERATIONS)[number];

export const CALENDAR_CONFLICT_WINNERS = ['local', 'remote'] as const;
export type CalendarConflictWinner = (typeof CALENDAR_CONFLICT_WINNERS)[number];

export const CALENDAR_CONFLICT_REASONS = [
  'both_changed',
  'precondition_failed',
  'remote_deleted',
  'tie',
] as const;
export type CalendarConflictReason = (typeof CALENDAR_CONFLICT_REASONS)[number];

/** Por que a série do Google entrou em modo espelho (2.8). */
export const MIRROR_SERIES_REASONS = [
  'unsupported_freq',
  'unsupported_parts',
  'too_many',
  'multi_rule',
  'exrule',
  'too_many_exceptions',
] as const;
export type MirrorSeriesReason = (typeof MIRROR_SERIES_REASONS)[number];

/**
 * A conexão com o provedor (2.1–2.3). Uma conta por usuário e provedor. O
 * `refresh_token` vive cifrado em `refresh_token_cipher`; nenhum token em claro.
 */
export const calendarAccounts = sqliteTable(
  'calendar_accounts',
  {
    ...baseColumns(),
    provider: text('provider', { enum: CALENDAR_ACCOUNT_PROVIDERS }).notNull().default('google'),
    // O `id` do calendário `primary`, que é o e-mail da conta; nulo até conectar.
    accountEmail: text('account_email'),
    status: text('status', { enum: CALENDAR_ACCOUNT_STATUSES }).notNull().default('disconnected'),
    refreshTokenCipher: text('refresh_token_cipher'),
    // Escopos concedidos separados por espaço, para detectar escopo faltando.
    tokenScopes: text('token_scopes'),
    connectedAt: integer('connected_at'),
    lastSyncAt: integer('last_sync_at'),
    lastSyncResult: text('last_sync_result', { enum: CALENDAR_SYNC_RESULTS }),
    lastErrorCode: text('last_error_code'),
    lastErrorAt: integer('last_error_at'),
    // Recuo e disjuntor: zera no sucesso.
    consecutiveFailures: integer('consecutive_failures').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at'),
    // Rede de segurança (2.5): maior `updated_at` já varrido; começa em 0.
    scanWatermark: integer('scan_watermark').notNull().default(0),
    // 1 quando o `revoke` falhou no Google e a tela precisa avisar.
    revocationPending: integer('revocation_pending', { mode: 'boolean' }).notNull().default(false),
  },
  (t) => [
    uniqueIndex('calendar_accounts_provider_uq').on(t.userId, t.provider).where(notDeletedSql),
    // O job de polling procura contas conectadas vencidas de todos os usuários? Não: por
    // usuário, como o resto do app.
    index('calendar_accounts_poll_idx')
      .on(t.userId, t.nextAttemptAt)
      .where(sql`"deleted_at" is null and "status" = 'connected'`),
    enumCheck('calendar_accounts_provider_ck', 'provider', CALENDAR_ACCOUNT_PROVIDERS),
    enumCheck('calendar_accounts_status_ck', 'status', CALENDAR_ACCOUNT_STATUSES),
    // `last_sync_result` é nulo antes da primeira rodada; `NULL in (…)` passa no SQLite.
    enumCheck('calendar_accounts_sync_result_ck', 'last_sync_result', CALENDAR_SYNC_RESULTS),
  ],
);

/**
 * Calendário remoto conhecido: seleção, cor e estado de sincronização (2.9). O espelho
 * local é uma linha de `calendars` com `origin = 'google'`; o vínculo é `local_calendar_id`.
 */
export const calendarAccountCalendars = sqliteTable(
  'calendar_account_calendars',
  {
    ...baseColumns(),
    accountId: text('account_id')
      .notNull()
      .references(() => calendarAccounts.id),
    // Id real do `calendarList` (o e-mail da conta no lugar de `primary`).
    googleCalendarId: text('google_calendar_id').notNull(),
    localCalendarId: text('local_calendar_id').references(() => calendars.id),
    summary: text('summary').notNull(),
    accessRole: text('access_role', { enum: CALENDAR_ACCESS_ROLES }).notNull(),
    isPrimary: integer('is_primary', { mode: 'boolean' }).notNull().default(false),
    isSelected: integer('is_selected', { mode: 'boolean' }).notNull().default(false),
    // O `nextSyncToken`, gravado só ao fim da paginação (2.5).
    syncToken: text('sync_token'),
    syncTokenAt: integer('sync_token_at'),
    fullSyncPageToken: text('full_sync_page_token'),
    fullSyncStartedAt: integer('full_sync_started_at'),
    lastFullSyncAt: integer('last_full_sync_at'),
    lastIncrementalSyncAt: integer('last_incremental_sync_at'),
    lastErrorCode: text('last_error_code'),
    lastErrorAt: integer('last_error_at'),
  },
  (t) => [
    uniqueIndex('calendar_account_calendars_uq')
      .on(t.userId, t.accountId, t.googleCalendarId)
      .where(notDeletedSql),
    index('calendar_account_calendars_selected_idx')
      .on(t.userId, t.accountId)
      .where(sql`"is_selected" = 1 and "deleted_at" is null`),
    check(
      'calendar_account_calendars_access_role_ck',
      sql`"access_role" in ('owner', 'writer', 'reader', 'freeBusyReader', 'writerWithoutPrivateAccess')`,
    ),
  ],
);

/** `state`/PKCE pendente do fluxo OAuth (2.2): vida curta, uso único. */
export const calendarOauthStates = sqliteTable(
  'calendar_oauth_states',
  {
    ...baseColumns(),
    // SHA-256 do `state` em hex: o `state` cru nunca vai ao banco.
    stateHash: text('state_hash').notNull(),
    codeVerifierCipher: text('code_verifier_cipher').notNull(),
    redirectUri: text('redirect_uri').notNull(),
    expiresAt: integer('expires_at').notNull(),
    consumedAt: integer('consumed_at'),
  },
  (t) => [
    uniqueIndex('calendar_oauth_states_hash_uq')
      .on(t.userId, t.stateHash)
      .where(sql`"consumed_at" is null and "deleted_at" is null`),
    index('calendar_oauth_states_expiry_idx').on(t.expiresAt).where(notDeletedSql),
  ],
);

/**
 * Fila de saída do motor (2.5): a linha diz "este evento, no seu estado atual, precisa
 * ir". A linha aponta para a tabela local mesmo quando o evento já foi excluído
 * logicamente (tombstone). `next_attempt_at` não tem padrão no banco porque `DEFAULT`
 * não pode referenciar outra coluna; o serviço grava `created_at` na inserção.
 */
export const calendarOutbox = sqliteTable(
  'calendar_outbox',
  {
    ...baseColumns(),
    accountId: text('account_id')
      .notNull()
      .references(() => calendarAccounts.id),
    calendarId: text('calendar_id')
      .notNull()
      .references(() => calendars.id),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id),
    operation: text('operation', { enum: CALENDAR_OUTBOX_OPERATIONS }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at').notNull(),
    lastErrorCode: text('last_error_code'),
    // Nulo = pendente; preenchido = resolvida (fica para histórico e é podada em 30 dias).
    doneAt: integer('done_at'),
  },
  (t) => [
    // Coalescência: no máximo uma linha pendente por evento.
    uniqueIndex('calendar_outbox_pending_uq')
      .on(t.userId, t.eventId)
      .where(sql`"done_at" is null`),
    index('calendar_outbox_due_idx')
      .on(t.userId, t.nextAttemptAt, t.id)
      .where(sql`"done_at" is null`),
    enumCheck('calendar_outbox_operation_ck', 'operation', CALENDAR_OUTBOX_OPERATIONS),
  ],
);

/**
 * Log de conflito (2.6). Só metadados: `fields` guarda os **nomes** dos campos que
 * divergiram, nunca o valor deles.
 */
export const calendarSyncConflicts = sqliteTable(
  'calendar_sync_conflicts',
  {
    ...baseColumns(),
    accountId: text('account_id')
      .notNull()
      .references(() => calendarAccounts.id),
    calendarId: text('calendar_id')
      .notNull()
      .references(() => calendars.id),
    eventId: text('event_id')
      .notNull()
      .references(() => events.id),
    googleEventId: text('google_event_id'),
    localUpdatedAt: integer('local_updated_at').notNull(),
    remoteUpdatedAt: integer('remote_updated_at').notNull(),
    winner: text('winner', { enum: CALENDAR_CONFLICT_WINNERS }).notNull(),
    reason: text('reason', { enum: CALENDAR_CONFLICT_REASONS }).notNull(),
    fields: text('fields', { mode: 'json' }).$type<readonly string[]>().notNull(),
    resolvedAt: integer('resolved_at').notNull(),
  },
  (t) => [
    index('calendar_sync_conflicts_recent_idx').on(t.userId, desc(t.resolvedAt)),
    index('calendar_sync_conflicts_event_idx').on(t.userId, t.eventId, t.resolvedAt),
    enumCheck('calendar_sync_conflicts_winner_ck', 'winner', CALENDAR_CONFLICT_WINNERS),
    enumCheck('calendar_sync_conflicts_reason_ck', 'reason', CALENDAR_CONFLICT_REASONS),
  ],
);

/**
 * Série do Google com regra fora da gramática fechada (2.8): as ocorrências entram como
 * eventos locais independentes e esta linha guarda o diagnóstico. `rule_text` é o texto
 * cru, para a tela de status e para o job — nunca em log.
 */
export const calendarMirrorSeries = sqliteTable(
  'calendar_mirror_series',
  {
    ...baseColumns(),
    accountId: text('account_id')
      .notNull()
      .references(() => calendarAccounts.id),
    calendarId: text('calendar_id')
      .notNull()
      .references(() => calendars.id),
    // Id da série-mãe no Google.
    googleEventId: text('google_event_id').notNull(),
    summary: text('summary').notNull(),
    reason: text('reason', { enum: MIRROR_SERIES_REASONS }).notNull(),
    ruleText: text('rule_text').notNull(),
    expandedFrom: integer('expanded_from'),
    expandedTo: integer('expanded_to'),
    lastExpandedAt: integer('last_expanded_at'),
    lastErrorCode: text('last_error_code'),
  },
  (t) => [
    uniqueIndex('calendar_mirror_series_uq')
      .on(t.userId, t.calendarId, t.googleEventId)
      .where(notDeletedSql),
    enumCheck('calendar_mirror_series_reason_ck', 'reason', MIRROR_SERIES_REASONS),
  ],
);

export type CalendarAccount = typeof calendarAccounts.$inferSelect;
export type NewCalendarAccount = typeof calendarAccounts.$inferInsert;
export type CalendarAccountCalendar = typeof calendarAccountCalendars.$inferSelect;
export type NewCalendarAccountCalendar = typeof calendarAccountCalendars.$inferInsert;
export type CalendarOauthState = typeof calendarOauthStates.$inferSelect;
export type NewCalendarOauthState = typeof calendarOauthStates.$inferInsert;
export type CalendarOutboxRow = typeof calendarOutbox.$inferSelect;
export type NewCalendarOutboxRow = typeof calendarOutbox.$inferInsert;
export type CalendarSyncConflict = typeof calendarSyncConflicts.$inferSelect;
export type NewCalendarSyncConflict = typeof calendarSyncConflicts.$inferInsert;
export type CalendarMirrorSeries = typeof calendarMirrorSeries.$inferSelect;
export type NewCalendarMirrorSeries = typeof calendarMirrorSeries.$inferInsert;
