import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cupolaMembers, cupolas, newId, pages, tagNameKey, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import type { Ctx } from '../ctx.ts';
import { ForbiddenError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { resolveLivePageAccess, resolvePageAccess } from './page-access.ts';

/**
 * Resolvedor único de acesso à página (contrato da fase 6, seções 4.5, 6.2, 6.3 e 6.7):
 * página pessoal só do dono, nota de cúpula pelo papel (`viewer` lê, `editor` escreve,
 * `owner` apaga), não-membro e removido em 404, e o dono dos dados sempre em `dataOwnerId`.
 */

let env: OpenVault;
let handle: DatabaseHandle;
let ctx: Ctx;
let cupolaId: string;
let pageId: string;
let viewer: string;
let editor: string;

/** Usuário sintético no mesmo banco, sem sessão de navegador (2.1 e 6.7). */
function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function addMember(userId: string, role: 'owner' | 'editor' | 'viewer'): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolaMembers)
    .values({ id, userId, cupolaId, role, createdAt: now, updatedAt: now, revision: 1 })
    .run();
  return id;
}

function seedPage(options: {
  readonly userId: string;
  readonly title: string;
  readonly cupolaId?: string;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(pages)
    .values({
      id,
      userId: options.userId,
      createdAt: now,
      updatedAt: now,
      title: options.title,
      titleKey: tagNameKey(options.title),
      cupolaId: options.cupolaId ?? null,
    })
    .run();
  return id;
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  cupolaId = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id: cupolaId,
      userId: ctx.userId,
      name: 'Casa',
      isPersonal: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  addMember(ctx.userId, 'owner');
  viewer = syntheticUser('Vera');
  editor = syntheticUser('Edu');
  addMember(viewer, 'viewer');
  addMember(editor, 'editor');
  pageId = seedPage({ userId: ctx.userId, title: 'Reforma', cupolaId });
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('resolvePageAccess', () => {
  it('página pessoal continua só do dono dos dados, sem papel de cúpula', () => {
    const personal = seedPage({ userId: ctx.userId, title: 'Minha' });

    const access = resolvePageAccess(handle.db, ctx.userId, personal, 'own');
    expect(access).toMatchObject({ dataOwnerId: ctx.userId, cupolaId: null, role: null });

    expect(() => resolvePageAccess(handle.db, editor, personal, 'read')).toThrow(NotFoundError);
    expect(() => resolvePageAccess(handle.db, editor, personal, 'own')).toThrow(NotFoundError);
  });

  it('nota de cúpula: viewer e editor leem; o papel decide a escrita', () => {
    expect(resolvePageAccess(handle.db, viewer, pageId, 'read')).toMatchObject({
      dataOwnerId: ctx.userId,
      cupolaId,
      role: 'viewer',
    });
    expect(() => resolvePageAccess(handle.db, viewer, pageId, 'write')).toThrow(ForbiddenError);
    expect(() => resolvePageAccess(handle.db, viewer, pageId, 'own')).toThrow(ForbiddenError);

    expect(() => resolvePageAccess(handle.db, editor, pageId, 'write')).not.toThrow();
    expect(() => resolvePageAccess(handle.db, editor, pageId, 'own')).toThrow(ForbiddenError);

    expect(resolvePageAccess(handle.db, ctx.userId, pageId, 'own')).toMatchObject({
      dataOwnerId: ctx.userId,
      role: 'owner',
    });
  });

  it('o dono dos dados sem papel na cúpula não tem atalho', () => {
    const otherOwner = syntheticUser('Dona de outra nota');
    const note = seedPage({
      userId: otherOwner,
      title: 'Nota alheia',
      cupolaId,
    });

    // A nota é da cúpula: o criador, sem linha de membro, recebe 404 como qualquer um.
    expect(() => resolvePageAccess(handle.db, otherOwner, note, 'read')).toThrow(NotFoundError);
    expect(resolvePageAccess(handle.db, viewer, note, 'read')).toMatchObject({
      dataOwnerId: otherOwner,
      role: 'viewer',
    });
  });

  it('não-membro e membro removido recebem 404', () => {
    const outsider = syntheticUser('De fora');
    expect(() => resolvePageAccess(handle.db, outsider, pageId, 'read')).toThrow(NotFoundError);

    const removed = syntheticUser('Removido');
    const membershipId = addMember(removed, 'editor');
    expect(() => resolvePageAccess(handle.db, removed, pageId, 'read')).not.toThrow();
    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(eq(cupolaMembers.id, membershipId))
      .run();
    expect(() => resolvePageAccess(handle.db, removed, pageId, 'read')).toThrow(NotFoundError);
  });

  it('a lixeira responde 404 na leitura viva e continua visível para restaurar', () => {
    handle.db.update(pages).set({ deletedAt: env.clock.now() }).where(eq(pages.id, pageId)).run();

    expect(() => resolveLivePageAccess(handle.db, ctx.userId, pageId, 'read')).toThrow(
      NotFoundError,
    );
    expect(resolvePageAccess(handle.db, ctx.userId, pageId, 'own').page.deletedAt).not.toBeNull();
  });
});
