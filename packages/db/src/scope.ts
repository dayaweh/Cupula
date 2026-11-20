import { and, eq, isNull } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

interface SoftDeletable {
  deletedAt: AnySQLiteColumn;
}

interface UserScoped extends SoftDeletable {
  userId: AnySQLiteColumn;
}

export function notDeleted(table: SoftDeletable): SQL {
  return isNull(table.deletedAt);
}

export function scoped(table: UserScoped, userId: string): SQL {
  const condition = and(eq(table.userId, userId), isNull(table.deletedAt));
  if (condition === undefined) {
    throw new Error('Condição de escopo vazia');
  }
  return condition;
}

export function touch(now: number): { updatedAt: number } {
  return { updatedAt: now };
}

export function softDelete(now: number): { deletedAt: number; updatedAt: number } {
  return { deletedAt: now, updatedAt: now };
}

export function restore(now: number): { deletedAt: null; updatedAt: number } {
  return { deletedAt: null, updatedAt: now };
}
