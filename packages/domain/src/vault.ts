import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rm, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { and, asc, eq, ne } from 'drizzle-orm';
import {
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
  LIMITS,
  MIN_START_DAY,
  MONEY_MAX_CENTS,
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
  hasPendingMigrations,
  isId,
  loadTable,
  migrate,
  notDeleted,
  openDatabase,
  seedPersonalCupola,
  sessions,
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
import { BACKUP_PARTIAL_NAME, EXPORT_PARTIAL_NAME, removeOrphanPartials } from './partials.ts';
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
import { createServices, ensureDefaultJobs, registerDefaultJobs } from './services/index.ts';
import type { GoogleServiceOptions, Services } from './services/index.ts';
import { seedFinanceCategories } from './services/finance-categories.ts';
import { seedLifeAreas } from './services/life-areas.ts';
import { reindexUser } from './services/search.ts';
import { cachedSettings, readSettings, REAUTH_REQUIRED_MESSAGE } from './services/settings.ts';

export const SESSION_TTL_MS = 7 * 24 * 60 * 60_000;
/** No máximo uma escrita de `last_seen_at` por sessão neste intervalo. */
export const LAST_SEEN_WRITE_INTERVAL_MS = 60_000;
const MAX_TOKEN_LENGTH = 128;
const MAX_USER_AGENT_LENGTH = 300;
const DEFAULT_DISPLAY_NAME = 'Você';
/**
 * Loopback da porta padrão do app. Só é usado quando o cofre é montado sem
 * `google.redirectUri` (chamada direta em teste de domínio); o servidor sempre passa a porta
 * real por `apps/server/src/main.ts`.
 */
const DEFAULT_GOOGLE_REDIRECT_URI = 'http://127.0.0.1:4317/api/v1/integrations/google/callback';

/** Texto de ambiente sem espaços; vazio vira `null` (2.2: sem credencial o app sobe normal). */
function trimmedOrNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length === 0 ? null : trimmed;
}

export interface CupulaOptions {
  /** Pasta de dados (`CUPULA_DATA_DIR`). */
  readonly dataDir: string;
  /** Relógio em milissegundos UTC. Padrão: `Date.now`. */
  readonly now?: Clock;
  readonly logger?: Logger;
  readonly scheduler?: {
    /** Liga o laço do agendador assim que o cofre abre. Padrão: desligado. */
    readonly autoStart?: boolean;
    readonly intervalMs?: number;
  };
  /**
   * SOMENTE PARA TESTES: parâmetros de KDF fracos, para os testes não levarem meio segundo
   * por senha. O servidor nunca passa esta opção.
   */
  readonly testKdf?: KdfParams;
  /**
   * Opções da integração com o Google. O servidor monta este bloco a partir do `.env` e da
   * porta real (`apps/server/src/main.ts`); sem ele, o cofre lê `GOOGLE_CLIENT_ID`/
   * `GOOGLE_CLIENT_SECRET` do ambiente e a integração fica `configured: false`.
   */
  readonly google?: GoogleConnectionOptions;
  /**
   * SOMENTE PARA TESTES: subchave `tokens` conhecida, para provar que `close()` a zera. O
   * servidor nunca passa esta opção: a subchave é sempre derivada da chave mestra (2.3).
   */
  readonly testTokensKey?: Buffer;
}

/** O que o servidor sabe da integração antes de a chave mestra ser derivada (2.2 e 4.4). */
export interface GoogleConnectionOptions {
  readonly clientId?: string | null;
  readonly clientSecret?: string | null;
  /** Loopback da porta real do servidor; o padrão só vale para chamada de teste. */
  readonly redirectUri?: string;
}

export interface SessionMeta {
  readonly userAgent?: string;
  /** Id da requisição, só para o log de falhas de autenticação. */
  readonly requestId?: string;
}

/** Onde a senha foi pedida; entra no log de falhas, nunca a senha. */
type AuthAction = 'login' | 'unlock' | 'change-password' | 'reauth';

interface AuthAudit {
  readonly action: AuthAction;
  readonly requestId: string;
}

