import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import {
  copyFile,
  link,
  lstat,
  mkdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import { BACKUP_KINDS } from '@cupula/contracts';
import type { BackupKind } from '@cupula/contracts';
import { backupDatabase } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import type { FileStore } from '@cupula/storage';
import { blobRelativePath, DB_FILE, KEYSTORE_FILE } from './paths.ts';
import { folderStamp } from './time.ts';

export const MANIFEST_FILE = 'manifest.json';
/** Nome de pasta que o servidor dá a um backup: `AAAAMMDD-HHMMSS`, com `-N` se repetir. */
export const BACKUP_FOLDER_NAME = /^\d{8}-\d{6}(-\d{1,3})?$/;

// Lista fechada do que pode aparecer em um manifesto: nada de caminho livre.
const ITEM_PATH_PATTERN =
  /^(cupula\.db|keystore\.json|files\/[0-9a-f]{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

const manifestSchema = z.strictObject({
  format: z.literal('cupula-backup'),
  version: z.literal(1),
  createdAt: z.int().min(0),
  kind: z.enum(BACKUP_KINDS),
  items: z
    .array(
      z.strictObject({
        path: z.string().regex(ITEM_PATH_PATTERN),
        size: z.int().min(0),
        sha256: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .max(5_000_000),
});
export type BackupManifest = z.infer<typeof manifestSchema>;

export async function hashFile(filePath: string): Promise<{ sha256: string; size: number }> {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(filePath)) {
    if (!Buffer.isBuffer(chunk)) {
      throw new TypeError('Leitura inesperada ao calcular o resumo do arquivo.');
    }
    hash.update(chunk);
    size += chunk.length;
  }
  return { sha256: hash.digest('hex'), size };
}

export interface WriteBackupOptions {
  readonly handle: DatabaseHandle;
  readonly dataDir: string;
  readonly fileStore: FileStore;
  /** Pasta raiz dos backups; a subpasta com o carimbo é sempre montada aqui dentro. */
  readonly root: string;
  readonly kind: BackupKind;
  readonly now: number;
}

export interface WrittenBackup {
  readonly dir: string;
  /** Soma dos tamanhos dos itens. */
  readonly size: number;
  /** SHA-256 do manifesto. */
  readonly sha256: string;
}

/** Ligação física quando o destino está no mesmo disco; cópia quando não der. */
async function linkOrCopy(source: string, target: string): Promise<void> {
  try {
    await link(source, target);
  } catch {
    await copyFile(source, target);
  }
}

function freeFinalDir(root: string, stamp: string): string {
  for (let attempt = 1; attempt < 1000; attempt += 1) {
    const candidate = path.join(root, attempt === 1 ? stamp : `${stamp}-${attempt}`);
    if (!existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error('Não foi possível escolher um nome de pasta para o backup.');
}

/** O nome já foi tomado entre a conferência e o `rename` (REV-0-31). */
function isNameTaken(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code: unknown = Reflect.get(error, 'code');
  return code === 'EEXIST' || code === 'ENOTEMPTY' || code === 'EPERM';
}

/**
 * Renomeia a pasta provisória para o primeiro nome de carimbo livre. Se outro backup
 * tomar o nome entre a conferência e o `rename`, tenta o próximo sufixo em vez de falhar.
 */
async function renameIntoFreeDir(partial: string, root: string, stamp: string): Promise<string> {
  for (let attempt = 0; attempt < 999; attempt += 1) {
    const dir = freeFinalDir(root, stamp);
    try {
      await rename(partial, dir);
      return dir;
    } catch (error) {
      if (!isNameTaken(error)) {
        throw error;
      }
    }
  }
  throw new Error('Não foi possível escolher um nome de pasta para o backup.');
}

/**
 * Monta `<root>/<carimbo>/` com a cópia do banco, o cofre de chaves, os blobs e o
 * manifesto. Tudo é escrito em uma pasta provisória e renomeado no fim: uma pasta com
 * carimbo no nome é sempre um backup completo.
 */
export async function writeBackupFolder(options: WriteBackupOptions): Promise<WrittenBackup> {
  const { handle, dataDir, fileStore, root, kind, now } = options;
  await mkdir(root, { recursive: true });
  const stamp = folderStamp(now);
  const partial = path.join(root, `.${stamp}-${randomBytes(6).toString('hex')}.partial`);
  await mkdir(partial);
  try {
    const relativePaths: string[] = [DB_FILE, KEYSTORE_FILE];
    await backupDatabase(handle, path.join(partial, DB_FILE));
    await copyFile(path.join(dataDir, KEYSTORE_FILE), path.join(partial, KEYSTORE_FILE));

    for await (const key of fileStore.list()) {
      const relative = blobRelativePath(key);
      const target = path.join(partial, relative);
      await mkdir(path.dirname(target), { recursive: true });
      await linkOrCopy(path.join(dataDir, relative), target);
      relativePaths.push(relative);
    }

    const items: BackupManifest['items'] = [];
    for (const relative of relativePaths) {
      items.push({ path: relative, ...(await hashFile(path.join(partial, relative))) });
    }
    const manifest: BackupManifest = {
      format: 'cupula-backup',
      version: 1,
      createdAt: now,
      kind,
      items,
    };
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    await writeFile(path.join(partial, MANIFEST_FILE), manifestText, { flag: 'wx' });

    const dir = await renameIntoFreeDir(partial, root, stamp);
    return {
      dir,
      size: items.reduce((total, item) => total + item.size, 0),
      sha256: createHash('sha256').update(manifestText, 'utf8').digest('hex'),
    };
  } catch (error) {
    await rm(partial, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
}

/** Por que uma pasta não pode ser apagada como backup antigo. Sem caminho: vai para o log. */
export type BackupRemovalRefusal =
  'unexpected_name' | 'outside_root' | 'link' | 'not_a_directory' | 'missing' | 'no_manifest';

/**
 * Decide se `dir` pode ser apagado como backup antigo. Só passa a pasta cujo nome é um
 * carimbo do servidor, que não é ligação simbólica nem junção, e cujo caminho real fica
 * direto dentro do caminho real de uma das raízes de backup. O caminho gravado no banco
 * pode ter vindo de uma importação adulterada e nunca vira `rm` sem essa conferência.
 */
export async function backupRemovalRefusal(
  dir: string,
  roots: readonly string[],
): Promise<BackupRemovalRefusal | null> {
  if (!BACKUP_FOLDER_NAME.test(path.basename(dir))) {
    return 'unexpected_name';
  }
  let real: string;
  try {
    // No Windows o `lstat` também acusa junção como ligação simbólica.
    const info = await lstat(dir);
    if (info.isSymbolicLink()) {
      return 'link';
    }
    if (!info.isDirectory()) {
      return 'not_a_directory';
    }
    real = await realpath(dir);
  } catch {
    return 'missing';
  }
  if (!BACKUP_FOLDER_NAME.test(path.basename(real))) {
    return 'unexpected_name';
  }
  let inside = false;
  for (const root of roots) {
    let realRoot: string;
    try {
      realRoot = await realpath(root);
    } catch {
      continue;
    }
    // Filha direta da raiz: nem a própria raiz nem algo mais fundo.
    if (path.relative(realRoot, path.dirname(real)) === '') {
      inside = true;
      break;
    }
  }
  if (!inside) {
    return 'outside_root';
  }
  if (!existsSync(path.join(real, MANIFEST_FILE))) {
    return 'no_manifest';
  }
  return null;
}

export interface BackupFolderCheck {
  readonly manifest: BackupManifest | null;
  /** Vazio quando tudo confere. Os textos citam só nomes de itens do manifesto. */
  readonly problems: string[];
}

/** Confere o manifesto e o SHA-256 e tamanho de cada item. Não abre o banco. */
export async function checkBackupFolder(dir: string): Promise<BackupFolderCheck> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path.join(dir, MANIFEST_FILE), 'utf8'));
  } catch {
    return { manifest: null, problems: ['manifesto ausente ou ilegível'] };
  }
  const result = manifestSchema.safeParse(parsed);
  if (!result.success) {
    return { manifest: null, problems: ['manifesto com formato inválido'] };
  }
  const manifest = result.data;
  const problems: string[] = [];
  const names = new Set(manifest.items.map((item) => item.path));
  if (names.size !== manifest.items.length) {
    problems.push('manifesto com itens repetidos');
  }
  for (const required of [DB_FILE, KEYSTORE_FILE]) {
    if (!names.has(required)) {
      problems.push(`item obrigatório ausente no manifesto: ${required}`);
    }
  }
  for (const item of manifest.items) {
    try {
      const actual = await hashFile(path.join(dir, item.path));
      if (actual.size !== item.size || actual.sha256 !== item.sha256) {
        problems.push(`conteúdo não confere: ${item.path}`);
      }
    } catch {
      problems.push(`item ausente ou ilegível: ${item.path}`);
    }
  }
  return { manifest, problems };
}
