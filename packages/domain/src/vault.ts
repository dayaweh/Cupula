import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, ne } from 'drizzle-orm';
import {
  CIRCLE_PALETTES,
  DREAM_BOARD_BACKGROUNDS,
  DREAM_HORIZON_KINDS,
  DREAM_IMAGE_SOURCES,
  DREAM_ITEM_KINDS,
  DREAM_LICENSES,
  DREAM_LINK_TARGETS,
  DREAM_STATUSES,
  DREAM_TEXT_STYLES,
  FINANCE_ACCOUNT_KINDS,
  FINANCE_CATEGORY_KINDS,
  FINANCE_IMPORT_FORMATS,
  FINANCE_PAYMENT_METHODS,
  FINANCE_STATUSES,
  FINANCE_TRANSACTION_KINDS,
  financeCsvMappingSchema,
  financeRruleSchema,
  GOAL_FINANCE_METRICS,
  GOAL_HABIT_METRICS,
  GOAL_KINDS,
  GOAL_SOURCES,
  HABIT_FREQUENCIES,
  HABIT_KINDS,
  isKnownTimeZone,
  isRealMonthDay,
  isSafePersonUrl,
  LIMITS,
  MIN_START_DAY,
  MONEY_MAX_CENTS,
  PERSON_INTERACTION_KINDS,
  TRAVEL_BUDGET_CATEGORIES,
  TRAVEL_COUNTRY_CODES,
  TRAVEL_CURRENCY_CODES,
  TRAVEL_PLACE_KINDS,
  TRAVEL_RATE_ORIGINS,
  TRAVEL_RATE_SOURCES,
  TRAVEL_RESERVATION_STATUSES,
  TRAVEL_RESERVATION_TYPES,
  TRAVEL_STORED_STATUSES,
} from '@cupula/contracts';
import type { ExportResult, ServerState, Settings, SettingsPatch } from '@cupula/contracts';
import {
  assertPasswordPolicy,
  createKeystore,
  deriveSubkey,
  encryptBlob,
  generateToken,
  hashToken,
  InvalidPasswordError,
  parseKeystore,
  rewrapKeystore,
  unlockKeystore,
  WeakPasswordError,
  zeroize,
} from '@cupula/crypto';
import type { KdfParams, Keystore } from '@cupula/crypto';
import {
  ensureTravelChecklistTemplates,
  DreamImportError,
  hasPendingMigrations,
  isId,
  loadTable,
  migrate,
  notDeleted,
  openDatabase,
  seedPersonalCupola,
  sessions,
  settleDreamImport,
  settleTodayImport,
  softDelete,
  touch,
  UnknownTableError,
  users,
} from '@cupula/db';
import type { DatabaseHandle, Session, TableRow } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { PasswordThrottle } from './auth-state.ts';
import { writeBackupFolder } from './backup-folder.ts';
import type { WrittenBackup } from './backup-folder.ts';
import { parseDay } from './calendar-time.ts';
import { Core } from './core.ts';
import { silentLogger, systemCtx, userCtx } from './ctx.ts';
import type { Clock, Ctx, Logger } from './ctx.ts';
import { createRegistry } from './entities.ts';
import {
  AUTH_FAILED_MESSAGE,
  ForbiddenError,
  IntegrityError,
  InvalidStateError,
  LockedError,
  RateLimitedError,
  SealedError,
  UnauthorizedError,
  ValidationError,
} from './errors.ts';
import {
  BACKUP_PARTIAL_NAME,
  EXPORT_PARTIAL_NAME,
  RESTORE_PARTIAL_NAME,
  removeOrphanPartials,
} from './partials.ts';
import {
  AUTH_STATE_FILE,
  BACKUPS_DIR,
  DB_FILE,
  EXPORTS_DIR,
  FILES_DIR,
  KEYSTORE_FILE,
  writeFileAtomic,
} from './paths.ts';
import { Scheduler } from './scheduler.ts';
import { recordBackup } from './services/backups.ts';
import { EXPORT_DATA_FILE, exportDataSchema, IMPORT_EXCLUDED_TABLES } from './services/exporter.ts';
import { insertDefaultCircles } from './services/circles.ts';
import { createServices, ensureDefaultJobs, registerDefaultJobs } from './services/index.ts';
import type { GoogleServiceOptions, Services, TravelExternalClients } from './services/index.ts';
import { seedFinanceCategories } from './services/finance-categories.ts';
import { seedLifeAreas } from './services/life-areas.ts';
import { reindexUser } from './services/search.ts';
import { cachedSettings, readSettings, REAUTH_REQUIRED_MESSAGE } from './services/settings.ts';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60_000;
export const LAST_SEEN_WRITE_INTERVAL_MS = 60_000;
const MAX_TOKEN_LENGTH = 128;
const MAX_USER_AGENT_LENGTH = 300;
const DEFAULT_DISPLAY_NAME = 'Você';
const DEFAULT_GOOGLE_REDIRECT_URI = 'http://127.0.0.1:4317/api/v1/integrations/google/callback';

function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length === 0 ? null : trimmed;
}

export interface CupulaOptions {
  readonly dataDir: string;
  readonly now?: Clock;
  readonly logger?: Logger;
  readonly scheduler?: {
    readonly autoStart?: boolean;
    readonly intervalMs?: number;
  };
  readonly testKdf?: KdfParams;
  readonly google?: GoogleConnectionOptions;
  readonly external?: TravelExternalClients;
  readonly testTokensKey?: Buffer;
}

export interface GoogleConnectionOptions {
  readonly clientId?: string | null;
  readonly clientSecret?: string | null;
  readonly redirectUri?: string;
}

export interface SessionMeta {
  readonly userAgent?: string;
  readonly requestId?: string;
}

type AuthAction = 'login' | 'unlock' | 'change-password' | 'reauth';

interface AuthAudit {
  readonly action: AuthAction;
  readonly requestId: string;
}

export interface AuthenticateOptions {
  readonly activity?: boolean;
}

export type SettingsUpdate = SettingsPatch;

export interface SessionGrant {
  readonly token: string;
  readonly sessionId: string;
  readonly userId: string;
  readonly expiresAt: number;
}

export interface AuthenticatedSession {
  readonly userId: string;
  readonly sessionId: string;
  readonly locked: boolean;
  readonly expiresAt: number;
}

export interface ImportResult {
  readonly tables: number;
  readonly rows: number;
  readonly files: number;
  readonly missingFiles: number;
}

interface OpenState {
  readonly core: Core;
  readonly services: Services;
  readonly scheduler: Scheduler;
  readonly userId: string;
  readonly dbKey: Buffer;
  readonly filesKey: Buffer;
  readonly tokensKey: Buffer;
}

function readCount(row: unknown): number {
  const value: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'n') : 0;
  return typeof value === 'number' ? value : 0;
}

const IMPORT_VALIDATED_TABLES: ReadonlySet<string> = new Set([
  'habits',
  'habit_logs',
  'goals',
  'goal_checkins',
  'goal_milestones',
  'life_wheel_scores',
  'finance_accounts',
  'finance_categories',
  'finance_transactions',
  'finance_recurrences',
  'finance_budgets',
  'finance_budget_alerts',
  'finance_import_batches',
  'goal_finance_accounts',
  'people',
  'circles',
  'person_circles',
  'person_interactions',
  'person_dates',
  'person_emails',
  'person_phones',
  'person_links',
  'event_people',
  'task_people',
  'person_import_batches',
  'travel_trips',
  'travel_stops',
  'travel_itinerary_items',
  'travel_reservations',
  'travel_expenses',
  'travel_budgets',
  'travel_rates',
  'travel_checklist_templates',
  'travel_checklist_template_items',
  'travel_checklists',
  'travel_checklist_items',
  'travel_photos',
  'travel_places',
  'travel_companions',
  'dreams',
  'dream_boards',
  'dream_board_items',
  'dream_links',
]);

