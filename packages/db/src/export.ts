import { MIGRATIONS_TABLE } from './migrate.ts';
import type { DatabaseHandle } from './open.ts';
import {
  DREAM_BOARD_BACKGROUNDS,
  DREAM_HORIZON_KINDS,
  DREAM_IMAGE_SOURCES,
  DREAM_ITEM_KINDS,
  DREAM_LICENSES,
  DREAM_LINK_TARGETS,
  DREAM_STATUSES,
  DREAM_TEXT_STYLES,
} from './schema/dreams.ts';

export type SqlValue = string | number | null;
export type TableRow = Record<string, SqlValue>;

export class UnknownTableError extends Error {
  constructor() {
    super('Tabela desconhecida.');
    this.name = 'UnknownTableError';
  }
}

export class DreamImportError extends Error {
  constructor() {
    super('A exportação tem um sonho inválido.');
    this.name = 'DreamImportError';
  }
}

export const DREAM_IMPORT_TABLES: readonly string[] = [
  'dreams',
  'dream_boards',
  'dream_board_items',
  'dream_links',
];

const DREAM_COORD_MAX = 20_000;
const DREAM_SIZE_MIN = 40;
const DREAM_SIZE_MAX = 4_000;

function isOneOf<T extends string>(value: SqlValue, list: readonly T[]): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function optionalText(row: TableRow, key: string): string | null {
  const value = row[key];
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new DreamImportError();
  }
  return value;
}

function optionalInt(row: TableRow, key: string): number | null {
  const value = row[key];
  if (value === undefined || value === null) {
    return null;
  }
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new DreamImportError();
  }
  return value;
}

function isRealDay(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year ?? 0, (month ?? 0) - 1, day ?? 0));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === (month ?? 0) - 1 &&
    date.getUTCDate() === day
  );
}

const DREAM_CREDIT_FIELDS = [
  'credit_creator',
  'credit_creator_url',
  'credit_license',
  'credit_license_version',
  'credit_license_url',
  'credit_landing_url',
  'credit_source_id',
] as const;

function hasCredit(row: TableRow): boolean {
  return DREAM_CREDIT_FIELDS.some((key) => optionalText(row, key) !== null);
}

function validateCredit(row: TableRow): void {
  if (hasCredit(row) && row['image_source'] !== 'openverse') {
    throw new DreamImportError();
  }
  const license = optionalText(row, 'credit_license');
  if (license !== null && !isOneOf(license, DREAM_LICENSES)) {
    throw new DreamImportError();
  }
}

function validateDreamRow(row: TableRow): void {
  const title = optionalText(row, 'title');
  if (title === null || title.length < 1 || title.length > 120) {
    throw new DreamImportError();
  }
  const phrase = optionalText(row, 'phrase');
  if (phrase !== null && phrase.length > 280) {
    throw new DreamImportError();
  }
  const note = optionalText(row, 'realized_note');
  if (note !== null && note.length > 1_000) {
    throw new DreamImportError();
  }
  if (!isOneOf(row['status'] ?? null, DREAM_STATUSES)) {
    throw new DreamImportError();
  }
  const horizonKind = row['horizon_kind'] ?? null;
  if (!isOneOf(horizonKind, DREAM_HORIZON_KINDS)) {
    throw new DreamImportError();
  }
  const year = optionalInt(row, 'horizon_year');
  const day = optionalText(row, 'horizon_day');
  if (horizonKind === 'year') {
    if (year === null || year < 2000 || year > 2200 || day !== null) {
      throw new DreamImportError();
    }
  } else if (horizonKind === 'someday') {
    if (year !== null || day !== null) {
      throw new DreamImportError();
    }
  } else if (year !== null || day === null || !isRealDay(day)) {
    throw new DreamImportError();
  }
  const realizedDay = optionalText(row, 'realized_day');
  if (realizedDay !== null && !isRealDay(realizedDay)) {
    throw new DreamImportError();
  }
  if (row['status'] === 'realized' && realizedDay === null) {
    throw new DreamImportError();
  }
  const imageFile = optionalText(row, 'image_file_id');
  const imageThumb = optionalText(row, 'image_thumb_file_id');
  if ((imageFile === null) !== (imageThumb === null)) {
    throw new DreamImportError();
  }
  const realizedFile = optionalText(row, 'realized_file_id');
  const realizedThumb = optionalText(row, 'realized_thumb_file_id');
  if ((realizedFile === null) !== (realizedThumb === null)) {
    throw new DreamImportError();
  }
  const source = row['image_source'] ?? null;
  if (source !== null && !isOneOf(source, DREAM_IMAGE_SOURCES)) {
    throw new DreamImportError();
  }
  validateCredit(row);
}

