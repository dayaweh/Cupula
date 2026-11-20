import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { check, integer, text } from 'drizzle-orm/sqlite-core';
import { newId } from '../id.ts';

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export function coreColumns() {
  return {
    id: text('id').primaryKey().$defaultFn(newId),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  };
}

export const notDeletedSql: SQL = sql`"deleted_at" is null`;

/**
 * `CHECK` de enumeração. DDL não aceita parâmetros, então os valores entram literais;
 * eles vêm sempre de listas constantes deste pacote e o formato é conferido aqui
 * para que nenhum valor com aspas chegue ao SQL.
 */
export function enumCheck(name: string, columnName: string, values: readonly string[]) {
  for (const value of values) {
    if (!/^[a-z][a-z_]*$/.test(value)) {
      throw new Error(`Valor de enumeração inválido em ${name}`);
    }
  }
  const list = values.map((value) => `'${value}'`).join(', ');
  return check(name, sql`${sql.identifier(columnName)} in (${sql.raw(list)})`);
}
