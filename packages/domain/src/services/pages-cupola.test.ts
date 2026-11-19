import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import {
  attachments,
  cupolaMembers,
  cupolas,
  DEFAULT_PROJECT_STATUSES,
  files as filesTable,
  newId,
  pageContents,
  pageVersions,
  pages,
  projectStatuses,
  projects,
  taggings,
  tags as tagsTable,
  tasks as tasksTable,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

/**
 * Nota de projeto (contrato da fase 6, seções 2.2, 2.4, 4.5, 6.2, 6.3 e 9.2 B4): o acesso por
 * papel da cúpula atravessa página, conteúdo, versões, links, anexos, capa, tags, exportação,
 * lixeira e purga. O usuário sintético vive no mesmo banco, sem sessão de navegador (2.1).
 *
 * A nota é criada como página pessoal e ligada por `UPDATE pages SET cupola_id`, o mesmo efeito
 * do vínculo do projeto (B3, 2.2): `pages.user_id` continua o dono dos dados.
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
let note: ReturnType<Services['pages']['create']>;
let editor: string;
let editorCtx: Ctx;
let viewer: string;
let viewerCtx: Ctx;
let outsiderCtx: Ctx;

const LIST = { limit: 100 } as const;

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

function docWithLinks(...targets: readonly string[]): EditorDoc {
  return editorDocSchema.parse({
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: newId() },
        content: targets.map((target) => ({ type: 'wikilink', attrs: { target } })),
      },
    ],
  });
}

/** Usuário sintético no mesmo banco, sem sessão de navegador (2.1 e 6.7). */
function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function addMember(userId: string, role: 'owner' | 'editor' | 'viewer', cupola = cupolaId) {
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
  // Os seis status padrão, como a criação da cúpula faz (2.3): o projeto semeado precisa de um.
  DEFAULT_PROJECT_STATUSES.forEach((status, position) => {
    handle.db
      .insert(projectStatuses)
      .values({
        id: newId(),
        userId: ctx.userId,
        cupolaId: id,
        name: status.name,
        kind: status.kind,
        palette: status.palette,
        position,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      })
      .run();
  });
  return id;
}

/** Cria a página pessoal com o serviço e a converte em nota de cúpula pelo banco. */
function createNote(title: string, cupola = cupolaId, userId = ctx.userId): string {
  const ownerCtx = userId === ctx.userId ? ctx : userCtx(userId, 'req-nota', env.clock.now);
  const page = services.pages.create(ownerCtx, { title, doc: docWithText('versão inicial') });
  handle.db
    .update(pages)
    .set({ cupolaId: cupola, parentId: null })
    .where(eq(pages.id, page.id))
    .run();
  return page.id;
}

function statusOf(cupola = cupolaId): string {
  const row = handle.db
    .select({ id: projectStatuses.id })
    .from(projectStatuses)
    .where(
      and(
        eq(projectStatuses.cupolaId, cupola),
        eq(projectStatuses.kind, 'not_started'),
        isNull(projectStatuses.deletedAt),
      ),
    )
    .orderBy(asc(projectStatuses.position))
    .get();
  if (row === undefined) {
    throw new Error('faltou o status padrão da cúpula');
  }
  return row.id;
}

function seedProject(pageId: string, options: { deleted?: boolean } = {}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projects)
    .values({
      id,
      userId: ctx.userId,
      cupolaId,
      statusId: statusOf(),
      name: 'Reforma da cozinha',
      palette: 'blue',
      priority: 'none',
      pageId,
      createdAt: now,
      updatedAt: now,
      ...(options.deleted === true ? { deletedAt: now } : {}),
    })
    .run();
  return id;
}

