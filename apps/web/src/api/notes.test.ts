import type { EditorDoc } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { ApiError } from './client.ts';
import { deletePerson } from './people.ts';
import {
  createNoteDbRow,
  createNoteTemplate,
  createPage,
  createPageVersion,
  deleteNoteDbRow,
  deleteNoteTemplate,
  emptyTrash,
  exportPageMarkdown,
  getNoteTemplate,
  getPage,
  getPageGraph,
  getPageMentions,
  getPageVersion,
  isPageContentConflict,
  listFavoritePages,
  listInboxPages,
  listLinkTargets,
  listNoteDbFields,
  listNoteDbRows,
  listNoteTemplates,
  listPageBacklinks,
  listPageVersions,
  listPages,
  listRecentPages,
  listTrashPages,
  movePage,
  purgePage,
  replaceNoteDbFields,
  restorePage,
  restorePageVersion,
  savePageContent,
  trashPage,
  updateNoteDbRow,
  updatePage,
  updateNoteTemplate,
  uploadPageAttachment,
} from './notes.ts';

function docWith(text: string, api: FakeApi): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: api.id() },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('cliente de Anotações: páginas', () => {
  it('lista filhas por pai com cursor e contagem de filhas', async () => {
    const api = new FakeApi().install();
    const parent = api.addPage('Projetos');
    api.addPage('Um', { parentId: parent.id });
    api.addPage('Dois', { parentId: parent.id });
    api.addPage('Raiz');

    const first = await listPages({ parentId: parent.id, limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.items[0]?.parentId).toBe(parent.id);
    expect(first.nextCursor).not.toBeNull();
    expect(first.items[0]?.hasChildren).toBe(false);

    const second = await listPages({
      parentId: parent.id,
      limit: 1,
      ...(first.nextCursor === null ? {} : { cursor: first.nextCursor }),
    });
    expect(second.items[0]?.title).toBe('Dois');
    expect(second.nextCursor).toBeNull();

    const roots = await listPages({ limit: 50 });
    expect(roots.items.map((page) => page.title)).toEqual(['Projetos', 'Raiz']);
    expect(roots.items[0]?.childCount).toBe(2);
    expect(roots.items[0]?.hasChildren).toBe(true);
  });

  it('cria na Caixa de Entrada, organiza e limpa o marcador ao mover', async () => {
    const api = new FakeApi().install();
    const captured = await createPage({ title: 'Ideia solta', inbox: true });
    expect(captured.inboxedAt).toBe(api.now);
    expect(captured.parentId).toBeNull();

    const inbox = await listInboxPages({ limit: 50 });
    expect(inbox.items.map((page) => page.title)).toEqual(['Ideia solta']);

    const folder = await createPage({ title: 'Pasta' });
    await movePage(captured.id, { parentId: folder.id, position: 0 });

    const afterMove = await getPage(captured.id);
    expect(afterMove.parentId).toBe(folder.id);
    expect(afterMove.inboxedAt).toBeNull();
    expect((await listInboxPages({ limit: 50 })).items).toHaveLength(0);
    expect((await listPages({ parentId: folder.id, limit: 50 })).items).toHaveLength(1);
  });

  it('atualiza metadados, favoritos e recentes', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Rascunho');

    const updated = await updatePage(page.id, { title: 'Rascunho bom', isFavorite: true });
    expect(updated.title).toBe('Rascunho bom');
    expect(updated.isFavorite).toBe(true);
    expect((await listFavoritePages({ limit: 50 })).items).toHaveLength(1);

    await savePageContent(page.id, { baseRevision: page.revision, doc: docWith('texto', api) });
    const recent = await listRecentPages(10);
    expect(recent.items[0]?.id).toBe(page.id);
    expect(recent.items[0]?.contentUpdatedAt).not.toBeNull();
  });

  it('salva conteúdo com revisão nova e expõe currentRevision no 409 sem gravar', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Nota');
    const primeiro = docWith('primeira versão', api);
    const segundo = docWith('segunda versão', api);

    const saved = await savePageContent(page.id, { baseRevision: 1, doc: primeiro });
    expect(saved.revision).toBe(2);
    expect(saved.updatedAt).toBe(api.now);
    expect(saved.versionId).not.toBeNull();

    const error = await failureOf(savePageContent(page.id, { baseRevision: 1, doc: segundo }));
    expect(isPageContentConflict(error)).toBe(true);
    if (!isPageContentConflict(error)) throw new Error('Era para ser conflito de revisão.');
    expect(error.currentRevision).toBe(2);
    expect(error.updatedAt).toBe(api.now);

    expect(api.callsTo('GET', `/pages/${page.id}`)).toHaveLength(0);

    const server = await getPage(page.id);
    expect(server.revision).toBe(2);
    expect(server.doc).toEqual(primeiro);
  });

  it('409 sem details ainda relê a página para montar o conflito', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Nota');
    api.force(`PATCH /pages/${page.id}/content`, 409, 'conflict');

    const error = await failureOf(
      savePageContent(page.id, { baseRevision: 1, doc: docWith('meu texto', api) }),
    );
    expect(isPageContentConflict(error)).toBe(true);
    if (!isPageContentConflict(error)) throw new Error('Era para ser conflito de revisão.');
    expect(error.currentRevision).toBe(page.revision);
    expect(api.callsTo('GET', `/pages/${page.id}`)).toHaveLength(1);
  });

  it('move a subárvore para a lixeira, restaura e purga', async () => {
    const api = new FakeApi().install();
    const parent = api.addPage('Pai');
    const child = api.addPage('Filha', { parentId: parent.id });

    const trashed = await trashPage(parent.id);
    expect(trashed).toEqual({ ok: true, trashed: 2 });
    expect((await listTrashPages({ limit: 50 })).items).toHaveLength(2);
    await expect(getPage(child.id)).rejects.toSatisfy(
      (error: unknown) => error instanceof ApiError && error.status === 404,
    );

    const restored = await restorePage(parent.id);
    expect(restored.id).toBe(parent.id);
    expect((await listTrashPages({ limit: 50 })).items).toHaveLength(0);

    await trashPage(parent.id);
    const purged = await purgePage(parent.id);
    expect(purged.pages).toBe(2);
    expect((await listTrashPages({ limit: 50 })).items).toHaveLength(0);
  });

  it('recusa mandar para a lixeira uma página que já está lá', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Nota');
    await trashPage(page.id);
    const error = await failureOf(trashPage(page.id));
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) expect(error.status).toBe(409);
  });

  it('recusa purgar página fora da lixeira e esvazia a lixeira inteira', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Nota');
    const error = await failureOf(purgePage(page.id));
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) expect(error.status).toBe(409);

    await trashPage(page.id);
    const empty = await emptyTrash();
    expect(empty.pages).toBe(1);
    expect((await listTrashPages({ limit: 50 })).items).toHaveLength(0);
  });
});

