import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
import { cupolaMembers, cupolas, links, newId, pages, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { ForbiddenError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

/**
 * SEG-6-02 (fase 6, seções 4.5, 6.3 e 6.7): `/links` genérico passa pelo papel da página.
 * `viewer` dono dos dados não cria nem apaga vínculo de nota, membro removido recebe 404 na
 * listagem e na exclusão, e o `editor` que não é dono dos dados vincula a nota.
 */

let env: OpenVault;
let handle: DatabaseHandle;
let services: Services;
let ctx: Ctx;
let cupolaId: string;

function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function addMember(userId: string, role: 'owner' | 'editor' | 'viewer', cupola = cupolaId): void {
  const now = env.clock.now();
  handle.db
    .insert(cupolaMembers)
    .values({
      id: newId(),
      userId,
      cupolaId: cupola,
      role,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
}

function seedCupola(name: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id,
      userId: ctx.userId,
      name,
      isPersonal: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  addMember(ctx.userId, 'owner', id);
  return id;
}

function docWithText(text: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: newId() },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

function createCupolaNote(author: Ctx, title: string): string {
  const page = services.pages.create(author, { title, doc: docWithText(title) });
  handle.db.update(pages).set({ cupolaId, parentId: null }).where(eq(pages.id, page.id)).run();
  return page.id;
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
  handle = await rawHandle(env.dataDir);
  cupolaId = seedCupola('Casa');
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('/links de nota de cúpula segue o papel (SEG-6-02)', () => {
  it('viewer dono dos dados não vincula nem apaga, e removido recebe 404', () => {
    const dataOwner = syntheticUser('Duda');
    const peerEditor = syntheticUser('Edu');
    addMember(dataOwner, 'editor');
    addMember(peerEditor, 'editor');
    const dataOwnerCtx = userCtx(dataOwner, 'req-duda', env.clock.now);
    const peerCtx = userCtx(peerEditor, 'req-edu', env.clock.now);

    const note = createCupolaNote(dataOwnerCtx, 'Nota da reforma');
    const other = createCupolaNote(peerCtx, 'Nota do jardim');

    // O editor que não é dono dos dados cria o vínculo; a linha fica no dono dos dados da origem.
    const created = services.links.create(peerCtx, {
      sourceType: 'page',
      sourceId: note,
      targetType: 'page',
      targetId: other,
      relation: 'related',
    });
    expect(handle.db.select().from(links).where(eq(links.id, created.id)).get()).toMatchObject({
      userId: dataOwner,
      sourceId: note,
      targetId: other,
    });
    expect(
      services.links.list(peerCtx, { entityType: 'page', entityId: note, limit: 20 }).items,
    ).toHaveLength(1);

    // O dono dos dados rebaixado a viewer lê, mas não cria nem apaga vínculo.
    handle.db
      .update(cupolaMembers)
      .set({ role: 'viewer' })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, dataOwner)))
      .run();
    expect(
      services.links.list(dataOwnerCtx, { entityType: 'page', entityId: note, limit: 20 }).items,
    ).toHaveLength(1);
    expect(() =>
      services.links.create(dataOwnerCtx, {
        sourceType: 'page',
        sourceId: note,
        targetType: 'page',
        targetId: other,
        relation: 'related',
      }),
    ).toThrow(ForbiddenError);
    expect(() => {
      services.links.delete(dataOwnerCtx, created.id);
    }).toThrow(ForbiddenError);

    // Membro removido perde a listagem e a exclusão do vínculo: 404.
    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, dataOwner)))
      .run();
    expect(() =>
      services.links.list(dataOwnerCtx, { entityType: 'page', entityId: note, limit: 20 }),
    ).toThrow(NotFoundError);
    expect(() => {
      services.links.delete(dataOwnerCtx, created.id);
    }).toThrow(NotFoundError);
    expect(() =>
      services.links.create(dataOwnerCtx, {
        sourceType: 'page',
        sourceId: note,
        targetType: 'page',
        targetId: other,
        relation: 'related',
      }),
    ).toThrow(NotFoundError);
  });
});
