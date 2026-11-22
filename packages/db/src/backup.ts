import { randomBytes } from 'node:crypto';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { DatabaseKeyError, openRawDatabase } from './open.ts';
import type { DatabaseHandle } from './open.ts';

export class BackupDestinationExistsError extends Error {
  constructor() {
    super('O arquivo de destino do backup já existe; nenhum arquivo foi sobrescrito.');
    this.name = 'BackupDestinationExistsError';
  }
}

/**
 * `sqlite.backup()` abre o destino sem chave, e o SQLite3MC recusa copiar de banco cifrado
 * para destino em claro; `VACUUM INTO` copia numa transação só e grava o destino cifrado.
 */
export function backupDatabase(handle: DatabaseHandle, destPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tempPath = `${destPath}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      if (existsSync(destPath)) {
        throw new BackupDestinationExistsError();
      }
      handle.sqlite.prepare('VACUUM INTO ?').run(tempPath);
      if (existsSync(destPath)) {
        throw new BackupDestinationExistsError();
      }
      renameSync(tempPath, destPath);
      resolve();
    } catch (error) {
      rmSync(tempPath, { force: true });
      reject(error instanceof Error ? error : new Error('Falha ao copiar o banco.'));
    }
  });
}

export interface VerifyResult {
  ok: boolean;
  detail: string;
}

function firstColumn(row: unknown): string {
  if (typeof row === 'object' && row !== null) {
    const value: unknown = Object.values(row)[0];
    if (typeof value === 'string') {
      return value;
    }
  }
  return '';
}

export function verifyDatabaseFile(path: string, key: Buffer): VerifyResult {
  let sqlite;
  try {
    sqlite = openRawDatabase(path, key, { readonly: true });
  } catch (error) {
    if (error instanceof DatabaseKeyError && error.reason === 'format') {
      throw error;
    }
    if (error instanceof DatabaseKeyError) {
      return { ok: false, detail: 'chave incorreta ou arquivo que não é um banco válido' };
    }
    return { ok: false, detail: 'não foi possível abrir o arquivo' };
  }

  try {
    const lines = sqlite.prepare('PRAGMA integrity_check').all().map(firstColumn);
    const ok = lines.length === 1 && lines[0] === 'ok';
    return { ok, detail: ok ? 'ok' : lines.join('; ') };
  } catch {
    return { ok: false, detail: 'falha ao executar a verificação de integridade' };
  } finally {
    sqlite.close();
  }
}
