import { randomBytes } from 'node:crypto';
import { and, desc, eq, gte, inArray, isNotNull, lte, or, sql } from 'drizzle-orm';
import { FINANCE_IMPORT_MAX_ROWS, financeCsvMappingSchema, LIMITS } from '@cupula/contracts';
import type {
  FinanceCsvMapping,
  FinanceDuplicateState,
  FinanceImportBatch,
  FinanceImportCommitRow,
  FinanceImportFormat,
  FinanceImportPreview,
  FinanceImportPreviewRow,
  FinanceImportRowError,
  FinanceTransactionKind,
} from '@cupula/contracts';
import {
  financeAccounts,
  financeCategories,
  financeImportBatches,
  financeTransactions,
  newId,
  scoped,
  softDelete,
  touch,
} from '@cupula/db';
import type {
  CupulaDatabase,
  FinanceAccount as FinanceAccountRow,
  FinanceCsvMappingJson,
  FinanceImportBatch as FinanceImportBatchRow,
  FinanceTransaction as FinanceTransactionRow,
  JsonObject,
} from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  InvalidStateError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { statementFor } from '../finance/card.ts';
import { applyMapping, detectMapping, parseCsv } from '../finance/import/csv.ts';
import { decodeImportText, ImportFileError } from '../finance/import/decode.ts';
import { markDuplicates, normalizeDescription } from '../finance/import/dedupe.ts';
import type { DedupeCandidate } from '../finance/import/dedupe.ts';
import { parseOfx } from '../finance/import/ofx.ts';
import { EntityRegistry, toJsonObject } from '../registry.ts';
import type { UndoHandler } from '../registry.ts';
import type { FinanceExpenseChange } from './finance-transactions.ts';
import { assertAccountSumsSafe } from './finance-transactions.ts';

const PREVIEW_EXPIRED_MESSAGE = 'A prévia da importação expirou. Envie o arquivo de novo.';
const PREVIEW_MISSING_MESSAGE = 'Prévia da importação não encontrada.';
const ACCOUNT_MESSAGE = 'Conta não encontrada.';
const ARCHIVED_MESSAGE = 'A conta está arquivada. Desarquive antes de importar o extrato.';
const BATCH_MESSAGE = 'Importação não encontrada.';
const CATEGORY_MESSAGE = 'Categoria não encontrada.';
const CATEGORY_KIND_MESSAGE = 'A categoria precisa ser do mesmo tipo do lançamento.';
const DESCRIPTION_MESSAGE = `A descrição precisa ter de 1 a ${String(LIMITS.financeDescription)} caracteres.`;
const TOO_MANY_ROWS_MESSAGE = `A importação aceita no máximo ${String(FINANCE_IMPORT_MAX_ROWS)} linhas.`;
const TOO_MANY_TRANSACTIONS_MESSAGE = `Você já tem ${String(LIMITS.financeTransactions)} lançamentos.`;
const NOTHING_TO_IMPORT_MESSAGE = 'Nenhuma linha nova para importar. Confira os duplicados.';
const REPEATED_LINE_MESSAGE = 'A confirmação tem linhas repetidas.';
const FILE_TOO_LARGE_MESSAGE = 'O arquivo passa do limite de 5 MB.';
const BINARY_MESSAGE = 'O arquivo não é um extrato de texto.';
const MAPPING_ONLY_CSV_MESSAGE = 'O mapeamento de colunas só vale para CSV.';
const SAVED_MAPPING_MESSAGE =
  'O mapeamento salvo nesta conta é inválido. Envie o mapeamento de novo.';
const EMPTY_FILE_NAME = 'extrato';

export const FINANCE_IMPORT_PREVIEW_TTL_MS = 15 * 60_000;
export const FINANCE_IMPORT_PREVIEWS_PER_SESSION = 3;
export const FINANCE_IMPORT_PREVIEWS_TOTAL = 20;
export const FINANCE_IMPORT_SUGGESTION_SCAN = 5_000;
const MAX_FILE_NAME = 255;