function validateBoardRows(rows: readonly TableRow[]): void {
  const mainScopes = new Set<string>();
  for (const row of rows) {
    const name = optionalText(row, 'name');
    if (name === null || name.length < 1 || name.length > 80) {
      throw new DreamImportError();
    }
    if (!isOneOf(row['background'] ?? null, DREAM_BOARD_BACKGROUNDS)) {
      throw new DreamImportError();
    }
    const isMain = row['is_main'] ?? 0;
    if (isMain !== 0 && isMain !== 1) {
      throw new DreamImportError();
    }
    if (row['background'] === 'image' && optionalText(row, 'background_file_id') === null) {
      throw new DreamImportError();
    }
    if (isMain === 1 && (row['deleted_at'] ?? null) === null) {
      const cupolaId = optionalText(row, 'cupola_id');
      const owner = optionalText(row, 'user_id');
      const scope = cupolaId === null ? `personal:${owner ?? ''}` : `cupola:${cupolaId}`;
      if (mainScopes.has(scope)) {
        throw new DreamImportError();
      }
      mainScopes.add(scope);
    }
  }
}

function validateItemRow(row: TableRow): void {
  const kind = row['kind'] ?? null;
  if (!isOneOf(kind, DREAM_ITEM_KINDS)) {
    throw new DreamImportError();
  }
  const dreamId = optionalText(row, 'dream_id');
  const text = optionalText(row, 'text');
  const style = row['text_style'] ?? null;
  const imageFile = optionalText(row, 'image_file_id');
  const imageThumb = optionalText(row, 'image_thumb_file_id');
  const source = row['image_source'] ?? null;
  if (kind === 'dream') {
    if (dreamId === null || text !== null || style !== null) {
      throw new DreamImportError();
    }
    if (imageFile !== null || imageThumb !== null || source !== null) {
      throw new DreamImportError();
    }
  } else if (kind === 'text') {
    if (dreamId !== null || text === null || text.length < 1 || text.length > 280) {
      throw new DreamImportError();
    }
    if (!isOneOf(style, DREAM_TEXT_STYLES)) {
      throw new DreamImportError();
    }
    if (imageFile !== null || imageThumb !== null || source !== null) {
      throw new DreamImportError();
    }
  } else {
    if (dreamId !== null || text !== null || style !== null) {
      throw new DreamImportError();
    }
    if (imageFile === null || imageThumb === null) {
      throw new DreamImportError();
    }
  }
  if ((imageFile === null) !== (imageThumb === null)) {
    throw new DreamImportError();
  }
  if (source !== null && !isOneOf(source, DREAM_IMAGE_SOURCES)) {
    throw new DreamImportError();
  }
  validateCredit(row);
  const x = optionalInt(row, 'x');
  const y = optionalInt(row, 'y');
  for (const coord of [x, y]) {
    if (coord === null || coord < -DREAM_COORD_MAX || coord > DREAM_COORD_MAX) {
      throw new DreamImportError();
    }
  }
  const width = optionalInt(row, 'width');
  const height = optionalInt(row, 'height');
  for (const size of [width, height]) {
    if (size === null || size < DREAM_SIZE_MIN || size > DREAM_SIZE_MAX) {
      throw new DreamImportError();
    }
  }
  const rotation = optionalInt(row, 'rotation');
  if (rotation === null || rotation < -180 || rotation > 180) {
    throw new DreamImportError();
  }
}

