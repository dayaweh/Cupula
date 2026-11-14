// Correções da auditoria da fase 0 (docs/seguranca/fase-0.md, "Correções aplicadas").
import { existsSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { backups, newId } from '@cupula/db';
import { validateBackupDir } from './backup-dir.ts';
import { backupRemovalRefusal } from './backup-folder.ts';
import type { Logger } from './ctx.ts';
import { ForbiddenError, UnauthorizedError, ValidationError } from './errors.ts';
import {
  cleanup,
  createClock,
  openVault,
  PASSWORD,
  rawHandle,
  tempDir,
  TEST_KDF,
} from './test-helpers.ts';
import { createCupula } from './vault.ts';

afterEach(cleanup);

const WRONG = 'senha errada de teste';

describe('SEG-0-02: regra da pasta de backup (função pura)', () => {
  it.each([
    ['C:\\Backups\\Cupula', 'C:\\Backups\\Cupula'],
    ['d:/backups/cupula/', 'd:\\backups\\cupula'],
    ['E:\\', 'E:\\'],
    [
      'C:\\Users\\DYAWEH~1\\AppData\\Local\\Temp\\x',
      'C:\\Users\\DYAWEH~1\\AppData\\Local\\Temp\\x',
    ],
    ['C:\\Pasta com espaço\\Cúpula', 'C:\\Pasta com espaço\\Cúpula'],
  ])('Windows aceita %s', (input, expected) => {
    expect(validateBackupDir(input, 'win32')).toBe(expected);
  });

  it.each([
    ['\\\\atacante.example\\share'],
    ['\\\\?\\C:\\Windows\\Temp'],
    ['\\\\.\\C:\\x'],
    ['\\\\.\\PhysicalDrive0'],
    ['//servidor/share'],
    ['\\semdrive'],
    ['\\localhost\\C$\\x'],
    ['C:relativo'],
    ['relativo\\pasta'],
    ['.\\backups'],
    ['C:\\a\\..\\Windows'],
    ['C:\\a\\.\\b'],
    ['C:\\a\u0000b'],
    ['C:\\a\u0007b'],
    ['C:\\a\u202Eb'],
    ['C:\\a\nb'],
    [' C:\\a'],
    ['C:\\a '],
    ['C:\\a\\\\b'],
    ['C:\\CON'],
    ['C:\\x\\nul.txt'],
    ['C:\\x\\Com1'],
    ['C:\\x\\LPT9.log'],
    ['C:\\x\\conout$'],
    ['C:\\x\\arquivo.txt:fluxo'],
    ['C:\\x\\a?b'],
    ['C:\\x\\termina.'],
    [''],
  ])('Windows recusa %j', (input) => {
    expect(() => validateBackupDir(input, 'win32')).toThrow(ValidationError);
  });

  it.each([
    ['/var/backups/cupula', '/var/backups/cupula'],
    ['/mnt/disco/', '/mnt/disco'],
    ['/', '/'],
  ])('POSIX aceita %s', (input, expected) => {
    expect(validateBackupDir(input, 'posix')).toBe(expected);
  });

  it.each([
    ['relativo'],
    ['./x'],
    ['//rede/share'],
    ['/a/../etc'],
    ['/a/./b'],
    ['/a//b'],
    ['/a\u0000b'],
    ['C:\\x'],
  ])('POSIX recusa %j', (input) => {
    expect(() => validateBackupDir(input, 'posix')).toThrow(ValidationError);
  });
});

describe('SEG-0-02 e SEG-0-10: trocar a pasta de backup exige a senha', () => {
  it('o serviço recusa a troca sem reautenticação e aceita repetir a pasta atual', async () => {
    const env = await openVault();
    const dir = tempDir();
    expect(() => env.vault.services.settings.patch(env.ctx, { backup: { dir } })).toThrow(
      ForbiddenError,
    );
    expect(env.vault.services.settings.get(env.ctx).backup.dir).toBeNull();
    // O resto das preferências não pede senha.
    env.vault.services.settings.patch(env.ctx, { theme: 'dark', backup: { keep: 3 } });
    // Voltar ao padrão também é troca de destino.
    expect(() =>
      env.vault.services.settings.patch(env.ctx, { backup: { dir: null } }),
    ).not.toThrow();
  });

  it('updateSettings: sem senha 403, senha errada 401 sem efeito, senha certa grava', async () => {
    const env = await openVault();
    const dir = tempDir();
    const { sessionId } = env.grant;
    await expect(env.vault.updateSettings(env.ctx, sessionId, { backup: { dir } })).rejects.toThrow(
      ForbiddenError,
    );
    await expect(
      env.vault.updateSettings(env.ctx, sessionId, { backup: { dir }, password: WRONG }),
    ).rejects.toThrow(UnauthorizedError);
    expect(env.vault.services.settings.get(env.ctx).backup.dir).toBeNull();

    const saved = await env.vault.updateSettings(env.ctx, sessionId, {
      backup: { dir },
      password: PASSWORD,
    });
    expect(saved.backup.dir).toBe(path.resolve(dir));
    // Mesma pasta de novo: nada a confirmar.
    await env.vault.updateSettings(env.ctx, sessionId, { backup: { dir: saved.backup.dir } });
  });

  it('caminho inválido é recusado antes de conferir a senha (não gasta tentativa)', async () => {
    const env = await openVault();
    for (let attempt = 0; attempt < 8; attempt += 1) {
      await expect(
        env.vault.updateSettings(env.ctx, env.grant.sessionId, {
          backup: { dir: '\\\\atacante.example\\share' },
          password: WRONG,
        }),
      ).rejects.toThrow(ValidationError);
    }
    // Sem nenhuma falha contada, a senha certa passa direto (sem espera do limite).
    await env.vault.confirmPassword(env.grant.sessionId, PASSWORD, 'r');
  });

  it('pasta dentro dos anexos é recusada', async () => {
    const env = await openVault();
    await expect(
      env.vault.updateSettings(env.ctx, env.grant.sessionId, {
        backup: { dir: path.join(env.dataDir, 'files', 'ab') },
        password: PASSWORD,
      }),
    ).rejects.toThrow(ValidationError);
  });

  it('pasta gravada que não passa na regra volta ao padrão na leitura', async () => {
    const env = await openVault();
    const handle = await rawHandle(env.dataDir);
    try {
      handle.sqlite
        .prepare("UPDATE settings SET value_json = ? WHERE key = 'backup'")
        .run(JSON.stringify({ enabled: true, time: '03:00', keep: 14, dir: '\\\\x\\y' }));
      handle.sqlite
        .prepare(
          "INSERT INTO settings (id, user_id, created_at, updated_at, key, value_json) SELECT ?, ?, 1, 1, 'backup', ? WHERE NOT EXISTS (SELECT 1 FROM settings WHERE key = 'backup')",
        )
        .run(
          newId(),
          env.grant.userId,
          JSON.stringify({ enabled: true, time: '03:00', keep: 14, dir: '\\\\x\\y' }),
        );
    } finally {
      handle.close();
    }
    const settings = env.vault.services.settings.get(env.ctx);
    expect(settings.backup.dir).toBeNull();
    expect(settings.backup.keep).toBe(14);
  });
});

describe('SEG-0-10: exportação em claro exige a senha', () => {
  it('senha errada não grava nada; a certa exporta', async () => {
    const env = await openVault();
    await expect(env.vault.exportPlain(env.ctx, env.grant.sessionId, WRONG)).rejects.toThrow(
      UnauthorizedError,
    );
    expect(existsSync(path.join(env.dataDir, 'exports'))).toBe(false);
    const result = await env.vault.exportPlain(env.ctx, env.grant.sessionId, PASSWORD);
    expect(existsSync(path.join(result.path, 'data.json'))).toBe(true);
  });

  it('sessão bloqueada não reautentica', async () => {
    const env = await openVault();
    env.vault.lock(env.grant.sessionId);
    await expect(
      env.vault.exportPlain(env.ctx, env.grant.sessionId, PASSWORD),
    ).rejects.toMatchObject({ code: 'locked' });
  });
});

describe('SEG-0-03: a limpeza só apaga pasta de backup de verdade', () => {
  function stampDir(parent: string, name: string): string {
    const dir = path.join(parent, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, 'manifest.json'), '{}');
    writeFileSync(path.join(dir, 'importante.txt'), 'não apagar');
    return dir;
  }

  it('recusa nome fora do padrão, pasta fora da raiz e junção/ligação', async () => {
    const root = tempDir();
    const victimParent = tempDir();
    const legit = stampDir(root, '20260101-030000');
    const legitRepeated = stampDir(root, '20260101-030000-2');
    const outside = stampDir(victimParent, '20260101-030000');
    const badName = stampDir(root, 'projeto');
    const deep = stampDir(path.join(root, '20260101-030000'), '20260101-040000');
    const link = path.join(root, '20260102-030000');
    symlinkSync(outside, link, 'junction');

    expect(await backupRemovalRefusal(legit, [root])).toBeNull();
    expect(await backupRemovalRefusal(legitRepeated, [root])).toBeNull();
    expect(await backupRemovalRefusal(outside, [root])).toBe('outside_root');
    expect(await backupRemovalRefusal(badName, [root])).toBe('unexpected_name');
    expect(await backupRemovalRefusal(deep, [root])).toBe('outside_root');
    expect(await backupRemovalRefusal(link, [root])).toBe('link');
    expect(await backupRemovalRefusal(root, [root])).toBe('unexpected_name');
    expect(await backupRemovalRefusal(path.join(root, '20990101-000000'), [root])).toBe('missing');
  });

  it('prune com linhas hostis no banco: apaga só o backup real e avisa sem caminho', async () => {
    const logs: { level: string; message: string; fields: Record<string, unknown> }[] = [];
    const capture =
      (level: string): Logger['info'] =>
      (message, fields) => {
        logs.push({ level, message, fields: { ...fields } });
      };
    const logger: Logger = {
      info: capture('info'),
      warn: capture('warn'),
      error: capture('error'),
    };
    const dataDir = tempDir();
    const clock = createClock();
    const vault = createCupula({ dataDir, now: clock.now, logger, testKdf: TEST_KDF });
    try {
      const grant = await vault.setup(PASSWORD);
      const ctx = vault.ctx(grant, 'prune');
      const real = await vault.services.backups.create(ctx, 'auto');
      clock.advance(1_000);
      const victimParent = tempDir();
      const victim = stampDir(victimParent, '20200101-000000');
      const named = stampDir(tempDir(), 'projeto-web');
      const handle = await rawHandle(dataDir);
      try {
        for (const [index, target] of [victim, named].entries()) {
          handle.db
            .insert(backups)
            .values({
              id: newId(),
              userId: grant.userId,
              createdAt: 1_000 + index,
              updatedAt: 1_000 + index,
              path: target,
              size: 0,
              sha256: '0'.repeat(64),
              kind: 'auto',
            })
            .run();
        }
      } finally {
        handle.close();
      }

      // Mantém 0: as três linhas passam do limite.
      const { removed } = await vault.services.backups.prune(ctx, 0);
      expect(removed).toBe(3);
      expect(existsSync(real.path)).toBe(false);
      expect(readdirSync(victim).sort()).toEqual(['importante.txt', 'manifest.json']);
      expect(existsSync(path.join(named, 'importante.txt'))).toBe(true);

      const warnings = logs.filter((line) => line.level === 'warn');
      expect(warnings.map((line) => line.fields.reason).sort()).toEqual([
        'outside_root',
        'unexpected_name',
      ]);
      const serialized = JSON.stringify(warnings);
      expect(serialized).not.toContain(victimParent.replaceAll('\\', '\\\\'));
      expect(serialized).not.toContain('projeto-web');
    } finally {
      vault.close();
    }
  });
});