describe('cliente de Anotações: versões e vínculos', () => {
  it('cria, lista, lê e restaura uma versão manual', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Nota');
    await savePageContent(page.id, { baseRevision: 1, doc: docWith('v1', api) });

    const version = await createPageVersion(page.id, { label: 'Antes de mexer' });
    expect(version.kind).toBe('manual');
    expect(version.label).toBe('Antes de mexer');
    expect(version.revision).toBe(2);

    const list = await listPageVersions(page.id, { limit: 20 });
    expect(list.items.map((item) => item.id)).toContain(version.id);

    await savePageContent(page.id, { baseRevision: 2, doc: docWith('v2', api) });
    const detail = await getPageVersion(page.id, version.id);
    expect(detail.doc).toEqual(expect.objectContaining({ type: 'doc' }));
    expect(detail.data).toBeNull();

    const restored = await restorePageVersion(page.id, version.id, { baseRevision: 3 });
    expect(restored.restoredData).toBe(false);
    expect(restored.partial).toBe(false);
    expect(restored.revision).toBe(4);
    expect(restored.doc).toEqual(detail.doc);
  });

  it('restaurar com revisão velha dá 409 com currentRevision', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Nota');
    const version = await createPageVersion(page.id, {});
    await savePageContent(page.id, { baseRevision: 1, doc: docWith('v1', api) });

    const error = await failureOf(restorePageVersion(page.id, version.id, { baseRevision: 1 }));
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) expect(error.status).toBe(409);
  });

  it('lista backlinks resolvidos e pendentes, com a lixeira marcada', async () => {
    const api = new FakeApi().install();
    const target = api.addPage('Projeto Cúpula');
    const source = api.addPage('Reunião');
    api.addBacklink(source.id, target.id);
    api.addPendingLink(source.id, 'Projeto Cúpula');

    let list = await listPageBacklinks(target.id, { limit: 50 });
    expect(list.items).toHaveLength(2);
    expect(list.items.every((item) => item.pageId === source.id)).toBe(true);
    expect(list.items.some((item) => item.pending)).toBe(true);
    expect(list.items.every((item) => item.deletedAt === null)).toBe(true);

    await trashPage(source.id);
    list = await listPageBacklinks(target.id, { limit: 50 });
    expect(list.items.every((item) => item.deletedAt !== null)).toBe(true);
  });

  it('devolve o grafo vizinho e trunca o que passa do teto', async () => {
    const api = new FakeApi().install();
    const a = api.addPage('A');
    const b = api.addPage('B');
    const c = api.addPage('C');
    api.addBacklink(a.id, b.id);
    api.addBacklink(b.id, c.id);

    const full = await getPageGraph({ depth: 1 });
    expect(full.nodes).toHaveLength(3);
    expect(full.edges).toHaveLength(2);
    expect(full.truncated).toBe(false);

    const near = await getPageGraph({ pageId: a.id, depth: 1 });
    expect(near.nodes.map((node) => node.id).sort()).toEqual([a.id, b.id].sort());
    expect(near.edges).toEqual([{ sourceId: a.id, targetId: b.id }]);
  });

  it('autocompleta [[ ]] só com páginas vivas e termo não vazio', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Planejamento do mês');
    api.addPage('Planejamento arquivado');
    const targets = await listLinkTargets('planejamento');
    expect(targets.items.map((item) => item.id)).toContain(page.id);
    expect(targets.items.length).toBeLessThanOrEqual(10);
    expect((await listLinkTargets('nada')).items).toHaveLength(0);
  });
});