export const FINANCE_IMPORT_BATCH_EDIT_TYPE = 'finance_import_batch_edit';

export interface FinanceImportCtx extends Ctx {
  readonly sessionId: string;
}

export interface FinanceImportPreviewRequest {
  readonly accountId: string;
  readonly format: FinanceImportFormat;
  readonly bytes: Uint8Array;
  readonly fileName: string;
  readonly mapping?: FinanceCsvMapping;
}

export interface FinanceImportCommitRequest {
  readonly previewToken: string;
  readonly rows: readonly FinanceImportCommitRow[];
}

export interface FinanceImportService {
  preview(ctx: FinanceImportCtx, input: FinanceImportPreviewRequest): FinanceImportPreview;
  commit(ctx: FinanceImportCtx, input: FinanceImportCommitRequest): FinanceImportBatch;
  undoBatch(ctx: Ctx, id: string): void;
}

export interface FinanceImportServiceOptions {
  readonly onExpenseChanged?: (ctx: Ctx, change: FinanceExpenseChange) => void;
}

interface StoredRow {
  readonly line: number;
  readonly day: string | null;
  readonly description: string | null;
  readonly amountCents: number | null;
  readonly externalId: string | null;
  readonly duplicate: FinanceDuplicateState;
  readonly suggestedCategoryId: string | null;
  readonly error: FinanceImportRowError | null;
}

interface PreviewEntry {
  readonly token: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly accountId: string;
  readonly format: FinanceImportFormat;
  readonly fileName: string;
  readonly mapping: FinanceCsvMapping | null;
  readonly rows: readonly StoredRow[];
  readonly expiresAt: number;
}

interface ReadRow {
  readonly line: number;
  readonly day: string | null;
  readonly description: string | null;
  readonly amountCents: number | null;
  readonly externalId: string | null;
  readonly error: FinanceImportRowError | null;
}

export function safeImportFileName(raw: string): string {
  const base = raw.split(/[\\/]/u).pop() ?? '';
  const cleaned = base
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim();
  return cleaned.length === 0 ? EMPTY_FILE_NAME : cleaned.slice(0, MAX_FILE_NAME);
}

function translateFileError(error: unknown): never {
  if (error instanceof ImportFileError) {
    if (error.reason === 'too_large') {
      throw new PayloadTooLargeError(FILE_TOO_LARGE_MESSAGE);
    }
    if (error.reason === 'too_many_rows') {
      throw new ConflictError(TOO_MANY_ROWS_MESSAGE);
    }
    throw new ValidationError(BINARY_MESSAGE);
  }
  throw error;
}

function mappingJson(value: FinanceCsvMapping): FinanceCsvMappingJson {
  return {
    separator: value.separator,
    decimal: value.decimal,
    dateFormat: value.dateFormat,
    headerRows: value.headerRows,
    dateColumn: value.dateColumn,
    descriptionColumn: value.descriptionColumn,
    ...(value.amountColumn === undefined ? {} : { amountColumn: value.amountColumn }),
    ...(value.debitColumn === undefined ? {} : { debitColumn: value.debitColumn }),
    ...(value.creditColumn === undefined ? {} : { creditColumn: value.creditColumn }),
  };
}

function mappingFromJson(value: FinanceCsvMappingJson): FinanceCsvMapping {
  const parsed = financeCsvMappingSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(SAVED_MAPPING_MESSAGE);
  }
  return parsed.data;
}

function cleanDescription(text: string): string {
  return text.replace(/\s+/gu, ' ').trim().slice(0, LIMITS.financeDescription);
}