function validateLinkRow(row: TableRow): void {
  if (!isOneOf(row['target_type'] ?? null, DREAM_LINK_TARGETS)) {
    throw new DreamImportError();
  }
  const dreamId = optionalText(row, 'dream_id');
  const targetId = optionalText(row, 'target_id');
  if (dreamId === null || dreamId.length === 0 || targetId === null || targetId.length === 0) {
    throw new DreamImportError();
  }
  optionalInt(row, 'suggestion_dismissed_at');
}

function validateDreamImportRows(table: string, rows: readonly TableRow[]): void {
  if (table === 'dream_boards') {
    validateBoardRows(rows);
    return;
  }
  for (const row of rows) {
    if (table === 'dreams') {
      validateDreamRow(row);
    } else if (table === 'dream_board_items') {
      validateItemRow(row);
    } else if (table === 'dream_links') {
      validateLinkRow(row);
    }
  }
}

export function settleDreamImport(handle: DatabaseHandle): { droppedLinks: number } {
  const misScoped = Number(
    handle.sqlite
      .prepare(
        `SELECT count(*) FROM "dream_board_items" i
           JOIN "dream_boards" b ON b.id = i."board_id"
           JOIN "dreams" d ON d.id = i."dream_id"
          WHERE i."deleted_at" is null
            AND (coalesce(d."cupola_id", '') <> coalesce(b."cupola_id", '')
                 OR d."user_id" <> b."user_id"
                 OR i."user_id" <> b."user_id")`,
      )
      .pluck()
      .get() ?? 0,
  );
  if (misScoped > 0) {
    throw new DreamImportError();
  }
  const result = handle.sqlite
    .prepare(
      `DELETE FROM "dream_links"
        WHERE "id" IN (
          SELECT l."id" FROM "dream_links" l
            JOIN "dreams" d ON d."id" = l."dream_id"
            LEFT JOIN "goals" g
              ON l."target_type" = 'goal' AND g."id" = l."target_id" AND g."deleted_at" is null
            LEFT JOIN "projects" p
              ON l."target_type" = 'project' AND p."id" = l."target_id" AND p."deleted_at" is null
            LEFT JOIN "travel_trips" t
              ON l."target_type" = 'travel_trip' AND t."id" = l."target_id"
                 AND t."deleted_at" is null
            LEFT JOIN "travel_places" tp
              ON l."target_type" = 'travel_place' AND tp."id" = l."target_id"
                 AND tp."deleted_at" is null
           WHERE NOT (
             (l."target_type" = 'goal' AND g."id" is not null AND g."user_id" = l."user_id")
             OR (l."target_type" = 'travel_place' AND tp."id" is not null
                 AND tp."user_id" = l."user_id")
             OR (l."target_type" = 'project' AND p."id" is not null
                 AND ((d."cupola_id" is null AND p."user_id" = d."user_id")
                      OR (d."cupola_id" is not null AND p."cupola_id" = d."cupola_id")))
             OR (l."target_type" = 'travel_trip' AND t."id" is not null
                 AND ((d."cupola_id" is null AND t."user_id" = d."user_id")
                      OR (d."cupola_id" is not null AND t."cupola_id" = d."cupola_id")))
           )
        )`,
    )
    .run();
  return { droppedLinks: result.changes };
}

export interface TodayImportSettlement {
  detachedJournalDays: number;
  detachedWeeklyReviews: number;
  droppedSpecialPages: number;
  droppedTaskFocus: number;
}

export function settleTodayImport(handle: DatabaseHandle): TodayImportSettlement {
  const detachedJournalDays = handle.sqlite
    .prepare(
      `UPDATE "journal_days" SET "page_id" = null
          WHERE "page_id" is not null
            AND NOT EXISTS (SELECT 1 FROM "pages" p WHERE p."id" = "journal_days"."page_id")`,
    )
    .run().changes;
  const detachedWeeklyReviews = handle.sqlite
    .prepare(
      `UPDATE "weekly_reviews" SET "page_id" = null
          WHERE "page_id" is not null
            AND NOT EXISTS (SELECT 1 FROM "pages" p WHERE p."id" = "weekly_reviews"."page_id")`,
    )
    .run().changes;
  const droppedSpecialPages = handle.sqlite
    .prepare(
      `DELETE FROM "special_pages"
          WHERE NOT EXISTS (SELECT 1 FROM "pages" p WHERE p."id" = "special_pages"."page_id")`,
    )
    .run().changes;
  const droppedTaskFocus = handle.sqlite
    .prepare(
      `DELETE FROM "task_focus"
          WHERE NOT EXISTS (SELECT 1 FROM "tasks" t WHERE t."id" = "task_focus"."task_id")`,
    )
    .run().changes;
  return {
    detachedJournalDays,
    detachedWeeklyReviews,
    droppedSpecialPages,
    droppedTaskFocus,
  };
}

