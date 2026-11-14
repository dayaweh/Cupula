import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { files, newId, noteTemplates, pageContents, pages, tagNameKey, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { MAX_PAGE_DEPTH } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { toJsonObject } from '../registry.ts';
import { cleanup, LIST, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { PAGE_MOVE_TYPE, PAGE_TRASH_TYPE, registerBuiltinNoteTemplates } from './pages.ts';
import type { Services } from './index.ts';

/**
 * Testes da parte 1 de `PagesService` (contrato da fase 1, tarefa B1): árvore, metadados,
 * movimento com anti-ciclo e profundidade, lixeira com subárvore, desfazer e isolamento.
 */

let env: OpenVault;
let ctx: Ctx;
let services: Services;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
});

afterEach(cleanup);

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

function activity(entityType?: string) {
  return services.activity.list(ctx, {
    ...LIST,
    ...(entityType === undefined ? {} : { entityType }),
  }).items;
}

/** Segunda conexão, para semear linhas que o serviço não cria (arquivo, modelo, outro usuário). */
async function raw<T>(run: (handle: DatabaseHandle) => T): Promise<T> {
  const handle = await rawHandle(env.dataDir);
  try {
    return run(handle);
  } finally {
    handle.close();
  }
}

function ids(list: { items: { id: string }[] }): string[] {
  return list.items.map((item) => item.id);
}

