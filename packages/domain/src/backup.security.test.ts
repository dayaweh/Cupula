import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { newId } from '@cupula/db';
import { importExport } from './cli.ts';
import { ValidationError } from './errors.ts';
import { exportDataSchema } from './services/exporter.ts';
import {
  cleanup,
  createClock,
  newVault,
  openVault,
  PASSWORD,
  tempDir,
  TEST_KDF,
} from './test-helpers.ts';

afterEach(cleanup);

describe('SEG-0-02: pasta de backup aceita destinos perigosos', () => {
  it('recusa caminho UNC (\\\\host\\share), que faria o backup sair por SMB para outra máquina', async () => {
    const env = await openVault();
    const unc = '\\\\atacante.example\\share';
    expect(() => env.vault.services.settings.patch(env.ctx, { backup: { dir: unc } })).toThrow(
      ValidationError,
    );
  });

  it('recusa caminho com caractere NUL ou de controle', async () => {
    const env = await openVault();
    expect(() =>
      env.vault.services.settings.patch(env.ctx, { backup: { dir: 'C:\\a\u0000b' } }),
    ).toThrow(ValidationError);
  });
});

describe('SEG-0-03: exportação hostil faz a limpeza de backups apagar pasta arbitrária', () => {
  it('a limpeza (prune) não apaga pasta fora da raiz de backups vinda de um data.json importado', async () => {
    const victim = tempDir();
    writeFileSync(path.join(victim, 'manifest.json'), '{}');
    writeFileSync(path.join(victim, 'importante.txt'), 'trabalho de anos');

    const env = await openVault();
    const exported = await env.vault.services.exporter.exportAll(env.ctx);
    const dataFile = path.join(exported.path, 'data.json');
    const data = exportDataSchema.parse(JSON.parse(readFileSync(dataFile, 'utf8')));
    const userId = String(data.tables.users?.[0]?.id);

    data.tables.backups = Array.from({ length: 15 }, (_, i) => ({
      id: newId(),
      user_id: userId,
      created_at: 1_000 + i,
      updated_at: 1_000 + i,
      deleted_at: null,
      path: i === 0 ? victim : path.join(victim, `inexistente-${i}`),
      size: 0,
      sha256: '0'.repeat(64),
      kind: 'auto',
      verified_at: null,
    }));
    writeFileSync(dataFile, JSON.stringify(data));

    const target = tempDir();
    mkdirSync(target, { recursive: true });
    await importExport({
      dataDir: target,
      exportDir: exported.path,
      password: PASSWORD,
      testKdf: TEST_KDF,
    });
    const vault = newVault(target, createClock());
    const grant = await vault.login(PASSWORD);
    await vault.services.backups.prune(vault.ctx(grant, 'seg'));

    expect(existsSync(path.join(victim, 'importante.txt'))).toBe(true);
  });
});
