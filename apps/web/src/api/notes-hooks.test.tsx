import type { EditorDoc } from '@cupula/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import {
  notesKeys,
  useCreateNoteDbRow,
  useCreateNoteTemplate,
  useCreatePage,
  useCreatePageVersion,
  useMovePage,
  useNoteDbRows,
  useNoteTemplates,
  usePageBacklinks,
  usePageChildren,
  usePageContent,
  usePageMentions,
  usePageVersions,
  useReplaceNoteDbFields,
  useSavePageContent,
  useTrashPage,
  useTrashPages,
  useUpdatePage,
  useUploadPageAttachment,
  type PageContentState,
} from './notes-hooks.ts';
import { isPageContentConflict } from './notes.ts';

function setup() {
  const api = new FakeApi().install();
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { api, client, wrapper };
}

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

function titlesOf(result: {
  data: { pages: { items: { title: string }[] }[] } | undefined;
}): string[] {
  return result.data?.pages.flatMap((page) => page.items.map((item) => item.title)) ?? [];
}

describe('hooks de Anotações: árvore', () => {
  it('carrega as filhas e refaz a lista do pai depois de criar', async () => {
    const { api, wrapper } = setup();
    const parent = api.addPage('Pai');

    const children = renderHook(() => usePageChildren(parent.id), { wrapper });
    await waitFor(() => {
      expect(children.result.current.isSuccess).toBe(true);
    });
    expect(titlesOf(children.result.current)).toEqual([]);

    const create = renderHook(() => useCreatePage(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({ title: 'Filha', parentId: parent.id });
    });
    children.rerender();

    await waitFor(() => {
      expect(titlesOf(children.result.current)).toEqual(['Filha']);
    });
  });

  it('move entre pais e refaz as duas árvores', async () => {
    const { api, wrapper } = setup();
    const from = api.addPage('De');
    const to = api.addPage('Para');
    const page = api.addPage('Nota', { parentId: from.id });

    const lists = renderHook(
      () => ({ from: usePageChildren(from.id), to: usePageChildren(to.id) }),
      { wrapper },
    );
    await waitFor(() => {
      expect(lists.result.current.from.isSuccess).toBe(true);
      expect(lists.result.current.to.isSuccess).toBe(true);
    });
    expect(titlesOf(lists.result.current.from)).toEqual(['Nota']);

    const move = renderHook(() => useMovePage(), { wrapper });
    await act(async () => {
      await move.result.current.mutateAsync({
        id: page.id,
        input: { parentId: to.id, position: 0 },
      });
    });
    lists.rerender();

    await waitFor(() => {
      expect(titlesOf(lists.result.current.from)).toEqual([]);
      expect(titlesOf(lists.result.current.to)).toEqual(['Nota']);
    });
  });

  it('leva a página para a lixeira e refaz a árvore e a lixeira', async () => {
    const { api, client, wrapper } = setup();
    const parent = api.addPage('Pai');
    const page = api.addPage('Nota', { parentId: parent.id });

    const lists = renderHook(
      () => ({ children: usePageChildren(parent.id), trash: useTrashPages() }),
      { wrapper },
    );
    await waitFor(() => {
      expect(lists.result.current.children.isSuccess).toBe(true);
      expect(lists.result.current.trash.isSuccess).toBe(true);
    });

    const remove = renderHook(() => useTrashPage(), { wrapper });
    await act(async () => {
      await remove.result.current.mutateAsync(page.id);
    });

    await waitFor(() => {
      expect(
        client
          .getQueryData<{ pages: { items: { title: string }[] }[] }>(notesKeys.children(parent.id))
          ?.pages.flatMap((list) => list.items.map((item) => item.title)),
      ).toEqual([]);
      expect(
        client
          .getQueryData<{ pages: { items: { title: string }[] }[] }>(notesKeys.trash)
          ?.pages.flatMap((list) => list.items.map((item) => item.title)),
      ).toEqual(['Nota']);
    });
    lists.rerender();

    await waitFor(() => {
      expect(titlesOf(lists.result.current.children)).toEqual([]);
      expect(titlesOf(lists.result.current.trash)).toEqual(['Nota']);
    });
  });

  it('criar uma página invalida os backlinks (o título novo resolve pendências)', async () => {
    const { api, client, wrapper } = setup();
    const target = api.addPage('Alvo');
    const links = renderHook(() => usePageBacklinks(target.id), { wrapper });
    await waitFor(() => {
      expect(links.result.current.isSuccess).toBe(true);
    });
    links.unmount();

    const create = renderHook(() => useCreatePage(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({ title: 'Alvo novo' });
    });

    expect(client.getQueryState(notesKeys.backlinks(target.id))?.isInvalidated).toBe(true);
  });

  it('renomear uma página invalida os backlinks (o vínculo pendente resolve)', async () => {
    const { api, client, wrapper } = setup();
    const target = api.addPage('Alvo');
    const links = renderHook(() => usePageBacklinks(target.id), { wrapper });
    await waitFor(() => {
      expect(links.result.current.isSuccess).toBe(true);
    });
    links.unmount();

    const update = renderHook(() => useUpdatePage(), { wrapper });
    await act(async () => {
      await update.result.current.mutateAsync({ id: target.id, input: { title: 'Alvo novo' } });
    });

    expect(client.getQueryState(notesKeys.backlinks(target.id))?.isInvalidated).toBe(true);
  });
});

