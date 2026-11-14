import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { fireEvent, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';
import type { NoteExtensionsOptions } from '../extensions.ts';

/*
 * `wikilink` inline (D2): com `pageId` é link interno `/anotacoes/<id>`; sem `pageId` oferece
 * criar a nota na hora (resposta 4 do dono). O título é sempre texto, nunca HTML (S11).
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
