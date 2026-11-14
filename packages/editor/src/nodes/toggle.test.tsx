import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { fireEvent, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';

/*
 * Bloco `details` (o "toggle", D2): `open` persistido no documento, botão com `aria-expanded` e
 * rótulo em pt-BR, resumo em texto real e JSON estável (seções 6.1 e 7.5).
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function detailsDoc(open: boolean): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'details',
        attrs: { blockId: blockId(1), open },
        content: [
          { type: 'detailsSummary', content: [{ type: 'text', text: 'Segredo' }] },
          {
            type: 'detailsContent',
            content: [
              {
                type: 'paragraph',
                attrs: { blockId: blockId(2) },
                content: [{ type: 'text', text: 'Conteúdo interno' }],
              },
            ],
          },
        ],
      },
      { type: 'paragraph', attrs: { blockId: blockId(3) } },
    ],
  };
}

function mount(content: EditorDoc): Editor {
  const element = document.createElement('div');
  document.body.append(element);

  const editor = new Editor({
    element,
    extensions: createNoteExtensions(),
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

describe('details/toggle (D2)', () => {
  it('mostra o resumo e um botão rotulado quando recolhido', () => {
    mount(detailsDoc(false));

    expect(screen.getByText('Segredo')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Bloco recolhível' })).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Expandir bloco' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('quando aberto, anuncia recolher e reflete o estado', () => {
    mount(detailsDoc(true));

    const button = screen.getByRole('button', { name: 'Recolher bloco' });
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Conteúdo interno')).toBeInTheDocument();
  });

  it('o clique grava `open` no documento', () => {
    const editor = mount(detailsDoc(false));

    fireEvent.click(screen.getByRole('button', { name: 'Expandir bloco' }));

    const json = editor.getJSON();
    const [first] = json.content;
    expect(first?.type).toBe('details');
    expect(first?.attrs).toEqual({ blockId: blockId(1), open: true });
    expect(editorDocSchema.safeParse(json).success).toBe(true);
    expect(screen.getByRole('button', { name: 'Recolher bloco' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('serializa e reparseia para o mesmo JSON', () => {
    const document = detailsDoc(true);
    const editor = mount(document);

    expect(editor.getJSON()).toEqual(document);
  });
});
