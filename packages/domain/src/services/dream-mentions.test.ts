import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorBlock, EditorDoc, EditorInlineNode } from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  dreamLinks,
  dreams as dreamsTable,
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
import { DomainError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createDreamsService } from './dreams.ts';
import type { DreamsService } from './dreams.ts';
import { createLinksService } from './links.ts';
import type { LinksService } from './links.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pages: PagesService;
let dreams: DreamsService;
let links: LinksService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-sonhos-mencoes-teste')),
    filesKey: Buffer.alloc(32, 71),
    dbKey: Buffer.alloc(32, 72),
    logger: silentLogger,
    now: env.clock.now,
  });
  pages = createPagesService(core);
  dreams = createDreamsService(core);
  links = createLinksService(core);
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

function docWith(...blocks: readonly EditorBlock[]): EditorDoc {
  return { type: 'doc', attrs: { version: 1 }, content: blocks };
}

function mention(dreamId: string, title: string): EditorInlineNode {
  return { type: 'dreamMention', attrs: { dreamId, title } };
}

function docWithMentions(...refs: readonly EditorInlineNode[]): EditorDoc {
  return docWith(paragraph({ type: 'text', text: 'um dia ' }, ...refs));
}

function save(pageId: string, baseRevision: number, doc: EditorDoc) {
  return pages.saveContent(ctx, pageId, { baseRevision, doc });
}

function expectError(run: () => unknown): DomainError {
  try {
    run();
  } catch (error) {
    if (error instanceof DomainError) {
      return error;
    }
    throw error;
  }
  throw new Error('A operação deveria ter falhado.');
}

function mentionLinks(dreamId: string, owner: Ctx = ctx) {
  return links.list(owner, { entityType: 'dream', entityId: dreamId, limit: 100 }).items;
}