describe('SEG-0-05: requisição de fundo não renova a sessão', () => {
  it('só consultas de fundo durante o prazo: a sessão bloqueia', async () => {
    const env = await openVault();
    const minutes = env.vault.services.settings.get(env.ctx).autoLockMinutes;
    const step = 40_000;
    for (let elapsed = 0; elapsed < minutes * 60_000; elapsed += step) {
      expect(env.vault.authenticate(env.grant.token, { activity: false }).locked).toBe(false);
      env.clock.advance(step);
    }
    expect(env.vault.authenticate(env.grant.token, { activity: false }).locked).toBe(true);
    // E continua bloqueada para uma requisição comum.
    expect(env.vault.authenticate(env.grant.token).locked).toBe(true);
  });

  it('requisição comum continua renovando', async () => {
    const env = await openVault();
    const minutes = env.vault.services.settings.get(env.ctx).autoLockMinutes;
    for (let elapsed = 0; elapsed < 2 * minutes * 60_000; elapsed += 40_000) {
      expect(env.vault.authenticate(env.grant.token).locked).toBe(false);
      env.clock.advance(40_000);
    }
  });
});

describe('SEG-0-09: falhas de autenticação vão para o log', () => {
  it('login, unlock, troca de senha e reautenticação errados geram warn com contagem', async () => {
    const lines: { level: string; message: string; fields: Record<string, unknown> }[] = [];
    const capture =
      (level: string): Logger['info'] =>
      (message, fields) => {
        lines.push({ level, message, fields: { ...fields } });
      };
    const logger: Logger = {
      info: capture('info'),
      warn: capture('warn'),
      error: capture('error'),
    };
    const clock = createClock();
    const vault = createCupula({ dataDir: tempDir(), now: clock.now, logger, testKdf: TEST_KDF });
    try {
      const grant = await vault.setup(PASSWORD);
      await expect(vault.login(WRONG, { requestId: 'r-login' })).rejects.toThrow();
      await expect(vault.unlock(grant.sessionId, WRONG, 'r-unlock')).rejects.toThrow();
      await expect(
        vault.changePassword(grant.sessionId, WRONG, 'outra senha comprida', 'r-change'),
      ).rejects.toThrow();
      await expect(vault.confirmPassword(grant.sessionId, WRONG, 'r-reauth')).rejects.toThrow();
      // Quinta falha: abre a espera; a sexta é recusada pelo limite.
      await expect(vault.login(WRONG, { requestId: 'r-5' })).rejects.toThrow();
      await expect(vault.login(PASSWORD, { requestId: 'r-6' })).rejects.toMatchObject({
        code: 'rate_limited',
      });

      const warns = lines.filter((line) => line.level === 'warn');
      const failed = warns.filter((line) => line.fields.event === 'auth.failed');
      expect(
        failed.map((line) => [line.fields.action, line.fields.requestId, line.fields.failures]),
      ).toEqual([
        ['login', 'r-login', 1],
        ['unlock', 'r-unlock', 2],
        ['change-password', 'r-change', 3],
        ['reauth', 'r-reauth', 4],
        ['login', 'r-5', 5],
      ]);
      expect(warns.find((line) => line.fields.event === 'auth.lockout')?.fields).toMatchObject({
        requestId: 'r-5',
        failures: 5,
        delayMs: 30_000,
      });
      expect(warns.find((line) => line.fields.event === 'auth.throttled')?.fields).toMatchObject({
        requestId: 'r-6',
        action: 'login',
      });
      const serialized = JSON.stringify(lines);
      expect(serialized).not.toContain(WRONG);
      expect(serialized).not.toContain(PASSWORD);
      expect(serialized).not.toContain(grant.token);
    } finally {
      vault.close();
    }
  });
});