function pageRow(id: string) {
  return handle.db.select().from(pages).where(eq(pages.id, id)).get();
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  services = env.vault.services;
  cupolaId = seedCupola('Casa');
  editor = syntheticUser('Edu');
  viewer = syntheticUser('Vera');
  const outsider = syntheticUser('De fora');
  addMember(editor, 'editor');
  addMember(viewer, 'viewer');
  editorCtx = userCtx(editor, 'req-editor', env.clock.now);
  viewerCtx = userCtx(viewer, 'req-viewer', env.clock.now);
  outsiderCtx = userCtx(outsider, 'req-fora', env.clock.now);
  const noteId = createNote('Reforma da cozinha');
  const stored = pageRow(noteId);
  if (stored === undefined) {
    throw new Error('faltou a nota semeada');
  }
  note = services.pages.get(ctx, noteId);
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('página pessoal continua igual (item 1)', () => {
  it('página pessoal não tem cúpula nem papel e o dono escreve como sempre', () => {
    const personal = services.pages.create(ctx, { title: 'Minha nota' });
    expect(services.pages.get(ctx, personal.id)).toMatchObject({
      cupolaId: null,
      myRole: null,
    });
    expect(() =>
      services.pages.saveContent(ctx, personal.id, {
        baseRevision: 1,
        doc: docWithText('editada'),
      }),
    ).not.toThrow();
  });
});

describe('nota de cúpula: papel decide leitura e escrita (item 2)', () => {
  it('viewer lê e editor escreve; o detalhe devolve cúpula e papel real', () => {
    expect(services.pages.get(viewerCtx, note.id)).toMatchObject({
      cupolaId,
      myRole: 'viewer',
      title: 'Reforma da cozinha',
    });
    expect(services.pages.get(editorCtx, note.id).myRole).toBe('editor');

    expect(() =>
      services.pages.saveContent(viewerCtx, note.id, {
        baseRevision: 1,
        doc: docWithText('tentativa do viewer'),
      }),
    ).toThrow(ForbiddenError);
    expect(() => services.pages.update(viewerCtx, note.id, { title: 'Outro' })).toThrow(
      ForbiddenError,
    );
    expect(() => services.pageVersions.create(viewerCtx, note.id, {})).toThrow(ForbiddenError);
    expect(services.pageVersions.list(viewerCtx, note.id, { limit: 10 }).items).toEqual([]);

    expect(services.pages.update(editorCtx, note.id, { title: 'Reforma renomeada' }).title).toBe(
      'Reforma renomeada',
    );
    expect(
      services.pages.saveContent(editorCtx, note.id, {
        baseRevision: 1,
        doc: docWithText('versão do editor'),
      }),
    ).toMatchObject({ revision: 2 });
    const firstBlock = services.pages.get(viewerCtx, note.id).doc.content[0];
    expect(firstBlock?.type === 'paragraph' ? firstBlock.content?.[0] : undefined).toMatchObject({
      type: 'text',
      text: 'versão do editor',
    });
  });
});

describe('não-membro e membro removido recebem 404 (item 3)', () => {
  it('todas as portas da página escondem a nota de quem está fora', () => {
    expect(() => services.pages.get(outsiderCtx, note.id)).toThrow(NotFoundError);
    expect(() => services.pages.update(outsiderCtx, note.id, { title: 'x' })).toThrow(
      NotFoundError,
    );
    expect(() =>
      services.pages.saveContent(outsiderCtx, note.id, {
        baseRevision: 1,
        doc: docWithText('x'),
      }),
    ).toThrow(NotFoundError);
    expect(() => services.pages.exportMarkdown(outsiderCtx, note.id)).toThrow(NotFoundError);
    expect(() => services.pageVersions.list(outsiderCtx, note.id, { limit: 10 })).toThrow(
      NotFoundError,
    );
    expect(() => services.pageLinks.backlinks(outsiderCtx, note.id, { limit: 10 })).toThrow(
      NotFoundError,
    );
    expect(() => services.pages.attached(outsiderCtx, note.id)).toThrow(NotFoundError);

    // Membro removido perde o acesso, mas a nota continua na cúpula para os demais.
    const removed = syntheticUser('Removido');
    addMember(removed, 'editor');
    const removedCtx = userCtx(removed, 'req-removido', env.clock.now);
    expect(services.pages.get(removedCtx, note.id).id).toBe(note.id);
    handle.db
      .update(cupolaMembers)
      .set({ deletedAt: env.clock.now() })
      .where(and(eq(cupolaMembers.cupolaId, cupolaId), eq(cupolaMembers.userId, removed)))
      .run();
    expect(() => services.pages.get(removedCtx, note.id)).toThrow(NotFoundError);
    expect(services.pages.get(viewerCtx, note.id).id).toBe(note.id);
  });
});

describe('lixeira, restauração e purga são do owner (item 4)', () => {
  it('editor não apaga nem restaura; owner apaga, restaura e purga', async () => {
    expect(() => services.pages.trash(editorCtx, note.id)).toThrow(ForbiddenError);
    expect(services.pages.trash(ctx, note.id)).toEqual({ trashed: 1 });
    // Na lixeira a leitura viva responde 404 para todo mundo, inclusive para o viewer.
    expect(() => services.pages.get(viewerCtx, note.id)).toThrow(NotFoundError);
    expect(() => services.pages.restore(editorCtx, note.id)).toThrow(ForbiddenError);
    expect(services.pages.restore(ctx, note.id).id).toBe(note.id);

    services.pages.trash(ctx, note.id);
    await expect(services.pages.purge(editorCtx, note.id)).rejects.toThrow(ForbiddenError);
    expect((await services.pages.purge(ctx, note.id)).pages).toBe(1);
    expect(pageRow(note.id)).toBeUndefined();
  });

  it('o dono da cúpula apaga a nota mesmo quando o dono dos dados é outro membro', async () => {
    // A nota nasce do editor (dono dos dados), mas quem manda na lixeira é o `owner` (2.2).
    const editorNote = services.pages.create(editorCtx, {
      title: 'Nota do editor',
      doc: docWithText('conteúdo do editor'),
    });
    handle.db
      .update(pages)
      .set({ cupolaId, parentId: null })
      .where(eq(pages.id, editorNote.id))
      .run();
    expect(services.pages.get(ctx, editorNote.id)).toMatchObject({
      cupolaId,
      myRole: 'owner',
    });

    expect(services.pages.trash(ctx, editorNote.id)).toEqual({ trashed: 1 });
    expect(services.pages.restore(ctx, editorNote.id).id).toBe(editorNote.id);
    services.pages.trash(ctx, editorNote.id);
    await expect(services.pages.purge(ctx, editorNote.id)).resolves.toMatchObject({ pages: 1 });
    expect(pageRow(editorNote.id)).toBeUndefined();
  });
});

describe('linhas filhas ficam no dono dos dados (item 5)', () => {
  it('o editor grava conteúdo, anexo e versão com pages.user_id; o ator fica na atividade', () => {
    services.pages.saveContent(editorCtx, note.id, {
      baseRevision: 1,
      doc: docWithText('conteúdo do editor'),
    });
    services.pageVersions.create(editorCtx, note.id, { label: 'do editor' });

    const content = handle.db
      .select()
      .from(pageContents)
      .where(eq(pageContents.pageId, note.id))
      .get();
    expect(content).toMatchObject({ userId: ctx.userId, revision: 2 });
    const version = handle.db
      .select()
      .from(pageVersions)
      .where(and(eq(pageVersions.pageId, note.id), eq(pageVersions.kind, 'manual')))
      .get();
    expect(version).toMatchObject({ userId: ctx.userId, actorType: 'user' });

    const activity = services.activity.list(editorCtx, { ...LIST, entityType: 'page' }).items;
    expect(activity.some((entry) => entry.summary === 'Nota editada')).toBe(true);

    // O índice de busca fica com o dono dos dados (6.3): o editor não acha a nota alheia.
    services.pages.update(editorCtx, note.id, { title: 'Reforma confidencial' });
    const ownerHits = services.search
      .query(ctx, { q: 'reforma confidencial', limit: 10 })
      .items.map((hit) => hit.entityId);
    expect(ownerHits).toContain(note.id);
    const editorHits = services.search
      .query(editorCtx, { q: 'reforma confidencial', limit: 10 })
      .items.map((hit) => hit.entityId);
    expect(editorHits).not.toContain(note.id);
  });
});

describe('arquivo enviado com pageId fica no dono dos dados (item 6)', () => {
  it('envio do editor grava files e attachments sob o dono; o ator vai na atividade', async () => {
    const meta = await services.files.upload(editorCtx, {
      bytes: PNG,
      originalName: 'planta.png',
      pageId: note.id,
    });

    const file = handle.db.select().from(filesTable).where(eq(filesTable.id, meta.id)).get();
    expect(file?.userId).toBe(ctx.userId);
    const attachment = handle.db
      .select()
      .from(attachments)
      .where(and(eq(attachments.entityId, note.id), eq(attachments.fileId, meta.id)))
      .get();
    expect(attachment).toMatchObject({ userId: ctx.userId, entityType: 'page' });

    const activity = services.activity.list(editorCtx, { ...LIST, entityType: 'file' }).items;
    expect(activity.map((entry) => entry.summary)).toContain('Arquivo enviado');
  });
});

describe('listas pessoais não mostram nota de cúpula (item 7)', () => {
  it('árvore, favoritos, recentes, caixa, lixeira e grafo filtram a nota', () => {
    // Metadados pessoais semeados direto: a própria API os recusa em nota de cúpula (item 8).
    handle.db
      .update(pages)
      .set({ isFavorite: true, inboxedAt: env.clock.now() })
      .where(eq(pages.id, note.id))
      .run();

    expect(services.pages.list(ctx, LIST).items.map((item) => item.id)).not.toContain(note.id);
    expect(services.pages.listFavorites(ctx, LIST).items.map((item) => item.id)).not.toContain(
      note.id,
    );
    expect(
      services.pages.listRecent(ctx, { limit: 10 }).items.map((item) => item.id),
    ).not.toContain(note.id);
    expect(services.pages.listInbox(ctx, LIST).items.map((item) => item.id)).not.toContain(note.id);
    expect(services.pageLinks.graph(ctx, { depth: 2 }).nodes.map((node) => node.id)).not.toContain(
      note.id,
    );

    services.pages.trash(ctx, note.id);
    expect(services.pages.listTrash(ctx, LIST).items.map((item) => item.id)).not.toContain(note.id);
    services.pages.restore(ctx, note.id);
  });
});

describe('move e favorito são recusados na nota de cúpula (item 8)', () => {
  it('move, favorito, fixado e filha sob a nota respondem conflito', () => {
    expect(() => services.pages.move(ctx, note.id, { parentId: null, position: 0 })).toThrow(
      ConflictError,
    );
    expect(() => services.pages.update(ctx, note.id, { isFavorite: true })).toThrow(ConflictError);
    expect(() => services.pages.update(ctx, note.id, { isPinned: true })).toThrow(ConflictError);
    expect(() => services.pages.create(ctx, { title: 'Filha', parentId: note.id })).toThrow(
      ConflictError,
    );

    const personal = services.pages.create(ctx, { title: 'Pessoal' });
    expect(() => services.pages.move(ctx, personal.id, { parentId: note.id, position: 0 })).toThrow(
      ConflictError,
    );
  });
});

describe('link-targets e backlinks só dentro da mesma cúpula (item 9)', () => {
  it('o [[ ]] de nota de cúpula não atravessa para a árvore pessoal nem para outra cúpula', () => {
    const cupolaB = seedCupola('Família');
    const targetA = createNote('Reforma etapa um');
    // Nota da outra cúpula com o mesmo título da nota da cúpula A.
    createNote('Reforma etapa um', cupolaB);
    const personal = services.pages.create(ctx, { title: 'Pessoal' });

    services.pages.saveContent(editorCtx, note.id, {
      baseRevision: 1,
      doc: docWithLinks('Reforma etapa um'),
    });
    const backlinks = services.pageLinks.backlinks(viewerCtx, targetA, { limit: 20 });
    expect(backlinks.items.map((item) => item.pageId)).toEqual([note.id]);

    // O autocomplete da cúpula acha a nota da cúpula; o pessoal acha só a página pessoal.
    const inCupola = services.pageLinks.linkTargets(editorCtx, 'reforma etapa', cupolaId);
    expect(inCupola.items.map((item) => item.id)).toContain(targetA);
    expect(inCupola.items).toHaveLength(1);
    const personalTargets = services.pageLinks.linkTargets(ctx, 'pessoal');
    expect(personalTargets.items.map((item) => item.id)).toEqual([personal.id]);
    expect(() => services.pageLinks.linkTargets(outsiderCtx, 'reforma', cupolaId)).toThrow(
      NotFoundError,
    );

    // A página pessoal não é alvo do [[ ]] da nota de cúpula: fica pendente e sem backlink.
    services.pages.saveContent(editorCtx, note.id, {
      baseRevision: 2,
      doc: docWithLinks('Pessoal'),
    });
    const outgoing = services.pageLinks.outgoing(editorCtx, note.id, { limit: 20 });
    expect(outgoing.items).toMatchObject([{ pending: true, targetId: null }]);
    expect(services.pageLinks.backlinks(ctx, personal.id, { limit: 20 }).items).toEqual([]);

    // Vínculo entre notas da mesma cúpula funciona nos dois sentidos.
    const outgoingA = services.pageLinks.outgoing(editorCtx, note.id, { limit: 20 });
    expect(outgoingA.items).toHaveLength(1);
  });
});

describe('attached não mostra item de outro membro (item 10)', () => {
  it('cada membro vê só os itens que são dele na nota de cúpula', () => {
    const now = env.clock.now();
    const ownerTask = newId();
    const editorTask = newId();
    for (const [id, userId, title] of [
      [ownerTask, ctx.userId, 'Tarefa do dono'],
      [editorTask, editor, 'Tarefa do editor'],
    ] as const) {
      handle.db
        .insert(tasksTable)
        .values({
          id,
          userId,
          title,
          pageId: note.id,
          createdAt: now,
          updatedAt: now,
        })
        .run();
    }

    expect(services.pages.attached(ctx, note.id).tasks.map((item) => item.id)).toEqual([ownerTask]);
    expect(services.pages.attached(editorCtx, note.id).tasks.map((item) => item.id)).toEqual([
      editorTask,
    ]);
    expect(services.pages.attached(viewerCtx, note.id).tasks).toEqual([]);
  });

  it('a nota de projeto devolve o projeto ligado; a página pessoal devolve nulo (4.5)', () => {
    const projectId = seedProject(note.id);

    for (const requester of [ctx, editorCtx, viewerCtx]) {
      expect(services.pages.attached(requester, note.id).project).toEqual({
        id: projectId,
        cupolaId,
        name: 'Reforma da cozinha',
        palette: 'blue',
      });
    }

    const personal = services.pages.create(ctx, { title: 'Nota pessoal' });
    expect(services.pages.attached(ctx, personal.id).project).toBeNull();
  });
});

describe('upload, download e delete de anexo e capa (item 11)', () => {
  it('anexo da nota: editor envia, viewer baixa, viewer não apaga e não-membro não baixa', async () => {
    const meta = await services.files.upload(editorCtx, {
      bytes: PNG,
      originalName: 'planta.png',
      pageId: note.id,
    });

    const downloaded = await services.files.getContent(viewerCtx, meta.id);
    expect(downloaded.mime).toBe('image/png');
    expect(Buffer.from(downloaded.bytes).equals(PNG)).toBe(true);
    expect(services.files.getMeta(viewerCtx, meta.id).id).toBe(meta.id);

    expect(() => {
      services.files.delete(viewerCtx, meta.id);
    }).toThrow(ForbiddenError);
    expect(() => services.files.getMeta(outsiderCtx, meta.id)).toThrow(NotFoundError);
    await expect(services.files.getContent(outsiderCtx, meta.id)).rejects.toThrow(NotFoundError);

    services.files.delete(editorCtx, meta.id);
    expect(() => services.files.getMeta(viewerCtx, meta.id)).toThrow(NotFoundError);
  });

  it('capa: editor usa arquivo pessoal seu, viewer não escreve e arquivo alheio é 404', async () => {
    const editorCover = await services.files.upload(editorCtx, {
      bytes: PNG,
      originalName: 'capa-editor.png',
    });
    expect(
      services.pages.update(editorCtx, note.id, { coverFileId: editorCover.id }).coverFileId,
    ).toBe(editorCover.id);
    expect(services.files.getMeta(viewerCtx, editorCover.id).id).toBe(editorCover.id);

    expect(() => services.pages.update(viewerCtx, note.id, { coverFileId: null })).toThrow(
      ForbiddenError,
    );

    const outsiderFile = await services.files.upload(outsiderCtx, {
      bytes: PNG,
      originalName: 'alheia.png',
    });
    expect(() =>
      services.pages.update(editorCtx, note.id, { coverFileId: outsiderFile.id }),
    ).toThrow(NotFoundError);
    expect(() => {
      services.files.delete(viewerCtx, editorCover.id);
    }).toThrow(ForbiddenError);
  });
});

describe('export.md segue o acesso da página (item 12)', () => {
  it('viewer exporta o conteúdo e o não-membro recebe 404', () => {
    services.pages.saveContent(editorCtx, note.id, {
      baseRevision: 1,
      doc: docWithText('texto compartilhado com a cúpula'),
    });

    const exported = services.pages.exportMarkdown(viewerCtx, note.id);
    expect(exported.fileName).toBe('Reforma da cozinha.md');
    expect(exported.markdown).toContain('texto compartilhado com a cúpula');
    expect(() => services.pages.exportMarkdown(outsiderCtx, note.id)).toThrow(NotFoundError);
  });
});

describe('purga desliga projects.page_id (item 13)', () => {
  it('apaga a nota e solta o projeto vivo e o excluído logicamente', async () => {
    const alive = seedProject(note.id);
    const removed = seedProject(note.id, { deleted: true });

    services.pages.trash(ctx, note.id);
    await services.pages.purge(ctx, note.id);

    const aliveRow = handle.db.select().from(projects).where(eq(projects.id, alive)).get();
    const removedRow = handle.db.select().from(projects).where(eq(projects.id, removed)).get();
    expect(aliveRow?.pageId).toBeNull();
    expect(removedRow?.pageId).toBeNull();
    expect(pageRow(note.id)).toBeUndefined();
  });
});

describe('tag de página de cúpula segue o papel (item 14)', () => {
  it('editor marca, viewer lê, viewer não marca e a linha fica no dono dos dados', () => {
    const tag = services.tags.create(ctx, { name: 'Reforma' });

    expect(
      services.tags.setTaggings(editorCtx, {
        entityType: 'page',
        entityId: note.id,
        tagIds: [tag.id],
      }).tagIds,
    ).toEqual([tag.id]);
    expect(
      handle.db
        .select()
        .from(taggings)
        .where(and(eq(taggings.entityType, 'page'), eq(taggings.entityId, note.id)))
        .get(),
    ).toMatchObject({ userId: ctx.userId, tagId: tag.id });

    expect(
      services.tags.listTaggings(viewerCtx, { entityType: 'page', entityId: note.id }).tagIds,
    ).toEqual([tag.id]);
    expect(() =>
      services.tags.setTaggings(viewerCtx, {
        entityType: 'page',
        entityId: note.id,
        tagIds: [],
      }),
    ).toThrow(ForbiddenError);
    expect(() =>
      services.tags.listTaggings(outsiderCtx, { entityType: 'page', entityId: note.id }),
    ).toThrow(NotFoundError);

    // A tag usada é a do dono dos dados: a tag pessoal do editor não entra na nota.
    const editorTag = services.tags.create(editorCtx, { name: 'Do editor' });
    expect(() =>
      services.tags.setTaggings(editorCtx, {
        entityType: 'page',
        entityId: note.id,
        tagIds: [editorTag.id],
      }),
    ).toThrow(NotFoundError);
    expect(handle.db.select().from(tagsTable).all()).toHaveLength(2);
    expect(handle.db.select().from(taggings).where(eq(taggings.tagId, editorTag.id)).all()).toEqual(
      [],
    );
  });
});
