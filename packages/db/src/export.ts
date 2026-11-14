import { MIGRATIONS_TABLE } from './migrate.ts';
import type { DatabaseHandle } from './open.ts';

/** Valores que o schema guarda e que cabem em JSON sem perda. */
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

/** Tabelas derivadas: o conteúdo é refeito a partir das demais e não faz parte da exportação. */
const DERIVED_TABLES: ReadonlySet<string> = new Set(['search_docs']);

/**
 * Tabelas de dados, em ordem alfabética. Ficam de fora as internas do SQLite, a tabela
 * virtual de busca com suas tabelas de apoio (o índice é reconstruído a partir dos dados),
 * o mapa do índice e o controle de migrações.
 */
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

/**
 * Identificador não aceita parâmetro vinculado. O nome só é usado depois de bater
 * exatamente com um nome existente no banco, e ainda assim vai entre aspas.
 */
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

/** Todas as linhas da tabela, inclusive as excluídas logicamente, com os valores como estão no banco. */
export function dumpTable(handle: DatabaseHandle, table: string): TableRow[] {
  const quoted = quoteTable(handle, table);
  return handle.sqlite.prepare(`SELECT * FROM ${quoted} ORDER BY rowid`).all().map(toRow);
}

/**
 * Insere as linhas em uma transação. As tabelas têm chaves estrangeiras entre si: quem
 * importa o banco inteiro deve envolver as chamadas em uma transação com
 * `PRAGMA defer_foreign_keys = ON`, para a ordem das tabelas não importar.
 */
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
      // Os nomes de coluna já foram conferidos contra o schema real; os valores vão vinculados.
      const sql = `INSERT INTO ${quoted} (${names.map(quoteIdentifier).join(', ')}) VALUES (${names
        .map(() => '?')
        .join(', ')})`;
      handle.sqlite.prepare(sql).run(...names.map((name) => toSqlValue(row[name])));
    }
  });
  insertAll();
  return { inserted: rows.length };
}
