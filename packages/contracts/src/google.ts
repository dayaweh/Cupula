import { z } from 'zod';
import { calendarPaletteSchema } from './calendar.ts';
import { idSchema, timestampSchema } from './common.ts';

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

export const GOOGLE_ACCOUNT_STATUSES = ['disconnected', 'connected', 'reconnect_required'] as const;
export const googleAccountStatusSchema = z.enum(GOOGLE_ACCOUNT_STATUSES);
export type GoogleAccountStatus = z.infer<typeof googleAccountStatusSchema>;

export const GOOGLE_SYNC_OUTCOMES = ['ok', 'partial', 'error'] as const;
export const googleSyncOutcomeSchema = z.enum(GOOGLE_SYNC_OUTCOMES);
export type GoogleSyncOutcome = z.infer<typeof googleSyncOutcomeSchema>;

export const GOOGLE_ACCESS_ROLES = [
  'owner',
  'writer',
  'reader',
  'freeBusyReader',
  'writerWithoutPrivateAccess',
] as const;
export const googleAccessRoleSchema = z.enum(GOOGLE_ACCESS_ROLES);
export type GoogleAccessRole = z.infer<typeof googleAccessRoleSchema>;

export const GOOGLE_SELECTABLE_ACCESS_ROLE: GoogleAccessRole = 'owner';

export const GOOGLE_CONFLICT_WINNERS = ['local', 'remote'] as const;
export const googleConflictWinnerSchema = z.enum(GOOGLE_CONFLICT_WINNERS);
export type GoogleConflictWinner = z.infer<typeof googleConflictWinnerSchema>;

export const GOOGLE_CONFLICT_REASONS = [
  'both_changed',
  'precondition_failed',
  'remote_deleted',
  'tie',
] as const;
export const googleConflictReasonSchema = z.enum(GOOGLE_CONFLICT_REASONS);
export type GoogleConflictReason = z.infer<typeof googleConflictReasonSchema>;

export const GOOGLE_LIMITS = Object.freeze({
  accounts: 1,
  calendarsPerAccount: 250,
  calendarsSelected: 20,
  remotePageSize: 2_500,
  fullSyncPages: 40,
  fullSyncItems: 100_000,
  requestTimeoutMs: 8_000,
  runBudgetMs: 90_000,
  calendarBudgetMs: 20_000,
  outboxBatch: 25,
  pollIntervalMs: 300_000,
  manualSyncGapMs: 10_000,
  oauthStateTtlMs: 600_000,
  conflictsKept: 500,
  unsupportedSeries: 20,
  mirrorOccurrences: 50,
  mirrorDaysBack: 7,
  mirrorDaysAhead: 120,
  scanBatch: 300,
} as const);

const MAX_URL_LENGTH = 2_048;
const MAX_ACCOUNT_EMAIL = 320;
const MAX_REMOTE_SUMMARY = 200;
const MAX_SCOPES = 5;
const MAX_SCOPE_LENGTH = 200;
const MAX_CONFLICT_FIELDS = 24;
const MAX_CONFLICT_FIELD_LENGTH = 40;
const MAX_CONFLICTS = 50;

const GOOGLE_ID_PATTERN = /^[A-Za-z0-9_@.+-]{1,320}$/;

export const googleCalendarIdSchema = z
  .string()
  .regex(GOOGLE_ID_PATTERN, 'Identificador do Google inválido.');

export const googleEventIdSchema = googleCalendarIdSchema;

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(['127.0.0.1', 'localhost']);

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

export const googleStatusSchema = z.object({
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
  pendingPushes: z.int().min(0),
  unsupportedSeries: z.int().min(0).max(GOOGLE_LIMITS.unsupportedSeries),
  nextPollAt: timestampSchema.nullable(),
});
export type GoogleStatus = z.infer<typeof googleStatusSchema>;

export const googleConnectResultSchema = z.object({
  authorizationUrl: z
    .string()
    .max(MAX_URL_LENGTH)
    .refine(isAuthorizationUrl, 'Endereço de autorização inválido.'),
  expiresAt: timestampSchema,
});
export type GoogleConnectResult = z.infer<typeof googleConnectResultSchema>;

export const googleCalendarSchema = z.object({
  googleCalendarId: googleCalendarIdSchema,
  summary: z.string().max(MAX_REMOTE_SUMMARY),
  accessRole: googleAccessRoleSchema,
  isPrimary: z.boolean(),
  selectable: z.boolean(),
  isSelected: z.boolean(),
  palette: calendarPaletteSchema,
  localCalendarId: idSchema.nullable(),
});
export type GoogleCalendar = z.infer<typeof googleCalendarSchema>;

export const googleCalendarListSchema = z.object({
  items: z.array(googleCalendarSchema).max(GOOGLE_LIMITS.calendarsPerAccount),
});
export type GoogleCalendarList = z.infer<typeof googleCalendarListSchema>;

export const googleSyncResultSchema = z.object({
  pulled: z.int().min(0),
  pushed: z.int().min(0),
  conflicts: z.int().min(0),
  skipped: z.int().min(0),
  errors: z.int().min(0),
});
export type GoogleSyncResult = z.infer<typeof googleSyncResultSchema>;

export const googleDisconnectResultSchema = z.object({
  revoked: z.boolean(),
  events: z.int().min(0),
  kept: z.boolean(),
});
export type GoogleDisconnectResult = z.infer<typeof googleDisconnectResultSchema>;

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

export const googleConflictListSchema = z.object({
  items: z.array(googleConflictSchema).max(MAX_CONFLICTS),
});
export type GoogleConflictList = z.infer<typeof googleConflictListSchema>;

export const googleCalendarChoiceSchema = z.strictObject({
  googleCalendarId: googleCalendarIdSchema,
  isSelected: z.boolean(),
  palette: calendarPaletteSchema.optional(),
});
export type GoogleCalendarChoice = z.infer<typeof googleCalendarChoiceSchema>;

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

export const googleDisconnectInputSchema = z.strictObject({
  keepEvents: z.boolean(),
});
export type GoogleDisconnectInput = z.infer<typeof googleDisconnectInputSchema>;

// O Google pode acrescentar `scope`, `authuser`, `hd` e `iss` na volta do OAuth.
export const googleCallbackQuerySchema = z.object({
  code: z.string().max(512).optional(),
  state: z.string().max(200).optional(),
  error: z.string().max(100).optional(),
  error_description: z.string().max(2_000).optional(),
});
export type GoogleCallbackQuery = z.infer<typeof googleCallbackQuerySchema>;