describe('cliente de Anotações: banco de dados e modelos', () => {
  it('substitui campos e cria, altera e apaga linhas', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Base');
    const blockId = api.id();

    const fields = await replaceNoteDbFields(page.id, blockId, {
      fields: [
        { key: 'nome', label: 'Nome', fieldType: 'text' },
        { key: 'feito', label: 'Feito', fieldType: 'checkbox' },
      ],
    });
    expect(fields.items).toHaveLength(2);
    expect((await listNoteDbFields(page.id, blockId)).items[0]?.key).toBe('nome');

    const row = await createNoteDbRow(page.id, blockId, {
      values: { nome: 'Ana', feito: false },
    });
    expect(row.position).toBe(0);
    const rows = await listNoteDbRows(page.id, blockId, { limit: 50 });
    expect(rows.items).toHaveLength(1);

    const updated = await updateNoteDbRow(page.id, blockId, row.id, {
      values: { feito: true },
    });
    expect(updated.values['feito']).toBe(true);

    await deleteNoteDbRow(page.id, blockId, row.id);
    expect((await listNoteDbRows(page.id, blockId, { limit: 50 })).items).toHaveLength(0);
  });

  it('recusa linha com campo que não existe no bloco', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Base');
    const blockId = api.id();
    await replaceNoteDbFields(page.id, blockId, {
      fields: [{ key: 'nome', label: 'Nome', fieldType: 'text' }],
    });
    const error = await failureOf(createNoteDbRow(page.id, blockId, { values: { outro: 'x' } }));
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) expect(error.status).toBe(400);
  });

  it('lista embutidos e próprios, cria, edita e apaga o próprio', async () => {
    const api = new FakeApi().install();
    const initial = await listNoteTemplates();
    expect(initial.items.some((item) => item.builtin)).toBe(true);

    const created = await createNoteTemplate({
      name: 'Meu modelo',
      description: 'Para começar rápido',
      doc: api.emptyDoc(),
    });
    expect(created.builtin).toBe(false);
    expect((await getNoteTemplate(created.ref)).name).toBe('Meu modelo');

    const updated = await updateNoteTemplate(created.ref, { name: 'Modelo renomeado' });
    expect(updated.name).toBe('Modelo renomeado');

    await deleteNoteTemplate(created.ref);
    await expect(getNoteTemplate(created.ref)).rejects.toSatisfy(
      (error: unknown) => error instanceof ApiError && error.status === 404,
    );
  });

  it('recusa alterar modelo embutido', async () => {
    new FakeApi().install();
    const error = await failureOf(deleteNoteTemplate('b.meeting'));
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) expect(error.code).toBe('forbidden');
  });
});

