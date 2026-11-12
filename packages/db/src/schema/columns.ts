import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { check, integer, text } from 'drizzle-orm/sqlite-core';
import { newId } from '../id.ts';

export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

/** Colunas comuns a todas as tabelas, sem `user_id` (a tabela `users` usa só estas). */
export function coreColumns() {
  return {
    id: text('id').primaryKey().$defaultFn(newId),
    // Sem valor padrão de propósito: quem grava passa o relógio do contexto (`ctx.now()`),
    // o que mantém os testes de domínio determinísticos.
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
    deletedAt: integer('deleted_at'),
  };
}

/**
 * Condição dos índices únicos parciais: linhas excluídas logicamente saem do índice,
 * o que permite recriar algo que foi excluído. Fica sem o nome da tabela para valer
 * em qualquer tabela.
 */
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
