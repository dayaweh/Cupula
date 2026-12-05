import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { hashToken } from '@cupula/crypto';
import { newId, sessions, users } from '@cupula/db';
import { cleanup, openVault, rawHandle } from './test-helpers.ts';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

afterEach(cleanup);

describe('Vault.hasUsableSession (2.3)', () => {
  it('devolve true para uma sessão viva', async () => {
    const { vault, grant, clock } = await openVault();
    expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(true);
  });

  it('devolve false para sessão com locked_at', async () => {
    const { vault, grant, clock } = await openVault();
    vault.lock(grant.sessionId);
    expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(false);
  });

  it('não renova nem grava locked_at quando a sessão venceu por inatividade', async () => {
    const { vault, dataDir, grant, clock } = await openVault();
    const handle = await rawHandle(dataDir);
    try {
      const before = handle.db
        .select()
        .from(sessions)
        .where(eq(sessions.id, grant.sessionId))
        .get();
      clock.advance(16 * MINUTE);
      expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(false);
      const row = handle.db.select().from(sessions).where(eq(sessions.id, grant.sessionId)).get();
      expect(row?.lockedAt).toBeNull();
      expect(row?.lastSeenAt).toBe(before?.lastSeenAt);
    } finally {
      handle.close();
    }
  });

  it('devolve false quando a expiração absoluta venceu', async () => {
    const { vault, grant, clock } = await openVault();
    clock.advance(7 * DAY + 1);
    expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(false);
  });

  it('sessão de outro usuário não conta', async () => {
    const { vault, dataDir, grant, clock } = await openVault();
    const handle = await rawHandle(dataDir);
    const otherUser = newId();
    const otherToken = 'token-de-outra-pessoa';
    try {
      const now = clock.now();
      handle.db
        .insert(users)
        .values({ id: otherUser, createdAt: now, updatedAt: now, displayName: 'Outra pessoa' })
        .run();
      handle.db
        .insert(sessions)
        .values({
          id: newId(),
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          tokenHash: hashToken(otherToken),
          expiresAt: now + 7 * DAY,
          lastSeenAt: now,
        })
        .run();
      expect(vault.hasUsableSession(otherUser, now)).toBe(true);
      expect(vault.hasUsableSession(grant.userId, now)).toBe(true);
    } finally {
      handle.close();
    }
  });

  it('a sessão de outro usuário renovada no navegador não reabre a conta do dono', async () => {
    const { vault, dataDir, grant, clock } = await openVault();
    const handle = await rawHandle(dataDir);
    const otherUser = newId();
    const otherToken = 'token-de-outra-pessoa';
    try {
      const now = clock.now();
      handle.db
        .insert(users)
        .values({ id: otherUser, createdAt: now, updatedAt: now, displayName: 'Outra pessoa' })
        .run();
      handle.db
        .insert(sessions)
        .values({
          id: newId(),
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          tokenHash: hashToken(otherToken),
          expiresAt: now + 7 * DAY,
          lastSeenAt: now,
        })
        .run();
      clock.advance(10 * MINUTE);
      expect(vault.authenticate(otherToken).locked).toBe(false);
      clock.advance(6 * MINUTE);
      expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(false);
      expect(vault.hasUsableSession(otherUser, clock.now())).toBe(true);
    } finally {
      handle.close();
    }
  });

  it('com o cofre selado devolve false', async () => {
    const { vault, grant, clock } = await openVault();
    vault.close();
    expect(vault.state).toBe('sealed');
    expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(false);
  });
});

describe('Vault.hasUsableSession nas bordas (2.3)', () => {
  it('conta o uso recente guardado em memória, mesmo com last_seen_at velho no banco', async () => {
    const { vault, grant, clock } = await openVault();
    clock.advance(30_000);
    vault.authenticate(grant.token);
    clock.advance(15 * MINUTE - 20_000);
    expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(true);
  });

  it('no instante exato do bloqueio por inatividade já não vale', async () => {
    const { vault, grant, clock } = await openVault();
    clock.advance(15 * MINUTE - 1);
    expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(true);
    clock.advance(1);
    expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(false);
  });

  it('no instante exato da expiração absoluta já não vale', async () => {
    const { vault, dataDir, grant, clock } = await openVault();
    const handle = await rawHandle(dataDir);
    try {
      handle.db
        .update(sessions)
        .set({ expiresAt: clock.now() + MINUTE })
        .where(eq(sessions.id, grant.sessionId))
        .run();
      clock.advance(MINUTE - 1);
      expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(true);
      clock.advance(1);
      expect(vault.hasUsableSession(grant.userId, clock.now())).toBe(false);
    } finally {
      handle.close();
    }
  });
});
