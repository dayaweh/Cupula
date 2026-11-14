import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { hashFile, MANIFEST_FILE } from './backup-folder.ts';
import { restoreBackup } from './cli.ts';
import { IntegrityError } from './errors.ts';
import { cleanup, newVault, openVault, PASSWORD, tempDir, TEST_KDF } from './test-helpers.ts';

afterEach(cleanup);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function listRecursive(dir: string): string[] {
  return readdirSync(dir, { recursive: true })
    .map((entry) => String(entry).replaceAll('\\', '/'))
    .sort();
}

/** Corrompe o banco do backup e reescreve o manifesto para o SHA-256 continuar coerente. */
async function corruptDatabase(backupDir: string): Promise<void> {
  const dbPath = path.join(backupDir, 'cupula.db');
  const bytes = readFileSync(dbPath);
  // Mantém o sal do SQLCipher (16 primeiros bytes) e destrói a primeira página cifrada.
  bytes.fill(0xff, 16, Math.min(bytes.length, 4096));
  writeFileSync(dbPath, bytes);

  const manifestPath = path.join(backupDir, MANIFEST_FILE);
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, 'utf8'));
  if (!isRecord(parsed) || !Array.isArray(parsed.items)) {
    throw new Error('Manifesto de teste inválido.');
  }
  const actual = await hashFile(dbPath);
  const items: unknown[] = parsed.items;
  for (const [index, entry] of items.entries()) {
    if (isRecord(entry) && entry.path === 'cupula.db') {
      items[index] = { ...entry, size: actual.size, sha256: actual.sha256 };
    }
  }
  parsed.items = items;
  writeFileSync(manifestPath, `${JSON.stringify(parsed, null, 2)}\n`);
}

describe('restoreBackup com conferência de integridade', () => {
  it('restaura um backup íntegro depois de abrir o banco com a senha', async () => {
    const env = await openVault();
    const tag = env.vault.services.tags.create(env.ctx, { name: 'Antes do backup' });
    const backup = await env.vault.services.backups.create(env.ctx, 'manual');
    env.vault.close();

    const targetDir = tempDir();
    const result = await restoreBackup({
      dataDir: targetDir,
      backupDir: backup.path,
      password: PASSWORD,
      testKdf: TEST_KDF,
      now: env.clock.now,
    });
    expect(result).toEqual({ preservedDir: null, items: 2 });

    const restored = newVault(targetDir, env.clock);
    expect(restored.state).toBe('sealed');
    const grant = await restored.login(PASSWORD);
    expect(restored.services.tags.list(restored.ctx(grant, 'r')).items).toMatchObject([
      { id: tag.id, name: 'Antes do backup' },
    ]);
  });

  it('recusa banco corrompido com manifesto coerente e não toca nos dados atuais', async () => {
    const env = await openVault();
    env.vault.services.tags.create(env.ctx, { name: 'Dado que fica' });
    const backup = await env.vault.services.backups.create(env.ctx, 'manual');
    env.vault.close();
    await corruptDatabase(backup.path);

    // O manifesto e os SHA-256 estão coerentes; só a integridade interna do banco falha.
    const dbBefore = readFileSync(path.join(env.dataDir, 'cupula.db'));
    const listingBefore = listRecursive(env.dataDir);

    await expect(
      restoreBackup({
        dataDir: env.dataDir,
        backupDir: backup.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(IntegrityError);

    expect(readFileSync(path.join(env.dataDir, 'cupula.db')).equals(dbBefore)).toBe(true);
    expect(listRecursive(env.dataDir)).toEqual(listingBefore);

    // O cofre anterior continua abrindo e com o dado de antes.
    const grant = await env.vault.login(PASSWORD);
    expect(env.vault.services.tags.list(env.vault.ctx(grant, 'r')).items).toMatchObject([
      { name: 'Dado que fica' },
    ]);
  });

  it('recusa senha que não abre o cofre do backup sem mexer nos dados', async () => {
    const env = await openVault();
    const backup = await env.vault.services.backups.create(env.ctx, 'manual');
    env.vault.close();

    const dbBefore = readFileSync(path.join(env.dataDir, 'cupula.db'));
    const listingBefore = listRecursive(env.dataDir);

    await expect(
      restoreBackup({
        dataDir: env.dataDir,
        backupDir: backup.path,
        password: 'senha errada de propósito',
        testKdf: TEST_KDF,
      }),
    ).rejects.toBeInstanceOf(IntegrityError);

    expect(readFileSync(path.join(env.dataDir, 'cupula.db')).equals(dbBefore)).toBe(true);
    expect(listRecursive(env.dataDir)).toEqual(listingBefore);
  });
});