describe('cliente de Anotações: anexos e exportação', () => {
  it('sobe anexo já vinculado à página, com o cabeçalho de alteração', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Com anexo');
    const file = new File(['abc'], 'nota.txt', { type: 'text/plain' });

    const meta = await uploadPageAttachment(page.id, file);
    expect(meta.size).toBe(3);
    expect(meta.mime).toBe('text/plain');
    expect(meta.disposition).toBe('inline');
    expect(api.files).toHaveLength(1);
    expect(api.attachments[0]).toEqual({ fileId: meta.id, pageId: page.id });

    const call = api.callsTo('POST', '/files')[0];
    expect(call?.headers.get('X-Cupula-Request')).toBe('1');
  });

  it('exporta Markdown com o nome de arquivo do Content-Disposition', async () => {
    const api = new FakeApi().install();
    const page = api.addPage('Minha nota');
    const exported = await exportPageMarkdown(page.id);
    expect(exported.fileName).toBe('Minha nota.md');
    expect(exported.markdown).toContain('Minha nota');
  });

  it('exportação de página inexistente vira ApiError 404', async () => {
    new FakeApi().install();
    const error = await failureOf(exportPageMarkdown('00000000-0000-7000-8000-000000000099'));
    expect(error).toBeInstanceOf(ApiError);
    if (error instanceof ApiError) expect(error.status).toBe(404);
  });
});

describe('cliente de Anotações: menções de pessoa (2.7)', () => {
  it('resolve os ids do documento uma vez, com nome, foto e deleted', async () => {
    const api = new FakeApi().install();
    const helena = api.addPerson('Helena Prado');
    const tomas = api.addPerson('Tomás Alves');
    const page = api.addPage('Diário', {
      doc: {
        type: 'doc',
        attrs: { version: 1 },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: api.id() },
            content: [
              { type: 'personMention', attrs: { personId: helena.id, name: 'Helena Prado' } },
              { type: 'text', text: ' e ' },
              { type: 'personMention', attrs: { personId: tomas.id, name: 'Tomás Alves' } },
              { type: 'personMention', attrs: { personId: helena.id, name: 'Helena Prado' } },
            ],
          },
        ],
      },
    });

    const mentions = await getPageMentions(page.id);
    expect(mentions.items).toEqual([
      { personId: helena.id, name: 'Helena Prado', photoFileId: null, deleted: false },
      { personId: tomas.id, name: 'Tomás Alves', photoFileId: null, deleted: false },
    ]);

    await deletePerson(tomas.id);

    const afterDelete = await getPageMentions(page.id);
    expect(afterDelete.items[1]).toEqual({
      personId: tomas.id,
      name: 'Tomás Alves',
      photoFileId: null,
      deleted: true,
    });
    expect((await getPage(page.id)).doc).toEqual(page.doc);

    const missing = await failureOf(getPageMentions('00000000-0000-7000-8000-00000000dead'));
    expect(missing).toBeInstanceOf(ApiError);
  });
});