const IMPORT_OWNER_REFERENCES: readonly {
  readonly child: string;
  readonly column: string;
  readonly parent: string;
  readonly ownerColumn?: string;
}[] = [
  { child: 'habits', column: 'life_area_id', parent: 'life_areas' },
  { child: 'habits', column: 'page_id', parent: 'pages' },
  { child: 'habit_logs', column: 'habit_id', parent: 'habits' },
  { child: 'goals', column: 'life_area_id', parent: 'life_areas' },
  { child: 'goals', column: 'habit_id', parent: 'habits' },
  { child: 'goals', column: 'page_id', parent: 'pages' },
  { child: 'goal_checkins', column: 'goal_id', parent: 'goals' },
  { child: 'goal_milestones', column: 'goal_id', parent: 'goals' },
  { child: 'life_wheel_scores', column: 'life_area_id', parent: 'life_areas' },
  { child: 'finance_accounts', column: 'page_id', parent: 'pages' },
  { child: 'finance_categories', column: 'parent_id', parent: 'finance_categories' },
  { child: 'finance_transactions', column: 'account_id', parent: 'finance_accounts' },
  { child: 'finance_transactions', column: 'transfer_account_id', parent: 'finance_accounts' },
  { child: 'finance_transactions', column: 'category_id', parent: 'finance_categories' },
  { child: 'finance_transactions', column: 'recurrence_id', parent: 'finance_recurrences' },
  { child: 'finance_transactions', column: 'import_batch_id', parent: 'finance_import_batches' },
  { child: 'finance_transactions', column: 'page_id', parent: 'pages' },
  { child: 'finance_recurrences', column: 'account_id', parent: 'finance_accounts' },
  { child: 'finance_recurrences', column: 'transfer_account_id', parent: 'finance_accounts' },
  { child: 'finance_recurrences', column: 'category_id', parent: 'finance_categories' },
  { child: 'finance_recurrences', column: 'page_id', parent: 'pages' },
  { child: 'finance_budgets', column: 'category_id', parent: 'finance_categories' },
  { child: 'finance_budget_alerts', column: 'category_id', parent: 'finance_categories' },
  { child: 'finance_import_batches', column: 'account_id', parent: 'finance_accounts' },
  { child: 'goal_finance_accounts', column: 'goal_id', parent: 'goals' },
  { child: 'goal_finance_accounts', column: 'account_id', parent: 'finance_accounts' },
  { child: 'people', column: 'photo_file_id', parent: 'files' },
  { child: 'people', column: 'page_id', parent: 'pages' },
  { child: 'people', column: 'life_area_id', parent: 'life_areas' },
  { child: 'people', column: 'import_batch_id', parent: 'person_import_batches' },
  { child: 'person_circles', column: 'person_id', parent: 'people' },
  { child: 'person_circles', column: 'circle_id', parent: 'circles' },
  { child: 'person_interactions', column: 'person_id', parent: 'people' },
  { child: 'person_dates', column: 'person_id', parent: 'people' },
  { child: 'person_emails', column: 'person_id', parent: 'people' },
  { child: 'person_phones', column: 'person_id', parent: 'people' },
  { child: 'person_links', column: 'person_id', parent: 'people' },
  { child: 'event_people', column: 'event_id', parent: 'events' },
  { child: 'event_people', column: 'person_id', parent: 'people' },
  { child: 'task_people', column: 'task_id', parent: 'tasks' },
  { child: 'task_people', column: 'person_id', parent: 'people' },
  { child: 'travel_trips', column: 'cover_file_id', parent: 'files' },
  { child: 'travel_trips', column: 'life_area_id', parent: 'life_areas' },
  { child: 'travel_trips', column: 'page_id', parent: 'pages' },
  { child: 'travel_trips', column: 'default_account_id', parent: 'finance_accounts' },
  { child: 'travel_trips', column: 'goal_id', parent: 'goals' },
  { child: 'travel_trips', column: 'wish_place_id', parent: 'travel_places' },
  { child: 'travel_stops', column: 'trip_id', parent: 'travel_trips' },
  { child: 'travel_itinerary_items', column: 'trip_id', parent: 'travel_trips' },
  { child: 'travel_reservations', column: 'trip_id', parent: 'travel_trips' },
  { child: 'travel_expenses', column: 'trip_id', parent: 'travel_trips' },
  { child: 'travel_expenses', column: 'reservation_id', parent: 'travel_reservations' },
  {
    child: 'travel_expenses',
    column: 'account_id',
    parent: 'finance_accounts',
    ownerColumn: 'paid_by_user_id',
  },
  {
    child: 'travel_expenses',
    column: 'transaction_id',
    parent: 'finance_transactions',
    ownerColumn: 'paid_by_user_id',
  },
  { child: 'travel_budgets', column: 'trip_id', parent: 'travel_trips' },
  { child: 'travel_checklists', column: 'trip_id', parent: 'travel_trips' },
  { child: 'travel_checklist_items', column: 'checklist_id', parent: 'travel_checklists' },
  {
    child: 'travel_checklist_template_items',
    column: 'template_id',
    parent: 'travel_checklist_templates',
  },
  { child: 'travel_photos', column: 'trip_id', parent: 'travel_trips' },
  { child: 'travel_photos', column: 'file_id', parent: 'files' },
  { child: 'travel_companions', column: 'person_id', parent: 'people' },
];

const IMPORT_DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const IMPORT_MONTH_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;
const IMPORT_DAYS_OF_WEEK_PATTERN = /^[0-6](,[0-6])*$/;
const IMPORT_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const IMPORT_TIMESTAMP_MAX = 8_640_000_000_000_000;

function invalidImportRow(table: string): never {
  throw new ValidationError(`A exportação tem uma linha inválida em "${table}".`);
}

function inList<T extends string>(value: string, allowed: readonly T[]): value is T {
  return allowed.some((item) => item === value);
}

function importId(row: TableRow, key: string, table: string): string {
  const value = row[key];
  if (typeof value !== 'string' || !isId(value)) {
    invalidImportRow(table);
  }
  return value;
}

function importNullableId(row: TableRow, key: string, table: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !isId(value)) {
    invalidImportRow(table);
  }
  return value;
}

function importString(row: TableRow, key: string, max: number, table: string): string {
  const value = row[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    invalidImportRow(table);
  }
  return value;
}

function importNullableString(
  row: TableRow,
  key: string,
  max: number,
  table: string,
): string | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || value.length > max) {
    invalidImportRow(table);
  }
  return value;
}

function importNumber(row: TableRow, key: string, table: string, max: number): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > max) {
    invalidImportRow(table);
  }
  return value;
}

function importNullableNumber(
  row: TableRow,
  key: string,
  table: string,
  max: number,
): number | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > max) {
    invalidImportRow(table);
  }
  return value;
}

function importInt(row: TableRow, key: string, table: string, min: number, max: number): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    invalidImportRow(table);
  }
  return value;
}

function importNullableInt(
  row: TableRow,
  key: string,
  table: string,
  min: number,
  max: number,
): number | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    invalidImportRow(table);
  }
  return value;
}

function importEnum<T extends string>(
  row: TableRow,
  key: string,
  allowed: readonly T[],
  table: string,
): T {
  const value = row[key];
  if (typeof value !== 'string') {
    invalidImportRow(table);
  }
  if (!inList(value, allowed)) {
    invalidImportRow(table);
  }
  return value;
}

function importDay(
  row: TableRow,
  key: string,
  table: string,
  required: boolean,
  floor?: string,
): string | null {
  const value = row[key];
  if (value === null || value === undefined) {
    if (required) {
      invalidImportRow(table);
    }
    return null;
  }
  if (typeof value !== 'string' || !IMPORT_DAY_PATTERN.test(value)) {
    invalidImportRow(table);
  }
  try {
    parseDay(value);
  } catch {
    invalidImportRow(table);
  }
  if (floor !== undefined && value < floor) {
    invalidImportRow(table);
  }
  return value;
}

function importMonth(row: TableRow, key: string, table: string): string {
  const value = row[key];
  if (typeof value !== 'string' || !IMPORT_MONTH_PATTERN.test(value)) {
    invalidImportRow(table);
  }
  return value;
}

function importBaseColumns(row: TableRow, table: string): void {
  importId(row, 'id', table);
  importId(row, 'user_id', table);
  importInt(row, 'created_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importInt(row, 'updated_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importNullableInt(row, 'deleted_at', table, 0, IMPORT_TIMESTAMP_MAX);
}

function validateHabitsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'title', LIMITS.habitTitle, table);
  importNullableString(row, 'icon', LIMITS.iconName, table);
  importNullableId(row, 'life_area_id', table);
  const kind = importEnum(row, 'kind', HABIT_KINDS, table);
  const target = importNullableNumber(row, 'target', table, LIMITS.habitValue);
  const unit = importNullableString(row, 'unit', LIMITS.unit, table);
  const step = importNullableNumber(row, 'step', table, LIMITS.habitValue * 10);
  const frequency = importEnum(row, 'frequency', HABIT_FREQUENCIES, table);
  const daysOfWeek = importNullableString(row, 'days_of_week', 13, table);
  const timesPerWeek = importNullableInt(row, 'times_per_week', table, 1, 7);
  const reminderTime = importNullableString(row, 'reminder_time', 5, table);
  importDay(row, 'start_day', table, true, MIN_START_DAY);
  importNullableInt(row, 'archived_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importNullableId(row, 'page_id', table);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);

  if (kind === 'quantity') {
    if (target === null || target <= 0) {
      invalidImportRow(table);
    }
    if (step !== null && (step <= 0 || step > target * 10)) {
      invalidImportRow(table);
    }
  } else if (target !== null || unit !== null || step !== null) {
    invalidImportRow(table);
  }

  if (frequency === 'weekdays') {
    if (daysOfWeek === null || !IMPORT_DAYS_OF_WEEK_PATTERN.test(daysOfWeek)) {
      invalidImportRow(table);
    }
  } else if (daysOfWeek !== null) {
    invalidImportRow(table);
  }

  if (frequency === 'weekly') {
    if (timesPerWeek === null) {
      invalidImportRow(table);
    }
  } else if (timesPerWeek !== null) {
    invalidImportRow(table);
  }

  if (reminderTime !== null && !IMPORT_TIME_PATTERN.test(reminderTime)) {
    invalidImportRow(table);
  }
}

function validateHabitLogsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'habit_id', table);
  importDay(row, 'day', table, true);
  const value = importNumber(row, 'value', table, LIMITS.habitValue);
  if (value < 0) {
    invalidImportRow(table);
  }
}

function validateGoalsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'title', LIMITS.goalTitle, table);
  importNullableString(row, 'description', LIMITS.goalDescription, table);
  importNullableId(row, 'life_area_id', table);
  const kind = importEnum(row, 'kind', GOAL_KINDS, table);
  const unit = importNullableString(row, 'unit', LIMITS.unit, table);
  const startValue = importNullableNumber(row, 'start_value', table, LIMITS.goalValue);
  const targetValue = importNullableNumber(row, 'target_value', table, LIMITS.goalValue);
  const source = importEnum(row, 'source', GOAL_SOURCES, table);
  const habitId = importNullableId(row, 'habit_id', table);
  const habitMetric = importNullableString(row, 'habit_metric', 8, table);
  const financeMetric = importNullableString(row, 'finance_metric', 8, table);
  const startDay = importDay(row, 'start_day', table, true, MIN_START_DAY);
  const dueDay = importDay(row, 'due_day', table, false);
  importNullableInt(row, 'completed_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importNullableInt(row, 'archived_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importNullableId(row, 'page_id', table);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);

  if (kind === 'numeric') {
    if (startValue === null || targetValue === null || startValue === targetValue) {
      invalidImportRow(table);
    }
  } else if (startValue !== null || targetValue !== null || unit !== null) {
    invalidImportRow(table);
  }

  if (source === 'habit') {
    if (kind !== 'numeric' || habitId === null) {
      invalidImportRow(table);
    }
    if (habitMetric === null || !inList(habitMetric, GOAL_HABIT_METRICS)) {
      invalidImportRow(table);
    }
    if (financeMetric !== null) {
      invalidImportRow(table);
    }
  } else if (source === 'finance') {
    if (kind !== 'numeric' || financeMetric === null) {
      invalidImportRow(table);
    }
    if (!inList(financeMetric, GOAL_FINANCE_METRICS)) {
      invalidImportRow(table);
    }
    if (habitId !== null || habitMetric !== null) {
      invalidImportRow(table);
    }
  } else if (habitId !== null || habitMetric !== null || financeMetric !== null) {
    invalidImportRow(table);
  }

  if (dueDay !== null && startDay !== null && dueDay < startDay) {
    invalidImportRow(table);
  }
}

function validateGoalCheckinsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'goal_id', table);
  importDay(row, 'day', table, true);
  importNumber(row, 'value', table, LIMITS.goalValue);
  importNullableString(row, 'note', LIMITS.note, table);
}

function validateGoalMilestonesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'goal_id', table);
  importString(row, 'title', LIMITS.goalMilestoneTitle, table);
  importDay(row, 'due_day', table, false);
  importNullableInt(row, 'done_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importInt(row, 'position', table, 0, Number.MAX_SAFE_INTEGER);
}

function validateLifeWheelScoresRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importMonth(row, 'month', table);
  importId(row, 'life_area_id', table);
  importInt(row, 'score', table, 0, 10);
  importNullableString(row, 'note', LIMITS.note, table);
}

const IMPORT_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

function importColor(row: TableRow, table: string): void {
  const value = row['color'];
  if (typeof value !== 'string' || !IMPORT_COLOR_PATTERN.test(value)) {
    invalidImportRow(table);
  }
}

function importCsvMapping(row: TableRow, table: string): void {
  const value = row['csv_mapping'];
  if (value === null || value === undefined) {
    return;
  }
  if (typeof value !== 'string' || value.length > LIMITS.metaJsonBytes) {
    invalidImportRow(table);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    invalidImportRow(table);
  }
  if (!financeCsvMappingSchema.safeParse(parsed).success) {
    invalidImportRow(table);
  }
}

function importRecurrenceExceptions(row: TableRow, table: string): void {
  const value = row['exceptions'];
  if (value === null || value === undefined) {
    return;
  }
  if (typeof value !== 'string' || value.length > LIMITS.metaJsonBytes) {
    invalidImportRow(table);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    invalidImportRow(table);
  }
  if (!Array.isArray(parsed) || parsed.length > 500) {
    invalidImportRow(table);
  }
  for (const entry of parsed) {
    if (typeof entry !== 'string' || !IMPORT_DAY_PATTERN.test(entry)) {
      invalidImportRow(table);
    }
    try {
      parseDay(entry);
    } catch {
      invalidImportRow(table);
    }
  }
}

function importNullableMonth(row: TableRow, key: string, table: string): string | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !IMPORT_MONTH_PATTERN.test(value)) {
    invalidImportRow(table);
  }
  return value;
}

function importTransactionAmount(row: TableRow, table: string): number {
  const amount = importInt(row, 'amount_cents', table, -MONEY_MAX_CENTS, MONEY_MAX_CENTS);
  const kind = importEnum(row, 'kind', FINANCE_TRANSACTION_KINDS, table);
  if (kind === 'adjustment') {
    if (amount === 0) {
      invalidImportRow(table);
    }
  } else if (amount < 1) {
    invalidImportRow(table);
  }
  return amount;
}

function importTransactionCategory(row: TableRow, table: string): string | null {
  const kind = importEnum(row, 'kind', FINANCE_TRANSACTION_KINDS, table);
  const categoryId = importNullableId(row, 'category_id', table);
  if (kind === 'income' || kind === 'expense') {
    if (categoryId === null) {
      invalidImportRow(table);
    }
  } else if (categoryId !== null) {
    invalidImportRow(table);
  }
  return categoryId;
}

function importTransactionTransfer(row: TableRow, table: string): string | null {
  const kind = importEnum(row, 'kind', FINANCE_TRANSACTION_KINDS, table);
  const accountId = importId(row, 'account_id', table);
  const transferAccountId = importNullableId(row, 'transfer_account_id', table);
  if (kind === 'transfer') {
    if (transferAccountId === null || transferAccountId === accountId) {
      invalidImportRow(table);
    }
  } else if (transferAccountId !== null) {
    invalidImportRow(table);
  }
  return transferAccountId;
}

function validateFinanceAccountsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'name', LIMITS.financeAccountName, table);
  const kind = importEnum(row, 'kind', FINANCE_ACCOUNT_KINDS, table);
  const openingBalance = importInt(
    row,
    'opening_balance_cents',
    table,
    -MONEY_MAX_CENTS,
    MONEY_MAX_CENTS,
  );
  importDay(row, 'opening_day', table, true);
  importColor(row, table);
  importNullableString(row, 'icon', LIMITS.iconName, table);
  const closingDay = importNullableInt(row, 'closing_day', table, 1, 28);
  const dueDay = importNullableInt(row, 'due_day', table, 1, 28);
  importNullableInt(row, 'credit_limit_cents', table, 0, MONEY_MAX_CENTS);
  importCsvMapping(row, table);
  importNullableInt(row, 'archived_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importNullableId(row, 'page_id', table);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);

  if (kind === 'credit_card') {
    if (closingDay === null || dueDay === null || openingBalance > 0) {
      invalidImportRow(table);
    }
  } else if (
    closingDay !== null ||
    dueDay !== null ||
    (row['credit_limit_cents'] !== null && row['credit_limit_cents'] !== undefined)
  ) {
    invalidImportRow(table);
  }
}

function validateFinanceCategoriesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'name', LIMITS.financeCategoryName, table);
  importEnum(row, 'kind', FINANCE_CATEGORY_KINDS, table);
  importNullableId(row, 'parent_id', table);
  importColor(row, table);
  importNullableString(row, 'icon', LIMITS.iconName, table);
  importInt(row, 'position', table, 0, 100_000);
}

const IMPORT_TIME_ZONE_MAX = 64;
const IMPORT_TRAVEL_COORD_MAX = 180_000_000;
const IMPORT_TRAVEL_SAFE_MAX = Number.MAX_SAFE_INTEGER;

function importTimeZone(row: TableRow, key: string, table: string): string {
  const value = importString(row, key, IMPORT_TIME_ZONE_MAX, table);
  if (!isKnownTimeZone(value)) {
    invalidImportRow(table);
  }
  return value;
}

function importNullableTimeZone(row: TableRow, key: string, table: string): string | null {
  const value = importNullableString(row, key, IMPORT_TIME_ZONE_MAX, table);
  if (value !== null && !isKnownTimeZone(value)) {
    invalidImportRow(table);
  }
  return value;
}

function importTravelCurrency(row: TableRow, key: string, table: string): string {
  const value = importString(row, key, 3, table);
  if (!inList(value, TRAVEL_CURRENCY_CODES)) {
    invalidImportRow(table);
  }
  return value;
}

function importNullableTravelCurrency(row: TableRow, key: string, table: string): string | null {
  const value = importNullableString(row, key, 3, table);
  if (value !== null && !inList(value, TRAVEL_CURRENCY_CODES)) {
    invalidImportRow(table);
  }
  return value;
}

function importCountryCode(row: TableRow, key: string, table: string): string | null {
  const value = importNullableString(row, key, 2, table);
  if (value !== null && !inList(value, TRAVEL_COUNTRY_CODES)) {
    invalidImportRow(table);
  }
  return value;
}

function validateTravelTripsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importNullableId(row, 'cupola_id', table);
  importString(row, 'name', LIMITS.travelTripName, table);
  importNullableId(row, 'cover_file_id', table);
  importNullableId(row, 'life_area_id', table);
  importNullableId(row, 'page_id', table);
  importEnum(row, 'status', TRAVEL_STORED_STATUSES, table);
  const startDay = importDay(row, 'start_day', table, false);
  const endDay = importDay(row, 'end_day', table, false);
  if ((startDay === null) !== (endDay === null)) {
    invalidImportRow(table);
  }
  if (startDay !== null && endDay !== null && endDay < startDay) {
    invalidImportRow(table);
  }
  importTimeZone(row, 'time_zone', table);
  importNullableId(row, 'default_account_id', table);
  importInt(row, 'budget_total_cents', table, 0, MONEY_MAX_CENTS);
  importInt(row, 'remind_enabled', table, 0, 1);
  importNullableId(row, 'goal_id', table);
  importNullableId(row, 'wish_place_id', table);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelStopsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'trip_id', table);
  importString(row, 'city', LIMITS.travelStopCity, table);
  importString(row, 'country', LIMITS.travelStopCountry, table);
  importCountryCode(row, 'country_code', table);
  const startDay = importDay(row, 'start_day', table, true);
  const endDay = importDay(row, 'end_day', table, true);
  if (startDay !== null && endDay !== null && endDay < startDay) {
    invalidImportRow(table);
  }
  importNullableTimeZone(row, 'time_zone', table);
  importNullableInt(row, 'lat_e6', table, -90_000_000, 90_000_000);
  importNullableInt(row, 'lon_e6', table, -IMPORT_TRAVEL_COORD_MAX, IMPORT_TRAVEL_COORD_MAX);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function importTravelTime(row: TableRow, table: string): string | null {
  const value = importNullableString(row, 'time', 5, table);
  if (value !== null && !IMPORT_TIME_PATTERN.test(value)) {
    invalidImportRow(table);
  }
  return value;
}

function importTravelLink(row: TableRow, table: string): string | null {
  const value = importNullableString(row, 'link', LIMITS.travelItineraryLink, table);
  if (value !== null && !/^https?:\/\//u.test(value)) {
    invalidImportRow(table);
  }
  return value;
}

function validateTravelItineraryItemsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'trip_id', table);
  importDay(row, 'day', table, false);
  importInt(row, 'position', table, 0, 100_000);
  importString(row, 'title', LIMITS.travelItineraryTitle, table);
  importTravelTime(row, table);
  importNullableString(row, 'place', LIMITS.travelItineraryPlace, table);
  importNullableString(row, 'note', LIMITS.travelItineraryNote, table);
  importTravelLink(row, table);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelReservationsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'trip_id', table);
  importEnum(row, 'type', TRAVEL_RESERVATION_TYPES, table);
  importString(row, 'title', LIMITS.travelReservationTitle, table);
  const startAt = importInt(row, 'start_at', table, 0, IMPORT_TIMESTAMP_MAX);
  const endAt = importInt(row, 'end_at', table, 0, IMPORT_TIMESTAMP_MAX);
  if (endAt <= startAt) {
    invalidImportRow(table);
  }
  importTimeZone(row, 'time_zone', table);
  importNullableString(row, 'place', LIMITS.travelReservationPlace, table);
  importNullableString(row, 'confirmation_code', LIMITS.travelConfirmationCode, table);
  const amountMinor = importNullableInt(row, 'amount_minor', table, 1, IMPORT_TRAVEL_SAFE_MAX);
  const currency = importNullableTravelCurrency(row, 'currency', table);
  if ((amountMinor === null) !== (currency === null)) {
    invalidImportRow(table);
  }
  importEnum(row, 'status', TRAVEL_RESERVATION_STATUSES, table);
  importInt(row, 'paid', table, 0, 1);
  importNullableInt(row, 'remind_minutes', table, 0, LIMITS.travelRemindMinutesMax);
  importNullableString(row, 'note', LIMITS.travelReservationNote, table);
  importNullableString(row, 'airline', LIMITS.travelAirline, table);
  importNullableString(row, 'flight_number', LIMITS.travelFlightNumber, table);
  importNullableString(row, 'origin', LIMITS.travelAirport, table);
  importNullableString(row, 'destination', LIMITS.travelAirport, table);
  importNullableString(row, 'address', LIMITS.travelAddress, table);
  importNullableString(row, 'check_in', LIMITS.travelCheckIn, table);
  importNullableString(row, 'check_out', LIMITS.travelCheckIn, table);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelExpensesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'trip_id', table);
  importEnum(row, 'category', TRAVEL_BUDGET_CATEGORIES, table);
  importString(row, 'description', LIMITS.financeDescription, table);
  importDay(row, 'day', table, true);
  importInt(row, 'amount_minor', table, 1, IMPORT_TRAVEL_SAFE_MAX);
  importTravelCurrency(row, 'currency', table);
  importInt(row, 'rate_scaled', table, 1, IMPORT_TRAVEL_SAFE_MAX);
  importEnum(row, 'rate_source', TRAVEL_RATE_SOURCES, table);
  importDay(row, 'rate_day', table, true);
  importInt(row, 'brl_cents', table, 1, MONEY_MAX_CENTS);
  importNullableId(row, 'account_id', table);
  importId(row, 'paid_by_user_id', table);
  importNullableId(row, 'reservation_id', table);
  importNullableId(row, 'transaction_id', table);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelBudgetsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'trip_id', table);
  importEnum(row, 'category', TRAVEL_BUDGET_CATEGORIES, table);
  importInt(row, 'planned_cents', table, 0, MONEY_MAX_CENTS);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelRatesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importTravelCurrency(row, 'currency', table);
  importDay(row, 'day', table, true);
  importInt(row, 'rate_scaled', table, 1, IMPORT_TRAVEL_SAFE_MAX);
  importEnum(row, 'source', TRAVEL_RATE_ORIGINS, table);
  importInt(row, 'fetched_at', table, 0, IMPORT_TIMESTAMP_MAX);
}

function validateTravelChecklistTemplatesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'name', LIMITS.travelChecklistName, table);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelChecklistTemplateItemsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'template_id', table);
  importString(row, 'title', LIMITS.travelChecklistItemTitle, table);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelChecklistsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'trip_id', table);
  importNullableId(row, 'template_id', table);
  importString(row, 'name', LIMITS.travelChecklistName, table);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'checked_count', table, 0, 100_000);
  importInt(row, 'item_count', table, 0, 100_000);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelChecklistItemsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'checklist_id', table);
  importString(row, 'title', LIMITS.travelChecklistItemTitle, table);
  importInt(row, 'checked', table, 0, 1);
  importInt(row, 'position', table, 0, 100_000);
  importNullableId(row, 'task_id', table);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelPhotosRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'trip_id', table);
  importId(row, 'file_id', table);
  importInt(row, 'position', table, 0, 100_000);
  importNullableString(row, 'caption', LIMITS.travelPhotoCaption, table);
  importDay(row, 'taken_day', table, false);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelPlacesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'name', LIMITS.travelPlaceName, table);
  importString(row, 'city', LIMITS.travelPlaceCity, table);
  importString(row, 'country', LIMITS.travelPlaceCountry, table);
  importCountryCode(row, 'country_code', table);
  importNullableInt(row, 'lat_e6', table, -90_000_000, 90_000_000);
  importNullableInt(row, 'lon_e6', table, -IMPORT_TRAVEL_COORD_MAX, IMPORT_TRAVEL_COORD_MAX);
  importNullableString(row, 'note', LIMITS.travelPlaceNote, table);
  const kind = importEnum(row, 'kind', TRAVEL_PLACE_KINDS, table);
  importNullableId(row, 'trip_id', table);
  importNullableId(row, 'itinerary_item_id', table);
  const visitedDay = importDay(row, 'visited_day', table, false);
  if (kind === 'visited' && visitedDay === null) {
    invalidImportRow(table);
  }
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateTravelCompanionsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'trip_id', table);
  importId(row, 'person_id', table);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function importNullableEnum<T extends string>(
  row: TableRow,
  key: string,
  allowed: readonly T[],
  table: string,
): T | null {
  const value = row[key];
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string' || !inList(value, allowed)) {
    invalidImportRow(table);
  }
  return value;
}

const IMPORT_DREAM_CREDIT_FIELDS = [
  'credit_creator',
  'credit_creator_url',
  'credit_license',
  'credit_license_version',
  'credit_license_url',
  'credit_landing_url',
  'credit_source_id',
] as const;

function importDreamCredit(row: TableRow, table: string): void {
  importNullableString(row, 'credit_creator', LIMITS.dreamCreditText, table);
  importNullableString(row, 'credit_creator_url', LIMITS.dreamCreditUrl, table);
  const license = importNullableEnum(row, 'credit_license', DREAM_LICENSES, table);
  importNullableString(row, 'credit_license_version', 10, table);
  importNullableString(row, 'credit_license_url', LIMITS.dreamCreditUrl, table);
  importNullableString(row, 'credit_landing_url', LIMITS.dreamCreditUrl, table);
  importNullableString(row, 'credit_source_id', 36, table);
  const hasCredit = IMPORT_DREAM_CREDIT_FIELDS.some(
    (key) => row[key] !== null && row[key] !== undefined,
  );
  const source = importNullableEnum(row, 'image_source', DREAM_IMAGE_SOURCES, table);
  if (hasCredit && source !== 'openverse') {
    invalidImportRow(table);
  }
  if (license !== null && !inList(license, DREAM_LICENSES)) {
    invalidImportRow(table);
  }
}

function validateDreamsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importNullableId(row, 'cupola_id', table);
  importString(row, 'title', LIMITS.dreamTitle, table);
  importNullableString(row, 'phrase', LIMITS.dreamPhrase, table);
  const imageFile = importNullableId(row, 'image_file_id', table);
  const imageThumb = importNullableId(row, 'image_thumb_file_id', table);
  if ((imageFile === null) !== (imageThumb === null)) {
    invalidImportRow(table);
  }
  importDreamCredit(row, table);
  importNullableId(row, 'life_area_id', table);
  const horizonKind = importEnum(row, 'horizon_kind', DREAM_HORIZON_KINDS, table);
  const horizonYear = importNullableInt(row, 'horizon_year', table, 2000, 2200);
  const horizonDay = importDay(row, 'horizon_day', table, false);
  if (horizonKind === 'year') {
    if (horizonYear === null || horizonDay !== null) {
      invalidImportRow(table);
    }
  } else if (horizonKind === 'someday') {
    if (horizonYear !== null || horizonDay !== null) {
      invalidImportRow(table);
    }
  } else if (horizonYear !== null || horizonDay === null) {
    invalidImportRow(table);
  }
  const status = importEnum(row, 'status', DREAM_STATUSES, table);
  importNullableId(row, 'page_id', table);
  const realizedDay = importDay(row, 'realized_day', table, false);
  importNullableString(row, 'realized_note', LIMITS.dreamRealizedNote, table);
  const realizedFile = importNullableId(row, 'realized_file_id', table);
  const realizedThumb = importNullableId(row, 'realized_thumb_file_id', table);
  if ((realizedFile === null) !== (realizedThumb === null)) {
    invalidImportRow(table);
  }
  if (status === 'realized' && realizedDay === null) {
    invalidImportRow(table);
  }
  importInt(row, 'position', table, 0, IMPORT_TRAVEL_SAFE_MAX);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateDreamBoardsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importNullableId(row, 'cupola_id', table);
  importString(row, 'name', LIMITS.dreamBoardName, table);
  importInt(row, 'is_main', table, 0, 1);
  const background = importEnum(row, 'background', DREAM_BOARD_BACKGROUNDS, table);
  const backgroundFile = importNullableId(row, 'background_file_id', table);
  const backgroundThumb = importNullableId(row, 'background_thumb_file_id', table);
  if (background === 'image') {
    if (backgroundFile === null || backgroundThumb === null) {
      invalidImportRow(table);
    }
  } else if (backgroundFile !== null || backgroundThumb !== null) {
    invalidImportRow(table);
  }
  importInt(row, 'layout_revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
  importInt(row, 'position', table, 0, IMPORT_TRAVEL_SAFE_MAX);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateDreamBoardItemsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'board_id', table);
  const kind = importEnum(row, 'kind', DREAM_ITEM_KINDS, table);
  const dreamId = importNullableId(row, 'dream_id', table);
  const text = importNullableString(row, 'text', LIMITS.dreamItemText, table);
  const style = importNullableEnum(row, 'text_style', DREAM_TEXT_STYLES, table);
  const imageFile = importNullableId(row, 'image_file_id', table);
  const imageThumb = importNullableId(row, 'image_thumb_file_id', table);
  if (kind === 'dream') {
    if (dreamId === null || text !== null || style !== null) {
      invalidImportRow(table);
    }
    if (imageFile !== null || imageThumb !== null) {
      invalidImportRow(table);
    }
  } else if (kind === 'text') {
    if (dreamId !== null || text === null || text.length < 1 || style === null) {
      invalidImportRow(table);
    }
    if (imageFile !== null || imageThumb !== null) {
      invalidImportRow(table);
    }
  } else if (dreamId !== null || text !== null || style !== null) {
    invalidImportRow(table);
  } else if (imageFile === null || imageThumb === null) {
    invalidImportRow(table);
  }
  importDreamCredit(row, table);
  if (
    kind !== 'image' &&
    (row['image_source'] !== null && row['image_source'] !== undefined
      ? true
      : IMPORT_DREAM_CREDIT_FIELDS.some((key) => row[key] !== null && row[key] !== undefined))
  ) {
    invalidImportRow(table);
  }
  importInt(row, 'x', table, -LIMITS.dreamCoord, LIMITS.dreamCoord);
  importInt(row, 'y', table, -LIMITS.dreamCoord, LIMITS.dreamCoord);
  importInt(row, 'width', table, LIMITS.dreamSizeMin, LIMITS.dreamSizeMax);
  importInt(row, 'height', table, LIMITS.dreamSizeMin, LIMITS.dreamSizeMax);
  importInt(row, 'rotation', table, -180, 180);
  importInt(row, 'z', table, Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
  importInt(row, 'mosaic_position', table, 0, IMPORT_TRAVEL_SAFE_MAX);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateDreamLinksRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'dream_id', table);
  importEnum(row, 'target_type', DREAM_LINK_TARGETS, table);
  importId(row, 'target_id', table);
  importNullableInt(row, 'suggestion_dismissed_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importInt(row, 'revision', table, 1, IMPORT_TRAVEL_SAFE_MAX);
}

function validateFinanceTransactionsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importTransactionAmount(row, table);
  importDay(row, 'day', table, true);
  importTransactionTransfer(row, table);
  importTransactionCategory(row, table);
  importString(row, 'description', LIMITS.financeDescription, table);
  importNullableString(row, 'note', LIMITS.financeNote, table);
  importNullableString(row, 'payment_method', 16, table);
  const paymentMethod = row['payment_method'];
  if (
    paymentMethod !== null &&
    paymentMethod !== undefined &&
    (typeof paymentMethod !== 'string' || !inList(paymentMethod, FINANCE_PAYMENT_METHODS))
  ) {
    invalidImportRow(table);
  }
  importEnum(row, 'status', FINANCE_STATUSES, table);
  importNullableMonth(row, 'statement_month', table);
  const installmentIndex = importNullableInt(
    row,
    'installment_index',
    table,
    1,
    LIMITS.financeInstallments,
  );
  const installmentCount = importNullableInt(
    row,
    'installment_count',
    table,
    2,
    LIMITS.financeInstallments,
  );
  if (
    (installmentIndex === null) !== (installmentCount === null) ||
    (installmentIndex !== null && installmentCount !== null && installmentIndex > installmentCount)
  ) {
    invalidImportRow(table);
  }
  importNullableId(row, 'installment_group_id', table);
  importNullableId(row, 'recurrence_id', table);
  importDay(row, 'occurrence_day', table, false);
  importNullableId(row, 'import_batch_id', table);
  importNullableString(row, 'external_id', 200, table);
  importInt(row, 'auto_clear', table, 0, 1);
  importNullableId(row, 'page_id', table);
  importNullableId(row, 'travel_expense_id', table);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validateFinanceRecurrencesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importTransactionAmount(row, table);
  importTransactionTransfer(row, table);
  importTransactionCategory(row, table);
  importString(row, 'description', LIMITS.financeDescription, table);
  importNullableString(row, 'note', LIMITS.financeNote, table);
  const paymentMethod = importNullableString(row, 'payment_method', 16, table);
  if (paymentMethod !== null && !inList(paymentMethod, FINANCE_PAYMENT_METHODS)) {
    invalidImportRow(table);
  }
  const rrule = importString(row, 'rrule', LIMITS.rrule, table);
  if (!financeRruleSchema.safeParse(rrule).success) {
    invalidImportRow(table);
  }
  const startDay = importDay(row, 'start_day', table, true, MIN_START_DAY);
  const endDay = importDay(row, 'end_day', table, false);
  if (startDay !== null && endDay !== null && endDay < startDay) {
    invalidImportRow(table);
  }
  importRecurrenceExceptions(row, table);
  importInt(row, 'remind_days_before', table, 0, 30);
  importInt(row, 'auto_clear', table, 0, 1);
  const isSubscription = importInt(row, 'is_subscription', table, 0, 1);
  if (isSubscription === 1) {
    const kind = importEnum(row, 'kind', FINANCE_TRANSACTION_KINDS, table);
    if (kind !== 'expense') {
      invalidImportRow(table);
    }
  }
  importNullableInt(row, 'paused_at', table, 0, IMPORT_TIMESTAMP_MAX);
  importNullableId(row, 'page_id', table);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validateFinanceBudgetsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'category_id', table);
  importNullableMonth(row, 'month', table);
  importMonth(row, 'start_month', table);
  importInt(row, 'amount_cents', table, 0, MONEY_MAX_CENTS);
}

function validateFinanceBudgetAlertsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'category_id', table);
  importMonth(row, 'month', table);
  const threshold = importInt(row, 'threshold', table, 80, 100);
  if (threshold !== 80 && threshold !== 100) {
    invalidImportRow(table);
  }
}

function validateFinanceImportBatchesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'account_id', table);
  importEnum(row, 'format', FINANCE_IMPORT_FORMATS, table);
  importString(row, 'file_name', 255, table);
  importInt(row, 'row_count', table, 0, LIMITS.financeImportRows);
  importInt(row, 'imported_count', table, 0, LIMITS.financeImportRows);
  importInt(row, 'duplicate_count', table, 0, LIMITS.financeImportRows);
}

function validateGoalFinanceAccountsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'goal_id', table);
  importId(row, 'account_id', table);
}

const IMPORT_PHONE_KEY_PATTERN = /^\d+$/;

function validatePeopleRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'name', LIMITS.peopleName, table);
  importString(row, 'name_key', LIMITS.peopleName, table);
  importNullableString(row, 'nickname', LIMITS.peopleNickname, table);
  importNullableId(row, 'photo_file_id', table);
  importNullableString(row, 'company', LIMITS.peopleCompany, table);
  importNullableString(row, 'role', LIMITS.peopleRole, table);
  importNullableString(row, 'met_where', LIMITS.peopleMetWhere, table);
  importNullableId(row, 'page_id', table);
  importNullableId(row, 'life_area_id', table);
  const month = importNullableInt(row, 'birth_month', table, 1, 12);
  const day = importNullableInt(row, 'birth_day', table, 1, 31);
  importNullableInt(row, 'birth_year', table, LIMITS.peopleBirthYearMin, LIMITS.peopleBirthYearMax);
  importInt(row, 'remind_days_before', table, 0, LIMITS.personRemindDaysMax);
  importNullableInt(
    row,
    'contact_every_days',
    table,
    LIMITS.personContactEveryDaysMin,
    LIMITS.personContactEveryDaysMax,
  );
  importDay(row, 'cadence_started_day', table, false);
  importDay(row, 'contact_snoozed_until', table, false);
  importNullableId(row, 'import_batch_id', table);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);

  if ((month === null) !== (day === null)) {
    invalidImportRow(table);
  }
  if (month !== null && day !== null && !isRealMonthDay(month, day)) {
    invalidImportRow(table);
  }
}

function validateCirclesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'name', LIMITS.personCircleName, table);
  importString(row, 'name_key', LIMITS.personCircleName, table);
  importEnum(row, 'palette', CIRCLE_PALETTES, table);
  importInt(row, 'position', table, 0, 100_000);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validatePersonCirclesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'person_id', table);
  importId(row, 'circle_id', table);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validatePersonInteractionsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'person_id', table);
  importEnum(row, 'kind', PERSON_INTERACTION_KINDS, table);
  importDay(row, 'occurred_on', table, true);
  importString(row, 'summary', LIMITS.personInteractionSummary, table);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validatePersonDatesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'person_id', table);
  importString(row, 'label', LIMITS.personDateLabel, table);
  const month = importInt(row, 'month', table, 1, 12);
  const day = importInt(row, 'day', table, 1, 31);
  const year = importNullableInt(
    row,
    'year',
    table,
    LIMITS.peopleBirthYearMin,
    LIMITS.peopleBirthYearMax,
  );
  const yearly = importInt(row, 'yearly', table, 0, 1);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);

  if (!isRealMonthDay(month, day)) {
    invalidImportRow(table);
  }
  if (yearly === 0 && year === null) {
    invalidImportRow(table);
  }
}

function validatePersonEmailsRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'person_id', table);
  importString(row, 'label', LIMITS.personContactLabel, table);
  importString(row, 'address', LIMITS.personEmail, table);
  importString(row, 'address_key', LIMITS.personEmail, table);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validatePersonPhonesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'person_id', table);
  importString(row, 'label', LIMITS.personContactLabel, table);
  importString(row, 'number', LIMITS.personPhone, table);
  const numberKey = importString(row, 'number_key', LIMITS.personPhoneDigitsMax, table);
  if (
    !IMPORT_PHONE_KEY_PATTERN.test(numberKey) ||
    numberKey.length < LIMITS.personPhoneDigitsMin ||
    numberKey.length > LIMITS.personPhoneDigitsMax
  ) {
    invalidImportRow(table);
  }
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validatePersonLinksRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'person_id', table);
  importString(row, 'label', LIMITS.personContactLabel, table);
  const url = importString(row, 'url', LIMITS.personUrl, table);
  if (!isSafePersonUrl(url)) {
    invalidImportRow(table);
  }
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validateEventPeopleRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'event_id', table);
  importId(row, 'person_id', table);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validateTaskPeopleRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importId(row, 'task_id', table);
  importId(row, 'person_id', table);
  importInt(row, 'revision', table, 1, Number.MAX_SAFE_INTEGER);
}

function validatePersonImportBatchesRow(row: TableRow, table: string): void {
  importBaseColumns(row, table);
  importString(row, 'file_name', 255, table);
  for (const key of ['contact_count', 'imported_count', 'duplicate_count', 'skipped_count']) {
    importInt(row, key, table, 0, LIMITS.peopleImportContacts);
  }
}