describe('hooks de Anotações: conteúdo', () => {
  it('lê documento e revisão e atualiza os dois caches ao salvar', async () => {
    const { api, client, wrapper } = setup();
    const page = api.addPage('Nota');

    const content = renderHook(() => usePageContent(page.id), { wrapper });
    await waitFor(() => {
      expect(content.result.current.isSuccess).toBe(true);
    });
    expect(content.result.current.data?.revision).toBe(1);

    const save = renderHook(() => useSavePageContent(), { wrapper });
    await act(async () => {
      await save.result.current.mutateAsync({
        pageId: page.id,
        input: { baseRevision: 1, doc: docWith('texto novo', api) },
      });
    });
    content.rerender();

    await waitFor(() => {
      expect(content.result.current.data?.revision).toBe(2);
    });
    expect(content.result.current.data?.contentUpdatedAt).toBe(api.now);
    const cached = client.getQueryData<PageContentState>(notesKeys.pageContent(page.id));
    expect(cached?.revision).toBe(2);
  });

  it('409 vira conflito com currentRevision e não troca o texto salvo', async () => {
    const { api, client, wrapper } = setup();
    const page = api.addPage('Nota');
    const first = docWith('primeira', api);
    const second = docWith('segunda', api);

    const save = renderHook(() => useSavePageContent(), { wrapper });
    await act(async () => {
      await save.result.current.mutateAsync({
        pageId: page.id,
        input: { baseRevision: 1, doc: first },
      });
    });

    await act(async () => {
      try {
        await save.result.current.mutateAsync({
          pageId: page.id,
          input: { baseRevision: 1, doc: second },
        });
      } catch {}
    });

    const error = save.result.current.error;
    expect(isPageContentConflict(error)).toBe(true);
    if (!isPageContentConflict(error)) throw new Error('Era para ser conflito de revisão.');
    expect(error.currentRevision).toBe(2);

    const cached = client.getQueryData<PageContentState>(notesKeys.pageContent(page.id));
    expect(cached?.revision).toBe(2);
    expect(cached?.doc).toEqual(first);
  });
});

describe('hooks de Anotações: versões e modelos', () => {
  it('cria uma versão manual e refaz a lista de versões', async () => {
    const { api, wrapper } = setup();
    const page = api.addPage('Nota');

    const versions = renderHook(() => usePageVersions(page.id), { wrapper });
    await waitFor(() => {
      expect(versions.result.current.isSuccess).toBe(true);
    });
    expect(versions.result.current.data?.pages[0]?.items).toHaveLength(0);

    const create = renderHook(() => useCreatePageVersion(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({ pageId: page.id, label: 'Marco' });
    });
    versions.rerender();

    await waitFor(() => {
      expect(versions.result.current.data?.pages[0]?.items[0]?.label).toBe('Marco');
    });
  });

  it('cria um modelo próprio e refaz a galeria', async () => {
    const { api, wrapper } = setup();

    const templates = renderHook(() => useNoteTemplates(), { wrapper });
    await waitFor(() => {
      expect(templates.result.current.isSuccess).toBe(true);
    });
    const before = templates.result.current.data?.items.length ?? 0;

    const create = renderHook(() => useCreateNoteTemplate(), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({ name: 'Meu modelo', doc: api.emptyDoc() });
    });
    templates.rerender();

    await waitFor(() => {
      expect(templates.result.current.data?.items).toHaveLength(before + 1);
      expect(templates.result.current.data?.items.some((item) => item.name === 'Meu modelo')).toBe(
        true,
      );
    });
  });
});

