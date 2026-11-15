import type { EditorDoc, PageLinkTarget } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';
import type { NoteExtensionsOptions } from '../extensions.ts';
import type { NoteLinkTargetSearch } from './live-options.ts';
/*
 * `wikilink` inline (D2): com `pageId` é link interno `/anotacoes/<id>`; sem `pageId` oferece
 * criar a nota na hora (resposta 4 do dono). O título é sempre texto, nunca HTML (S11).
 *
 * QA-1-08: vínculo pendente que já tem nota com o título exato passa a link ao abrir a nota.
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const PAGE_ID = blockId(3);

function wikilinkDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: blockId(1) },
        content: [
          { type: 'text', text: 'Veja ' },
          { type: 'wikilink', attrs: { target: 'Projeto X', pageId: PAGE_ID } },
          { type: 'text', text: ' e ' },
          { type: 'wikilink', attrs: { target: 'Nota futura', pageId: null } },
        ],
      },
    ],
  };
}

function mount(content: EditorDoc, options: NoteExtensionsOptions = {}): Editor {
  const element = document.createElement('div');
  document.body.append(element);

  const editor = new Editor({
    element,
    extensions: createNoteExtensions(options),
    content: null,
    injectCSS: false,
  });
  editors.push(editor);
  editor.commands.setContent(editor.schema.nodeFromJSON(content), { emitUpdate: false });

  return editor;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('wikilink (D2)', () => {
  it('com pageId é link interno com rótulo de abrir a nota', () => {
    mount(wikilinkDoc());

    const link = screen.getByRole('link', { name: 'Abrir a nota "Projeto X"' });
    expect(link).toHaveAttribute('href', `/anotacoes/${PAGE_ID}`);
    expect(link).toHaveAttribute('data-page-id', PAGE_ID);
    expect(link).toHaveTextContent('Projeto X');
  });

  it('com pageId e onOpenPage, o clique navega pela tela', () => {
    const onOpenPage = vi.fn<(pageId: string) => void>();
    mount(wikilinkDoc(), { onOpenPage });

    const link = screen.getByRole('link', { name: 'Abrir a nota "Projeto X"' });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);

    expect(onOpenPage).toHaveBeenCalledWith(PAGE_ID);
    expect(event.defaultPrevented).toBe(true);
  });

  it('sem pageId mostra o título e dispara onCreateFromWikilink', () => {
    const onCreateFromWikilink = vi.fn<(title: string) => void>();
    mount(wikilinkDoc(), { onCreateFromWikilink });

    const create = screen.getByRole('button', { name: 'Criar a nota "Nota futura"' });
    expect(create).toHaveTextContent('Nota futura');
    expect(create).not.toHaveAttribute('href');

    fireEvent.click(create);

    expect(onCreateFromWikilink).toHaveBeenCalledWith('Nota futura');
  });

  it('sem pageId também cria pelo teclado (Enter)', () => {
    const onCreateFromWikilink = vi.fn<(title: string) => void>();
    mount(wikilinkDoc(), { onCreateFromWikilink });

    const create = screen.getByRole('button', { name: 'Criar a nota "Nota futura"' });
    fireEvent.keyDown(create, { key: 'Enter' });

    expect(onCreateFromWikilink).toHaveBeenCalledWith('Nota futura');
  });

  it('título hostil nunca vira HTML (S11)', () => {
    const hostile: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId: blockId(4) },
          content: [
            {
              type: 'wikilink',
              attrs: { target: '<script>alert(1)</script>', pageId: null },
            },
          ],
        },
      ],
    };

    const editor = mount(hostile);
    const element = editor.view.dom;

    expect(element.querySelector('script')).toBeNull();
    expect(element.querySelector('b')).toBeNull();
    expect(element.textContent).toContain('<script>alert(1)</script>');
  });

  it('serializa e reparseia para o mesmo JSON', () => {
    const document = wikilinkDoc();
    const editor = mount(document);

    expect(editor.getJSON()).toEqual(document);
  });
});

/** Deixa as promessas/microtarefas da resolução pendente rodarem. */
async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function linkTarget(title: string, id: string = PAGE_ID): PageLinkTarget {
  return { id, title, icon: null };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** `pageId` do `wikilink` do documento aberto, por título. */
function pageIdOf(editor: Editor, title: string): unknown {
  let found: unknown = null;

  const visit = (node: unknown): void => {
    if (!isRecord(node)) return;
    if (
      node['type'] === 'wikilink' &&
      isRecord(node['attrs']) &&
      node['attrs']['target'] === title
    ) {
      found = node['attrs']['pageId'];
    }
    const content = node['content'];
    if (Array.isArray(content)) {
      for (const child of content) visit(child);
    }
  };

  visit(editor.getJSON());
  return found;
}

describe('wikilink pendente resolvido ao abrir (QA-1-08)', () => {
  it('vira link quando já existe uma nota com o título exato', async () => {
    const search = vi.fn<NoteLinkTargetSearch>(() => Promise.resolve([linkTarget('Nota futura')]));

    const editor = mount(wikilinkDoc(), { searchLinkTargets: search });

    await waitFor(() => {
      expect(screen.getByRole('link', { name: 'Abrir a nota "Nota futura"' })).toHaveAttribute(
        'href',
        `/anotacoes/${PAGE_ID}`,
      );
    });

    expect(search).toHaveBeenCalledWith('Nota futura');
    expect(screen.queryByRole('button', { name: 'Criar a nota "Nota futura"' })).toBeNull();
    // O `pageId` voltou para o documento (o autosave grava sozinho).
    expect(pageIdOf(editor, 'Nota futura')).toBe(PAGE_ID);
  });

  it('a resolução não entra no desfazer', async () => {
    const search = vi.fn<NoteLinkTargetSearch>(() => Promise.resolve([linkTarget('Nota futura')]));
    const editor = mount(wikilinkDoc(), { searchLinkTargets: search });

    /** `true` para transação que entra no histórico (o desfazer poderia apagá-la). */
    const historyEntries: boolean[] = [];
    editor.on('transaction', ({ transaction }) => {
      if (transaction.docChanged) {
        historyEntries.push(transaction.getMeta('addToHistory') !== false);
      }
    });

    await waitFor(() => {
      expect(pageIdOf(editor, 'Nota futura')).toBe(PAGE_ID);
    });

    expect(historyEntries.length).toBeGreaterThan(0);
    expect(historyEntries).not.toContain(true);
  });

  it('título ambíguo continua como "criar"', async () => {
    const search = vi.fn<NoteLinkTargetSearch>(() =>
      Promise.resolve([
        linkTarget('Nota futura', blockId(5)),
        linkTarget('nota FUTURA', blockId(6)),
      ]),
    );
    const editor = mount(wikilinkDoc(), { searchLinkTargets: search });

    await waitFor(() => {
      expect(search).toHaveBeenCalled();
    });
    await flush();

    expect(screen.getByRole('button', { name: 'Criar a nota "Nota futura"' })).toBeInTheDocument();
    expect(pageIdOf(editor, 'Nota futura')).toBeNull();
  });

  it('título sem nota nenhuma continua como "criar"', async () => {
    const search = vi.fn<NoteLinkTargetSearch>(() => Promise.resolve([]));
    const editor = mount(wikilinkDoc(), { searchLinkTargets: search });

    await waitFor(() => {
      expect(search).toHaveBeenCalled();
    });
    await flush();

    expect(screen.getByRole('button', { name: 'Criar a nota "Nota futura"' })).toBeInTheDocument();
    expect(pageIdOf(editor, 'Nota futura')).toBeNull();
  });

  it('sem `searchLinkTargets` o vínculo pendente não muda', async () => {
    const editor = mount(wikilinkDoc());

    await flush();

    expect(screen.getByRole('button', { name: 'Criar a nota "Nota futura"' })).toBeInTheDocument();
    expect(pageIdOf(editor, 'Nota futura')).toBeNull();
  });
});
