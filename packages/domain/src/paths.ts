import { randomBytes } from 'node:crypto';
import { open, rename, unlink } from 'node:fs/promises';
import path from 'node:path';

export const KEYSTORE_FILE = 'keystore.json';
export const AUTH_STATE_FILE = 'auth-state.json';
export const DB_FILE = 'cupula.db';
export const FILES_DIR = 'files';
export const BACKUPS_DIR = 'backups';
export const EXPORTS_DIR = 'exports';
export const PRESERVED_PREFIX = '_antes-da-restauracao-';

/** Onde o `DiskFileStore` guarda o blob: `files/<2 primeiros caracteres>/<id>`. */
export function blobRelativePath(key: string): string {
  return `${FILES_DIR}/${key.slice(0, 2)}/${key}`;
}

/**
 * Escrita atômica: grava em um temporário na mesma pasta, força a ida ao disco e
 * renomeia. Quem lê vê o arquivo antigo ou o novo, nunca um pela metade.
 */
export async function writeFileAtomic(target: string, content: string): Promise<void> {
  const temp = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${randomBytes(8).toString('hex')}.tmp`,
  );
  try {
    const handle = await open(temp, 'wx', 0o600);
    try {
      await handle.writeFile(content, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temp, target);
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
}
