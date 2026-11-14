import { editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import type { JSONContent } from '@tiptap/core';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';

/*
 * Blocos `columns`/`column` (D2): 2 ou 3 colunas, cada uma com blocos do contrato, grupos
 * acessíveis e recusa de colunas dentro de colunas (decisão do coordenador; 7.5/7.6).
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function paragraph(text: string, index: number): EditorDoc['content'][number] {
  return {
    type: 'paragraph',
    attrs: { blockId: blockId(index) },
    content: [{ type: 'text', text }],
  };
}

function columnsDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'columns',
        attrs: { blockId: blockId(1) },
        content: [
          { type: 'column', attrs: { width: 6 }, content: [paragraph('esquerda', 2)] },
          { type: 'column', attrs: { width: 6 }, content: [paragraph('direita', 3)] },
        ],
      },
      { type: 'paragraph', attrs: { blockId: blockId(4) } },
    ],
  };
}

function paragraphJson(text: string, index: number): JSONContent {
  return {
    type: 'paragraph',
    attrs: { blockId: blockId(index) },
    content: [{ type: 'text', text }],
  };
}

function nestedColumns(index: number): JSONContent {
  return {
    type: 'columns',
    attrs: { blockId: blockId(index) },
    content: [
      { type: 'column', attrs: { width: 6 }, content: [paragraphJson('aninhada', index + 1)] },
      { type: 'column', attrs: { width: 6 }, content: [paragraphJson('aninhada 2', index + 2)] },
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

/** Existe `columns` dentro de `columns` no JSON? */
function hasNestedColumns(blocks: readonly JSONContent[]): boolean {
  for (const block of blocks) {
    if (block.type !== 'columns') continue;
    const columns = block.content ?? [];
    if (
      columns.some((column) => (column.content ?? []).some((child) => child.type === 'columns'))
    ) {
      return true;
    }
  }
  return false;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('columns/column (D2)', () => {
  it('expõe grupos acessíveis e as duas colunas com conteúdo', () => {
    mount(columnsDoc());

    expect(screen.getByRole('group', { name: 'Colunas' })).toBeInTheDocument();
    expect(screen.getAllByRole('group', { name: 'Coluna' })).toHaveLength(2);
    expect(screen.getByText('esquerda')).toBeInTheDocument();
    expect(screen.getByText('direita')).toBeInTheDocument();
  });

  it('recusa aninhar colunas dentro de colunas', () => {
    const document = columnsDoc();
    const editor = mount(document);

    const firstColumn = editor.state.doc.child(0).child(0);
    const insertPos = 2 + firstColumn.child(0).nodeSize;

    editor.commands.insertContentAt(insertPos, nestedColumns(20));

    expect(hasNestedColumns(editor.getJSON().content)).toBe(false);
    expect(editor.getJSON()).toEqual(document);
  });

  it('aceita colunas novas no nível do documento', () => {
    const editor = mount(columnsDoc());
    const end = editor.state.doc.content.size;

    editor.commands.insertContentAt(end, nestedColumns(30));

    const doc = editor.getJSON();
    expect(doc.content.map((block) => block.type)).toEqual([
      'columns',
      'paragraph',
      'columns',
      'paragraph',
    ]);
    expect(editorDocSchema.safeParse(doc).success).toBe(true);
  });

  it('o schema exige 2 ou 3 colunas', () => {
    const editor = mount(columnsDoc());
    const columnsType = editor.schema.nodes.columns;
    expect(columnsType).toBeDefined();
    if (columnsType === undefined) return;

    const oneColumn: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'columns',
          attrs: { blockId: blockId(40) },
          content: [{ type: 'column', attrs: { width: 6 }, content: [paragraph('só uma', 41)] }],
        },
      ],
    };
    const fourColumns: unknown = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'columns',
          attrs: { blockId: blockId(42) },
          content: [
            { type: 'column', attrs: { width: 3 }, content: [paragraph('1', 43)] },
            { type: 'column', attrs: { width: 3 }, content: [paragraph('2', 44)] },
            { type: 'column', attrs: { width: 3 }, content: [paragraph('3', 45)] },
            { type: 'column', attrs: { width: 3 }, content: [paragraph('4', 46)] },
          ],
        },
      ],
    };

    expect(editorDocSchema.safeParse(oneColumn).success).toBe(false);
    expect(editorDocSchema.safeParse(fourColumns).success).toBe(false);

    const oneDocument = editor.schema.nodeFromJSON(oneColumn);
    const fourDocument = editor.schema.nodeFromJSON(fourColumns);
    expect(columnsType.validContent(oneDocument.child(0).content)).toBe(false);
    expect(columnsType.validContent(fourDocument.child(0).content)).toBe(false);
  });
});
