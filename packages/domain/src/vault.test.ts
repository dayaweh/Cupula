import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashToken } from '@cupula/crypto';
import { cupolas, dumpTable, projectStatuses, sessions } from '@cupula/db';
import {
  AUTH_FAILED_MESSAGE,
  InvalidStateError,
  LockedError,
  RateLimitedError,
  SealedError,
  UnauthorizedError,
  ValidationError,
} from './errors.ts';
import {
  cleanup,
  createClock,
  LIST,
  newVault,
  openVault,
  PASSWORD,
  rawHandle,
  tempDir,
  TEST_KDF,
} from './test-helpers.ts';
import { DEFAULT_LIFE_AREAS } from './services/life-areas.ts';
import { createCupula, SESSION_TTL_MS } from './vault.ts';

const MINUTE = 60_000;
const WRONG = 'senha errada de teste';

afterEach(cleanup);

describe('ciclo de vida', () => {
  it('uninitialized → setup → open, com usuário, áreas padrão e sessão', async () => {
    const dataDir = tempDir();
    const clock = createClock();
    const vault = newVault(dataDir, clock);
    expect(vault.state).toBe('uninitialized');
    expect(() => vault.services).toThrow(InvalidStateError);
    await expect(vault.login(PASSWORD)).rejects.toBeInstanceOf(InvalidStateError);

    const grant = await vault.setup(PASSWORD);
    expect(vault.state).toBe('open');
    expect(grant.expiresAt).toBe(clock.now() + SESSION_TTL_MS);
    expect(existsSync(path.join(dataDir, 'keystore.json'))).toBe(true);
    // A escrita atômica não deixa temporário para trás.
    expect(readdirSync(dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);

    const session = vault.authenticate(grant.token);
    expect(session).toMatchObject({
      userId: grant.userId,
      sessionId: grant.sessionId,
      locked: false,
    });

    const areas = vault.services.lifeAreas.list(vault.ctx(session, 'r1')).items;
    expect(areas.map((area) => area.name)).toEqual([...DEFAULT_LIFE_AREAS]);
    expect(
      vault.scheduler
        .list(vault.ctx(session, 'r1'), LIST)
        .items.map((job) => job.kind)
        .sort(),
    ).toEqual([
      'agenda.prune',
      'agenda.reminder_horizon',
      'backup.daily',
      'files.orphans',
      'finance.materialize',
      'google.mirror_refresh',
      'google.outbox_prune',
      'google.sync_poll',
      'google.token_refresh',
      'notes.purge_deleted',
      'reminders.fire',
      'sessions.cleanup',
    ]);
  });

  it('setup duas vezes falha', async () => {
    const { vault, dataDir, clock } = await openVault();
    await expect(vault.setup(PASSWORD)).rejects.toBeInstanceOf(InvalidStateError);
    vault.close();
    await expect(newVault(dataDir, clock).setup(PASSWORD)).rejects.toBeInstanceOf(
      InvalidStateError,
    );
  });

  it('senha fraca é recusada e a pasta continua sem cofre', async () => {
    const dataDir = tempDir();
    const vault = newVault(dataDir, createClock());
    await expect(vault.setup('curta')).rejects.toBeInstanceOf(ValidationError);
    expect(vault.state).toBe('uninitialized');
    expect(existsSync(path.join(dataDir, 'cupula.db'))).toBe(false);
  });

  it('nova instância na mesma pasta começa selada; login abre', async () => {
    const { vault, dataDir, clock, grant } = await openVault();
    vault.close();
    expect(vault.state).toBe('sealed');

    const second = newVault(dataDir, clock);
    expect(second.state).toBe('sealed');
    expect(() => second.services).toThrow(SealedError);
    // Cookie válido não abre nada com o cofre selado.
    expect(() => second.authenticate(grant.token)).toThrow(UnauthorizedError);

    const failure = await second.login(WRONG).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(UnauthorizedError);
    expect(failure).toHaveProperty('message', AUTH_FAILED_MESSAGE);
    expect(second.state).toBe('sealed');

    const again = await second.login(PASSWORD);
    expect(second.state).toBe('open');
    expect(second.authenticate(again.token).userId).toBe(grant.userId);
    expect(second.services.lifeAreas.list(second.ctx(again, 'r')).items).toHaveLength(6);
  });

  it('o primeiro login depois de reiniciar encerra as sessões de antes', async () => {
    const { vault, dataDir, clock, grant } = await openVault();
    const other = await vault.login(PASSWORD);
    vault.close();

    const second = newVault(dataDir, clock);
    const fresh = await second.login(PASSWORD);
    expect(() => second.authenticate(grant.token)).toThrow(UnauthorizedError);
    expect(() => second.authenticate(other.token)).toThrow(UnauthorizedError);
    expect(second.authenticate(fresh.token).sessionId).toBe(fresh.sessionId);

    // Com o cofre já aberto, um novo login não derruba a sessão que está valendo.
    const another = await second.login(PASSWORD);
    expect(second.authenticate(fresh.token).locked).toBe(false);
    expect(second.authenticate(another.token).locked).toBe(false);
  });

  it('a cúpula pessoal nasce com o cofre, com os seis status, uma vez só', async () => {
    const { vault, dataDir, clock } = await openVault();

    const first = await personalCupola(dataDir);
    expect(first.cupolas).toHaveLength(1);
    expect(first.cupolas[0]).toMatchObject({ name: 'Pessoal', isPersonal: true });
    expect(first.statuses).toEqual([
      'Ideia',
      'Planejado',
      'Em andamento',
      'Pausado',
      'Concluído',
      'Cancelado',
    ]);
    const cupolaId = first.cupolas[0]?.id;

    // Reabrir o cofre não duplica cúpula nem status (2.1 e 3.3).
    vault.close();
    const second = newVault(dataDir, clock);
    await second.login(PASSWORD);
    const again = await personalCupola(dataDir);
    expect(again.cupolas.map((row) => row.id)).toEqual([cupolaId]);
    expect(again.statuses).toEqual(first.statuses);
  });

  it('login com o cofre já aberto só confere a senha e cria outra sessão', async () => {
    const { vault, grant } = await openVault();
    await expect(vault.login(WRONG)).rejects.toThrow(AUTH_FAILED_MESSAGE);
    const other = await vault.login(PASSWORD);
    expect(other.sessionId).not.toBe(grant.sessionId);
    expect(vault.authenticate(grant.token).locked).toBe(false);
    expect(vault.authenticate(other.token).locked).toBe(false);
  });

  it('o keystore não guarda segredo em claro', async () => {
    const { dataDir } = await openVault();
    const text = readFileSync(path.join(dataDir, 'keystore.json'), 'utf8');
    expect(text).not.toContain(PASSWORD);
    expect(Object.keys(JSON.parse(text) as object).sort()).toEqual([
      'createdAt',
      'kdf',
      'version',
      'wrappedKey',
    ]);
  });
});

describe('limite de tentativas', () => {
  it('bloqueia a partir da 5ª falha, persiste entre instâncias e zera no sucesso', async () => {
    const { vault, dataDir, clock } = await openVault();
    vault.close();
    const sealed = newVault(dataDir, clock);

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await expect(sealed.login(WRONG)).rejects.toBeInstanceOf(UnauthorizedError);
    }
    const blocked = await sealed.login(WRONG).catch((error: unknown) => error);
    expect(blocked).toBeInstanceOf(RateLimitedError);
    expect(blocked).toHaveProperty('retryAfterMs', 30_000);

    // Durante o bloqueio, a senha certa também é recusada (nem deriva a chave).
    await expect(sealed.login(PASSWORD)).rejects.toBeInstanceOf(RateLimitedError);
    expect(sealed.state).toBe('sealed');

    // Vale para outra instância: o estado está em `auth-state.json`.
    clock.advance(10_000);
    const restarted = newVault(dataDir, clock);
    const stillBlocked = await restarted.login(PASSWORD).catch((error: unknown) => error);
    expect(stillBlocked).toBeInstanceOf(RateLimitedError);
    expect(stillBlocked).toHaveProperty('retryAfterMs', 20_000);

    // Depois do prazo, mais uma errada dobra a espera.
    clock.advance(20_000);
    await expect(restarted.login(WRONG)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(restarted.login(PASSWORD)).rejects.toHaveProperty('retryAfterMs', 60_000);

    clock.advance(60_000);
    const grant = await restarted.login(PASSWORD);
    expect(restarted.state).toBe('open');

    // Zerou: uma errada agora não bloqueia.
    await expect(restarted.unlock(grant.sessionId, WRONG)).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    await expect(restarted.unlock(grant.sessionId, PASSWORD)).resolves.toBeUndefined();
  });

  it('a espera dobra até o teto de 15 minutos', async () => {
    const { vault, clock, grant } = await openVault();
    let last = 0;
    for (let attempt = 1; attempt <= 12; attempt += 1) {
      await expect(vault.unlock(grant.sessionId, WRONG)).rejects.toBeInstanceOf(UnauthorizedError);
      const blocked = await vault.unlock(grant.sessionId, WRONG).catch((error: unknown) => error);
      last = blocked instanceof RateLimitedError ? blocked.retryAfterMs : 0;
      clock.advance(last);
    }
    expect(last).toBe(15 * MINUTE);
  });

  it('vale também para unlock e troca de senha', async () => {
    const { vault, grant } = await openVault();
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      await expect(vault.unlock(grant.sessionId, WRONG)).rejects.toBeInstanceOf(UnauthorizedError);
    }
    for (let attempt = 4; attempt <= 5; attempt += 1) {
      await expect(
        vault.changePassword(grant.sessionId, WRONG, 'outra senha bem longa'),
      ).rejects.toBeInstanceOf(UnauthorizedError);
    }
    await expect(vault.unlock(grant.sessionId, PASSWORD)).rejects.toBeInstanceOf(RateLimitedError);
    await expect(
      vault.changePassword(grant.sessionId, PASSWORD, 'outra senha bem longa'),
    ).rejects.toBeInstanceOf(RateLimitedError);
    await expect(vault.login(PASSWORD)).rejects.toBeInstanceOf(RateLimitedError);
  });

  it('pedidos simultâneos passam um de cada vez pela derivação', async () => {
    const { vault, grant } = await openVault();
    const results = await Promise.allSettled([
      vault.login(PASSWORD),
      vault.login(WRONG),
      vault.unlock(grant.sessionId, PASSWORD),
      vault.login(PASSWORD),
    ]);
    expect(results.map((result) => result.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'fulfilled',
    ]);
  });
});