describe('árvore de páginas', () => {
  it('cria raízes e filhas, lista por posição e devolve a trilha', () => {
    const a = services.pages.create(ctx, { title: 'A', doc: docWithText('primeira') });
    const b = services.pages.create(ctx, { title: 'B' });
    const child = services.pages.create(ctx, { title: 'Filha', parentId: a.id });

    expect([a.position, b.position, child.position]).toEqual([0, 1, 0]);
    expect(ids(services.pages.list(ctx, LIST))).toEqual([a.id, b.id]);
    expect(services.pages.list(ctx, LIST).nextCursor).toBeNull();
    expect(ids(services.pages.list(ctx, { ...LIST, parentId: a.id }))).toEqual([child.id]);
    expect(services.pages.list(ctx, { ...LIST, parentId: a.id }).items[0]).toMatchObject({
      parentId: a.id,
      title: 'Filha',
      hasChildren: false,
      childCount: 0,
    });
    expect(services.pages.get(ctx, a.id)).toMatchObject({
      hasChildren: true,
      childCount: 1,
      revision: 1,
      ancestors: [],
    });

    const detail = services.pages.get(ctx, child.id);
    expect(detail.ancestors).toEqual([{ id: a.id, title: 'A', icon: null }]);
    expect(detail.doc.attrs).toEqual({ version: 1 });
    expect(detail.doc.content).toHaveLength(1);
    const firstBlock = detail.doc.content[0];
    if (firstBlock?.type !== 'paragraph') {
      throw new Error('o documento deveria começar com um parágrafo');
    }
    expect(firstBlock.content ?? []).toEqual([]);
    expect(firstBlock.attrs.blockId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );

    // `position` explícita abre espaço entre os irmãos.
    const c = services.pages.create(ctx, { title: 'C', position: 1 });
    const roots = services.pages.list(ctx, LIST).items;
    expect(roots.map((page) => page.id)).toEqual([a.id, c.id, b.id]);
    expect(roots.map((page) => page.position)).toEqual([0, 1, 2]);

    // Título e busca acompanham a alteração (registro de entidades, seção 3.4).
    services.pages.update(ctx, a.id, { title: 'Relatório anual', icon: '📄' });
    expect(services.pages.get(ctx, a.id)).toMatchObject({
      title: 'Relatório anual',
      icon: '📄',
    });
    expect(
      services.search.query(ctx, { q: 'relatorio', limit: 5 }).items.map((hit) => hit.entityId),
    ).toContain(a.id);
  });

  it('Caixa de Entrada: cria sem pai, some da árvore e sai ao mover', () => {
    const root = services.pages.create(ctx, { title: 'Raiz' });
    const quick = services.pages.create(ctx, {
      title: 'Ideia rápida',
      inbox: true,
      parentId: root.id,
    });

    // `inbox: true` ignora `parentId` e marca a captura (seção 2.16).
    expect(quick.parentId).toBeNull();
    expect(quick.inboxedAt).toBe(env.clock.now());
    expect(ids(services.pages.list(ctx, LIST))).toEqual([root.id]);
    expect(ids(services.pages.listInbox(ctx, LIST))).toEqual([quick.id]);

    env.clock.advance(1_000);
    const moved = services.pages.move(ctx, quick.id, { parentId: null, position: 0 });
    expect(moved).toMatchObject({ parentId: null, position: 0, inboxedAt: null });
    expect(ids(services.pages.list(ctx, LIST))).toEqual([quick.id, root.id]);
    expect(services.pages.listInbox(ctx, LIST).items).toEqual([]);
  });

  it('modelo próprio entra pelo id e a referência inexistente é 404', async () => {
    const templateId = newId();
    const templateDoc = docWithText('Do modelo');
    await raw((handle) => {
      const now = env.clock.now();
      handle.db
        .insert(noteTemplates)
        .values({
          id: templateId,
          userId: ctx.userId,
          createdAt: now,
          updatedAt: now,
          name: 'Reunião',
          nameKey: tagNameKey('Reunião'),
          description: '',
          contentJson: toJsonObject(templateDoc),
        })
        .run();
    });

    const page = services.pages.create(ctx, { title: 'Da reunião', templateRef: templateId });
    expect(services.pages.get(ctx, page.id).doc).toEqual(templateDoc);
    expect(() => services.pages.create(ctx, { templateRef: newId() })).toThrow(NotFoundError);
    // Sem catálogo embutido instalado, `b.<slug>` não resolve (o catálogo é da B5).
    expect(() => services.pages.create(ctx, { templateRef: 'b.reuniao' })).toThrow(NotFoundError);

    registerBuiltinNoteTemplates((ref) => (ref === 'b.reuniao' ? templateDoc : null));
    const builtin = services.pages.create(ctx, { templateRef: 'b.reuniao' });
    expect(services.pages.get(ctx, builtin.id).doc).toEqual(templateDoc);

    expect(() => services.pages.create(ctx, { doc: templateDoc, templateRef: templateId })).toThrow(
      ValidationError,
    );
  });

  it('pagina por cursor sem repetir nem perder páginas', () => {
    const created = Array.from(
      { length: 12 },
      (_unused, index) => services.pages.create(ctx, { title: `Página ${index}` }).id,
    );

    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const result = services.pages.list(
        ctx,
        cursor === undefined ? { limit: 5 } : { limit: 5, cursor },
      );
      seen.push(...result.items.map((item) => item.id));
      if (result.nextCursor === null) {
        break;
      }
      cursor = result.nextCursor;
    }
    expect(seen).toEqual(created);
  });

  it('lista favoritos, recentes e devolve favorito/fixado', () => {
    const a = services.pages.create(ctx, { title: 'A' });
    env.clock.advance(1_000);
    const b = services.pages.create(ctx, { title: 'B' });
    env.clock.advance(1_000);

    expect(services.pages.update(ctx, a.id, { isFavorite: true, isPinned: true })).toMatchObject({
      isFavorite: true,
      isPinned: true,
    });
    expect(services.pages.get(ctx, a.id).isPinned).toBe(true);
    expect(ids(services.pages.listFavorites(ctx, LIST))).toEqual([a.id]);
    expect(ids(services.pages.listRecent(ctx, { limit: 10 }))).toEqual([b.id, a.id]);
    // Metadados não contam como edição de conteúdo (seção 2.7).
    expect(services.pages.get(ctx, a.id).contentUpdatedAt).toBe(a.contentUpdatedAt);

    services.pages.update(ctx, a.id, { isFavorite: false });
    expect(services.pages.listFavorites(ctx, LIST).items).toEqual([]);
  });

  it('capa só aceita imagem viva do próprio usuário', async () => {
    const imageId = newId();
    const textId = newId();
    await raw((handle) => {
      const now = env.clock.now();
      const base = {
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        sha256: 'a'.repeat(64),
        size: 1,
      };
      handle.db
        .insert(files)
        .values({
          ...base,
          id: imageId,
          storageKey: imageId,
          mime: 'image/png',
          originalName: 'capa.png',
        })
        .run();
      handle.db
        .insert(files)
        .values({
          ...base,
          id: textId,
          storageKey: textId,
          mime: 'text/plain',
          originalName: 'nota.txt',
        })
        .run();
    });

    const page = services.pages.create(ctx, { title: 'Com capa' });
    expect(services.pages.update(ctx, page.id, { coverFileId: imageId }).coverFileId).toBe(imageId);
    expect(() => services.pages.update(ctx, page.id, { coverFileId: textId })).toThrow(
      ValidationError,
    );
    expect(() => services.pages.update(ctx, page.id, { coverFileId: newId() })).toThrow(
      NotFoundError,
    );
    expect(
      services.pages.update(ctx, page.id, { coverFileId: null, coverColor: '#112233' }),
    ).toMatchObject({ coverFileId: null, coverColor: '#112233' });
  });
});