describe('hooks de Anotações: invalidação da nota de projeto', () => {
  it('editar a nota refaz as notas, o projeto e a agenda (5.8)', async () => {
    const { api, client, wrapper } = setup();
    const page = api.addPage('Reforma');
    client.setQueryData(notesKeys.all, { items: [] });
    client.setQueryData(['projects', 'projeto-1'], {});
    client.setQueryData(['agenda'], { items: [] });

    const update = renderHook(() => useUpdatePage(), { wrapper });
    await act(async () => {
      await update.result.current.mutateAsync({ id: page.id, input: { title: 'Obra' } });
    });

    expect(client.getQueryState(notesKeys.all)?.isInvalidated).toBe(true);
    expect(client.getQueryState(['projects', 'projeto-1'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['agenda'])?.isInvalidated).toBe(true);
  });
});

describe('hooks de Anotações: banco de dados e anexos', () => {
  it('refaz as linhas depois de trocar campos e criar uma linha', async () => {
    const { api, wrapper } = setup();
    const page = api.addPage('Base');
    const blockId = api.id();

    const fields = renderHook(() => useReplaceNoteDbFields(page.id, blockId), { wrapper });
    await act(async () => {
      await fields.result.current.mutateAsync({
        fields: [{ key: 'nome', label: 'Nome', fieldType: 'text' }],
      });
    });

    const rows = renderHook(() => useNoteDbRows(page.id, blockId), { wrapper });
    await waitFor(() => {
      expect(rows.result.current.isSuccess).toBe(true);
    });
    expect(rows.result.current.data?.pages[0]?.items).toHaveLength(0);

    const create = renderHook(() => useCreateNoteDbRow(page.id, blockId), { wrapper });
    await act(async () => {
      await create.result.current.mutateAsync({ values: { nome: 'Ana' } });
    });
    rows.rerender();

    await waitFor(() => {
      expect(rows.result.current.data?.pages[0]?.items[0]?.values['nome']).toBe('Ana');
    });
  });

  it('sobe o anexo vinculado à página', async () => {
    const { api, wrapper } = setup();
    const page = api.addPage('Com anexo');
    const upload = renderHook(() => useUploadPageAttachment(page.id), { wrapper });

    await act(async () => {
      await upload.result.current.mutateAsync(new File(['abc'], 'foto.png', { type: 'image/png' }));
    });
    upload.rerender();

    expect(api.attachments).toHaveLength(1);
    expect(api.attachments[0]?.pageId).toBe(page.id);
    await waitFor(() => {
      expect(upload.result.current.data?.mime).toBe('image/png');
    });
    expect(upload.result.current.data?.disposition).toBe('inline');
  });
});

function invalidated(client: QueryClient, key: Parameters<QueryClient['getQueryState']>[0]) {
  return client.getQueryState(key)?.isInvalidated;
}

function mentionDoc(api: FakeApi, personId: string, name: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: api.id() },
        content: [
          { type: 'text', text: 'Almocei com ' },
          { type: 'personMention', attrs: { personId, name } },
        ],
      },
    ],
  };
}

describe('hooks de Anotações: menções de pessoa (2.7)', () => {
  it('usa a chave `pages/:id/mentions` e resolve o documento', async () => {
    const { api, wrapper } = setup();
    const helena = api.addPerson('Helena Prado');
    const page = api.addPage('Diário', { doc: mentionDoc(api, helena.id, 'Helena Prado') });

    expect(notesKeys.pageMentions(page.id)).toEqual(['pages', page.id, 'mentions']);

    const mentions = renderHook(() => usePageMentions(page.id), { wrapper });
    await waitFor(() => {
      expect(mentions.result.current.isSuccess).toBe(true);
    });
    expect(mentions.result.current.data?.items).toEqual([
      { personId: helena.id, name: 'Helena Prado', photoFileId: null, deleted: false },
    ]);
  });

  it('salvar com menção refaz as notas e o detalhe da pessoa; sem menção não mexe', async () => {
    const { api, client, wrapper } = setup();
    const helena = api.addPerson('Helena Prado');
    const page = api.addPage('Diário');
    client.setQueryData(notesKeys.pageContent(page.id), {});
    client.setQueryData(['people', helena.id], {});
    client.setQueryData(['people', helena.id, 'notes'], { items: [] });
    client.setQueryData(['people', 'list', null, null, null, null, null, null], { items: [] });

    const save = renderHook(() => useSavePageContent(), { wrapper });
    await act(async () => {
      await save.result.current.mutateAsync({
        pageId: page.id,
        input: {
          baseRevision: page.revision,
          doc: mentionDoc(api, helena.id, 'Helena Prado'),
        },
      });
    });

    expect(invalidated(client, ['people', helena.id])).toBe(true);
    expect(invalidated(client, ['people', helena.id, 'notes'])).toBe(true);
    expect(invalidated(client, ['people', 'list', null, null, null, null, null, null])).toBe(true);

    const current = client.getQueryData<{ revision: number }>(notesKeys.pageContent(page.id));
    const plain = api.addPage('Sem menção');
    client.setQueryData(['people', 'sem-menção'], {});
    await act(async () => {
      await save.result.current.mutateAsync({
        pageId: plain.id,
        input: { baseRevision: plain.revision, doc: docWith('só texto', api) },
      });
    });
    expect(current).toBeDefined();
    expect(invalidated(client, ['people', 'sem-menção'])).toBe(false);
  });
});