function readCsvRows(
  text: string,
  saved: FinanceCsvMapping | null,
  provided: FinanceCsvMapping | undefined,
): { mapping: FinanceCsvMapping; rows: ReadRow[] } {
  try {
    if (provided !== undefined) {
      const parsed = parseCsv(text, { separator: provided.separator });
      return {
        mapping: provided,
        rows: applyMapping(parsed.records, provided).map((row) => ({
          line: row.line,
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          externalId: null,
          error: row.error,
        })),
      };
    }
    if (saved !== null) {
      const parsed = parseCsv(text, { separator: saved.separator });
      return {
        mapping: saved,
        rows: applyMapping(parsed.records, saved).map((row) => ({
          line: row.line,
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          externalId: null,
          error: row.error,
        })),
      };
    }
    const parsed = parseCsv(text);
    const detected = detectMapping(parsed);
    return {
      mapping: detected,
      rows: applyMapping(parsed.records, detected).map((row) => ({
        line: row.line,
        day: row.day,
        description: row.description,
        amountCents: row.amountCents,
        externalId: null,
        error: row.error,
      })),
    };
  } catch (error) {
    translateFileError(error);
  }
}

function readOfxRows(text: string): ReadRow[] {
  try {
    return parseOfx(text).map((row) => ({
      line: row.line,
      day: row.day,
      description: row.description,
      amountCents: row.amountCents,
      externalId: row.externalId,
      error: row.error,
    }));
  } catch (error) {
    translateFileError(error);
  }
}

function findAccount(db: CupulaDatabase, userId: string, id: string): FinanceAccountRow {
  const row = db
    .select()
    .from(financeAccounts)
    .where(and(scoped(financeAccounts, userId), eq(financeAccounts.id, id)))
    .get();
  if (row === undefined) {
    throw new NotFoundError(ACCOUNT_MESSAGE);
  }
  return row;
}

function existingCandidates(
  db: CupulaDatabase,
  userId: string,
  accountId: string,
  fromDay: string,
  toDay: string,
): DedupeCandidate[] {
  return db
    .select({
      externalId: financeTransactions.externalId,
      day: financeTransactions.day,
      amountCents: financeTransactions.amountCents,
      description: financeTransactions.description,
      kind: financeTransactions.kind,
      accountId: financeTransactions.accountId,
    })
    .from(financeTransactions)
    .where(
      and(
        scoped(financeTransactions, userId),
        or(
          eq(financeTransactions.accountId, accountId),
          and(
            eq(financeTransactions.kind, 'transfer'),
            eq(financeTransactions.transferAccountId, accountId),
          ),
        ),
        gte(financeTransactions.day, fromDay),
        lte(financeTransactions.day, toDay),
      ),
    )
    .all()
    .map((row) => ({
      externalId: row.externalId,
      day: row.day,
      amountCents:
        row.accountId === accountId
          ? row.kind === 'income' || row.kind === 'adjustment'
            ? row.amountCents
            : -row.amountCents
          : row.amountCents,
      description: row.description,
    }));
}

function suggestionMap(db: CupulaDatabase, userId: string): Map<string, string> {
  const rows = db
    .select({
      description: financeTransactions.description,
      categoryId: financeTransactions.categoryId,
      categoryKind: financeCategories.kind,
    })
    .from(financeTransactions)
    .innerJoin(
      financeCategories,
      and(
        eq(financeCategories.id, financeTransactions.categoryId),
        scoped(financeCategories, userId),
      ),
    )
    .where(
      and(
        scoped(financeTransactions, userId),
        isNotNull(financeTransactions.categoryId),
        inArray(financeTransactions.kind, ['income', 'expense']),
      ),
    )
    .orderBy(
      desc(financeTransactions.day),
      desc(financeTransactions.createdAt),
      desc(financeTransactions.id),
    )
    .limit(FINANCE_IMPORT_SUGGESTION_SCAN)
    .all();

  const result = new Map<string, string>();
  for (const row of rows) {
    if (row.categoryId === null) {
      continue;
    }
    const description = normalizeDescription(row.description);
    if (description.length === 0) {
      continue;
    }
    const key = `${row.categoryKind}\u0000${description}`;
    if (!result.has(key)) {
      result.set(key, row.categoryId);
    }
  }
  return result;
}