describe('profundidade e ciclo', () => {
  it('respeita a profundidade de 32 níveis na criação e no move', () => {
    let parentId: string | null = null;
    let deepest = '';
    for (let level = 1; level <= MAX_PAGE_DEPTH; level += 1) {
      const page = services.pages.create(ctx, {
        title: `Nível ${level}`,
        ...(parentId === null ? {} : { parentId }),
      });
      parentId = page.id;
      deepest = page.id;
    }

    expect(services.pages.get(ctx, deepest).ancestors).toHaveLength(MAX_PAGE_DEPTH - 1);
    expect(() => services.pages.create(ctx, { title: 'Fundo', parentId: deepest })).toThrow(
      ConflictError,
    );

    // Mover uma subárvore conta os níveis abaixo dela.
    const root = services.pages.create(ctx, { title: 'Raiz nova' });
    services.pages.create(ctx, { title: 'Filha da raiz nova', parentId: root.id });
    expect(() => services.pages.move(ctx, root.id, { parentId: deepest, position: 0 })).toThrow(
      ConflictError,
    );
    expect(services.pages.get(ctx, root.id).parentId).toBeNull();
  });

  it('recusa mover para dentro de si e de descendente, sem gravar atividade', () => {
    const a = services.pages.create(ctx, { title: 'A' });
    const b = services.pages.create(ctx, { title: 'B', parentId: a.id });
    const c = services.pages.create(ctx, { title: 'C', parentId: b.id });

    expect(() => services.pages.move(ctx, a.id, { parentId: a.id, position: 0 })).toThrow(
      ConflictError,
    );
    expect(() => services.pages.move(ctx, a.id, { parentId: c.id, position: 0 })).toThrow(
      ConflictError,
    );
    expect(() => services.pages.move(ctx, b.id, { parentId: c.id, position: 0 })).toThrow(
      ConflictError,
    );
    expect(services.pages.get(ctx, a.id).parentId).toBeNull();
    expect(services.pages.get(ctx, b.id).parentId).toBe(a.id);
    expect(activity(PAGE_MOVE_TYPE)).toEqual([]);
  });
});

describe('mover e desfazer', () => {
  it('reordena irmãos em uma entrada de atividade e o desfazer volta a ordem', () => {
    const a = services.pages.create(ctx, { title: 'A' });
    const b = services.pages.create(ctx, { title: 'B' });
    const c = services.pages.create(ctx, { title: 'C' });
    const before = ids(services.pages.list(ctx, LIST));
    expect(before).toEqual([a.id, b.id, c.id]);

    const moved = services.pages.move(ctx, c.id, { parentId: null, position: 0 });
    expect(moved.position).toBe(0);
    expect(ids(services.pages.list(ctx, LIST))).toEqual([c.id, a.id, b.id]);
    expect(services.pages.list(ctx, LIST).items.map((page) => page.position)).toEqual([0, 1, 2]);

    const entries = activity(PAGE_MOVE_TYPE);
    expect(entries).toHaveLength(1);
    const entry = entries[0];
    if (entry === undefined) {
      throw new Error('faltou a entrada de movimentação');
    }
    expect(entry).toMatchObject({
      action: 'update',
      entityType: PAGE_MOVE_TYPE,
      entityId: c.id,
      undoable: true,
    });

    services.activity.undo(ctx, entry.id);
    expect(ids(services.pages.list(ctx, LIST))).toEqual(before);
  });

  it('mover para dentro de outra página e desfazer devolve também os irmãos', () => {
    const a = services.pages.create(ctx, { title: 'A' });
    const b = services.pages.create(ctx, { title: 'B' });
    const child = services.pages.create(ctx, { title: 'Filha', parentId: a.id });

    services.pages.move(ctx, b.id, { parentId: a.id, position: 1 });
    expect(ids(services.pages.list(ctx, LIST))).toEqual([a.id]);
    expect(ids(services.pages.list(ctx, { ...LIST, parentId: a.id }))).toEqual([child.id, b.id]);

    const entry = activity(PAGE_MOVE_TYPE)[0];
    if (entry === undefined) {
      throw new Error('faltou a entrada de movimentação');
    }
    services.activity.undo(ctx, entry.id);

    expect(ids(services.pages.list(ctx, LIST))).toEqual([a.id, b.id]);
    expect(ids(services.pages.list(ctx, { ...LIST, parentId: a.id }))).toEqual([child.id]);
    expect(services.pages.get(ctx, b.id).parentId).toBeNull();
    expect(services.pages.list(ctx, { ...LIST, parentId: a.id }).items[0]?.position).toBe(0);
  });

  it('desfazer mover é conflito quando houve outra movimentação depois', () => {
    const a = services.pages.create(ctx, { title: 'A' });
    const b = services.pages.create(ctx, { title: 'B' });
    const c = services.pages.create(ctx, { title: 'C' });

    services.pages.move(ctx, c.id, { parentId: null, position: 0 });
    const first = activity(PAGE_MOVE_TYPE)[0];
    if (first === undefined) {
      throw new Error('faltou a entrada de movimentação');
    }
    env.clock.advance(1_000);
    services.pages.move(ctx, a.id, { parentId: null, position: 0 });
    expect(ids(services.pages.list(ctx, LIST))).toEqual([a.id, c.id, b.id]);

    // Regra da fase 0: só se desfaz o estado ainda igual ao que a entrada deixou.
    expect(() => services.activity.undo(ctx, first.id)).toThrow(ConflictError);
    expect(ids(services.pages.list(ctx, LIST))).toEqual([a.id, c.id, b.id]);
  });
});

