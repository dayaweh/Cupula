import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from './migrate.ts';
import { DatabaseKeyError, openDatabase, UnencryptedMemoryDatabaseError } from './open.ts';
import { createTempDir, randomKey } from './test-helpers.ts';

describe('openDatabase', () => {
  let temp: ReturnType<typeof createTempDir>;

  beforeEach(() => {
    temp = createTempDir();
  });

  afterEach(() => {
    temp.cleanup();
  });

  it('grava o arquivo sem o cabeçalho do SQLite em claro', () => {
    const path = join(temp.dir, 'cupula.db');
    const handle = openDatabase({ path, key: randomKey() });
    migrate(handle);
    handle.sqlite.pragma('wal_checkpoint(TRUNCATE)');
    handle.close();

    const content = readFileSync(path);
    expect(content.length).toBeGreaterThan(0);
    expect(content.subarray(0, 16).toString('latin1')).not.toContain('SQLite format 3');
    expect(content.includes(Buffer.from('CREATE TABLE'))).toBe(false);
  });

  it('reabre com a mesma chave e recusa chave errada', () => {
    const path = join(temp.dir, 'cupula.db');
    const key = randomKey();
    const first = openDatabase({ path, key });
    migrate(first);
    first.close();

    const again = openDatabase({ path, key });
    expect(again.sqlite.prepare('SELECT count(*) AS n FROM users').get()).toEqual({ n: 0 });
    again.close();

    expect(() => openDatabase({ path, key: randomKey() })).toThrow(DatabaseKeyError);
  });

  it('não inclui a chave na mensagem de erro', () => {
    const path = join(temp.dir, 'cupula.db');
    const first = openDatabase({ path, key: randomKey() });
    migrate(first);
    first.close();

    const wrong = randomKey();
    let message = '';
    try {
      openDatabase({ path, key: wrong });
    } catch (error) {
      message = error instanceof Error ? `${error.message} ${String(error.stack)}` : '';
    }
    expect(message).not.toBe('');
    expect(message).not.toContain(wrong.toString('hex'));
  });

  it('recusa chave com tamanho errado antes de tocar no arquivo', () => {
    for (const size of [0, 16, 31, 33, 64]) {
      expect(() =>
        openDatabase({ path: join(temp.dir, 'cupula.db'), key: Buffer.alloc(size, 1) }),
      ).toThrow(DatabaseKeyError);
      expect(() =>
        openDatabase({
          path: ':memory:',
          key: Buffer.alloc(size, 1),
          allowUnencryptedMemory: true,
        }),
      ).toThrow(DatabaseKeyError);
    }
    expect(existsSync(join(temp.dir, 'cupula.db'))).toBe(false);
  });

  it('aplica os pragmas de operação', () => {
    const handle = openDatabase({ path: join(temp.dir, 'cupula.db'), key: randomKey() });
    expect(handle.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(handle.sqlite.pragma('foreign_keys', { simple: true })).toBe(1);
    expect(handle.sqlite.pragma('busy_timeout', { simple: true })).toBe(5000);
    // 1 = NORMAL
    expect(handle.sqlite.pragma('synchronous', { simple: true })).toBe(1);
    handle.close();
    // Fechar duas vezes não pode lançar.
    handle.close();
  });

  it('abre banco em memória só com a opção explícita', () => {
    const handle = openDatabase({
      path: ':memory:',
      key: randomKey(),
      allowUnencryptedMemory: true,
    });
    expect(migrate(handle).applied).toBeGreaterThan(0);
    handle.close();
  });

  it('recusa banco em memória sem a opção explícita', () => {
    expect(() => openDatabase({ path: ':memory:', key: randomKey() })).toThrow(
      UnencryptedMemoryDatabaseError,
    );
    expect(() =>
      openDatabase({ path: ':memory:', key: randomKey(), allowUnencryptedMemory: false }),
    ).toThrow(UnencryptedMemoryDatabaseError);
  });

  it('a opção de memória não tira a cifra de um banco em arquivo', () => {
    const path = join(temp.dir, 'cupula.db');
    const handle = openDatabase({ path, key: randomKey(), allowUnencryptedMemory: true });
    migrate(handle);
    handle.sqlite.pragma('wal_checkpoint(TRUNCATE)');
    handle.close();
    expect(readFileSync(path).subarray(0, 16).toString('latin1')).not.toContain('SQLite format 3');
  });
});