const IMPORT_ROW_VALIDATORS: Readonly<Record<string, (row: TableRow, table: string) => void>> = {
  habits: validateHabitsRow,
  habit_logs: validateHabitLogsRow,
  goals: validateGoalsRow,
  goal_checkins: validateGoalCheckinsRow,
  goal_milestones: validateGoalMilestonesRow,
  life_wheel_scores: validateLifeWheelScoresRow,
  finance_accounts: validateFinanceAccountsRow,
  finance_categories: validateFinanceCategoriesRow,
  finance_transactions: validateFinanceTransactionsRow,
  finance_recurrences: validateFinanceRecurrencesRow,
  finance_budgets: validateFinanceBudgetsRow,
  finance_budget_alerts: validateFinanceBudgetAlertsRow,
  finance_import_batches: validateFinanceImportBatchesRow,
  goal_finance_accounts: validateGoalFinanceAccountsRow,
  people: validatePeopleRow,
  circles: validateCirclesRow,
  person_circles: validatePersonCirclesRow,
  person_interactions: validatePersonInteractionsRow,
  person_dates: validatePersonDatesRow,
  person_emails: validatePersonEmailsRow,
  person_phones: validatePersonPhonesRow,
  person_links: validatePersonLinksRow,
  event_people: validateEventPeopleRow,
  task_people: validateTaskPeopleRow,
  person_import_batches: validatePersonImportBatchesRow,
  travel_trips: validateTravelTripsRow,
  travel_stops: validateTravelStopsRow,
  travel_itinerary_items: validateTravelItineraryItemsRow,
  travel_reservations: validateTravelReservationsRow,
  travel_expenses: validateTravelExpensesRow,
  travel_budgets: validateTravelBudgetsRow,
  travel_rates: validateTravelRatesRow,
  travel_checklist_templates: validateTravelChecklistTemplatesRow,
  travel_checklist_template_items: validateTravelChecklistTemplateItemsRow,
  travel_checklists: validateTravelChecklistsRow,
  travel_checklist_items: validateTravelChecklistItemsRow,
  travel_photos: validateTravelPhotosRow,
  travel_places: validateTravelPlacesRow,
  travel_companions: validateTravelCompanionsRow,
  dreams: validateDreamsRow,
  dream_boards: validateDreamBoardsRow,
  dream_board_items: validateDreamBoardItemsRow,
  dream_links: validateDreamLinksRow,
};

function validateImportRows(table: string, rows: readonly TableRow[]): void {
  const validate = IMPORT_ROW_VALIDATORS[table];
  if (validate === undefined) {
    return;
  }
  for (const row of rows) {
    validate(row, table);
  }
}

function assertImportedUsers(handle: DatabaseHandle): void {
  for (const table of IMPORT_VALIDATED_TABLES) {
    const row = handle.sqlite
      .prepare(
        `SELECT count(*) AS n FROM "${table}" c LEFT JOIN "users" u ON u.id = c."user_id" WHERE u.id IS NULL`,
      )
      .get();
    if (readCount(row) > 0) {
      throw new ValidationError(`A exportação tem uma linha sem dono em "${table}".`);
    }
  }
}

function assertImportedOwners(handle: DatabaseHandle): void {
  for (const reference of IMPORT_OWNER_REFERENCES) {
    const ownerColumn = reference.ownerColumn ?? 'user_id';
    const row = handle.sqlite
      .prepare(
        `SELECT count(*) AS n FROM "${reference.child}" c LEFT JOIN "${reference.parent}" p ON p.id = c."${reference.column}" WHERE c."${reference.column}" IS NOT NULL AND (p.id IS NULL OR p.user_id <> c."${ownerColumn}")`,
      )
      .get();
    if (readCount(row) > 0) {
      throw new ValidationError(
        `A exportação tem uma referência entre donos diferentes em "${reference.child}".`,
      );
    }
  }
}

function assertPersonalTodayPages(handle: DatabaseHandle): void {
  const row = handle.sqlite
    .prepare(
      `SELECT count(*) AS n FROM "pages" p
        WHERE p."cupola_id" is not null
          AND (EXISTS (SELECT 1 FROM "journal_days" j WHERE j."page_id" = p."id")
            OR EXISTS (SELECT 1 FROM "weekly_reviews" w WHERE w."page_id" = p."id")
            OR EXISTS (SELECT 1 FROM "special_pages" s WHERE s."page_id" = p."id"))`,
    )
    .get();
  if (readCount(row) > 0) {
    throw new ValidationError(
      'A exportação tem uma página de diário ou revisão marcada em cúpula.',
    );
  }
}

