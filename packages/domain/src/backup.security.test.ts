// Testes de segurança que REPRODUZEM achados da auditoria da fase 0 (docs/seguranca/fase-0.md).
// Estão marcados com `it.fails`: hoje o ataque funciona, então a asserção de segurança falha
// e o Vitest conta como "passou". Quem corrigir remove o `.fails`.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { newId } from '@cupula/db';
import { importExport } from './cli.ts';
import { ValidationError } from './errors.ts';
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
  it.fails(
    'recusa caminho UNC (\\\\host\\share), que faria o backup sair por SMB para outra máquina',
    async () => {
      const env = await openVault();
      const unc = '\\\\atacante.example\\share';
      expect(() => env.vault.services.settings.patch(env.ctx, { backup: { dir: unc } })).toThrow(
        ValidationError,
      );
    },
  );

  it.fails('recusa caminho com caractere NUL ou de controle', async () => {
    const env = await openVault();
    expect(() =>
      env.vault.services.settings.patch(env.ctx, { backup: { dir: 'C:\\a\u0000b' } }),
    ).toThrow(ValidationError);
  });
});

describe('SEG-0-03: exportação hostil faz a limpeza de backups apagar pasta arbitrária', () => {
  it.fails(
    'a limpeza (prune) não apaga pasta fora da raiz de backups vinda de um data.json importado',
    async () => {
      // Pasta da vítima: qualquer pasta do usuário que tenha um manifest.json (comum em projetos web).
      const victim = tempDir();
      writeFileSync(path.join(victim, 'manifest.json'), '{}');
      writeFileSync(path.join(victim, 'importante.txt'), 'trabalho de anos');

      // 1) Uma exportação legítima...
      const env = await openVault();
      const exported = await env.vault.services.exporter.exportAll(env.ctx);
      const dataFile = path.join(exported.path, 'data.json');
      const data = JSON.parse(readFileSync(dataFile, 'utf8'));
      const userId: string = data.tables.users[0].id;

      // 2) ...adulterada: 15 linhas "auto" em `backups`; a mais antiga aponta para a vítima.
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

      // 3) Importação em pasta nova e uso normal: o backup diário chama `prune` (mantém 14).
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
    },
  );
});