function readName(row: unknown): string {
  const value: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'name') : null;
  if (typeof value !== 'string') {
    throw new Error('Linha inesperada ao listar o schema');
  }
  return value;
}

const DERIVED_TABLES: ReadonlySet<string> = new Set(['search_docs']);
const NOT_EXPORTED_TABLES: ReadonlySet<string> = new Set([
  'weather_cache',
  'mcp_clients',
  'mcp_approvals',
  'mcp_access_log',
]);

export function listTables(handle: DatabaseHandle): string[] {
  return handle.sqlite
    .prepare(
      `SELECT name FROM pragma_table_list
        WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
        ORDER BY name`,
    )
    .all()
    .map(readName)
    .filter(
      (name: string) =>
        name !== MIGRATIONS_TABLE && !DERIVED_TABLES.has(name) && !NOT_EXPORTED_TABLES.has(name),
    );
}

function quoteTable(handle: DatabaseHandle, table: string): string {
  if (!listTables(handle).includes(table)) {
    throw new UnknownTableError();
  }
  return quoteIdentifier(table);
}

function quoteIdentifier(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

function toRow(value: unknown): TableRow {
  if (typeof value !== 'object' || value === null) {
    throw new Error('Linha inesperada ao ler a tabela');
  }
  const row: TableRow = {};
  for (const [column, cell] of Object.entries(value)) {
    row[column] = toSqlValue(cell);
  }
  return row;
}

function toSqlValue(cell: unknown): SqlValue {
  if (cell === null || typeof cell === 'string' || typeof cell === 'number') {
    return cell;
  }
  throw new Error('Tipo de valor não suportado na exportação');
}

export function dumpTable(handle: DatabaseHandle, table: string): TableRow[] {
  const quoted = quoteTable(handle, table);
  return handle.sqlite.prepare(`SELECT * FROM ${quoted} ORDER BY rowid`).all().map(toRow);
}

export function loadTable(
  handle: DatabaseHandle,
  table: string,
  rows: readonly TableRow[],
): { inserted: number } {
  const quoted = quoteTable(handle, table);
  const columns = new Set(
    handle.sqlite.prepare('SELECT name FROM pragma_table_info(?)').all(table).map(readName),
  );

  if (DREAM_IMPORT_TABLES.includes(table)) {
    validateDreamImportRows(table, rows);
  }

  const insertAll = handle.sqlite.transaction(() => {
    for (const row of rows) {
      const names = Object.keys(row);
      if (names.length === 0 || names.some((name) => !columns.has(name))) {
        throw new Error('Linha com coluna desconhecida para a tabela de destino');
      }
      const sql = `INSERT INTO ${quoted} (${names.map(quoteIdentifier).join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')})`;
      handle.sqlite.prepare(sql).run(...names.map((name) => toSqlValue(row[name])));
    }
    if (table === 'travel_checklist_items' || table === 'travel_checklists') {
      recalculateTravelChecklistCounts(handle);
    }
  });
  insertAll();
  return { inserted: rows.length };
}

export function recalculateTravelChecklistCounts(handle: DatabaseHandle): void {
  handle.sqlite
    .prepare(
      `UPDATE "travel_checklists" SET
         "checked_count" = (
           SELECT count(*) FROM "travel_checklist_items" i
            WHERE i."checklist_id" = "travel_checklists"."id" AND i."deleted_at" is null
              AND i."checked" = 1
         ),
         "item_count" = (
           SELECT count(*) FROM "travel_checklist_items" i
            WHERE i."checklist_id" = "travel_checklists"."id" AND i."deleted_at" is null
         )
       WHERE "deleted_at" is null`,
    )
    .run();
}
