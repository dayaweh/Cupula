import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorDoc } from '@cupula/contracts';
import { cupolaMembers, cupolas, newId, pages, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { ForbiddenError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

/**
 * SEG-6-03 (fase 6, seções 4.5, 6.3 e 6.7): arquivo citado por nota de cúpula não usa o
 * atalho do próprio dono. `viewer` dono dos dados não apaga o anexo e membro removido não
 * baixa nem lê o metadado.
 */

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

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

function removeMember(userId: string): void {
  handle.db
    .update(cupolaMembers)
    .set({ deletedAt: env.clock.now() })
    .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, userId)))
    .run();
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

describe('arquivo citado por nota de cúpula (SEG-6-03)', () => {
  it('viewer dono dos dados não apaga e removido não baixa o anexo', async () => {
    const dataOwner = syntheticUser('Duda');
    addMember(dataOwner, 'editor');
    const dataOwnerCtx = userCtx(dataOwner, 'req-duda', env.clock.now);
    const note = createCupolaNote(dataOwnerCtx, 'Nota da reforma');
    const meta = await services.files.upload(dataOwnerCtx, {
      bytes: PNG,
      originalName: 'planta.png',
      pageId: note,
    });

    // Rebaixado a viewer, o dono dos dados do arquivo ainda lê pelo papel da página.
    handle.db
      .update(cupolaMembers)
      .set({ role: 'viewer' })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, dataOwner)))
      .run();
    expect(services.files.getMeta(dataOwnerCtx, meta.id).id).toBe(meta.id);
    expect(() => {
      services.files.delete(dataOwnerCtx, meta.id);
    }).toThrow(ForbiddenError);

    // Removido, perde o metadado e o conteúdo, mesmo sendo o dono da linha.
    removeMember(dataOwner);
    expect(() => services.files.getMeta(dataOwnerCtx, meta.id)).toThrow(NotFoundError);
    await expect(services.files.getContent(dataOwnerCtx, meta.id)).rejects.toThrow(NotFoundError);
  });
});