function suggestionFor(suggestions: ReadonlyMap<string, string>, row: ReadRow): string | null {
  if (row.error !== null || row.description === null || row.amountCents === null) {
    return null;
  }
  const kind: FinanceTransactionKind = row.amountCents > 0 ? 'income' : 'expense';
  const description = normalizeDescription(row.description);
  if (description.length === 0) {
    return null;
  }
  return suggestions.get(`${kind}\u0000${description}`) ?? null;
}

function toPreviewRow(row: StoredRow): FinanceImportPreviewRow {
  return {
    line: row.line,
    day: row.day,
    description: row.description,
    amountCents: row.amountCents,
    externalId: row.externalId,
    duplicate: row.duplicate,
    suggestedCategoryId: row.suggestedCategoryId,
    error: row.error,
  };
}

function toBatch(row: FinanceImportBatchRow): FinanceImportBatch {
  return {
    id: row.id,
    accountId: row.accountId,
    format: row.format,
    fileName: row.fileName,
    rowCount: row.rowCount,
    importedCount: row.importedCount,
    duplicateCount: row.duplicateCount,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const undoRegistry = new EntityRegistry();
undoRegistry.register({
  type: 'finance_import_batch_edit_row',
  table: financeImportBatches,
  linkable: false,
  undoable: true,
});
undoRegistry.register({
  type: 'finance_import_transaction_edit_row',
  table: financeTransactions,
  linkable: false,
  undoable: true,
});

interface SnapshotRow {
  readonly id: string;
  readonly row: JsonObject;
}

interface BatchState {
  readonly batch: JsonObject | null;
  readonly transactions: readonly SnapshotRow[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function batchRowOf(
  db: CupulaDatabase,
  userId: string,
  batchId: string,
): FinanceImportBatchRow | undefined {
  return db
    .select()
    .from(financeImportBatches)
    .where(and(eq(financeImportBatches.userId, userId), eq(financeImportBatches.id, batchId)))
    .get();
}

function batchTransactions(
  db: CupulaDatabase,
  userId: string,
  batchId: string,
): FinanceTransactionRow[] {
  return db
    .select()
    .from(financeTransactions)
    .where(
      and(eq(financeTransactions.userId, userId), eq(financeTransactions.importBatchId, batchId)),
    )
    .all();
}

function importBatchSnapshot(db: CupulaDatabase, userId: string, batchId: string): JsonObject {
  const batch = batchRowOf(db, userId, batchId);
  return {
    batch: batch === undefined ? null : toJsonObject(batch),
    transactions: batchTransactions(db, userId, batchId).map((row) => ({
      id: row.id,
      row: toJsonObject(row),
    })),
  };
}

function readSnapshotRow(entry: unknown, label: string): SnapshotRow {
  if (!isRecord(entry) || typeof entry.id !== 'string' || !isRecord(entry.row)) {
    throw new ValidationError(`Retrato da importação inválido (${label}).`);
  }
  return { id: entry.id, row: toJsonObject(entry.row) };
}

function readBatchState(snapshot: JsonObject): BatchState {
  const batch = snapshot.batch;
  if (batch !== null && !isRecord(batch)) {
    throw new ValidationError('Retrato da importação inválido (lote).');
  }
  const transactions = snapshot.transactions;
  if (!Array.isArray(transactions)) {
    throw new ValidationError('Retrato da importação inválido (lançamentos).');
  }
  return {
    batch: batch === null ? null : toJsonObject(batch),
    transactions: transactions.map((entry) => readSnapshotRow(entry, 'lançamentos')),
  };
}

function restoreBatchState(
  db: CupulaDatabase,
  userId: string,
  batchId: string,
  snapshot: JsonObject,
  now: number,
): void {
  const before = readBatchState(snapshot);
  const current = batchTransactions(db, userId, batchId);
  const beforeIds = new Set(before.transactions.map((row) => row.id));
  const batchDefinition = undoRegistry.get('finance_import_batch_edit_row');
  const transactionDefinition = undoRegistry.get('finance_import_transaction_edit_row');

  for (const row of current) {
    if (!beforeIds.has(row.id)) {
      undoRegistry.setDeleted(db, transactionDefinition, userId, row.id, now, now);
    }
  }
  for (const item of before.transactions) {
    undoRegistry.applySnapshot(db, transactionDefinition, userId, item.id, item.row, now);
  }

  if (before.batch === null) {
    if (batchRowOf(db, userId, batchId) !== undefined) {
      undoRegistry.setDeleted(db, batchDefinition, userId, batchId, now, now);
    }
    return;
  }
  undoRegistry.applySnapshot(db, batchDefinition, userId, batchId, before.batch, now);
}

export const financeImportBatchUndo: UndoHandler = {
  type: FINANCE_IMPORT_BATCH_EDIT_TYPE,
  snapshot(db, userId, entityId) {
    return importBatchSnapshot(db, userId, entityId);
  },
  restore(db, userId, entityId, snapshot, now) {
    restoreBatchState(db, userId, entityId, snapshot, now);
  },
  resync(db, userId, entityId, snapshot, core) {
    const ids = new Set(readBatchState(snapshot).transactions.map((row) => row.id));
    for (const row of batchTransactions(db, userId, entityId)) {
      ids.add(row.id);
    }
    for (const id of ids) {
      const row = db
        .select()
        .from(financeTransactions)
        .where(and(eq(financeTransactions.userId, userId), eq(financeTransactions.id, id)))
        .get();
      core.syncSearch(
        userId,
        'finance_transaction',
        id,
        row === undefined ? null : toJsonObject(row),
      );
    }
  },
};

export function createFinanceImportService(
  core: Core,
  options: FinanceImportServiceOptions = {},
): FinanceImportService {
  const { db } = core;
  const onExpenseChanged = options.onExpenseChanged;
  const previews = new Map<string, PreviewEntry>();

  if (core.registry.findUndoHandler(FINANCE_IMPORT_BATCH_EDIT_TYPE) === undefined) {
    core.registry.registerUndoHandler(financeImportBatchUndo);
  }

  function prune(now: number): void {
    for (const [token, entry] of previews) {
      if (entry.expiresAt <= now) {
        previews.delete(token);
      }
    }
    while (previews.size > FINANCE_IMPORT_PREVIEWS_TOTAL) {
      const oldest = previews.keys().next().value;
      if (oldest === undefined) {
        break;
      }
      previews.delete(oldest);
    }
  }

  function trimSession(userId: string, sessionId: string): void {
    const mine: string[] = [];
    for (const [token, entry] of previews) {
      if (entry.userId === userId && entry.sessionId === sessionId) {
        mine.push(token);
      }
    }
    while (mine.length >= FINANCE_IMPORT_PREVIEWS_PER_SESSION) {
      const oldest = mine.shift();
      if (oldest === undefined) {
        break;
      }
      previews.delete(oldest);
    }
  }

  function entryFor(ctx: FinanceImportCtx, token: string, now: number): PreviewEntry {
    const entry = previews.get(token);
    if (entry === undefined) {
      throw new InvalidStateError(PREVIEW_EXPIRED_MESSAGE);
    }
    if (entry.userId !== ctx.userId || entry.sessionId !== ctx.sessionId) {
      throw new NotFoundError(PREVIEW_MISSING_MESSAGE);
    }
    if (entry.expiresAt <= now) {
      previews.delete(token);
      throw new InvalidStateError(PREVIEW_EXPIRED_MESSAGE);
    }
    return entry;
  }

  function syncBatchSearch(userId: string, batchId: string): void {
    for (const row of batchTransactions(db, userId, batchId)) {
      core.syncSearch(userId, 'finance_transaction', row.id, toJsonObject(row));
    }
  }

  return {
    preview(ctx, input) {
      const now = ctx.now();
      prune(now);
      const account = findAccount(db, ctx.userId, input.accountId);
      if (account.archivedAt !== null) {
        throw new ConflictError(ARCHIVED_MESSAGE);
      }
      if (input.format !== 'csv' && input.mapping !== undefined) {
        throw new ValidationError(MAPPING_ONLY_CSV_MESSAGE);
      }

      const text = (() => {
        try {
          return decodeImportText(input.bytes);
        } catch (error) {
          translateFileError(error);
        }
      })();

      const read =
        input.format === 'csv'
          ? readCsvRows(
              text,
              account.csvMapping === null ? null : mappingFromJson(account.csvMapping),
              input.mapping,
            )
          : { mapping: null, rows: readOfxRows(text) };

      if (read.rows.length > FINANCE_IMPORT_MAX_ROWS) {
        throw new ConflictError(TOO_MANY_ROWS_MESSAGE);
      }

      let fromDay: string | null = null;
      let toDay: string | null = null;
      for (const row of read.rows) {
        if (row.day === null || row.error !== null) {
          continue;
        }
        if (fromDay === null || row.day < fromDay) {
          fromDay = row.day;
        }
        if (toDay === null || row.day > toDay) {
          toDay = row.day;
        }
      }
      const existing =
        fromDay === null || toDay === null
          ? []
          : existingCandidates(db, ctx.userId, account.id, fromDay, toDay);
      const duplicates = markDuplicates(
        read.rows.map((row) => ({
          day: row.day,
          description: row.description,
          amountCents: row.amountCents,
          externalId: row.externalId,
          error: row.error,
        })),
        existing,
      );
      const suggestions = suggestionMap(db, ctx.userId);

      const rows: StoredRow[] = read.rows.map((row, index) => ({
        line: row.line,
        day: row.day,
        description: row.description,
        amountCents: row.amountCents,
        externalId: row.externalId,
        duplicate: duplicates[index] ?? 'none',
        suggestedCategoryId: suggestionFor(suggestions, row),
        error: row.error,
      }));

      const token = randomBytes(32).toString('base64url');
      const fileName = safeImportFileName(input.fileName);
      trimSession(ctx.userId, ctx.sessionId);
      previews.set(token, {
        token,
        userId: ctx.userId,
        sessionId: ctx.sessionId,
        accountId: account.id,
        format: input.format,
        fileName,
        mapping: read.mapping,
        rows,
        expiresAt: now + FINANCE_IMPORT_PREVIEW_TTL_MS,
      });
      prune(now);

      return {
        previewToken: token,
        accountId: account.id,
        format: input.format,
        fileName,
        mapping: read.mapping,
        rows: rows.map(toPreviewRow),
        totalRows: rows.length,
        duplicateCount: rows.filter((row) => row.duplicate !== 'none').length,
        errorCount: rows.filter((row) => row.error !== null).length,
      };
    },

    commit(ctx, input) {
      const now = ctx.now();
      const entry = entryFor(ctx, input.previewToken, now);
      if (input.rows.length > FINANCE_IMPORT_MAX_ROWS) {
        throw new ConflictError(TOO_MANY_ROWS_MESSAGE);
      }
      if (new Set(input.rows.map((row) => row.line)).size !== input.rows.length) {
        throw new ValidationError(REPEATED_LINE_MESSAGE);
      }

      const batchId = newId();
      const expenseChanges: FinanceExpenseChange[] = [];
      const batch = core.mutate(
        ctx,
        {
          action: 'create',
          entityType: FINANCE_IMPORT_BATCH_EDIT_TYPE,
          entityId: batchId,
          summary: 'Extrato importado',
          snapshot: () => importBatchSnapshot(db, ctx.userId, batchId),
        },
        () =>
          core.transaction(() => {
            const account = findAccount(db, ctx.userId, entry.accountId);
            if (account.archivedAt !== null) {
              throw new ConflictError(ARCHIVED_MESSAGE);
            }

            const rowsByLine = new Map(entry.rows.map((row) => [row.line, row]));
            const categories = new Map(
              db
                .select({ id: financeCategories.id, kind: financeCategories.kind })
                .from(financeCategories)
                .where(scoped(financeCategories, ctx.userId))
                .all()
                .map((row): [string, string] => [row.id, row.kind]),
            );
            const externalIds = new Set(
              db
                .select({ externalId: financeTransactions.externalId })
                .from(financeTransactions)
                .where(
                  and(
                    scoped(financeTransactions, ctx.userId),
                    eq(financeTransactions.accountId, entry.accountId),
                    isNotNull(financeTransactions.externalId),
                  ),
                )
                .all()
                .map((row) => row.externalId)
                .filter((value): value is string => value !== null),
            );

            interface Draft {
              readonly id: string;
              readonly kind: 'income' | 'expense';
              readonly day: string;
              readonly amountCents: number;
              readonly description: string;
              readonly categoryId: string;
              readonly externalId: string | null;
              readonly statementMonth: string | null;
            }
            const drafts: Draft[] = [];
            let duplicateCount = 0;

            for (const chosen of input.rows) {
              const row = rowsByLine.get(chosen.line);
              if (row === undefined) {
                throw new ValidationError(
                  `A linha ${String(chosen.line)} não faz parte desta prévia.`,
                );
              }
              if (row.duplicate === 'certain') {
                duplicateCount += 1;
                continue;
              }
              if (row.duplicate === 'probable' && !chosen.include) {
                duplicateCount += 1;
                continue;
              }
              if (!chosen.include) {
                continue;
              }
              if (
                row.error !== null ||
                row.day === null ||
                row.amountCents === null ||
                row.description === null
              ) {
                throw new ValidationError(`A linha ${String(chosen.line)} não pode ser importada.`);
              }
              if (row.externalId !== null && externalIds.has(row.externalId)) {
                duplicateCount += 1;
                continue;
              }

              const description = cleanDescription(chosen.description ?? row.description);
              if (description.length === 0) {
                throw new ValidationError(DESCRIPTION_MESSAGE);
              }
              const kind: 'income' | 'expense' = row.amountCents > 0 ? 'income' : 'expense';
              const categoryId = chosen.categoryId ?? row.suggestedCategoryId ?? null;
              if (categoryId === null) {
                throw new ValidationError(`Escolha a categoria da linha ${String(chosen.line)}.`);
              }
              const categoryKind = categories.get(categoryId);
              if (categoryKind === undefined) {
                throw new NotFoundError(CATEGORY_MESSAGE);
              }
              if (categoryKind !== kind) {
                throw new ValidationError(CATEGORY_KIND_MESSAGE);
              }

              const statementMonth =
                account.kind === 'credit_card' &&
                account.closingDay !== null &&
                account.dueDay !== null
                  ? statementFor(row.day, account.closingDay, account.dueDay)
                  : null;

              const externalId = row.externalId;
              if (externalId !== null) {
                externalIds.add(externalId);
              }
              drafts.push({
                id: newId(),
                kind,
                day: row.day,
                amountCents: Math.abs(row.amountCents),
                description,
                categoryId,
                externalId,
                statementMonth,
              });
            }

            if (drafts.length === 0) {
              throw new ValidationError(NOTHING_TO_IMPORT_MESSAGE);
            }

            const seenExpenses = new Set<string>();
            for (const draft of drafts) {
              if (draft.kind !== 'expense') {
                continue;
              }
              const month = draft.statementMonth ?? draft.day.slice(0, 7);
              const key = `${draft.categoryId}\u0000${month}`;
              if (seenExpenses.has(key)) {
                continue;
              }
              seenExpenses.add(key);
              expenseChanges.push({ categoryId: draft.categoryId, month });
            }

            const existingCount = db
              .select({ n: sql<number>`count(*)` })
              .from(financeTransactions)
              .where(scoped(financeTransactions, ctx.userId))
              .get();
            if ((existingCount?.n ?? 0) + drafts.length > LIMITS.financeTransactions) {
              throw new ConflictError(TOO_MANY_TRANSACTIONS_MESSAGE);
            }

            db.insert(financeImportBatches)
              .values({
                id: batchId,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                accountId: entry.accountId,
                format: entry.format,
                fileName: entry.fileName,
                rowCount: entry.rows.length,
                importedCount: drafts.length,
                duplicateCount,
              })
              .run();

            for (const draft of drafts) {
              db.insert(financeTransactions)
                .values({
                  id: draft.id,
                  userId: ctx.userId,
                  createdAt: now,
                  updatedAt: now,
                  kind: draft.kind,
                  day: draft.day,
                  amountCents: draft.amountCents,
                  accountId: entry.accountId,
                  transferAccountId: null,
                  categoryId: draft.categoryId,
                  description: draft.description,
                  note: null,
                  paymentMethod: null,
                  status: 'cleared',
                  statementMonth: draft.statementMonth,
                  installmentGroupId: null,
                  installmentIndex: null,
                  installmentCount: null,
                  recurrenceId: null,
                  occurrenceDay: null,
                  importBatchId: batchId,
                  externalId: draft.externalId,
                  autoClear: false,
                  pageId: null,
                  revision: 1,
                })
                .run();
            }

            assertAccountSumsSafe(db, ctx.userId, [account]);

            if (entry.format === 'csv' && entry.mapping !== null) {
              const json = mappingJson(entry.mapping);
              if (JSON.stringify(account.csvMapping) !== JSON.stringify(json)) {
                db.update(financeAccounts)
                  .set({
                    csvMapping: json,
                    revision: account.revision + 1,
                    ...touch(now),
                  })
                  .where(
                    and(scoped(financeAccounts, ctx.userId), eq(financeAccounts.id, account.id)),
                  )
                  .run();
              }
            }

            syncBatchSearch(ctx.userId, batchId);
            const row = batchRowOf(db, ctx.userId, batchId);
            if (row === undefined) {
              throw new Error('O lote da importação não foi gravado.');
            }
            return toBatch(row);
          }),
      );

      previews.delete(input.previewToken);

      if (onExpenseChanged !== undefined) {
        for (const change of expenseChanges) {
          onExpenseChanged(ctx, change);
        }
      }
      return batch;
    },

    undoBatch(ctx, id) {
      const row = db
        .select({ id: financeImportBatches.id })
        .from(financeImportBatches)
        .where(and(scoped(financeImportBatches, ctx.userId), eq(financeImportBatches.id, id)))
        .get();
      if (row === undefined) {
        throw new NotFoundError(BATCH_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: FINANCE_IMPORT_BATCH_EDIT_TYPE,
          entityId: id,
          summary: 'Importação desfeita',
          snapshot: () => importBatchSnapshot(db, ctx.userId, id),
        },
        () => {
          const now = ctx.now();
          db.update(financeTransactions)
            .set(softDelete(now))
            .where(
              and(
                scoped(financeTransactions, ctx.userId),
                eq(financeTransactions.importBatchId, id),
              ),
            )
            .run();
          db.update(financeImportBatches)
            .set(softDelete(now))
            .where(and(scoped(financeImportBatches, ctx.userId), eq(financeImportBatches.id, id)))
            .run();
          syncBatchSearch(ctx.userId, id);
        },
      );
    },
  };
}
