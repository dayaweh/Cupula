import { fileURLToPath } from 'node:url';
import { migrate as drizzleMigrate } from 'drizzle-orm/better-sqlite3/migrator';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { DatabaseHandle } from './open.ts';

/** Pasta das migrações, exposta para testes que precisam aplicar só um prefixo delas. */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../drizzle', import.meta.url));

/** Tabela de controle criada pelo migrador do Drizzle. */
export const MIGRATIONS_TABLE = '__drizzle_migrations';

function readNumber(row: unknown, column: string): number | undefined {
  if (typeof row !== 'object' || row === null || !(column in row)) {
    return undefined;
  }
  const value: unknown = Reflect.get(row, column);
  return typeof value === 'number' ? value : undefined;
}

/**
 * Conta as migrações ainda não aplicadas, pelo mesmo critério do migrador do Drizzle:
 * são pendentes as que têm carimbo maior que o da última registrada no banco.
 */
function countPending(handle: DatabaseHandle): number {
  const migrations = readMigrationFiles({ migrationsFolder: MIGRATIONS_FOLDER });

  const tableExists = handle.sqlite
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(MIGRATIONS_TABLE);
  if (tableExists === undefined) {
    return migrations.length;
  }

  const last = readNumber(
    handle.sqlite
      .prepare('SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1')
      .get(),
    'created_at',
  );
  if (last === undefined) {
    return migrations.length;
  }
  return migrations.filter((migration) => migration.folderMillis > last).length;
}

export function hasPendingMigrations(handle: DatabaseHandle): boolean {
  return countPending(handle) > 0;
}

export function migrate(handle: DatabaseHandle): { applied: number } {
  const pending = countPending(handle);
  if (pending > 0) {
    drizzleMigrate(handle.db, { migrationsFolder: MIGRATIONS_FOLDER });
  }
  return { applied: pending };
}