export interface AuthenticateOptions {
  /**
   * A requisição é ação da pessoa e renova o prazo de inatividade. Requisição de fundo
   * (consulta periódica) passa `false`: valida e aplica o bloqueio, sem renovar. Padrão: sim.
   */
  readonly activity?: boolean;
}

/** `PATCH /settings`: a alteração e, quando ela troca a pasta de backup, a senha mestra. */
export type SettingsUpdate = SettingsPatch;

/** Devolvido por setup e login. O `token` vai para o cookie e não é guardado em lugar nenhum. */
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
  /** Arquivos listados em `files` cujo conteúdo não veio na pasta da exportação. */
  readonly missingFiles: number;
}

interface OpenState {
  readonly core: Core;
  readonly services: Services;
  readonly scheduler: Scheduler;
  readonly userId: string;
  readonly dbKey: Buffer;
  readonly filesKey: Buffer;
  /** Subchave `tokens` (2.3): cifra o refresh token e o `code_verifier`; some no `close()`. */
  readonly tokensKey: Buffer;
}

function readCount(row: unknown): number {
  const value: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'n') : 0;
  return typeof value === 'number' ? value : 0;
}

/* ------------------------------------------------------------------------------------------------
 * Importação: linhas das seis tabelas novas da fase 4 (SEG-4-02)
 * ---------------------------------------------------------------------------------------------- */

/**
 * A importação entrega cada linha crua a `loadTable`, e o banco só barra o que tem `CHECK`.
 * Sem esta conferência uma exportação hostil entra com `life_area_id`/`habit_id`/`page_id` de
 * outro `user_id` e com valores que a API nunca aceitaria (target negativo, dia inexistente,
 * `1e308`). A régua aqui é a mesma do contrato (3.1 e 6.3) e da importação: a linha inválida
 * derruba a importação inteira, dentro da transação, com mensagem fechada e sem citar o dado.
 */
const IMPORT_VALIDATED_TABLES: ReadonlySet<string> = new Set([
  'habits',
  'habit_logs',
  'goals',
  'goal_checkins',
  'goal_milestones',
  'life_wheel_scores',
  // Fase 5 (I9): as oito tabelas de Finanças entram na mesma conferência de dono e limites.
  'finance_accounts',
  'finance_categories',
  'finance_transactions',
  'finance_recurrences',
  'finance_budgets',
  'finance_budget_alerts',
  'finance_import_batches',
  'goal_finance_accounts',
]);

/** Referências das tabelas novas: o pai precisa existir **e** ser do mesmo dono. */
const IMPORT_OWNER_REFERENCES: readonly {
  readonly child: string;
  readonly column: string;
  readonly parent: string;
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
  // Fase 5 (I9): conta, nota, categoria, recorrência, lote e meta de cada linha.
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

/** Dia real do calendário; `floor` exige o piso de início de hábito e de meta (SEG-4-01). */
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

/** Colunas padrão de toda tabela do contrato (`id`, dono e instantes). */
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

/**
 * `csv_mapping` guarda JSON validado; o objeto precisa passar pelo schema **fechado** do
 * contrato (2.9 e 6.1), o mesmo da API — um mapeamento fora dele faria o cliente recusar a
 * conta inteira (SEG-5-04).
 */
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

/** Exceções da recorrência: lista de dias `AAAA-MM-DD`, no teto do contrato (2.5). */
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

/** Valor de lançamento/recorrência com a regra de sinal do contrato (2.1 e 2.3). */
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

/** Categoria obrigatória em receita/despesa, proibida em transferência e ajuste (2.3). */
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

/** Transferência aponta para outra conta; os demais tipos não têm destino (2.3). */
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
  // A mesma regra da API: gramática da fase 2 restrita a WEEKLY, MONTHLY e YEARLY (2.5 e
  // SEG-5-04). Regra fora dela seria importada e depois pulada com aviso na materialização.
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
};

/** Confere formato e limites de cada linha antes de qualquer `INSERT`. */
function validateImportRows(table: string, rows: readonly TableRow[]): void {
  const validate = IMPORT_ROW_VALIDATORS[table];
  if (validate === undefined) {
    return;
  }
  for (const row of rows) {
    validate(row, table);
  }
}

