import { randomBytes } from 'node:crypto';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { DatabaseKeyError, openRawDatabase } from './open.ts';
import type { DatabaseHandle } from './open.ts';

/** O caminho de destino do backup já está ocupado. Nada é sobrescrito. */
export class BackupDestinationExistsError extends Error {
  constructor() {
    super('O arquivo de destino do backup já existe; nenhum arquivo foi sobrescrito.');
    this.name = 'BackupDestinationExistsError';
  }
}

/**
 * Cópia consistente do banco em uso, criptografada com a mesma cifra e a mesma chave.
 *
 * Por que `VACUUM INTO` e não `sqlite.backup()`: nesta biblioteca a API de backup online
 * abre o destino sem chave, e o SQLite3MC recusa copiar de um banco cifrado para um
 * destino em claro ("incompatible source and target databases"). O `VACUUM INTO` lê em
 * uma única transação (retrato consistente), aceita o caminho como parâmetro e já grava
 * o destino cifrado. É síncrono por dentro; a assinatura assíncrona fica para o chamador
 * não depender disso.
 *
 * A cópia é gravada em um arquivo temporário ao lado do destino e renomeada no fim:
 * o nome final nunca aponta para um backup pela metade.
 */
export function backupDatabase(handle: DatabaseHandle, destPath: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tempPath = `${destPath}.${randomBytes(8).toString('hex')}.tmp`;
    try {
      if (existsSync(destPath)) {
        throw new BackupDestinationExistsError();
      }
      handle.sqlite.prepare('VACUUM INTO ?').run(tempPath);
      // Conferência repetida logo antes de renomear: `renameSync` substituiria um
      // arquivo criado enquanto a cópia era gravada.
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

/** Abre a cópia somente para leitura e roda `PRAGMA integrity_check`. Não lança por arquivo ruim. */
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