describe('lixeira e restauração', () => {
  it('leva e traz a subárvore inteira', () => {
    const a = services.pages.create(ctx, { title: 'A' });
    const b = services.pages.create(ctx, { title: 'B', parentId: a.id });
    const c = services.pages.create(ctx, { title: 'C', parentId: b.id });
    const other = services.pages.create(ctx, { title: 'Outra' });

    expect(services.pages.trash(ctx, a.id)).toEqual({ trashed: 3 });
    expect(() => services.pages.get(ctx, a.id)).toThrow(NotFoundError);
    expect(ids(services.pages.list(ctx, LIST))).toEqual([other.id]);

    const trash = services.pages.listTrash(ctx, LIST);
    expect(trash.items.map((page) => page.id).sort()).toEqual([a.id, b.id, c.id].sort());
    expect(trash.items.every((page) => page.deletedAt !== null)).toBe(true);
    const trashedA = trash.items.find((page) => page.id === a.id);
    const trashedC = trash.items.find((page) => page.id === c.id);
    expect(trashedA?.parentId).toBeNull();
    expect(trashedC?.parentId).toBe(b.id);

    const entry = activity(PAGE_TRASH_TYPE)[0];
    expect(entry).toMatchObject({
      action: 'delete',
      entityType: PAGE_TRASH_TYPE,
      entityId: a.id,
      undoable: true,
    });
    expect(() => services.pages.trash(ctx, a.id)).toThrow(ConflictError);

    // Filha não volta enquanto a mãe continua na lixeira (seção 2.9).
    expect(() => services.pages.restore(ctx, b.id)).toThrow(ConflictError);

    const restored = services.pages.restore(ctx, a.id);
    expect(restored.id).toBe(a.id);
    expect(services.pages.get(ctx, c.id).ancestors.map((page) => page.id)).toEqual([a.id, b.id]);
    expect(ids(services.pages.list(ctx, LIST))).toEqual([a.id, other.id]);
    expect(services.pages.listTrash(ctx, LIST).items).toEqual([]);
    expect(() => services.pages.restore(ctx, a.id)).toThrow(ConflictError);
  });

  it('desfazer mover para a lixeira restaura a subárvore', () => {
    const a = services.pages.create(ctx, { title: 'A' });
    const b = services.pages.create(ctx, { title: 'B', parentId: a.id });
    services.pages.trash(ctx, a.id);

    const entry = activity(PAGE_TRASH_TYPE)[0];
    if (entry === undefined) {
      throw new Error('faltou a entrada da lixeira');
    }
    services.activity.undo(ctx, entry.id);

    expect(services.pages.get(ctx, a.id).id).toBe(a.id);
    expect(services.pages.get(ctx, b.id).parentId).toBe(a.id);
    expect(services.pages.listTrash(ctx, LIST).items).toEqual([]);
  });

  it('desfazer restaurar devolve a subárvore para a lixeira', () => {
    const a = services.pages.create(ctx, { title: 'A' });
    const b = services.pages.create(ctx, { title: 'B', parentId: a.id });
    services.pages.trash(ctx, a.id);
    env.clock.advance(1_000);
    services.pages.restore(ctx, a.id);

    const entry = activity(PAGE_TRASH_TYPE).find((item) => item.action === 'restore');
    if (entry === undefined) {
      throw new Error('faltou a entrada de restauração');
    }
    services.activity.undo(ctx, entry.id);

    expect(() => services.pages.get(ctx, a.id)).toThrow(NotFoundError);
    expect(
      services.pages
        .listTrash(ctx, LIST)
        .items.map((page) => page.id)
        .sort(),
    ).toEqual([a.id, b.id].sort());
    expect(activity(PAGE_TRASH_TYPE).some((item) => item.undoOfId === entry.id)).toBe(true);
  });

  it('desfazer a lixeira não ressuscita filha que já estava na lixeira (REV-1-02)', () => {
    const a = services.pages.create(ctx, { title: 'Mãe' });
    const b = services.pages.create(ctx, { title: 'Filha', parentId: a.id });

    // A filha é apagada antes da mãe; o retrato da lixeira da mãe precisa guardar isso.
    services.pages.trash(ctx, b.id);
    const daughterDeletedAt = services.pages
      .listTrash(ctx, LIST)
      .items.find((page) => page.id === b.id)?.deletedAt;
    expect(daughterDeletedAt).not.toBeNull();

    env.clock.advance(1_000);
    expect(services.pages.trash(ctx, a.id)).toEqual({ trashed: 1 });
    const entry = activity(PAGE_TRASH_TYPE).find(
      (item) => item.entityId === a.id && item.action === 'delete',
    );
    if (entry === undefined) {
      throw new Error('faltou a entrada da lixeira da mãe');
    }

    // Desfazer devolve a mãe; a filha continua exatamente na lixeira, com o carimbo antigo.
    services.activity.undo(ctx, entry.id);
    expect(services.pages.get(ctx, a.id).id).toBe(a.id);
    const trash = services.pages.listTrash(ctx, LIST);
    expect(trash.items.map((page) => page.id)).toEqual([b.id]);
    expect(trash.items[0]?.deletedAt).toBe(daughterDeletedAt);
  });

  it('desfazer a restauração devolve cada página ao deletedAt anterior (REV-1-02)', () => {
    const a = services.pages.create(ctx, { title: 'Mãe' });
    const b = services.pages.create(ctx, { title: 'Filha', parentId: a.id });

    services.pages.trash(ctx, b.id);
    const daughterDeletedAt = services.pages
      .listTrash(ctx, LIST)
      .items.find((page) => page.id === b.id)?.deletedAt;
    env.clock.advance(1_000);
    services.pages.trash(ctx, a.id);
    const motherDeletedAt = services.pages
      .listTrash(ctx, LIST)
      .items.find((page) => page.id === a.id)?.deletedAt;

    env.clock.advance(1_000);
    services.pages.restore(ctx, a.id);
    // Restaurar a mãe traz a filha junto (contrato 2.9).
    expect(services.pages.get(ctx, b.id).deletedAt).toBeNull();

    const entry = activity(PAGE_TRASH_TYPE).find((item) => item.action === 'restore');
    if (entry === undefined) {
      throw new Error('faltou a entrada de restauração');
    }
    services.activity.undo(ctx, entry.id);

    const trash = services.pages.listTrash(ctx, LIST);
    expect(trash.items.find((page) => page.id === a.id)?.deletedAt).toBe(motherDeletedAt);
    expect(trash.items.find((page) => page.id === b.id)?.deletedAt).toBe(daughterDeletedAt);
  });

  it('página na lixeira sai da busca e volta ao restaurar (REV-1-03)', () => {
    const page = services.pages.create(ctx, {
      title: 'Segredo',
      doc: docWithText('relatorio confidencial inconfundivel'),
    });
    const searched = () =>
      services.search
        .query(ctx, { q: 'inconfundivel', limit: 10 })
        .items.map((hit) => hit.entityId);
    expect(searched()).toContain(page.id);

    services.pages.trash(ctx, page.id);
    expect(searched()).not.toContain(page.id);

    services.pages.restore(ctx, page.id);
    expect(searched()).toContain(page.id);
  });

  it('desfazer a criação tira a página da árvore', () => {
    const page = services.pages.create(ctx, { title: 'Temporária' });
    const entry = activity('page').find(
      (item) => item.action === 'create' && item.entityId === page.id,
    );
    if (entry === undefined) {
      throw new Error('faltou a entrada de criação');
    }
    services.activity.undo(ctx, entry.id);
    expect(() => services.pages.get(ctx, page.id)).toThrow(NotFoundError);
    expect(services.pages.list(ctx, LIST).items).toEqual([]);
  });
});

