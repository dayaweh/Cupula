import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorBlock, EditorDoc, EditorInlineNode } from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  links as linksTable,
  newId,
  pages as pagesTable,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pages: PagesService;
let dreams: DreamsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-nota-sonhos-teste')),
    filesKey: Buffer.alloc(32, 73),
    dbKey: Buffer.alloc(32, 74),
    logger: silentLogger,
    now: env.clock.now,
  });
  pages = createPagesService(core);
  dreams = createDreamsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra-pessoa', env.clock.now);
}

function seedCupola(
  owner: Ctx,
  members: readonly { readonly ctx: Ctx; readonly role: 'owner' | 'editor' | 'viewer' }[],
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(cupolas)
    .values({
      id,
      userId: owner.userId,
      name: 'Casa',
      isPersonal: false,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  for (const member of members) {
    handle.db
      .insert(cupolaMembers)
      .values({
        id: newId(),
        userId: member.ctx.userId,
        cupolaId: id,
        role: member.role,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
  }
  return id;
}

function paragraph(...content: readonly EditorInlineNode[]): EditorBlock {
  return {
    type: 'paragraph',
    attrs: { blockId: newId() },
    ...(content.length === 0 ? {} : { content }),
  };
}

function docWithMentions(...refs: readonly EditorInlineNode[]): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [paragraph({ type: 'text', text: 'um dia ' }, ...refs)],
  };
}

function mention(dreamId: string, title: string): EditorInlineNode {
  return { type: 'dreamMention', attrs: { dreamId, title } };
}

describe('attached: sonhos da nota', () => {
  it('lista os sonhos mencionados e o sonho de que a nota é a nota ligada', () => {
    const page = pages.create(ctx, { title: 'Meu diário de sonhos' });
    const first = dreams.create(ctx, { title: 'Casa de pedra' });
    const second = dreams.create(ctx, { title: 'Morar perto de um farol' });
    const linked = dreams.create(ctx, { title: 'Viagem ao Japão' });

    pages.saveContent(ctx, page.id, {
      baseRevision: 1,
      doc: docWithMentions(mention(first.id, 'Casa de pedra'), mention(second.id, 'Farol')),
    });
    dreams.update(ctx, linked.id, linked.revision, { pageId: page.id });

    expect(pages.attached(ctx, page.id).dreams).toEqual([
      { id: first.id, title: 'Casa de pedra' },
      { id: second.id, title: 'Morar perto de um farol' },
      { id: linked.id, title: 'Viagem ao Japão' },
    ]);
  });

  it('não repete o sonho que é mencionado e é a nota ligada ao mesmo tempo', () => {
    const page = pages.create(ctx, { title: 'Nota do sonho' });
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    pages.saveContent(ctx, page.id, {
      baseRevision: 1,
      doc: docWithMentions(mention(dream.id, 'Casa de pedra')),
    });
    dreams.update(ctx, dream.id, dream.revision, { pageId: page.id });

    expect(pages.attached(ctx, page.id).dreams).toEqual([{ id: dream.id, title: 'Casa de pedra' }]);
  });

  it('sonho apagado some da resposta mesmo com o vínculo antigo vivo', () => {
    const page = pages.create(ctx, { title: 'Nota com sonho apagado' });
    const dream = dreams.create(ctx, { title: 'Sonho apagado' });
    pages.saveContent(ctx, page.id, {
      baseRevision: 1,
      doc: docWithMentions(mention(dream.id, 'Sonho apagado')),
    });

    dreams.remove(ctx, dream.id);
    const now = env.clock.now();
    handle.db
      .insert(linksTable)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        sourceType: 'page',
        sourceId: page.id,
        targetType: 'dream',
        targetId: dream.id,
        relation: 'mentions',
        metaJson: { title: 'Sonho apagado' },
      })
      .run();

    expect(pages.attached(ctx, page.id).dreams).toBeUndefined();
  });

  it('menção a sonho fora do papel do leitor some da resposta', () => {
    const owner = syntheticUser('Dona da cúpula');
    const cupolaId = seedCupola(owner, [{ ctx: owner, role: 'owner' }]);
    const cupolaDream = dreams.create(owner, { title: 'Casa da cúpula', cupolaId });
    const page = pages.create(ctx, { title: 'Nota pessoal' });
    const now = env.clock.now();
    handle.db
      .insert(linksTable)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        sourceType: 'page',
        sourceId: page.id,
        targetType: 'dream',
        targetId: cupolaDream.id,
        relation: 'mentions',
        metaJson: { title: 'Casa da cúpula' },
      })
      .run();

    expect(pages.attached(ctx, page.id).dreams).toBeUndefined();
  });

  it('nota de cúpula mostra o sonho da cúpula a um membro leitor', () => {
    const owner = syntheticUser('Dona da cúpula');
    const viewer = syntheticUser('Leitora da cúpula');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: viewer, role: 'viewer' },
    ]);
    const dream = dreams.create(owner, { title: 'Casa da cúpula', cupolaId });
    const page = pages.create(owner, { title: 'Nosso quadro' });
    handle.db.update(pagesTable).set({ cupolaId }).where(eq(pagesTable.id, page.id)).run();
    pages.saveContent(owner, page.id, {
      baseRevision: 1,
      doc: docWithMentions(mention(dream.id, 'Casa da cúpula')),
    });

    expect(pages.attached(viewer, page.id).dreams).toEqual([
      { id: dream.id, title: 'Casa da cúpula' },
    ]);
  });

  it('nota sem sonho não ganha a chave dreams', () => {
    const page = pages.create(ctx, { title: 'Nota comum' });

    expect(pages.attached(ctx, page.id)).not.toHaveProperty('dreams');
  });
});
