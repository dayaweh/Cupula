import type { EditorDoc, TableCellNode, TableHeaderNode } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';
import { tableColumnCount } from './table.ts';

/*
 * Tabela acessível (contrato 7.5, QA-1-07): `role="grid"`, `aria-rowcount`/`aria-colcount`
 * acompanhando linhas e colunas, cabeçalhos reais e `Tab` continuando a andar célula a célula.
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function headerCell(index: number, text: string): TableHeaderNode {
  return {
    type: 'tableHeader',
    attrs: { colspan: 1, rowspan: 1, colwidth: null },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: blockId(index) },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

function bodyCell(index: number, text: string): TableCellNode {
  return {
    type: 'tableCell',
    attrs: { colspan: 1, rowspan: 1, colwidth: null },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: blockId(index) },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

function tableDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'table',
        attrs: { blockId: blockId(1) },
        content: [
          {
            type: 'tableRow',
            content: [headerCell(10, 'assunto'), headerCell(11, 'dono'), headerCell(12, 'prazo')],
          },
          {
            type: 'tableRow',
            content: [bodyCell(20, 'pauta'), bodyCell(21, 'Ana'), bodyCell(22, 'sexta')],
          },
        ],
      },
      {
        type: 'paragraph',
        attrs: { blockId: blockId(2) },
        content: [{ type: 'text', text: 'Depois da tabela.' }],
      },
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

/** Primeiro parágrafo do documento (o começo da primeira célula). */
function firstCellParagraphPos(editor: Editor): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (node.type.name === 'paragraph') {
      found = pos;
      return false;
    }
    return true;
  });
  return found;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

/** Deixa as microtarefas do plugin de ARIA rodarem. */
async function flushMetrics(): Promise<void> {
  await Promise.resolve();
}

describe('tabela acessível (QA-1-07)', () => {
  it('a tabela é uma grade com contagens de linha e coluna', async () => {
    const editor = mount(tableDoc());
    await flushMetrics();
    const table = editor.view.dom.querySelector('table');

    expect(table).not.toBeNull();
    expect(table).toHaveAttribute('role', 'grid');
    expect(table).toHaveAttribute('aria-rowcount', '2');
    expect(table).toHaveAttribute('aria-colcount', '3');
    // Cabeçalhos reais continuam sendo `<th>`.
    expect(editor.view.dom.querySelectorAll('th')).toHaveLength(3);
  });

  it('as contagens acompanham linhas e colunas novas', async () => {
    const editor = mount(tableDoc());
    editor.commands.setTextSelection(firstCellParagraphPos(editor) + 1);

    editor.commands.addRowAfter();
    editor.commands.addColumnAfter();
    await flushMetrics();

    const table = editor.view.dom.querySelector('table');
    expect(table).toHaveAttribute('aria-rowcount', '3');
    expect(table).toHaveAttribute('aria-colcount', '4');
  });

  it('conta colunas com colspan, não células', () => {
    const editor = mount(tableDoc());
    const tableNode = editor.state.doc.firstChild;
    expect(tableNode).not.toBeNull();
    if (tableNode !== null) {
      expect(tableColumnCount(tableNode)).toBe(3);
    }
  });

  it('Tab continua indo para a célula seguinte', () => {
    const editor = mount(tableDoc());
    const start = firstCellParagraphPos(editor) + 1;
    editor.commands.setTextSelection(start);
    expect(editor.state.selection.$from.parent.textContent).toBe('assunto');

    fireEvent.keyDown(editor.view.dom, { key: 'Tab' });

    expect(editor.state.selection.$from.parent.textContent).toBe('dono');
  });
});
