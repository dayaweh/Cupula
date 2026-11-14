import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';
import type { NoteExtensionsOptions } from '../extensions.ts';

/*
 * Bloco `callout` (D2): tom por token, ícone + rótulo, `role="note"` com nome acessível e JSON
 * que volta igual ao original (seções 6.1 e 7.5).
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function mount(content: EditorDoc, options: NoteExtensionsOptions = {}): HTMLElement {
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

  return element;
}

function calloutDoc(tone: 'info' | 'warning' | 'success' | 'danger'): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'callout',
        attrs: { blockId: blockId(1), tone, emoji: '⚠️' },
        content: [
          {
            type: 'paragraph',
            attrs: { blockId: blockId(2) },
            content: [{ type: 'text', text: 'Cuidado com o prazo' }],
          },
        ],
      },
      { type: 'paragraph', attrs: { blockId: blockId(3) } },
    ],
  };
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('callout (D2)', () => {
  it('expõe papel note, ícone e rótulo do tom', () => {
    mount(calloutDoc('warning'));

    const note = screen.getByRole('note', { name: 'Atenção' });
    expect(note).toHaveAttribute('data-tone', 'warning');
    expect(note).toHaveTextContent('⚠️');
    expect(note).toHaveTextContent('Atenção');
    expect(note).toHaveTextContent('Cuidado com o prazo');
  });

  it('sem emoji usa o ícone padrão do tom', () => {
    const document: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'callout',
          attrs: { blockId: blockId(4), tone: 'success', emoji: null },
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: blockId(5) },
              content: [{ type: 'text', text: 'Feito' }],
            },
          ],
        },
        { type: 'paragraph', attrs: { blockId: blockId(6) } },
      ],
    };

    mount(document);

    expect(screen.getByRole('note', { name: 'Sucesso' })).toHaveTextContent('✅');
  });

  it('serializa e reparseia para o mesmo JSON', () => {
    const document = calloutDoc('danger');
    mount(document);

    const editor = editors.at(-1);
    expect(editor).toBeDefined();
    if (editor === undefined) return;

    const roundTrip = editor.getJSON();
    expect(roundTrip).toEqual(document);
    expect(editorDocSchema.safeParse(roundTrip).success).toBe(true);
  });
});
