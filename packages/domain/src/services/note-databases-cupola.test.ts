import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseBlockNode, EditorDoc } from '@cupula/contracts';
import { cupolaMembers, cupolas, newId, noteDbFields, noteDbRows, pages, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { ForbiddenError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

/**
 * SEG-6-01 (fase 6, seções 4.5, 6.3 e 6.7): o bloco de banco de dados da nota de cúpula
 * passa pelo mesmo `resolvePageAccess` da página. `viewer` dono dos dados não escreve, membro
 * removido recebe 404 e o `editor` que não é dono dos dados usa o bloco.
 */

let env: OpenVault;
let handle: DatabaseHandle;
let services: Services;
let ctx: Ctx;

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

let cupolaId: string;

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

function databaseNode(blockId: string): DatabaseBlockNode {
  return { type: 'databaseBlock', attrs: { blockId, view: 'table', title: 'Base' } };
}

function docWithBlock(blockId: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [{ type: 'paragraph', attrs: { blockId: newId() } }, databaseNode(blockId)],
  };
}

/** Cria a página como pessoal e a converte em nota de cúpula pelo vínculo do projeto (2.2). */
function createCupolaNote(author: Ctx, blockId: string): string {
  const page = services.pages.create(author, {
    title: 'Base da reforma',
    doc: docWithBlock(blockId),
  });
  handle.db.update(pages).set({ cupolaId, parentId: null }).where(eq(pages.id, page.id)).run();
  return page.id;
}

function roleRow(cupola = cupolaId, userId = ctx.userId) {
  return handle.db
    .select()
    .from(cupolaMembers)
    .where(and(eq(cupolaMembers.cupolaId, cupola), eq(cupolaMembers.userId, userId)))
    .get();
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

describe('bloco de banco de dados da nota de cúpula (SEG-6-01)', () => {
  it('viewer dono dos dados não escreve, removido recebe 404 e editor não dono usa o bloco', () => {
    const dataOwner = syntheticUser('Duda');
    const peerEditor = syntheticUser('Edu');
    addMember(dataOwner, 'editor');
    addMember(peerEditor, 'editor');
    const dataOwnerCtx = userCtx(dataOwner, 'req-duda', env.clock.now);
    const peerCtx = userCtx(peerEditor, 'req-edu', env.clock.now);

    const blockId = newId();
    const noteId = createCupolaNote(dataOwnerCtx, blockId);
    const fields = {
      fields: [{ key: 'nome', label: 'Nome', fieldType: 'text' as const }],
    };

    // O editor que não é dono dos dados escreve no bloco; a linha fica no dono dos dados.
    expect(
      services.noteDatabases.replaceFields(peerCtx, noteId, blockId, fields).items,
    ).toHaveLength(1);
    expect(services.noteDatabases.listFields(peerCtx, noteId, blockId).items).toHaveLength(1);
    expect(
      handle.db
        .select()
        .from(noteDbFields)
        .where(and(eq(noteDbFields.pageId, noteId), eq(noteDbFields.key, 'nome')))
        .get(),
    ).toMatchObject({ userId: dataOwner });

    const created = services.noteDatabases.createRow(peerCtx, noteId, blockId, {
      values: { nome: 'Tinta' },
    });
    expect(
      handle.db.select().from(noteDbRows).where(eq(noteDbRows.id, created.id)).get(),
    ).toMatchObject({ userId: dataOwner });

    // O dono dos dados rebaixado a viewer lê, mas não substitui campos nem cria linha.
    handle.db
      .update(cupolaMembers)
      .set({ role: 'viewer' })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, dataOwner)))
      .run();
    expect(services.noteDatabases.listFields(dataOwnerCtx, noteId, blockId).items).toHaveLength(1);
    expect(() =>
      services.noteDatabases.replaceFields(dataOwnerCtx, noteId, blockId, fields),
    ).toThrow(ForbiddenError);
    expect(() =>
      services.noteDatabases.createRow(dataOwnerCtx, noteId, blockId, {
        values: { nome: 'Do viewer' },
      }),
    ).toThrow(ForbiddenError);

    // Membro removido perde a leitura e a escrita: 404, e não lista vazia.
    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, dataOwner)))
      .run();
    expect(() => services.noteDatabases.listFields(dataOwnerCtx, noteId, blockId)).toThrow(
      NotFoundError,
    );
    expect(() =>
      services.noteDatabases.listRows(dataOwnerCtx, noteId, blockId, { limit: 10 }),
    ).toThrow(NotFoundError);
    expect(() =>
      services.noteDatabases.createRow(dataOwnerCtx, noteId, blockId, {
        values: { nome: 'Do removido' },
      }),
    ).toThrow(NotFoundError);
    expect(roleRow(cupolaId, dataOwner)?.deletedAt).not.toBeNull();
  });
});
