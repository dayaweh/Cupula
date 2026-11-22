import { MIGRATIONS_TABLE } from './migrate.ts';
import type { DatabaseHandle } from './open.ts';

export type SqlValue = string | number | null;
export type TableRow = Record<string, SqlValue>;

export class UnknownTableError extends Error {
  constructor() {
    super('Tabela desconhecida.');
    this.name = 'UnknownTableError';
  }
}

function readName(row: unknown): string {
  const value: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'name') : null;
  if (typeof value !== 'string') {
    throw new Error('Linha inesperada ao listar o schema');
  }
  return value;
}

const DERIVED_TABLES: ReadonlySet<string> = new Set(['search_docs']);

export function listTables(handle: DatabaseHandle): string[] {
  return handle.sqlite
    .prepare(
      `SELECT name FROM pragma_table_list
        WHERE schema = 'main' AND type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'
        ORDER BY name`,
    )
    .all()
    .map(readName)
    .filter((name: string) => name !== MIGRATIONS_TABLE && !DERIVED_TABLES.has(name));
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