describe('saveContent: menções de sonho', () => {
  it('cria o vínculo de menção e o remove quando o nó sai do documento', () => {
    const page = pages.create(ctx, { title: 'Casa de pedra' });
    const dream = dreams.create(ctx, { title: 'Casa de pedra com vista para o mar' });

    save(page.id, 1, docWithMentions(mention(dream.id, 'Casa de pedra com vista para o mar')));

    expect(mentionLinks(dream.id)).toHaveLength(1);
    expect(mentionLinks(dream.id)[0]).toMatchObject({
      sourceType: 'page',
      sourceId: page.id,
      targetType: 'dream',
      targetId: dream.id,
      relation: 'mentions',
      meta: { title: 'Casa de pedra com vista para o mar' },
    });

    save(page.id, 2, docWith(paragraph({ type: 'text', text: 'sem menção' })));

    expect(mentionLinks(dream.id)).toEqual([]);
  });

  it('não duplica o vínculo quando a nota é salva duas vezes com a mesma menção', () => {
    const page = pages.create(ctx, { title: 'Duas vezes' });
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });

    save(page.id, 1, docWithMentions(mention(dream.id, 'Casa de pedra')));
    save(page.id, 2, docWithMentions(mention(dream.id, 'Casa de pedra')));
    save(page.id, 3, docWithMentions(mention(dream.id, 'Casa de pedra')));

    expect(mentionLinks(dream.id)).toHaveLength(1);
  });

  it('atualiza o título guardado no vínculo quando o sonho é renomeado', () => {
    const page = pages.create(ctx, { title: 'Sonho que muda de nome' });
    const dream = dreams.create({ ...ctx }, { title: 'Casa' });

    save(page.id, 1, docWithMentions(mention(dream.id, 'Casa')));
    dreams.update(ctx, dream.id, dream.revision, { title: 'Casa de pedra' });
    save(page.id, 2, docWithMentions(mention(dream.id, 'Casa de pedra')));

    expect(mentionLinks(dream.id)[0]?.meta).toEqual({ title: 'Casa de pedra' });
  });

  it('nota pessoal recusa sonho de cúpula e não grava o documento', () => {
    const owner = syntheticUser('Dona da cúpula');
    const cupolaId = seedCupola(owner, [{ ctx: owner, role: 'owner' }]);
    const cupolaDream = dreams.create(owner, { title: 'Casa na praia', cupolaId });
    const page = pages.create(ctx, { title: 'Nota pessoal' });

    const error = expectError(() =>
      save(page.id, 1, docWithMentions(mention(cupolaDream.id, 'Casa na praia'))),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.code).toBe('validation_error');
    expect(pages.get(ctx, page.id).revision).toBe(1);
    expect(JSON.stringify(pages.get(ctx, page.id).doc)).not.toContain('dreamMention');
    expect(mentionLinks(cupolaDream.id, owner)).toEqual([]);

    expect(() =>
      save(page.id, 1, docWith(paragraph({ type: 'text', text: 'texto sem menção' }))),
    ).not.toThrow();
    expect(pages.get(ctx, page.id).revision).toBe(2);
  });

  it('nota de cúpula recusa sonho pessoal e sonho de outra cúpula', () => {
    const owner = syntheticUser('Dona da cúpula');
    const casa = seedCupola(owner, [{ ctx: owner, role: 'owner' }]);
    const outra = seedCupola(owner, [{ ctx: owner, role: 'owner' }]);
    const personalDream = dreams.create(owner, { title: 'Sonho pessoal' });
    const otherDream = dreams.create(owner, { title: 'Sonho da outra cúpula', cupolaId: outra });
    const page = pages.create(owner, { title: 'Nota da cúpula' });
    handle.db.update(pagesTable).set({ cupolaId: casa }).where(eq(pagesTable.id, page.id)).run();

    for (const dream of [personalDream, otherDream]) {
      const error = expectError(() =>
        pages.saveContent(owner, page.id, {
          baseRevision: 1,
          doc: docWithMentions(mention(dream.id, dream.title)),
        }),
      );
      expect(error).toBeInstanceOf(ValidationError);
      expect(error.code).toBe('validation_error');
    }
    expect(pages.get(owner, page.id).revision).toBe(1);
  });

  it('nota de cúpula menciona sonho da mesma cúpula, inclusive de outro membro', () => {
    const owner = syntheticUser('Dona da cúpula');
    const editor = syntheticUser('Editor da cúpula');
    const cupolaId = seedCupola(owner, [
      { ctx: owner, role: 'owner' },
      { ctx: editor, role: 'editor' },
    ]);
    const dream = dreams.create(owner, { title: 'Casa de pedra', cupolaId });
    const page = pages.create(owner, { title: 'Nosso quadro' });
    handle.db.update(pagesTable).set({ cupolaId }).where(eq(pagesTable.id, page.id)).run();

    pages.saveContent(editor, page.id, {
      baseRevision: 1,
      doc: docWithMentions(mention(dream.id, 'Casa de pedra')),
    });

    expect(mentionLinks(dream.id, owner)).toHaveLength(1);
  });

  it('id desconhecido ou apagado vira texto e o vínculo antigo sai', () => {
    const page = pages.create(ctx, { title: 'Nota com id morto' });
    const dream = dreams.create(ctx, { title: 'Sonho apagado' });
    const unknownId = newId();

    save(page.id, 1, docWithMentions(mention(dream.id, 'Sonho apagado')));
    expect(mentionLinks(dream.id)).toHaveLength(1);

    handle.db
      .update(dreamsTable)
      .set({ deletedAt: env.clock.now() })
      .where(eq(dreamsTable.id, dream.id))
      .run();

    expect(() =>
      save(
        page.id,
        2,
        docWithMentions(mention(dream.id, 'Sonho apagado'), mention(unknownId, 'Ninguém')),
      ),
    ).not.toThrow();

    expect(mentionLinks(dream.id)).toEqual([]);
    expect(mentionLinks(unknownId)).toEqual([]);
    expect(JSON.stringify(pages.get(ctx, page.id).doc)).toContain('dreamMention');
  });

  it('criar a nota com menção no documento já grava o vínculo', () => {
    const dream = dreams.create(ctx, { title: 'Sonho de nota nova' });
    const page = pages.create(ctx, {
      title: 'Já nasce com menção',
      doc: docWithMentions(mention(dream.id, 'Sonho de nota nova')),
    });

    expect(mentionLinks(dream.id)).toHaveLength(1);
    expect(mentionLinks(dream.id)[0]?.sourceId).toBe(page.id);
  });

  it('a menção de sonho não vira vínculo de página nem entra nas ligações do sonho', () => {
    const page = pages.create(ctx, { title: 'Diário' });
    const dream = dreams.create(ctx, { title: 'Casa de pedra' });
    save(page.id, 1, docWithMentions(mention(dream.id, 'Casa de pedra')));

    expect(
      handle.db.select().from(dreamLinks).where(eq(dreamLinks.dreamId, dream.id)).all(),
    ).toEqual([]);
  });

  it('nota de outro dono ou na lixeira responde 404', () => {
    const outsider = syntheticUser('Outra pessoa');
    const foreignPage = newId();
    const now = env.clock.now();
    handle.db
      .insert(pagesTable)
      .values({
        id: foreignPage,
        userId: outsider.userId,
        createdAt: now,
        updatedAt: now,
        title: 'Alheia',
        titleKey: 'alheia',
      })
      .run();

    expect(() =>
      pages.saveContent(ctx, foreignPage, {
        baseRevision: 1,
        doc: docWith(paragraph({ type: 'text', text: 'x' })),
      }),
    ).toThrow(NotFoundError);
  });
});
