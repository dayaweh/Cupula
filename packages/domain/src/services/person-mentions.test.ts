import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorBlock, EditorDoc, EditorInlineNode } from '@cupula/contracts';
import {
  cupolaMembers,
  cupolas,
  files,
  newId,
  pages as pagesTable,
  people,
  personNameKey,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { DomainError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createLinksService } from './links.ts';
import type { LinksService } from './links.ts';
import { createPageLinksService } from './page-links.ts';
import type { PageLinksService } from './page-links.ts';
import { createPageVersionsService } from './page-versions.ts';
import type { PageVersionsService } from './page-versions.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';
import { createPersonMentionsService } from './person-mentions.ts';
import type { PersonMentionsService } from './person-mentions.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let pages: PagesService;
let versions: PageVersionsService;
let mentions: PersonMentionsService;
let pageLinks: PageLinksService;
let links: LinksService;

const LIST = { limit: 100 } as const;
const seededUsers = new Set<string>();

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-mencoes-teste')),
    filesKey: Buffer.alloc(32, 21),
    dbKey: Buffer.alloc(32, 22),
    logger: silentLogger,
    now: env.clock.now,
  });
  pages = createPagesService(core);
  versions = createPageVersionsService(core, {
    saveContent: (servicoCtx, id, input) => pages.saveContent(servicoCtx, id, input),
    pageDetail: (servicoCtx, id) => pages.get(servicoCtx, id),
  });
  mentions = createPersonMentionsService(core);
  pageLinks = createPageLinksService(core);
  links = createLinksService(core);
  seededUsers.clear();
});

afterEach(() => {
  handle.close();
  cleanup();
});

function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  seededUsers.add(id);
  return id;
}

