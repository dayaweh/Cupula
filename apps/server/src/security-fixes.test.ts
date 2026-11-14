// Correções da auditoria da fase 0 na camada HTTP (docs/seguranca/fase-0.md).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createCupula } from '@cupula/domain';
import type { Logger } from '@cupula/domain';
import { createApp } from './app.ts';
import {
  API,
  call,
  cleanup,
  PASSWORD,
  PORT,
  readError,
  readJson,
  sessionCookie,
  signedIn,
  tempDir,
  WRONG_PASSWORD,
} from './test-helpers.ts';
import type { LogLine } from './test-helpers.ts';

afterEach(cleanup);

/** Aplicação com relógio controlado, para o bloqueio por inatividade. */
function clocked() {
  let current = 1_800_000_000_000;
  const now = () => current;
  const logs: LogLine[] = [];
  const capture =
    (level: string): Logger['info'] =>
    (message, fields) => {
      logs.push({ level, message, fields: fields ?? {} });
    };
  const logger: Logger = { info: capture('info'), warn: capture('warn'), error: capture('error') };
  const dataDir = tempDir();
  const vault = createCupula({
    dataDir,
    now,
    logger,
    testKdf: { memoryKiB: 8, iterations: 1, parallelism: 1 },
  });
  const app = createApp({ vault, port: PORT, logger, now, webDist: path.join(dataDir, 'x') });
  return {
    app,
    vault,
    logs,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('SEG-0-05: X-Cupula-Background não conta como atividade', () => {
  it('só consultas de fundo por mais que o prazo: a sessão bloqueia (423)', async () => {
    const { app, vault, advance } = clocked();
    try {
      const setup = await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } });
      const cookie = sessionCookie(setup);
      const background = { 'X-Cupula-Background': '1' };
      // Padrão: 15 minutos. Consulta a cada 40 s, como o sino, por 16 minutos.
      for (let elapsed = 0; elapsed < 16 * 60_000; elapsed += 40_000) {
        advance(40_000);
        const response = await call(app, `${API}/notifications`, { cookie, headers: background });
        if (elapsed + 40_000 < 15 * 60_000) {
          expect(response.status).toBe(200);
        }
        // O estado também não renova.
        await call(app, `${API}/status`, { cookie });
      }
      expect((await call(app, `${API}/notifications`, { cookie })).status).toBe(423);
      expect(await readJson(await call(app, `${API}/status`, { cookie }))).toMatchObject({
        locked: true,
      });
    } finally {
      vault.close();
    }
  });

  it('requisição comum no mesmo ritmo mantém a sessão aberta', async () => {
    const { app, vault, advance } = clocked();
    try {
      const setup = await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } });
      const cookie = sessionCookie(setup);
      for (let elapsed = 0; elapsed < 20 * 60_000; elapsed += 40_000) {
        advance(40_000);
        expect((await call(app, `${API}/notifications`, { cookie })).status).toBe(200);
      }
    } finally {
      vault.close();
    }
  });
});

describe('SEG-0-09: falha de autenticação vai para o log com requestId', () => {
  it('login errado gera warn com o mesmo id da resposta e sem a senha', async () => {
    const { app, vault, logs } = clocked();
    try {
      await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } });
      const response = await call(app, `${API}/auth/login`, { json: { password: WRONG_PASSWORD } });
      expect(response.status).toBe(401);
      const requestId = response.headers.get('x-request-id');
      const warn = logs.find(
        (line) => line.level === 'warn' && line.fields.event === 'auth.failed',
      );
      expect(warn?.fields).toMatchObject({ action: 'login', requestId, failures: 1 });
      expect(JSON.stringify(logs)).not.toContain(WRONG_PASSWORD);
    } finally {
      vault.close();
    }
  });
});

describe('SEG-0-02 e SEG-0-10 pela API', () => {
  it('PATCH /settings: UNC 400, sem senha 403, senha errada 401, senha certa 200', async () => {
    const { app, cookie } = await signedIn();
    const dir = tempDir();
    const patch = (json: unknown) =>
      call(app, `${API}/settings`, { method: 'PATCH', cookie, json });

    for (const bad of ['\\\\atacante.example\\share', '\\\\?\\C:\\Windows\\Temp', 'C:\\a\u0000b']) {
      const response = await patch({ backup: { dir: bad }, password: PASSWORD });
      expect(response.status).toBe(400);
      expect(JSON.stringify(await readError(response))).not.toContain('atacante');
    }
    const missing = await patch({ backup: { dir } });
    expect(missing.status).toBe(403);
    const wrong = await patch({ backup: { dir }, password: WRONG_PASSWORD });
    expect(wrong.status).toBe(401);
    expect((await readError(wrong)).code).toBe('unauthorized');
    // A sessão continua valendo depois da senha errada.
    expect((await call(app, `${API}/settings`, { cookie })).status).toBe(200);
    expect(await readJson(await call(app, `${API}/settings`, { cookie }))).toMatchObject({
      backup: { dir: null },
    });

    const ok = await patch({ backup: { dir }, password: PASSWORD });
    expect(ok.status).toBe(200);
    expect(await readJson(ok)).toMatchObject({ backup: { dir: path.resolve(dir) } });
    // Mudar outra coisa não pede senha.
    expect((await patch({ theme: 'dark' })).status).toBe(200);
  });

  it('POST /export: senha errada 401 e nada gravado', async () => {
    const { app, cookie, dataDir } = await signedIn();
    const wrong = await call(app, `${API}/export`, { cookie, json: { password: WRONG_PASSWORD } });
    expect(wrong.status).toBe(401);
    expect(existsSync(path.join(dataDir, 'exports'))).toBe(false);
  });
});
