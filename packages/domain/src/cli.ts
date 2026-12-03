import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import {
  deriveSubkey,
  InvalidKeystoreError,
  InvalidPasswordError,
  parseKeystore,
  unlockKeystore,
  zeroize,
} from '@cupula/crypto';
import type { KdfParams, Keystore } from '@cupula/crypto';
import { verifyDatabaseFile } from '@cupula/db';
import { checkBackupFolder, hashFile } from './backup-folder.ts';
import type { Clock, Logger } from './ctx.ts';
import { IntegrityError, ValidationError } from './errors.ts';
import { RESTORE_STAGE_PREFIX } from './partials.ts';
import { DB_FILE, FILES_DIR, KEYSTORE_FILE, PRESERVED_PREFIX } from './paths.ts';
import { folderStamp } from './time.ts';
import { createCupula } from './vault.ts';
import type { ImportResult } from './vault.ts';

export interface RestoreBackupOptions {
  readonly dataDir: string;
  readonly backupDir: string;
  readonly password?: string;
  readonly now?: Clock;
  readonly testKdf?: KdfParams;
}

export interface RestoreBackupResult {
  readonly preservedDir: string | null;
  readonly items: number;
}

function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function freeDir(base: string): string {
  let candidate = base;
  for (let attempt = 2; existsSync(candidate); attempt += 1) {
    candidate = `${base}-${attempt}`;
  }
  return candidate;
}

async function checkStagedDatabase(
  stageDir: string,
  password: string,
  allowWeakKdfForTests: boolean,
): Promise<void> {
  const parseOptions = allowWeakKdfForTests ? { allowWeakKdfForTests: true } : {};
  let keystore: Keystore;
  try {
    const text = await readFile(path.join(stageDir, KEYSTORE_FILE), 'utf8');
    const parsed: unknown = JSON.parse(text);
    keystore = parseKeystore(parsed, parseOptions);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof InvalidKeystoreError) {
      throw new IntegrityError('O cofre deste backup está inválido. Nada foi alterado.');
    }
    throw error;
  }

  let masterKey: Buffer;
  try {
    masterKey = await unlockKeystore(keystore, password, parseOptions);
  } catch (error) {
    if (error instanceof InvalidPasswordError || error instanceof InvalidKeystoreError) {
      throw new IntegrityError('A senha não abre o cofre deste backup. Nada foi alterado.');
    }
    throw error;
  }

  let dbKey: Buffer;
  try {
    dbKey = deriveSubkey(masterKey, 'db');
  } finally {
    zeroize(masterKey);
  }
  try {
    const result = verifyDatabaseFile(path.join(stageDir, DB_FILE), dbKey);
    if (!result.ok) {
      throw new IntegrityError(
        'O banco deste backup não passou na verificação de integridade. Nada foi alterado.',
        { problems: ['a cópia do banco não passou na verificação de integridade'] },
      );
    }
  } finally {
    zeroize(dbKey);
  }
}

export async function restoreBackup(options: RestoreBackupOptions): Promise<RestoreBackupResult> {
  const dataDir = path.resolve(options.dataDir);
  const backupDir = path.resolve(options.backupDir);
  const now = (options.now ?? Date.now)();

  if (isInside(backupDir, path.join(dataDir, FILES_DIR))) {
    throw new ValidationError('A pasta do backup não pode ficar dentro da pasta de arquivos.');
  }
  const check = await checkBackupFolder(backupDir);
  if (check.manifest === null || check.problems.length > 0) {
    throw new IntegrityError('O backup não passou na verificação. Nada foi alterado.', {
      problems: check.problems,
    });
  }
  const { items } = check.manifest;

  await mkdir(dataDir, { recursive: true });
  const stage = path.join(dataDir, `${RESTORE_STAGE_PREFIX}${randomBytes(6).toString('hex')}`);
  const moved: { from: string; to: string }[] = [];
  let preservedDir: string | null = null;
  try {
    for (const item of items) {
      const target = path.join(stage, item.path);
      await mkdir(path.dirname(target), { recursive: true });
      await copyFile(path.join(backupDir, item.path), target);
      const copied = await hashFile(target);
      if (copied.sha256 !== item.sha256 || copied.size !== item.size) {
        throw new IntegrityError(
          'A cópia do backup saiu diferente do original. Nada foi alterado.',
        );
      }
    }

    if (options.password !== undefined) {
      await checkStagedDatabase(stage, options.password, options.testKdf !== undefined);
    }

    const staged = [KEYSTORE_FILE, DB_FILE, FILES_DIR].filter((name) =>
      existsSync(path.join(stage, name)),
    );
    if (!staged.includes(KEYSTORE_FILE) || !staged.includes(DB_FILE)) {
      throw new IntegrityError(
        'A cópia do backup sumiu antes de entrar no lugar. Nada foi alterado.',
      );
    }

    const current = [KEYSTORE_FILE, DB_FILE, `${DB_FILE}-wal`, `${DB_FILE}-shm`, FILES_DIR].filter(
      (name) => existsSync(path.join(dataDir, name)),
    );
    if (current.length > 0) {
      preservedDir = freeDir(path.join(dataDir, `${PRESERVED_PREFIX}${folderStamp(now)}`));
      await mkdir(preservedDir);
      for (const name of current) {
        const step = { from: path.join(dataDir, name), to: path.join(preservedDir, name) };
        await rename(step.from, step.to);
        moved.push(step);
      }
    }

    for (const name of staged) {
      const step = { from: path.join(stage, name), to: path.join(dataDir, name) };
      await rename(step.from, step.to);
      moved.push(step);
    }
  } catch (error) {
    for (const step of moved.reverse()) {
      await rename(step.to, step.from).catch(() => undefined);
    }
    await rm(stage, { recursive: true, force: true }).catch(() => undefined);
    throw error;
  }
  await rm(stage, { recursive: true, force: true }).catch(() => undefined);
  return { preservedDir, items: items.length };
}

export interface ImportExportOptions {
  readonly dataDir: string;
  readonly exportDir: string;
  readonly password: string;
  readonly now?: Clock;
  readonly logger?: Logger;
  readonly testKdf?: KdfParams;
}

export async function importExport(options: ImportExportOptions): Promise<ImportResult> {
  const vault = createCupula({
    dataDir: options.dataDir,
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.logger === undefined ? {} : { logger: options.logger }),
    ...(options.testKdf === undefined ? {} : { testKdf: options.testKdf }),
  });
  try {
    return await vault.setupFromExport(options.password, path.resolve(options.exportDir));
  } finally {
    vault.close();
  }
}
