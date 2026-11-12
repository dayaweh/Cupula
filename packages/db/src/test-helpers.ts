import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from './migrate.ts';
import { openDatabase } from './open.ts';
import type { DatabaseHandle } from './open.ts';
import { users } from './schema/index.ts';

export function randomKey(): Buffer {
  return randomBytes(32);
}

/** Banco em memória, sem cifra e ainda sem migrações. Só para testes. */
export function openEmptyMemoryDatabase(): DatabaseHandle {
  return openDatabase({ path: ':memory:', key: randomKey(), allowUnencryptedMemory: true });
}

/** Banco em memória já migrado. */
export function openMemoryDatabase(): DatabaseHandle {
  const handle = openEmptyMemoryDatabase();
  migrate(handle);
  return handle;
}

export function createTempDir(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'cupula-db-'));
  return {
    dir,
    cleanup: () => {
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

export function insertUser(handle: DatabaseHandle, name = 'Teste'): string {
  const now = Date.now();
  const [row] = handle.db
    .insert(users)
    .values({ displayName: name, createdAt: now, updatedAt: now })
    .returning({ id: users.id })
    .all();
  if (row === undefined) {
    throw new Error('Usuário de teste não foi criado');
  }
  return row.id;
}
