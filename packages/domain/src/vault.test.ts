import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashToken } from '@cupula/crypto';
import { dumpTable, sessions } from '@cupula/db';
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
import type { Ctx } from './ctx.ts';
import type { Vault } from './vault.ts';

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
      'mcp.expire_approvals',
      'mcp.purge',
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

  it('login apaga a pasta de restauração que sobrou de um processo que caiu', async () => {
    const { vault, dataDir, clock } = await openVault();
    vault.close();
    const stage = path.join(dataDir, '.restauracao-0123456789ab');
    mkdirSync(path.join(stage, 'files'), { recursive: true });
    writeFileSync(path.join(stage, 'data.json'), 'resto de uma restauração interrompida');

    const second = newVault(dataDir, clock);
    await second.login(PASSWORD);

    expect(existsSync(stage)).toBe(false);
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

    const another = await second.login(PASSWORD);
    expect(second.authenticate(fresh.token).locked).toBe(false);
    expect(second.authenticate(another.token).locked).toBe(false);
  });

  it('o setup semeia os modelos de checklist de Viagens uma vez só', async () => {
    const { vault, dataDir, clock, grant } = await openVault();

    const handle = await rawHandle(dataDir);
    try {
      expect(dumpTable(handle, 'travel_checklist_templates')).toHaveLength(2);
      expect(dumpTable(handle, 'travel_checklist_template_items')).toHaveLength(9);
    } finally {
      handle.close();
    }

    const templates = vault.services.travelChecklists.templates(vault.ctx(grant, 'r-travel')).items;
    expect(templates.map((template) => [template.name, template.items.length])).toEqual([
      ['Mala', 5],
      ['Antes de sair', 4],
    ]);

    vault.close();
    const second = newVault(dataDir, clock);
    const session = await second.login(PASSWORD);
    expect(
      second.services.travelChecklists
        .templates(second.ctx(session, 'r-travel-2'))
        .items.map((template) => template.name),
    ).toEqual(['Mala', 'Antes de sair']);
  });

  it('a cúpula pessoal nasce com o cofre, com os seis status, uma vez só', async () => {
    const { vault, dataDir, clock, ctx } = await openVault();

    const first = personalCupola(vault, ctx);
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

    vault.close();
    const second = newVault(dataDir, clock);
    const grant = await second.login(PASSWORD);
    const again = personalCupola(second, second.ctx(grant, 'req-teste'));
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

    await expect(sealed.login(PASSWORD)).rejects.toBeInstanceOf(RateLimitedError);
    expect(sealed.state).toBe('sealed');

    clock.advance(10_000);
    const restarted = newVault(dataDir, clock);
    const stillBlocked = await restarted.login(PASSWORD).catch((error: unknown) => error);
    expect(stillBlocked).toBeInstanceOf(RateLimitedError);
    expect(stillBlocked).toHaveProperty('retryAfterMs', 20_000);

    clock.advance(20_000);
    await expect(restarted.login(WRONG)).rejects.toBeInstanceOf(UnauthorizedError);
    await expect(restarted.login(PASSWORD)).rejects.toHaveProperty('retryAfterMs', 60_000);

    clock.advance(60_000);
    const grant = await restarted.login(PASSWORD);
    expect(restarted.state).toBe('open');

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
    await expect(vault.unlock(grant.sessionId, PASSWORD)).rejects.toBeInstanceOf(UnauthorizedError);
  });

  it('bloqueia por inatividade (15 min) e desbloqueia com a senha', async () => {
    const { vault, clock, grant } = await openVault();
    clock.advance(10 * MINUTE);
    expect(vault.authenticate(grant.token).locked).toBe(false);
    clock.advance(10 * MINUTE);
    expect(vault.authenticate(grant.token).locked).toBe(false);

    clock.advance(15 * MINUTE);
    expect(vault.authenticate(grant.token).locked).toBe(true);
    expect(vault.authenticate(grant.token).locked).toBe(true);

    await expect(vault.unlock(grant.sessionId, WRONG)).rejects.toThrow(AUTH_FAILED_MESSAGE);
    expect(vault.authenticate(grant.token).locked).toBe(true);

    await vault.unlock(grant.sessionId, PASSWORD);
    expect(vault.authenticate(grant.token).locked).toBe(false);
  });

  it('o prazo de inatividade vem das preferências', async () => {
    const { vault, clock, grant, ctx } = await openVault();
    vault.services.settings.patch(ctx, { autoLockMinutes: 1 });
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

describe('serviços de Pessoas em createServices (fase 7, B7)', () => {
  it('expõe pessoas, círculos, importação e menções', async () => {
    const { vault, ctx } = await openVault();
    const { people, circles, personImport, personMentions, pages } = vault.services;

    const circle = circles.create(ctx, { name: 'Vizinhança', palette: 'teal' });
    const helena = people.create(ctx, { name: 'Helena Prado', circleIds: [circle.id] });
    expect(people.list(ctx, { sort: 'name', limit: 10 }).items).toMatchObject([{ id: helena.id }]);
    expect(circles.list(ctx).items.find((item) => item.id === circle.id)).toMatchObject({
      personCount: 1,
    });

    const note = pages.create(ctx, { title: 'Sem menção' });
    expect(personMentions.mentions(ctx, note.id).items).toEqual([]);

    const exported = await personImport.exportVCard(ctx, { photos: false });
    expect(exported.content).toContain('BEGIN:VCARD');
    expect(exported.content).toContain('FN:Helena Prado');
  });
});

describe('semente dos círculos (fase 7, B7)', () => {
  it('setup cria Família, Amigos, Trabalho e Conhecidos, e apagar não volta ao reabrir', async () => {
    const dataDir = tempDir();
    const clock = createClock();
    const vault = newVault(dataDir, clock);
    const grant = await vault.setup(PASSWORD);
    const ctx = vault.ctx(grant, 'r1');

    const seed = vault.services.circles.list(ctx).items;
    expect(seed.map(({ name, palette, position }) => ({ name, palette, position }))).toEqual([
      { name: 'Família', palette: 'magenta', position: 0 },
      { name: 'Amigos', palette: 'teal', position: 1 },
      { name: 'Trabalho', palette: 'blue', position: 2 },
      { name: 'Conhecidos', palette: 'amber', position: 3 },
    ]);
    for (const circle of seed) {
      vault.services.circles.remove(ctx, circle.id);
    }
    vault.close();

    const reopened = newVault(dataDir, clock);
    const again = await reopened.login(PASSWORD);
    expect(reopened.services.circles.list(reopened.ctx(again, 'r2')).items).toEqual([]);
  });
});

function personalCupola(
  vault: Vault,
  ctx: Ctx,
): { cupolas: { id: string; name: string; isPersonal: boolean }[]; statuses: string[] } {
  const cupolas = vault.services.cupolas
    .list(ctx)
    .items.map(({ id, name, isPersonal }) => ({ id, name, isPersonal }));
  const first = cupolas[0];
  const statuses =
    first === undefined
      ? []
      : vault.services.projectStatuses.list(ctx, first.id).items.map((row) => row.name);
  return { cupolas, statuses };
}
