import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { backupDatabase, BackupDestinationExistsError, verifyDatabaseFile } from './backup.ts';
import { migrate } from './migrate.ts';
import { DatabaseKeyError, openDatabase } from './open.ts';
import { searchIndex } from './search.ts';
import { createTempDir, insertUser, randomKey } from './test-helpers.ts';

describe('backupDatabase e verifyDatabaseFile', () => {
  let temp: ReturnType<typeof createTempDir>;

  beforeEach(() => {
    temp = createTempDir();
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('gera cópia criptografada que abre com a mesma chave e passa na verificação', async () => {
    const key = randomKey();
    const source = openDatabase({ path: join(temp.dir, 'cupula.db'), key });
    migrate(source);
    const userId = insertUser(source, 'Dona do backup');
    searchIndex.upsert(source, {
      userId,
      entityType: 'note',
      entityId: 'n1',
      title: 'Receita',
      body: 'Bolo de fubá',
    });

    const dest = join(temp.dir, 'copia.db');
    await backupDatabase(source, dest);
    source.close();

    const raw = readFileSync(dest);
    expect(raw.subarray(0, 16).toString('latin1')).not.toContain('SQLite format 3');
    expect(raw.includes(Buffer.from('Dona do backup'))).toBe(false);

    expect(verifyDatabaseFile(dest, key)).toEqual({ ok: true, detail: 'ok' });

    const copy = openDatabase({ path: dest, key });
    expect(copy.sqlite.prepare('SELECT display_name FROM users').pluck().all()).toEqual([
      'Dona do backup',
    ]);
    expect(searchIndex.query(copy, { userId, q: 'fuba', limit: 5 })).toHaveLength(1);
    copy.close();
  });

  it('não sobrescreve um arquivo de destino existente', async () => {
    const source = openDatabase({ path: join(temp.dir, 'cupula.db'), key: randomKey() });
    migrate(source);
    const dest = join(temp.dir, 'copia.db');
    writeFileSync(dest, 'conteúdo anterior');
    await expect(backupDatabase(source, dest)).rejects.toThrow(BackupDestinationExistsError);
    source.close();
    expect(readFileSync(dest, 'utf8')).toBe('conteúdo anterior');
    // Nenhum temporário fica para trás.
    expect(readdirSync(temp.dir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('grava em arquivo temporário e não deixa resto no sucesso nem na falha', async () => {
    const source = openDatabase({ path: join(temp.dir, 'cupula.db'), key: randomKey() });
    migrate(source);

    const dest = join(temp.dir, 'copia.db');
    await backupDatabase(source, dest);
    expect(readdirSync(temp.dir).filter((name) => name.startsWith('copia.db'))).toEqual([
      'copia.db',
    ]);

    // Pasta de destino inexistente: a cópia falha e não sobra nem o nome final nem temporário.
    const missing = join(temp.dir, 'nao-existe', 'copia.db');
    await expect(backupDatabase(source, missing)).rejects.toThrow();
    source.close();
    expect(existsSync(missing)).toBe(false);
    expect(readdirSync(temp.dir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('falha com chave errada, arquivo corrompido ou inexistente', async () => {
    const key = randomKey();
    const source = openDatabase({ path: join(temp.dir, 'cupula.db'), key });
    migrate(source);
    const dest = join(temp.dir, 'copia.db');
    await backupDatabase(source, dest);
    source.close();

    expect(verifyDatabaseFile(dest, randomKey()).ok).toBe(false);
    expect(() => openDatabase({ path: dest, key: randomKey() })).toThrow(DatabaseKeyError);

    const garbage = join(temp.dir, 'lixo.db');
    writeFileSync(garbage, Buffer.alloc(8192, 7));
    expect(verifyDatabaseFile(garbage, key).ok).toBe(false);

    expect(verifyDatabaseFile(join(temp.dir, 'nao-existe.db'), key).ok).toBe(false);
    expect(() => verifyDatabaseFile(dest, Buffer.alloc(8))).toThrow(DatabaseKeyError);
  });
});
