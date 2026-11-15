import type { EditorDoc, TaskItemNode } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { Editor } from '@tiptap/core';
import '@testing-library/jest-dom/vitest';
import { screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';

/*
 * Checklist (contrato 7.5, QA-1-09): a caixa de tarefa é anunciada em pt-BR, com o texto da
 * tarefa no nome acessível e um rótulo próprio quando a tarefa está vazia.
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function taskItem(index: number, text: string): TaskItemNode {
  return {
    type: 'taskItem',
    attrs: { checked: false },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: blockId(index) },
        content: text.length > 0 ? [{ type: 'text', text }] : [],
      },
    ],
  };
}

function checklistDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'taskList',
        attrs: { blockId: blockId(1) },
        content: [taskItem(2, 'Revisar contrato'), taskItem(3, '')],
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

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('checklist em pt-BR (QA-1-09)', () => {
  it('a caixa anuncia o texto da tarefa', () => {
    mount(checklistDoc());

    const [first] = screen.getAllByRole('checkbox');
    expect(first).toHaveAttribute(
      'aria-label',
      t('editor.taskItem.checkboxLabel', { text: 'Revisar contrato' }),
    );
    expect(first?.getAttribute('aria-label')).toBe('Concluir a tarefa: Revisar contrato');
  });

  it('tarefa vazia também tem rótulo', () => {
    mount(checklistDoc());

    const boxes = screen.getAllByRole('checkbox');
    expect(boxes[1]).toHaveAttribute('aria-label', t('editor.taskItem.checkboxLabelEmpty'));
  });

  it('o rótulo não é o padrão em inglês do TipTap', () => {
    mount(checklistDoc());

    for (const box of screen.getAllByRole('checkbox')) {
      expect(box.getAttribute('aria-label')).not.toContain('Task item checkbox');
    }
  });
});