describe('atividade e isolamento', () => {
  it('registra a atividade sem carregar o conteúdo da nota', () => {
    const secret = 'segredo absoluto da nota';
    const page = services.pages.create(ctx, {
      title: 'Reunião',
      doc: docWithText(secret),
    });
    env.clock.advance(1_000);
    services.pages.update(ctx, page.id, { title: 'Reunião renomeada' });
    services.pages.move(ctx, page.id, { parentId: null, position: 0 });
    services.pages.trash(ctx, page.id);

    const entries = activity().filter(
      (entry) =>
        entry.entityType === 'page' ||
        entry.entityType === PAGE_MOVE_TYPE ||
        entry.entityType === PAGE_TRASH_TYPE,
    );
    expect(entries.length).toBeGreaterThanOrEqual(4);
    for (const entry of entries) {
      expect(entry.summary).toMatch(/^Página /);
      const serialized = JSON.stringify(entry.before) + JSON.stringify(entry.after);
      expect(serialized).not.toContain(secret);
      expect(serialized).not.toContain('contentJson');
    }
  });

  it('páginas de outro usuário não aparecem nem podem ser tocadas', async () => {
    const otherUser = newId();
    const otherRoot = newId();
    const otherChild = newId();
    await raw((handle) => {
      const now = env.clock.now();
      handle.db
        .insert(users)
        .values({ id: otherUser, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
        .run();
      handle.db
        .insert(pages)
        .values({
          id: otherRoot,
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          title: 'Alheia',
          titleKey: tagNameKey('Alheia'),
        })
        .run();
      handle.db
        .insert(pages)
        .values({
          id: otherChild,
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          parentId: otherRoot,
          title: 'Filha alheia',
          titleKey: tagNameKey('Filha alheia'),
        })
        .run();
      handle.db
        .insert(pageContents)
        .values({
          userId: otherUser,
          createdAt: now,
          updatedAt: now,
          pageId: otherRoot,
          contentJson: { type: 'doc', attrs: { version: 1 }, content: [] },
          contentText: '',
          contentBytes: 1,
          contentHash: 'a'.repeat(64),
        })
        .run();
    });

    expect(services.pages.list(ctx, LIST).items).toEqual([]);
    expect(services.pages.listTrash(ctx, LIST).items).toEqual([]);
    expect(() => services.pages.get(ctx, otherRoot)).toThrow(NotFoundError);
    expect(() => services.pages.list(ctx, { limit: 10, parentId: otherRoot })).toThrow(
      NotFoundError,
    );

    const mine = services.pages.create(ctx, { title: 'Minha' });
    expect(() => services.pages.move(ctx, mine.id, { parentId: otherRoot, position: 0 })).toThrow(
      NotFoundError,
    );
    expect(() => services.pages.update(ctx, otherRoot, { title: 'x' })).toThrow(NotFoundError);
    expect(() => services.pages.trash(ctx, otherRoot)).toThrow(NotFoundError);
    expect(() => services.pages.restore(ctx, otherRoot)).toThrow(NotFoundError);
    expect(() => services.pages.get(ctx, mine.id)).not.toThrow();
    expect(ids(services.pages.list(ctx, LIST))).toEqual([mine.id]);

    // O mesmo serviço, com o contexto do outro usuário, enxerga só o que é dele.
    const otherCtx: Ctx = {
      userId: otherUser,
      actor: { type: 'user', id: otherUser },
      requestId: 'req-outro',
      now: env.clock.now,
    };
    const theirs = services.pages.create(otherCtx, { title: 'Deles' });
    expect(ids(services.pages.list(otherCtx, LIST))).toEqual([otherRoot, theirs.id]);
    expect(ids(services.pages.list(ctx, LIST))).toEqual([mine.id]);
  });
});
