import { and, eq, isNull } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

interface SoftDeletable {
  deletedAt: AnySQLiteColumn;
}

interface UserScoped extends SoftDeletable {
  userId: AnySQLiteColumn;
}

/** `deleted_at IS NULL`. Para a tabela `users`, que não tem `user_id`. */
export function notDeleted(table: SoftDeletable): SQL {
  return isNull(table.deletedAt);
}

/**
 * Condição obrigatória de toda leitura: `user_id = ? AND deleted_at IS NULL`.
 * Compor com as demais usando `and(scoped(table, userId), ...)`.
 */
export function scoped(table: UserScoped, userId: string): SQL {
  const condition = and(eq(table.userId, userId), isNull(table.deletedAt));
  if (condition === undefined) {
    throw new Error('Condição de escopo vazia');
  }
  return condition;
}

/** Valores para `.set()` em uma alteração comum. */
export function touch(now: number): { updatedAt: number } {
  return { updatedAt: now };
}

/** Valores para `.set()` na exclusão lógica. */
export function softDelete(now: number): { deletedAt: number; updatedAt: number } {
  return { deletedAt: now, updatedAt: now };
}

/** Valores para `.set()` ao desfazer uma exclusão lógica. */
export function restore(now: number): { deletedAt: null; updatedAt: number } {
  return { deletedAt: null, updatedAt: now };
}