export class Vault {
  readonly dataDir: string;
  readonly #now: Clock;
  readonly #logger: Logger;
  readonly #testKdf: KdfParams | undefined;
  readonly #testTokensKey: Buffer | undefined;
  readonly #google: GoogleConnectionOptions | undefined;
  readonly #external: TravelExternalClients | undefined;
  readonly #schedulerOptions: NonNullable<CupulaOptions['scheduler']>;
  readonly #throttle: PasswordThrottle;
  readonly #lastSeen = new Map<string, number>();
  #open: OpenState | undefined;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(options: CupulaOptions) {
    this.dataDir = path.resolve(options.dataDir);
    this.#now = options.now ?? Date.now;
    this.#logger = options.logger ?? silentLogger;
    this.#testKdf = options.testKdf;
    this.#testTokensKey = options.testTokensKey;
    this.#google = options.google;
    this.#external = options.external;
    this.#schedulerOptions = options.scheduler ?? {};
    this.#throttle = new PasswordThrottle(path.join(this.dataDir, AUTH_STATE_FILE), this.#now);
  }

  get state(): ServerState {
    if (this.#open !== undefined) {
      return 'open';
    }
    return existsSync(this.#keystorePath) ? 'sealed' : 'uninitialized';
  }

  get services(): Services {
    return this.#requireOpen().services;
  }

  get scheduler(): Scheduler {
    return this.#requireOpen().scheduler;
  }

  ctx(session: { readonly userId: string }, requestId: string): Ctx {
    return userCtx(session.userId, requestId, this.#now);
  }

  get #keystorePath(): string {
    return path.join(this.dataDir, KEYSTORE_FILE);
  }

  get #dbPath(): string {
    return path.join(this.dataDir, DB_FILE);
  }

  #requireOpen(): OpenState {
    if (this.#open === undefined) {
      if (this.state === 'uninitialized') {
        throw new InvalidStateError('A Cúpula ainda não foi configurada.');
      }
      throw new SealedError();
    }
    return this.#open;
  }

  #exclusive<T>(run: () => Promise<T>): Promise<T> {
    const result = this.#queue.then(run, run);
    this.#queue = result.catch(() => undefined);
    return result;
  }

  get #parseOptions(): { allowWeakKdfForTests?: boolean } {
    return this.#testKdf === undefined ? {} : { allowWeakKdfForTests: true };
  }

  get #createOptions(): { kdfParams?: KdfParams } {
    return this.#testKdf === undefined ? {} : { kdfParams: this.#testKdf };
  }

  async #readKeystore(): Promise<Keystore> {
    const parsed: unknown = JSON.parse(await readFile(this.#keystorePath, 'utf8'));
    return parseKeystore(parsed, this.#parseOptions);
  }

  static #assertPolicy(password: string): void {
    try {
      assertPasswordPolicy(password);
    } catch (error) {
      if (error instanceof WeakPasswordError) {
        throw new ValidationError(error.message);
      }
      throw error;
    }
  }

  async #verifyPassword(password: string, audit: AuthAudit): Promise<Buffer> {
    await this.#assertAllowed(audit);
    const keystore = await this.#readKeystore();
    let masterKey: Buffer;
    try {
      masterKey = await unlockKeystore(keystore, password, this.#parseOptions);
    } catch (error) {
      if (error instanceof InvalidPasswordError) {
        await this.#registerFailure(audit);
        throw new UnauthorizedError(AUTH_FAILED_MESSAGE);
      }
      throw error;
    }
    await this.#throttle.reset();
    return masterKey;
  }

  async #assertAllowed(audit: AuthAudit): Promise<void> {
    try {
      await this.#throttle.assertAllowed();
    } catch (error) {
      if (error instanceof RateLimitedError) {
        this.#logger.warn('Tentativa de senha recusada pelo limite de tentativas.', {
          event: 'auth.throttled',
          action: audit.action,
          requestId: audit.requestId,
          retryAfterMs: error.retryAfterMs,
        });
      }
      throw error;
    }
  }

  async #registerFailure(audit: AuthAudit): Promise<void> {
    const { failures, delayMs } = await this.#throttle.registerFailure();
    this.#logger.warn('Senha incorreta.', {
      event: 'auth.failed',
      action: audit.action,
      requestId: audit.requestId,
      failures,
    });
    if (delayMs > 0) {
      this.#logger.warn('Limite de tentativas atingido; espera iniciada.', {
        event: 'auth.lockout',
        action: audit.action,
        requestId: audit.requestId,
        failures,
        delayMs,
      });
    }
  }

  #buildOpenState(
    handle: DatabaseHandle,
    dbKey: Buffer,
    filesKey: Buffer,
    tokensKey: Buffer,
    userId: string,
  ): OpenState {
    const core = new Core({
      handle,
      registry: createRegistry(),
      dataDir: this.dataDir,
      fileStore: new DiskFileStore(path.join(this.dataDir, FILES_DIR)),
      filesKey,
      dbKey,
      logger: this.#logger,
      now: this.#now,
    });
    const services = createServices(core, {
      google: this.#googleServiceOptions(tokensKey),
      external: this.#external ?? {},
    });
    const scheduler = new Scheduler(core);
    registerDefaultJobs(scheduler, core, services, {
      onSessionsEnded: (ids) => {
        for (const id of ids) {
          this.#lastSeen.delete(id);
        }
      },
    });
    return { core, services, scheduler, userId, dbKey, filesKey, tokensKey };
  }

  #googleServiceOptions(tokensKey: Buffer): GoogleServiceOptions {
    const google = this.#google;
    const clientId = trimmedOrNull(
      google === undefined ? process.env.GOOGLE_CLIENT_ID : google.clientId,
    );
    const clientSecret /* scan-secrets: allow */ = trimmedOrNull(
      google === undefined ? process.env.GOOGLE_CLIENT_SECRET : google.clientSecret, // scan-secrets: allow
    );
    return {
      tokensKey,
      redirectUri: google?.redirectUri ?? DEFAULT_GOOGLE_REDIRECT_URI,
      clientId,
      clientSecret,
    };
  }

  #activate(open: OpenState): void {
    ensureDefaultJobs(open.scheduler, open.core, open.userId);
    try {
      open.services.financeRecurrences.materializeDue(userCtx(open.userId, 'startup', this.#now));
    } catch {
      this.#logger.warn('Materialização de recorrências falhou na abertura do cofre.');
    }
    open.services.calendars.ensureDefault(userCtx(open.userId, 'startup', this.#now));
    seedPersonalCupola(open.core.handle, { userId: open.userId, now: this.#now() });
    this.#open = open;
    if (this.#schedulerOptions.autoStart === true) {
      open.scheduler.start(this.#schedulerOptions.intervalMs);
    }
    this.#logger.info('Cofre aberto.');
  }

  #createSession(open: OpenState, meta: SessionMeta, summary: string): SessionGrant {
    const token = generateToken();
    const now = this.#now();
    const expiresAt = now + SESSION_TTL_MS;
    const { core, userId } = open;
    const ctx = userCtx(userId, 'auth', this.#now);
    const sessionId = core.mutate(
      ctx,
      { action: 'custom', entityType: 'session', entityId: userId, summary, snapshot: () => null },
      () => {
        const [row] = core.db
          .insert(sessions)
          .values({
            userId,
            createdAt: now,
            updatedAt: now,
            tokenHash: hashToken(token),
            expiresAt,
            lastSeenAt: now,
            userAgent:
              meta.userAgent?.replace(/\p{Cc}/gu, '').slice(0, MAX_USER_AGENT_LENGTH) ?? null,
          })
          .returning({ id: sessions.id })
          .all();
        if (row === undefined) {
          throw new Error('A sessão não foi criada.');
        }
        return row.id;
      },
    );
    this.#lastSeen.set(sessionId, now);
    return { token, sessionId, userId, expiresAt };
  }

  async #initialize(
    password: string,
    seed: (open: OpenState) => Promise<void>,
  ): Promise<OpenState> {
    if (this.state !== 'uninitialized') {
      throw new InvalidStateError('A Cúpula já foi configurada.');
    }
    Vault.#assertPolicy(password);
    await mkdir(this.dataDir, { recursive: true });
    if (existsSync(this.#dbPath)) {
      throw new InvalidStateError(
        'A pasta de dados tem um banco, mas não tem o cofre de chaves. Restaure um backup ou use outra pasta.',
      );
    }
    const filesDir = path.join(this.dataDir, FILES_DIR);
    const hadFilesDir = existsSync(filesDir);

    const { keystore, masterKey } = await createKeystore(password, this.#createOptions);
    let dbKey: Buffer;
    let filesKey: Buffer;
    let tokensKey: Buffer;
    try {
      dbKey = deriveSubkey(masterKey, 'db');
      filesKey = deriveSubkey(masterKey, 'files');
      tokensKey = this.#testTokensKey ?? deriveSubkey(masterKey, 'tokens');
    } finally {
      zeroize(masterKey);
    }

    let handle: DatabaseHandle | undefined;
    try {
      handle = openDatabase({ path: this.#dbPath, key: dbKey });
      migrate(handle);
      const draft = this.#buildOpenState(handle, dbKey, filesKey, tokensKey, '');
      await seed(draft);
      const user = handle.db
        .select({ id: users.id })
        .from(users)
        .where(notDeleted(users))
        .orderBy(asc(users.createdAt), asc(users.id))
        .get();
      if (user === undefined) {
        throw new ValidationError('Os dados não têm nenhum usuário.');
      }
      await writeFileAtomic(this.#keystorePath, `${JSON.stringify(keystore, null, 2)}\n`);
      return { ...draft, userId: user.id };
    } catch (error) {
      handle?.close();
      zeroize(dbKey);
      zeroize(filesKey);
      zeroize(tokensKey);
      for (const suffix of ['', '-wal', '-shm']) {
        await rm(`${this.#dbPath}${suffix}`, { force: true }).catch(() => undefined);
      }
      if (!hadFilesDir) {
        await rm(filesDir, { recursive: true, force: true }).catch(() => undefined);
      }
      throw error;
    }
  }

  setup(password: string, meta: SessionMeta = {}): Promise<SessionGrant> {
    return this.#exclusive(async () => {
      const open = await this.#initialize(password, (draft) => {
        const now = this.#now();
        draft.core.transaction(() => {
          const [user] = draft.core.db
            .insert(users)
            .values({ displayName: DEFAULT_DISPLAY_NAME, createdAt: now, updatedAt: now })
            .returning({ id: users.id })
            .all();
          if (user === undefined) {
            throw new Error('O usuário não foi criado.');
          }
          seedLifeAreas(draft.core.db, user.id, now);
          seedFinanceCategories(draft.core.db, user.id, now);
          insertDefaultCircles(draft.core.db, user.id, now);
          ensureTravelChecklistTemplates(draft.core.handle, { userId: user.id, now });
        });
        return Promise.resolve();
      });
      this.#activate(open);
      return this.#createSession(open, meta, 'Cúpula configurada e sessão iniciada');
    });
  }

  setupFromExport(password: string, exportDir: string): Promise<ImportResult> {
    return this.#exclusive(async () => {
      if (this.state !== 'uninitialized') {
        throw new InvalidStateError('A importação só funciona em uma pasta de dados vazia.');
      }
      const filesDir = path.join(this.dataDir, FILES_DIR);
      if (existsSync(filesDir) && readdirSync(filesDir).length > 0) {
        throw new InvalidStateError('A importação só funciona em uma pasta de dados vazia.');
      }
      let raw: unknown;
      try {
        raw = JSON.parse(await readFile(path.join(exportDir, EXPORT_DATA_FILE), 'utf8'));
      } catch {
        throw new ValidationError('Não foi possível ler o data.json da exportação.');
      }
      const parsed = exportDataSchema.safeParse(raw);
      if (!parsed.success) {
        throw new ValidationError('O data.json da exportação tem formato inválido.');
      }
      const tables = Object.entries(parsed.data.tables).filter(
        ([name]) => !IMPORT_EXCLUDED_TABLES.includes(name),
      );
      if (existsSync(filesDir)) {
        await rmdir(filesDir);
      }

      let rows = 0;
      let fileCount = 0;
      let missingFiles = 0;
      const exportedCircles = parsed.data.tables['circles'] ?? [];
      const open = await this.#initialize(password, async ({ core }) => {
        try {
          core.transaction(() => {
            core.handle.sqlite.pragma('defer_foreign_keys = ON');
            for (const [name, tableRows] of tables) {
              if (IMPORT_VALIDATED_TABLES.has(name)) {
                validateImportRows(name, tableRows);
              }
            }
            for (const [name, tableRows] of tables) {
              rows += loadTable(core.handle, name, tableRows).inserted;
            }
            assertImportedUsers(core.handle);
            assertImportedOwners(core.handle);
            assertPersonalTodayPages(core.handle);
            let settled: { droppedLinks: number };
            try {
              settled = settleDreamImport(core.handle);
            } catch (error) {
              if (error instanceof DreamImportError) {
                throw new ValidationError('A exportação tem um sonho inválido.');
              }
              throw error;
            }
            if (settled.droppedLinks > 0) {
              this.#logger.warn('Ligações de sonho sem alvo foram descartadas na importação.', {
                droppedLinks: settled.droppedLinks,
              });
            }
            const todaySettled = settleTodayImport(core.handle);
            const todayDetached =
              todaySettled.detachedJournalDays +
              todaySettled.detachedWeeklyReviews +
              todaySettled.droppedSpecialPages +
              todaySettled.droppedTaskFocus;
            if (todayDetached > 0) {
              this.#logger.warn(
                'Ligações do diário, da revisão e do foco sem alvo foram ajustadas na importação.',
                { ...todaySettled },
              );
            }
            if (exportedCircles.length === 0) {
              const everyone = core.db
                .select({ id: users.id })
                .from(users)
                .where(notDeleted(users))
                .all();
              for (const user of everyone) {
                insertDefaultCircles(core.db, user.id, this.#now());
              }
            }
          });
        } catch (error) {
          if (error instanceof UnknownTableError) {
            throw new ValidationError('A exportação tem uma tabela que esta versão não conhece.');
          }
          throw error;
        }

        const fileRows = parsed.data.tables.files ?? [];
        if ((parsed.data.tables['travel_checklist_templates'] ?? []).length === 0) {
          const everyone = core.db
            .select({ id: users.id })
            .from(users)
            .where(notDeleted(users))
            .all();
          for (const user of everyone) {
            ensureTravelChecklistTemplates(core.handle, { userId: user.id, now: this.#now() });
          }
        }
        for (const row of fileRows) {
          const { id, storage_key: storageKey, sha256 } = row;
          if (!isId(id) || !isId(storageKey)) {
            throw new ValidationError('A exportação tem um arquivo com identificador inválido.');
          }
          const source = path.join(exportDir, FILES_DIR, id);
          if (!existsSync(source)) {
            missingFiles += 1;
            continue;
          }
          const plain = await readFile(source);
          if (createHash('sha256').update(plain).digest('hex') !== sha256) {
            throw new IntegrityError('Um arquivo da exportação não confere com o seu SHA-256.');
          }
          await core.fileStore.put(storageKey, encryptBlob(core.filesKey, plain, id));
          fileCount += 1;
        }

        core.transaction(() => {
          const everyone = core.db
            .select({ id: users.id })
            .from(users)
            .where(notDeleted(users))
            .all();
          for (const user of everyone) {
            reindexUser(core, user.id);
          }
        });
      });
      this.#activate(open);
      if (missingFiles > 0) {
        this.#logger.warn('Arquivos listados na exportação não foram encontrados.', {
          missingFiles,
        });
      }
      return { tables: tables.length, rows, files: fileCount, missingFiles };
    });
  }

  async #unseal(masterKey: Buffer): Promise<OpenState> {
    if (!existsSync(this.#dbPath)) {
      throw new InvalidStateError('O banco de dados não está na pasta de dados.');
    }
    const dbKey = deriveSubkey(masterKey, 'db');
    const filesKey = deriveSubkey(masterKey, 'files');
    const tokensKey = this.#testTokensKey ?? deriveSubkey(masterKey, 'tokens');
    let handle: DatabaseHandle | undefined;
    try {
      handle = openDatabase({ path: this.#dbPath, key: dbKey });
      const tableCount = readCount(
        handle.sqlite.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get(),
      );
      let preMigration: WrittenBackup | undefined;
      if (hasPendingMigrations(handle) && tableCount > 0) {
        preMigration = await writeBackupFolder({
          handle,
          dataDir: this.dataDir,
          fileStore: new DiskFileStore(path.join(this.dataDir, FILES_DIR)),
          root: path.join(this.dataDir, BACKUPS_DIR),
          kind: 'pre_migration',
          now: this.#now(),
        });
        this.#logger.info('Backup feito antes da migração.');
      }
      migrate(handle);

      const user = handle.db
        .select({ id: users.id })
        .from(users)
        .where(notDeleted(users))
        .orderBy(asc(users.createdAt), asc(users.id))
        .get();
      if (user === undefined) {
        throw new InvalidStateError('O banco de dados não tem usuário.');
      }
      const open = this.#buildOpenState(handle, dbKey, filesKey, tokensKey, user.id);
      if (preMigration !== undefined) {
        recordBackup(
          open.core,
          systemCtx(user.id, 'pre-migration', this.#now),
          'pre_migration',
          preMigration,
        );
      }
      return open;
    } catch (error) {
      handle?.close();
      zeroize(dbKey);
      zeroize(filesKey);
      zeroize(tokensKey);
      throw error;
    }
  }

  async #removeOrphanPartials(open: OpenState): Promise<void> {
    await removeOrphanPartials(this.dataDir, RESTORE_PARTIAL_NAME, this.#logger);
    await removeOrphanPartials(
      path.join(this.dataDir, EXPORTS_DIR),
      EXPORT_PARTIAL_NAME,
      this.#logger,
    );
    const backupRoots = new Set([path.join(this.dataDir, BACKUPS_DIR)]);
    const configured = readSettings(open.core.db, open.userId).backup.dir;
    if (configured !== null) {
      backupRoots.add(configured);
    }
    for (const root of backupRoots) {
      await removeOrphanPartials(root, BACKUP_PARTIAL_NAME, this.#logger);
    }
  }

  #endAllSessions(open: OpenState): void {
    const now = this.#now();
    open.core.transaction(() => {
      open.core.db
        .update(sessions)
        .set(softDelete(now))
        .where(and(eq(sessions.userId, open.userId), notDeleted(sessions)))
        .run();
    });
    this.#lastSeen.clear();
  }

  login(password: string, meta: SessionMeta = {}): Promise<SessionGrant> {
    return this.#exclusive(async () => {
      if (this.state === 'uninitialized') {
        throw new InvalidStateError('A Cúpula ainda não foi configurada.');
      }
      const masterKey = await this.#verifyPassword(password, {
        action: 'login',
        requestId: meta.requestId ?? 'auth',
      });
      try {
        if (this.#open === undefined) {
          const open = await this.#unseal(masterKey);
          this.#endAllSessions(open);
          await this.#removeOrphanPartials(open);
          this.#activate(open);
        }
      } finally {
        zeroize(masterKey);
      }
      return this.#createSession(this.#requireOpen(), meta, 'Sessão iniciada');
    });
  }

  #findSession(open: OpenState, sessionId: string): Session {
    const row = open.core.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), notDeleted(sessions)))
      .get();
    if (row === undefined) {
      throw new UnauthorizedError();
    }
    return row;
  }

  #endSession(open: OpenState, sessionId: string, now: number): void {
    open.core.db
      .update(sessions)
      .set(softDelete(now))
      .where(and(eq(sessions.id, sessionId), notDeleted(sessions)))
      .run();
    this.#lastSeen.delete(sessionId);
  }

  authenticate(token: string, options: AuthenticateOptions = {}): AuthenticatedSession {
    const open = this.#open;
    if (open === undefined || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
      throw new UnauthorizedError();
    }
    const { db } = open.core;
    const row = db
      .select()
      .from(sessions)
      .where(and(eq(sessions.tokenHash, hashToken(token)), notDeleted(sessions)))
      .get();
    if (row === undefined) {
      throw new UnauthorizedError();
    }
    const now = this.#now();
    if (now >= row.expiresAt) {
      open.core.transaction(() => {
        this.#endSession(open, row.id, now);
      });
      throw new UnauthorizedError();
    }

    let locked = row.lockedAt !== null;
    if (!locked) {
      const lastSeen = Math.max(row.lastSeenAt, this.#lastSeen.get(row.id) ?? 0);
      const autoLockMs = cachedSettings(open.core, row.userId).autoLockMinutes * 60_000;
      if (now - lastSeen >= autoLockMs) {
        locked = true;
        db.update(sessions)
          .set({ lockedAt: now, ...touch(now) })
          .where(eq(sessions.id, row.id))
          .run();
      } else if (options.activity !== false) {
        this.#lastSeen.set(row.id, now);
        if (now - row.lastSeenAt >= LAST_SEEN_WRITE_INTERVAL_MS) {
          db.update(sessions)
            .set({ lastSeenAt: now, ...touch(now) })
            .where(eq(sessions.id, row.id))
            .run();
        }
      }
    }
    return { userId: row.userId, sessionId: row.id, locked, expiresAt: row.expiresAt };
  }

  hasUsableSession(userId: string, now: number): boolean {
    const open = this.#open;
    if (open === undefined) {
      return false;
    }
    const rows = open.core.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.userId, userId), notDeleted(sessions)))
      .all();
    const autoLockMs = cachedSettings(open.core, userId).autoLockMinutes * 60_000;
    for (const row of rows) {
      if (row.lockedAt !== null || now >= row.expiresAt) {
        continue;
      }
      const lastSeen = Math.max(row.lastSeenAt, this.#lastSeen.get(row.id) ?? 0);
      if (now - lastSeen < autoLockMs) {
        return true;
      }
    }
    return false;
  }

  lock(sessionId: string): void {
    const open = this.#requireOpen();
    const session = this.#findSession(open, sessionId);
    if (session.lockedAt !== null) {
      return;
    }
    const now = this.#now();
    open.core.mutate(
      userCtx(session.userId, 'auth', this.#now),
      {
        action: 'custom',
        entityType: 'session',
        entityId: session.userId,
        summary: 'Sessão bloqueada',
        snapshot: () => null,
      },
      () => {
        open.core.db
          .update(sessions)
          .set({ lockedAt: now, ...touch(now) })
          .where(eq(sessions.id, sessionId))
          .run();
      },
    );
    open.services.googleAccounts.dispose();
  }

  unlock(sessionId: string, password: string, requestId = 'auth'): Promise<void> {
    return this.#exclusive(async () => {
      const open = this.#requireOpen();
      const session = this.#findSession(open, sessionId);
      zeroize(await this.#verifyPassword(password, { action: 'unlock', requestId }));
      const now = this.#now();
      open.core.mutate(
        userCtx(session.userId, 'auth', this.#now),
        {
          action: 'custom',
          entityType: 'session',
          entityId: session.userId,
          summary: 'Sessão desbloqueada',
          snapshot: () => null,
        },
        () => {
          open.core.db
            .update(sessions)
            .set({ lockedAt: null, lastSeenAt: now, ...touch(now) })
            .where(and(eq(sessions.id, sessionId), notDeleted(sessions)))
            .run();
        },
      );
      this.#lastSeen.set(sessionId, now);
    });
  }

  logout(sessionId: string): void {
    const open = this.#requireOpen();
    const session = open.core.db
      .select({ userId: sessions.userId })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), notDeleted(sessions)))
      .get();
    if (session === undefined) {
      return;
    }
    open.core.mutate(
      userCtx(session.userId, 'auth', this.#now),
      {
        action: 'custom',
        entityType: 'session',
        entityId: session.userId,
        summary: 'Sessão encerrada',
        snapshot: () => null,
      },
      () => {
        this.#endSession(open, sessionId, this.#now());
      },
    );
  }

  changePassword(
    sessionId: string,
    currentPassword: string,
    newPassword: string,
    requestId = 'auth',
  ): Promise<void> {
    return this.#exclusive(async () => {
      const open = this.#requireOpen();
      const session = this.#findSession(open, sessionId);
      if (session.lockedAt !== null) {
        throw new LockedError();
      }
      Vault.#assertPolicy(newPassword);
      const audit: AuthAudit = { action: 'change-password', requestId };
      await this.#assertAllowed(audit);
      const keystore = await this.#readKeystore();
      let rewrapped: Keystore;
      try {
        rewrapped = await rewrapKeystore(keystore, currentPassword, newPassword, {
          ...this.#createOptions,
          ...this.#parseOptions,
        });
      } catch (error) {
        if (error instanceof InvalidPasswordError) {
          await this.#registerFailure(audit);
          throw new UnauthorizedError(AUTH_FAILED_MESSAGE);
        }
        throw error;
      }
      await this.#throttle.reset();
      await writeFileAtomic(this.#keystorePath, `${JSON.stringify(rewrapped, null, 2)}\n`);

      const now = this.#now();
      open.core.mutate(
        userCtx(session.userId, 'auth', this.#now),
        {
          action: 'custom',
          entityType: 'vault',
          entityId: session.userId,
          summary: 'Senha mestra alterada; outras sessões encerradas',
          snapshot: () => null,
        },
        () => {
          open.core.db
            .update(sessions)
            .set(softDelete(now))
            .where(
              and(
                eq(sessions.userId, session.userId),
                ne(sessions.id, sessionId),
                notDeleted(sessions),
              ),
            )
            .run();
        },
      );
      this.#lastSeen.clear();
      this.#lastSeen.set(sessionId, now);
    });
  }

  confirmPassword(sessionId: string, password: string, requestId: string): Promise<void> {
    return this.#exclusive(async () => {
      const open = this.#requireOpen();
      const session = this.#findSession(open, sessionId);
      if (session.lockedAt !== null) {
        throw new LockedError();
      }
      zeroize(await this.#verifyPassword(password, { action: 'reauth', requestId }));
    });
  }

  async updateSettings(ctx: Ctx, sessionId: string, input: SettingsUpdate): Promise<Settings> {
    const { password, ...patch } = input;
    const { settings } = this.services;
    if (!settings.prepare(ctx, patch).reauthenticate) {
      return settings.patch(ctx, patch);
    }
    if (password === undefined) {
      throw new ForbiddenError(REAUTH_REQUIRED_MESSAGE);
    }
    await this.confirmPassword(sessionId, password, ctx.requestId);
    return this.services.settings.patch(ctx, patch, { reauthenticated: true });
  }

  async exportPlain(ctx: Ctx, sessionId: string, password: string): Promise<ExportResult> {
    await this.confirmPassword(sessionId, password, ctx.requestId);
    return this.services.exporter.exportAll(ctx);
  }

  close(): void {
    const open = this.#open;
    if (open === undefined) {
      return;
    }
    this.#open = undefined;
    open.scheduler.stop();
    open.services.googleAccounts.dispose();
    open.core.handle.close();
    zeroize(open.dbKey);
    zeroize(open.filesKey);
    zeroize(open.tokensKey);
    this.#lastSeen.clear();
    this.#logger.info('Cofre fechado.');
  }
}

export function createCupula(options: CupulaOptions): Vault {
  return new Vault(options);
}