describe('sessão', () => {
  it('token inválido é recusado', async () => {
    const { vault, grant } = await openVault();
    expect(() => vault.authenticate('')).toThrow(UnauthorizedError);
    expect(() => vault.authenticate('nao-existe')).toThrow(UnauthorizedError);
    expect(() => vault.authenticate(`${grant.token}x`)).toThrow(UnauthorizedError);
    expect(() => vault.authenticate('a'.repeat(10_000))).toThrow(UnauthorizedError);
    // O hash guardado no banco não serve como token.
    expect(() => vault.authenticate(hashToken(grant.token))).toThrow(UnauthorizedError);
  });

  it('o banco guarda só o hash do token', async () => {
    const { dataDir, grant } = await openVault();
    const handle = await rawHandle(dataDir);
    try {
      const rows = dumpTable(handle, 'sessions');
      expect(rows).toHaveLength(1);
      expect(rows[0]?.token_hash).toBe(hashToken(grant.token));
      expect(JSON.stringify(rows)).not.toContain(grant.token);
    } finally {
      handle.close();
    }
  });

  it('expira em 7 dias, mesmo com uso', async () => {
    const { vault, clock, grant } = await openVault();
    for (let day = 0; day < 6; day += 1) {
      clock.advance(24 * 60 * MINUTE);
      await vault.unlock(grant.sessionId, PASSWORD);
    }
    clock.advance(24 * 60 * MINUTE - 1);
    await vault.unlock(grant.sessionId, PASSWORD);
    expect(vault.authenticate(grant.token).locked).toBe(false);
    clock.advance(1);
    expect(() => vault.authenticate(grant.token)).toThrow(UnauthorizedError);
    // Continua recusado: a sessão foi encerrada, não só bloqueada.
    await expect(vault.unlock(grant.sessionId, PASSWORD)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('bloqueia por inatividade (15 min) e desbloqueia com a senha', async () => {
    const { vault, clock, grant } = await openVault();
    clock.advance(10 * MINUTE);
    expect(vault.authenticate(grant.token).locked).toBe(false);
    // O uso renova o prazo.
    clock.advance(10 * MINUTE);
    expect(vault.authenticate(grant.token).locked).toBe(false);

    clock.advance(15 * MINUTE);
    expect(vault.authenticate(grant.token).locked).toBe(true);
    // Fica bloqueada até o unlock, mesmo com novas requisições.
    expect(vault.authenticate(grant.token).locked).toBe(true);

    await expect(vault.unlock(grant.sessionId, WRONG)).rejects.toThrow(AUTH_FAILED_MESSAGE);
    expect(vault.authenticate(grant.token).locked).toBe(true);

    await vault.unlock(grant.sessionId, PASSWORD);
    expect(vault.authenticate(grant.token).locked).toBe(false);
  });

  it('o prazo de inatividade vem das preferências', async () => {
    const { vault, clock, grant, ctx } = await openVault();
    vault.services.settings.patch(ctx, { autoLockMinutes: 1 });
    // Uso frequente não bloqueia, mesmo com a escrita de `last_seen_at` economizada.
    for (let step = 0; step < 12; step += 1) {
      clock.advance(10_000);
      expect(vault.authenticate(grant.token).locked).toBe(false);
    }
    clock.advance(MINUTE);
    expect(vault.authenticate(grant.token).locked).toBe(true);
  });

  it('grava last_seen_at no máximo uma vez por minuto', async () => {
    const { vault, clock, grant, dataDir } = await openVault();
    const handle = await rawHandle(dataDir);
    try {
      const lastSeen = (): number | undefined =>
        handle.db
          .select({ value: sessions.lastSeenAt })
          .from(sessions)
          .where(eq(sessions.id, grant.sessionId))
          .get()?.value;
      const start = clock.now();
      clock.advance(59_000);
      vault.authenticate(grant.token);
      expect(lastSeen()).toBe(start);
      clock.advance(1_000);
      vault.authenticate(grant.token);
      expect(lastSeen()).toBe(start + MINUTE);
    } finally {
      handle.close();
    }
  });

  it('bloqueio manual e logout', async () => {
    const { vault, grant } = await openVault();
    vault.lock(grant.sessionId);
    expect(vault.authenticate(grant.token).locked).toBe(true);
    await vault.unlock(grant.sessionId, PASSWORD);
    expect(vault.authenticate(grant.token).locked).toBe(false);

    vault.logout(grant.sessionId);
    expect(() => vault.authenticate(grant.token)).toThrow(UnauthorizedError);
    expect(() => {
      vault.logout(grant.sessionId);
    }).not.toThrow();
    expect(() => {
      vault.lock(grant.sessionId);
    }).toThrow(UnauthorizedError);
  });

  it('SEG-3-08: bloquear a sessão descarta o access token do Google em memória', async () => {
    const { vault, grant } = await openVault();
    const dispose = vi.spyOn(vault.services.googleAccounts, 'dispose');
    vault.lock(grant.sessionId);
    expect(dispose).toHaveBeenCalledTimes(1);
    dispose.mockRestore();
  });

  it('troca de senha: a antiga para de valer, as outras sessões caem, a atual fica', async () => {
    const { vault, dataDir, clock, grant } = await openVault();
    const other = await vault.login(PASSWORD);
    const next = 'nova senha mestra 2026';

    await expect(vault.changePassword(grant.sessionId, WRONG, next)).rejects.toThrow(
      AUTH_FAILED_MESSAGE,
    );
    await expect(vault.changePassword(grant.sessionId, PASSWORD, 'curta')).rejects.toBeInstanceOf(
      ValidationError,
    );
    expect(vault.authenticate(other.token).locked).toBe(false);

    await vault.changePassword(grant.sessionId, PASSWORD, next);
    expect(vault.authenticate(grant.token).locked).toBe(false);
    expect(() => vault.authenticate(other.token)).toThrow(UnauthorizedError);
    await expect(vault.login(PASSWORD)).rejects.toThrow(AUTH_FAILED_MESSAGE);
    await expect(vault.unlock(grant.sessionId, next)).resolves.toBeUndefined();

    vault.close();
    const reopened = newVault(dataDir, clock);
    await expect(reopened.login(PASSWORD)).rejects.toThrow(AUTH_FAILED_MESSAGE);
    const grantAfter = await reopened.login(next);
    // Os dados são os mesmos: a chave mestra não mudou.
    expect(reopened.services.lifeAreas.list(reopened.ctx(grantAfter, 'r')).items).toHaveLength(6);
    expect(readdirSync(dataDir).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('sessão bloqueada não troca a senha', async () => {
    const { vault, grant } = await openVault();
    vault.lock(grant.sessionId);
    await expect(
      vault.changePassword(grant.sessionId, PASSWORD, 'nova senha mestra 2026'),
    ).rejects.toBeInstanceOf(LockedError);
  });

  it('senha e token nunca aparecem no log de atividades', async () => {
    const { vault, dataDir, grant } = await openVault();
    const next = 'nova senha mestra 2026';
    const other = await vault.login(PASSWORD);
    await vault.login(WRONG).catch(() => undefined);
    vault.lock(grant.sessionId);
    await vault.unlock(grant.sessionId, PASSWORD);
    await vault.changePassword(grant.sessionId, PASSWORD, next);
    vault.logout(grant.sessionId);

    const handle = await rawHandle(dataDir, next);
    try {
      const rows = dumpTable(handle, 'activity_log');
      expect(rows.length).toBeGreaterThanOrEqual(6);
      const text = JSON.stringify(rows);
      for (const secret of [
        PASSWORD,
        WRONG,
        next,
        grant.token,
        other.token,
        hashToken(grant.token),
        hashToken(other.token),
      ]) {
        expect(text).not.toContain(secret);
      }
    } finally {
      handle.close();
    }
  });
});

describe('subchave tokens da integração (fase 3, 2.3)', () => {
  it('o cofre deriva a subchave na abertura e zera os bytes no close', async () => {
    const dataDir = tempDir();
    const clock = createClock();
    const tokensKey = Buffer.alloc(32, 9);
    const vault = createCupula({
      dataDir,
      now: clock.now,
      testKdf: TEST_KDF,
      testTokensKey: tokensKey,
    });
    try {
      const grant = await vault.setup(PASSWORD);
      // O serviço da B2 é montado com a subchave do cofre (4.4) e enxerga o banco.
      expect(vault.services.googleAccounts.status(vault.ctx(grant, 'req'))).toMatchObject({
        connected: false,
        status: 'disconnected',
      });
    } finally {
      vault.close();
    }
    expect(tokensKey.every((byte) => byte === 0)).toBe(true);
  });
});

/**
 * Cúpula pessoal lida direto do banco: `services.cupolas` ainda não está na fiação de
 * `services/index.ts` (é do orquestrador), então o teste do cofre observa a linha semeada.
 */
async function personalCupola(
  dataDir: string,
): Promise<{ cupolas: { id: string; name: string; isPersonal: boolean }[]; statuses: string[] }> {
  const handle = await rawHandle(dataDir);
  try {
    const rows = handle.db
      .select({
        id: cupolas.id,
        name: cupolas.name,
        isPersonal: cupolas.isPersonal,
      })
      .from(cupolas)
      .orderBy(asc(cupolas.createdAt), asc(cupolas.id))
      .all();
    const first = rows[0];
    const statuses =
      first === undefined
        ? []
        : handle.db
            .select({ name: projectStatuses.name })
            .from(projectStatuses)
            .where(eq(projectStatuses.cupolaId, first.id))
            .orderBy(asc(projectStatuses.position), asc(projectStatuses.id))
            .all()
            .map((row) => row.name);
    return { cupolas: rows, statuses };
  } finally {
    handle.close();
  }
}