function seedPerson(
  name: string,
  options: {
    readonly userId?: string;
    readonly pageId?: string | null;
    readonly photoFileId?: string | null;
    readonly deletedAt?: number | null;
  } = {},
): string {
  const id = newId();
  const userId = options.userId ?? ctx.userId;
  if (userId !== ctx.userId && !seededUsers.has(userId)) {
    syntheticUser(userId);
  }
  const now = env.clock.now();
  handle.db
    .insert(people)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      deletedAt: options.deletedAt ?? null,
      name,
      nameKey: personNameKey(name),
      pageId: options.pageId ?? null,
      photoFileId: options.photoFileId ?? null,
    })
    .run();
  return id;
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
  handle.db
    .insert(cupolaMembers)
    .values({
      id: newId(),
      userId: ctx.userId,
      cupolaId: id,
      role: 'owner',
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
  return id;
}

function seedPhoto(ownerId = ctx.userId): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(files)
    .values({
      id,
      userId: ownerId,
      createdAt: now,
      updatedAt: now,
      storageKey: id,
      sha256: 'c'.repeat(64),
      mime: 'image/webp',
      size: 12,
      originalName: 'retrato.webp',
    })
    .run();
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

function mention(personId: string, name: string): EditorInlineNode {
  return { type: 'personMention', attrs: { personId, name } };
}

function docWithMentions(...refs: readonly EditorInlineNode[]): EditorDoc {
  return docWith(paragraph({ type: 'text', text: 'almocei com ' }, ...refs));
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

describe('saveContent: menções de pessoa', () => {
  it('cria o vínculo de menção e o remove quando o nó sai do documento', () => {
    const page = pages.create(ctx, { title: 'Helena' });
    const personId = seedPerson('Helena Prado');

    save(page.id, 1, docWithMentions(mention(personId, 'Helena Prado')));

    expect(mentions.mentions(ctx, page.id).items).toEqual([
      { personId, name: 'Helena Prado', photoFileId: null, deleted: false },
    ]);
    const stored = links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items;
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      sourceType: 'page',
      sourceId: page.id,
      targetType: 'person',
      targetId: personId,
      relation: 'mentions',
      meta: { name: 'Helena Prado' },
    });

    save(page.id, 2, docWith(paragraph({ type: 'text', text: 'sem menção' })));

    expect(mentions.mentions(ctx, page.id).items).toEqual([]);
    expect(links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items).toEqual(
      [],
    );
  });

  it('restaurar uma versão reconcilia a menção de novo (R12)', () => {
    const page = pages.create(ctx, { title: 'Rever menção' });
    const personId = seedPerson('Helena Prado');
    save(page.id, 1, docWithMentions(mention(personId, 'Helena Prado')));
    const withMention = versions.create(ctx, page.id, { label: 'com menção' });

    const stored = links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items;
    expect(stored).toHaveLength(1);
    links.delete(ctx, stored[0]?.id ?? '');
    expect(links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items).toEqual(
      [],
    );

    versions.restore(ctx, page.id, withMention.id, { baseRevision: 2 });
    expect(
      links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items,
    ).toHaveLength(1);

    save(page.id, 2, docWith(paragraph({ type: 'text', text: 'sem menção' })));
    expect(links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items).toEqual(
      [],
    );

    versions.restore(ctx, page.id, withMention.id, { baseRevision: 3 });
    expect(
      links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items,
    ).toHaveLength(1);
  });

  it('id morto, desconhecido ou de outro dono vira texto e a nota continua salvando', () => {
    const page = pages.create(ctx, { title: 'Nota com id morto' });
    const personId = seedPerson('Helena Prado');
    const outsider = syntheticUser('Outra pessoa');
    const foreignPerson = seedPerson('Helena Secreta', { userId: outsider });
    const unknownId = newId();

    save(page.id, 1, docWithMentions(mention(personId, 'Helena Prado')));
    expect(
      links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items,
    ).toHaveLength(1);

    handle.db
      .update(people)
      .set({ deletedAt: env.clock.now() })
      .where(eq(people.id, personId))
      .run();

    expect(() =>
      save(
        page.id,
        2,
        docWith(
          paragraph(
            { type: 'text', text: 'almocei com ' },
            mention(personId, 'Helena Prado'),
            mention(unknownId, 'Fulana Desconhecida'),
            mention(foreignPerson, 'Helena Disfarçada'),
          ),
          paragraph({ type: 'text', text: 'depois da exclusão' }),
        ),
      ),
    ).not.toThrow();

    expect(links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items).toEqual(
      [],
    );
    expect(
      links.list(ctx, { entityType: 'person', entityId: foreignPerson, limit: 100 }).items,
    ).toEqual([]);
    expect(JSON.stringify(pages.get(ctx, page.id).doc)).toContain('personMention');
    expect(mentions.mentions(ctx, page.id).items).toEqual([
      { personId, name: 'Helena Prado', photoFileId: null, deleted: true },
      { personId: unknownId, name: 'Fulana Desconhecida', photoFileId: null, deleted: true },
      { personId: foreignPerson, name: 'Helena Disfarçada', photoFileId: null, deleted: true },
    ]);
  });

  it('nota de cúpula com menção responde 400 e não grava o documento', () => {
    const cupolaId = seedCupola('Casa');
    const page = pages.create(ctx, { title: 'Nota da cúpula' });
    handle.db
      .update(pagesTable)
      .set({ cupolaId, parentId: null })
      .where(eq(pagesTable.id, page.id))
      .run();
    const personId = seedPerson('Helena Prado');

    const error = expectError(() =>
      save(page.id, 1, docWithMentions(mention(personId, 'Helena Prado'))),
    );
    expect(error).toBeInstanceOf(ValidationError);
    expect(error.code).toBe('validation_error');
    expect(error.message).toBe('Nota de cúpula não aceita menção de pessoa.');
    expect(pages.get(ctx, page.id).revision).toBe(1);
    expect(JSON.stringify(pages.get(ctx, page.id).doc)).not.toContain('personMention');
    expect(links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items).toEqual(
      [],
    );
    expect(mentions.mentions(ctx, page.id).items).toEqual([]);

    expect(() =>
      save(page.id, 1, docWith(paragraph({ type: 'text', text: 'texto sem menção' }))),
    ).not.toThrow();
    expect(pages.get(ctx, page.id).revision).toBe(2);
  });

  it('mentions resolve o nome atual, a foto e a ordem do documento', () => {
    const page = pages.create(ctx, { title: 'Com duas pessoas' });
    const helena = seedPerson('Helena Prado');
    const tomas = seedPerson('Tomás');
    const photo = seedPhoto();

    save(
      page.id,
      1,
      docWithMentions(
        mention(tomas, 'Tomás'),
        mention(helena, 'Helena'),
        mention(tomas, 'Tomás de novo'),
      ),
    );

    expect(mentions.mentions(ctx, page.id).items).toEqual([
      { personId: tomas, name: 'Tomás', photoFileId: null, deleted: false },
      { personId: helena, name: 'Helena Prado', photoFileId: null, deleted: false },
    ]);

    handle.db
      .update(people)
      .set({ name: 'Helena Prado Silva', photoFileId: photo })
      .where(eq(people.id, helena))
      .run();

    expect(mentions.mentions(ctx, page.id).items).toEqual([
      { personId: tomas, name: 'Tomás', photoFileId: null, deleted: false },
      {
        personId: helena,
        name: 'Helena Prado Silva',
        photoFileId: photo,
        deleted: false,
      },
    ]);
  });

  it('mentions de página de outro dono ou na lixeira responde 404', () => {
    const outsider = syntheticUser('Outra pessoa');
    const foreignPage = newId();
    const now = env.clock.now();
    handle.db
      .insert(pagesTable)
      .values({
        id: foreignPage,
        userId: outsider,
        createdAt: now,
        updatedAt: now,
        title: 'Alheia',
        titleKey: personNameKey('Alheia'),
      })
      .run();

    expect(() => mentions.mentions(ctx, foreignPage)).toThrow(NotFoundError);
    expect(() => mentions.mentions(ctx, newId())).toThrow(NotFoundError);

    const page = pages.create(ctx, { title: 'Na lixeira' });
    pages.trash(ctx, page.id);
    expect(() => mentions.mentions(ctx, page.id)).toThrow(NotFoundError);
  });

  it('notes lista as notas que mencionam a pessoa, da mais recente para a mais antiga', () => {
    const personId = seedPerson('Helena Prado');
    const older = pages.create(ctx, { title: 'Almoço de domingo' });
    save(older.id, 1, docWithMentions(mention(personId, 'Helena Prado')));
    env.clock.advance(1_000);
    const newer = pages.create(ctx, { title: 'Reunião do condomínio', icon: '🏠' });
    save(newer.id, 1, docWithMentions(mention(personId, 'Helena Prado')));
    const notMentioned = pages.create(ctx, { title: 'Sem menção' });
    links.create(ctx, {
      sourceType: 'page',
      sourceId: notMentioned.id,
      targetType: 'person',
      targetId: personId,
      relation: 'related',
    });

    const linkOfNewer = links
      .list(ctx, {
        entityType: 'person',
        entityId: personId,
        limit: 100,
      })
      .items.find((item) => item.sourceId === newer.id);
    const linkOfOlder = links
      .list(ctx, {
        entityType: 'person',
        entityId: personId,
        limit: 100,
      })
      .items.find((item) => item.sourceId === older.id);

    const first = mentions.notes(ctx, personId, { limit: 1 });
    expect(first.items).toEqual([
      {
        linkId: linkOfNewer?.id,
        pageId: newer.id,
        title: 'Reunião do condomínio',
        icon: '🏠',
        updatedAt: newer.updatedAt,
      },
    ]);
    expect(first.nextCursor).not.toBeNull();

    const second = mentions.notes(ctx, personId, { limit: 1, cursor: first.nextCursor ?? '' });
    expect(second.items).toEqual([
      {
        linkId: linkOfOlder?.id,
        pageId: older.id,
        title: 'Almoço de domingo',
        icon: null,
        updatedAt: older.updatedAt,
      },
    ]);
    expect(second.nextCursor).toBeNull();

    const all = mentions.notes(ctx, personId, { limit: 100 }).items;
    expect(all.map((item) => item.pageId)).toEqual([newer.id, older.id]);
    expect(all.some((item) => item.pageId === notMentioned.id)).toBe(false);

    pages.trash(ctx, older.id);
    expect(mentions.notes(ctx, personId, { limit: 100 }).items.map((item) => item.pageId)).toEqual([
      newer.id,
    ]);
  });

  it('notes de pessoa de outro dono, apagada ou inexistente responde 404', () => {
    const outsider = syntheticUser('Outra pessoa');
    const foreignPerson = seedPerson('Helena Secreta', { userId: outsider });
    const deletedPerson = seedPerson('Helena Apagada', { deletedAt: env.clock.now() });

    expect(() => mentions.notes(ctx, foreignPerson, { limit: 100 })).toThrow(NotFoundError);
    expect(() => mentions.notes(ctx, deletedPerson, { limit: 100 })).toThrow(NotFoundError);
    expect(() => mentions.notes(ctx, newId(), { limit: 100 })).toThrow(NotFoundError);
  });

  it('attached lista a pessoa dona da nota', () => {
    const page = pages.create(ctx, { title: 'Nota da Helena' });
    const photo = seedPhoto();
    const personId = seedPerson('Helena Prado', { pageId: page.id, photoFileId: photo });

    expect(pages.attached(ctx, page.id).person).toEqual({
      id: personId,
      name: 'Helena Prado',
      photoFileId: photo,
    });

    const other = pages.create(ctx, { title: 'Nota comum' });
    expect(pages.attached(ctx, other.id).person).toBeNull();

    handle.db
      .update(people)
      .set({ deletedAt: env.clock.now() })
      .where(eq(people.id, personId))
      .run();
    expect(pages.attached(ctx, page.id).person).toBeNull();
  });

  it('criar a nota com menção no documento já grava o vínculo', () => {
    const personId = seedPerson('Helena Prado');
    const page = pages.create(ctx, {
      title: 'Já nasce com menção',
      doc: docWithMentions(mention(personId, 'Helena Prado')),
    });

    expect(
      links.list(ctx, { entityType: 'person', entityId: personId, limit: 100 }).items,
    ).toHaveLength(1);
    expect(mentions.mentions(ctx, page.id).items).toEqual([
      { personId, name: 'Helena Prado', photoFileId: null, deleted: false },
    ]);
  });

  it('purgar a nota da pessoa desliga o vínculo e não quebra a chave estrangeira', async () => {
    const page = pages.create(ctx, { title: 'Nota da Helena' });
    const personId = seedPerson('Helena Prado', { pageId: page.id });

    pages.trash(ctx, page.id);
    const result = await pages.purge(ctx, page.id);

    expect(result.pages).toBe(1);
    const row = handle.db.select().from(people).where(eq(people.id, personId)).get();
    expect(row?.pageId).toBeNull();
    expect(row?.deletedAt).toBeNull();
  });

  it('a menção de pessoa não vira backlink de página nem entra no grafo', () => {
    const personId = seedPerson('Helena Prado');
    const page = pages.create(ctx, { title: 'Diário' });
    const other = pages.create(ctx, { title: 'Outra nota' });
    save(page.id, 1, docWithMentions(mention(personId, 'Helena Prado')));

    expect(pageLinks.backlinks(ctx, page.id, LIST).items).toEqual([]);
    expect(pageLinks.backlinks(ctx, other.id, LIST).items).toEqual([]);
    expect(pageLinks.outgoing(ctx, page.id, LIST).items).toEqual([]);

    const graph = pageLinks.graph(ctx, { pageId: page.id, depth: 2 });
    expect(graph.nodes.map((node) => node.id)).toEqual([page.id]);
    expect(graph.edges).toEqual([]);
    expect(graph.truncated).toBe(false);
  });
});
