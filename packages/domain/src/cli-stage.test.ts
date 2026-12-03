import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import type * as FsPromises from 'node:fs/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, newVault, openVault, PASSWORD, TEST_KDF } from './test-helpers.ts';

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof FsPromises>();
  return {
    ...actual,
    rename: async (from: string, to: string) => {
      if (to.includes('_antes-da-restauracao')) {
        const dataDir = path.dirname(from);
        for (const entry of readdirSync(dataDir)) {
          if (entry.startsWith('.restauracao-')) {
            rmSync(path.join(dataDir, entry), { recursive: true, force: true });
          }
        }
      }
      return actual.rename(from, to);
    },
  };
});

const { restoreBackup } = await import('./cli.ts');

afterEach(cleanup);

describe('restoreBackup quando a pasta de preparo some no meio', () => {
  it('falha e devolve os dados atuais em vez de responder sucesso sem instalar o backup', async () => {
    const env = await openVault();
    env.vault.services.tags.create(env.ctx, { name: 'Dado atual' });
    const backup = await env.vault.services.backups.create(env.ctx, 'manual');
    env.vault.services.tags.create(env.ctx, { name: 'Depois do backup' });
    env.vault.close();

    await expect(
      restoreBackup({
        dataDir: env.dataDir,
        backupDir: backup.path,
        password: PASSWORD,
        testKdf: TEST_KDF,
        now: env.clock.now,
      }),
    ).rejects.toThrow();

    expect(existsSync(path.join(env.dataDir, 'keystore.json'))).toBe(true);
    expect(existsSync(path.join(env.dataDir, 'cupula.db'))).toBe(true);
    const reopened = newVault(env.dataDir, env.clock);
    const grant = await reopened.login(PASSWORD);
    const names = reopened.services.tags
      .list(reopened.ctx(grant, 'r'))
      .items.map((tag) => tag.name);
    reopened.close();
    expect(names).toContain('Depois do backup');
  });
});