/** Dono de cada linha das tabelas novas precisa existir (FK para `users`). */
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

/**
 * Referência entre donos: `life_area_id`, `habit_id`, `page_id` e `goal_id` precisam apontar
 * para uma linha do **mesmo** `user_id`. Roda depois das cargas, dentro da transação, antes do
 * `COMMIT` (as FKs estão deferidas) — uma linha hostil derruba a importação inteira.
 */
function assertImportedOwners(handle: DatabaseHandle): void {
  for (const reference of IMPORT_OWNER_REFERENCES) {
    const row = handle.sqlite
      .prepare(
        `SELECT count(*) AS n FROM "${reference.child}" c LEFT JOIN "${reference.parent}" p ON p.id = c."${reference.column}" WHERE c."${reference.column}" IS NOT NULL AND (p.id IS NULL OR p.user_id <> c.user_id)`,
      )
      .get();
    if (readCount(row) > 0) {
      throw new ValidationError(
        `A exportação tem uma referência entre donos diferentes em "${reference.child}".`,
      );
    }
  }
}

/**
 * Objeto único do processo: guarda o estado (`uninitialized | sealed | open`), a pasta de
 * dados e, com o cofre aberto, o banco, a chave de arquivos, os serviços e o agendador.
 */
export class Vault {
  readonly dataDir: string;
  readonly #now: Clock;
  readonly #logger: Logger;
  readonly #testKdf: KdfParams | undefined;
  readonly #testTokensKey: Buffer | undefined;
  readonly #google: GoogleConnectionOptions | undefined;
  readonly #schedulerOptions: NonNullable<CupulaOptions['scheduler']>;
  readonly #throttle: PasswordThrottle;
  /** Último uso de cada sessão, exato; o banco recebe isso no máximo uma vez por minuto. */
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
    this.#schedulerOptions = options.scheduler ?? {};
    this.#throttle = new PasswordThrottle(path.join(this.dataDir, AUTH_STATE_FILE), this.#now);
  }

  get state(): ServerState {
    if (this.#open !== undefined) {
      return 'open';
    }
    return existsSync(this.#keystorePath) ? 'sealed' : 'uninitialized';
  }

  /** Serviços de domínio. Só existem com o cofre aberto. */
  get services(): Services {
    return this.#requireOpen().services;
  }

  get scheduler(): Scheduler {
    return this.#requireOpen().scheduler;
  }

  /** Contexto de uma requisição do usuário autenticado. */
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

  /**
   * Fila única para tudo que deriva chave: cada derivação aloca 256 MiB, e pedidos
   * simultâneos não podem multiplicar isso. Também impede dois setups ao mesmo tempo.
   */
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
        // A mensagem da política só fala de tamanho; nunca repete a senha.
        throw new ValidationError(error.message);
      }
      throw error;
    }
  }

  /**
   * Confere a senha desembrulhando a chave mestra. Com a espera ativa nem tenta derivar.
   * Quem chama zera a chave devolvida.
   */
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

  /** Confere o limite de tentativas e deixa rastro no log quando ele recusa (ASVS V7). */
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

  /** Conta a falha e a registra no log, com a contagem; nunca com a senha. */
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
    const services = createServices(core, this.#googleServiceOptions(tokensKey));
    const scheduler = new Scheduler(core);
    registerDefaultJobs(scheduler, core, services, {
      // Sessão expirada pela limpeza também sai do mapa em memória (REV-0-25).
      onSessionsEnded: (ids) => {
        for (const id of ids) {
          this.#lastSeen.delete(id);
        }
      },
    });
    return { core, services, scheduler, userId, dbKey, filesKey, tokensKey };
  }

  /**
   * Opções do serviço do Google (4.4). A subchave `tokens` vem da chave mestra, nunca do
   * banco; as credenciais vêm do bloco do servidor ou, na falta dele, do ambiente. Nenhum
   * valor daqui vai para log (6.4).
   */
  #googleServiceOptions(tokensKey: Buffer): GoogleServiceOptions {
    const google = this.#google;
    const clientId = trimmedOrNull(
      google === undefined ? process.env.GOOGLE_CLIENT_ID : google.clientId,
    );
    const clientSecret /* scan-secrets: allow (identificador) */ = trimmedOrNull(
      google === undefined ? process.env.GOOGLE_CLIENT_SECRET : google.clientSecret, // scan-secrets: allow (identificador, não é valor)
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
    // Fase 5 (4.7): cobrir os dias em que o app ficou fechado. Falhar aqui não impede abrir o
    // cofre: o job diário tenta de novo, e o log não leva dado do usuário.
    try {
      open.services.financeRecurrences.materializeDue(userCtx(open.userId, 'startup', this.#now));
    } catch {
      this.#logger.warn('Materialização de recorrências falhou na abertura do cofre.');
    }
    // Cofre novo e cofre antigo ganham o calendário "Pessoal" **aqui**, na abertura: o
    // primeiro uso da fase 2 precisa de destino para evento, e `GET /calendars` não escreve
    // (REV-2-02 e SEG-2-10). Idempotente: com calendário, não faz nada.
    open.services.calendars.ensureDefault(userCtx(open.userId, 'startup', this.#now));
    // Fase 6 (2.1 e 3.3): todo usuário tem a cúpula pessoal com os seis status. A migração
    // `0013` roda antes de existir usuário no cofre novo, então a linha nasce aqui, na
    // ativação (setup, login e restauração), idempotente pela leitura prévia do seed.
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
      // Sem retrato: a linha da sessão tem o hash do token, que não vai para o histórico.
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

  /**
   * Cria cofre de chaves e banco. O `keystore.json` é gravado por último: se algo falhar
   * antes, a pasta volta a ficar sem banco e o estado continua `uninitialized`.
   */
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
      // Fase 3 (2.3): subchave própria dos segredos de integração; morre no `close()`.
      tokensKey = this.#testTokensKey ?? deriveSubkey(masterKey, 'tokens');
    } finally {
      zeroize(masterKey);
    }

    let handle: DatabaseHandle | undefined;
    try {
      handle = openDatabase({ path: this.#dbPath, key: dbKey });
      migrate(handle);
      // O usuário provisório só serve para montar os serviços; a semente define o definitivo.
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

  /** Só em `uninitialized`: cria o cofre, o banco, o usuário, as áreas padrão e a primeira sessão. */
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
          // Fase 5 (2.3): o cofre novo já nasce com o conjunto padrão de categorias, junto
          // das áreas da vida. Cofres anteriores à 0011 recebem na primeira leitura.
          seedFinanceCategories(draft.core.db, user.id, now);
        });
        return Promise.resolve();
      });
      this.#activate(open);
      return this.#createSession(open, meta, 'Cúpula configurada e sessão iniciada');
    });
  }

  /**
   * Só em `uninitialized`: cria o cofre com a senha dada e carrega uma exportação
   * (`data.json` e `files/<id>`), cifrando os arquivos de novo. Não cria sessão.
   */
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
      // A pasta já foi conferida vazia: sai agora para que, se a importação falhar, a limpeza
      // de `#initialize` leve junto os blobs gravados por esta execução (REV-0-15).
      if (existsSync(filesDir)) {
        await rmdir(filesDir);
      }

      let rows = 0;
      let fileCount = 0;
      let missingFiles = 0;
      const open = await this.#initialize(password, async ({ core }) => {
        try {
          core.transaction(() => {
            // A ordem das tabelas no JSON não segue as chaves estrangeiras.
            core.handle.sqlite.pragma('defer_foreign_keys = ON');
            // SEG-4-02: linha a linha nas seis tabelas novas, antes de qualquer INSERT. Uma
            // linha hostil derruba a transação inteira e a importação não fica pela metade.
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
          });
        } catch (error) {
          if (error instanceof UnknownTableError) {
            throw new ValidationError('A exportação tem uma tabela que esta versão não conhece.');
          }
          throw error;
        }

        const fileRows = parsed.data.tables.files ?? [];
        for (const row of fileRows) {
          const { id, storage_key: storageKey, sha256 } = row;
          // Os ids viram nome de arquivo logo abaixo: só passa o que for id de verdade.
          if (!isId(id) || !isId(storageKey)) {
            throw new ValidationError('A exportação tem um arquivo com identificador inválido.');
          }
          const source = path.join(exportDir, FILES_DIR, id);
          if (!existsSync(source)) {
            // A linha entra (a exportação pode ter vindo sem o arquivo), mas quem importou
            // fica sabendo quantos ficaram de fora.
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

        // O índice de busca não vai na exportação: é refeito a partir dos dados.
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

  /** Abre o banco: migra (com backup antes, se o banco já tinha dados) e acha o usuário. */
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
          // Sempre na pasta padrão: as preferências estão no banco que ainda vai ser migrado.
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

  /**
   * Na abertura, nenhuma exportação ou backup está em andamento neste processo: pasta
   * provisória que sobrou é de um processo que caiu no meio (REV-0-02 e REV-0-14). A de
   * exportação tem dados em claro e não pode ficar esquecida no disco.
   */
  async #removeOrphanPartials(open: OpenState): Promise<void> {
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

  /** Encerra todas as sessões vivas do usuário. */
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

  /**
   * Em `sealed`, abre o banco e encerra as sessões que ficaram de antes; em `open`, só
   * confere a senha. Cria uma sessão.
   */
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
          // Reiniciar encerra o acesso: um cookie de antes não pode voltar a valer só
          // porque alguém fez login depois.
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

  /**
   * Valida o token do cookie. Aplica a expiração absoluta e o bloqueio por inatividade
   * (marcando `locked_at`). Lança `UnauthorizedError` se não houver sessão válida, o que
   * inclui o cofre fechado: reiniciar o servidor encerra o acesso até novo login.
   */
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

  /** Bloqueio manual da sessão. */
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
    // SEG-3-08: bloquear = esquecer o access token do Google por enquanto. O cofre continua
    // aberto (o job de polling segue rodando), então o próximo poll renova o token: custa um
    // `refresh` e tira da memória um segredo que ninguém precisa enquanto a tela está travada.
    open.services.googleAccounts.dispose();
  }

  /** Desbloqueia a sessão conferindo a senha (sujeito ao limite de tentativas). */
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

  /** Encerra a sessão. Idempotente. */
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

  /**
   * Troca a senha mestra: reembrulha a chave mestra, grava o cofre de forma atômica e
   * encerra as outras sessões. Banco e arquivos não são recriptografados.
   */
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

  /**
   * Reautenticação para ação sensível: confere a senha mestra de uma sessão aberta e
   * desbloqueada, com o mesmo limite de tentativas do login. Senha errada é o erro genérico.
   */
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

  /**
   * Altera as preferências. Trocar a pasta de backup exige a senha mestra na mesma chamada:
   * quem tem só a sessão (cookie vazado, XSS, agente) não redireciona os backups. A pasta é
   * validada antes de a senha ser conferida, para entrada inválida não gastar tentativa.
   */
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

  /** Exportação completa em claro: exige a senha mestra na mesma chamada. */
  async exportPlain(ctx: Ctx, sessionId: string, password: string): Promise<ExportResult> {
    await this.confirmPassword(sessionId, password, ctx.requestId);
    return this.services.exporter.exportAll(ctx);
  }

  /** Fecha o banco e zera as chaves da memória. O estado volta a `sealed`. */
  close(): void {
    const open = this.#open;
    if (open === undefined) {
      return;
    }
    this.#open = undefined;
    open.scheduler.stop();
    // Fase 3 (2.3 e 4.4): o cache de access token morre antes do banco — nenhum token sobra
    // em memória depois do fechamento.
    open.services.googleAccounts.dispose();
    open.core.handle.close();
    zeroize(open.dbKey);
    zeroize(open.filesKey);
    // Fase 3 (2.3 e 6.4): a subchave `tokens` não sobrevive ao fechamento; o cache de access
    // token em memória morre junto com o objeto de serviços que a segura.
    zeroize(open.tokensKey);
    this.#lastSeen.clear();
    this.#logger.info('Cofre fechado.');
  }
}

/** Ponto de entrada único do domínio. */
export function createCupula(options: CupulaOptions): Vault {
  return new Vault(options);
}
