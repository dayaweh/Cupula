import type { EditorDoc } from '@cupula/contracts';
import { editorDocSchema } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  blockAtPos,
  deleteBlock,
  duplicateBlock,
  moveBlockByOffset,
  transformBlock,
} from './block-handle.tsx';
import { createNoteExtensions } from './extensions.ts';
import { NoteEditor } from './note-editor.tsx';

/*
 * Alça e menu do bloco (contrato da fase 1, seções 7.2, 7.5 e 9.4/D3).
 *
 * O arrasto de DOM real ("arrastar e soltar no lugar certo") não é simulável no jsdom sem
 * reimplementar o DnD; o que dá para testar — e é o que este arquivo faz — é a transação que move,
 * duplica, apaga e transforma o bloco, mais o caminho de teclado do menu. O arrasto de verdade
 * fica para a verificação no navegador (ver relatório).
 */

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function paragraph(text: string, block: number): EditorDoc['content'][number] {
  return {
    type: 'paragraph',
    attrs: { blockId: blockId(block) },
    content: [{ type: 'text', text }],
  };
}

const DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [paragraph('um', 1), paragraph('dois', 2), paragraph('três', 3)],
};

const editors: Editor[] = [];

function mountEditor(): Editor {
  const element = document.createElement('div');
  document.body.append(element);

  const editor = new Editor({
    element,
    extensions: createNoteExtensions(),
    content: null,
    injectCSS: false,
  });
  editors.push(editor);
  editor.commands.setContent(editor.schema.nodeFromJSON(DOC), { emitUpdate: false });

  return editor;
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

/** Texto de cada bloco de topo. */
function texts(editor: Editor): readonly string[] {
  const out: string[] = [];
  editor.state.doc.forEach((node) => {
    out.push(node.textContent);
  });
  return out;
}

/** Posição do início do bloco de topo `index`. */
function blockPos(editor: Editor, index: number): number {
  let pos = 0;
  for (let child = 0; child < index; child += 1) pos += editor.state.doc.child(child).nodeSize;
  return pos;
}

function blockIdsOf(editor: Editor): readonly string[] {
  return (
    JSON.stringify(editor.getJSON()).match(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
    ) ?? []
  );
}

describe('transações do bloco (D3)', () => {
  it('localiza o bloco de topo a partir de uma posição', () => {
    const editor = mountEditor();
    const block = blockAtPos(editor.state, blockPos(editor, 1));

    expect(block?.index).toBe(1);
    expect(block?.node.textContent).toBe('dois');
    expect(blockAtPos(editor.state, editor.state.doc.content.size + 1)).toBeNull();
  });

  it('move para cima e para baixo', () => {
    const editor = mountEditor();

    expect(moveBlockByOffset(editor, blockPos(editor, 1), -1)).toBe(true);
    expect(texts(editor)).toEqual(['dois', 'um', 'três']);

    expect(moveBlockByOffset(editor, blockPos(editor, 0), 1)).toBe(true);
    expect(texts(editor)).toEqual(['um', 'dois', 'três']);
  });

  it('recusa mover além dos limites', () => {
    const editor = mountEditor();

    expect(moveBlockByOffset(editor, blockPos(editor, 0), -1)).toBe(false);
    expect(moveBlockByOffset(editor, blockPos(editor, 2), 1)).toBe(false);
    expect(texts(editor)).toEqual(['um', 'dois', 'três']);
  });

  it('duplica o bloco com blockIds novos', () => {
    const editor = mountEditor();
    const before = blockIdsOf(editor);

    expect(duplicateBlock(editor, blockPos(editor, 0))).toBe(true);
    expect(texts(editor)).toEqual(['um', 'um', 'dois', 'três']);

    const after = blockIdsOf(editor);
    expect(after.length).toBe(before.length + 1);
    expect(new Set(after).size).toBe(after.length);
  });

  it('apaga o bloco e deixa um parágrafo quando o documento esvazia', () => {
    const editor = mountEditor();

    expect(deleteBlock(editor, blockPos(editor, 0))).toBe(true);
    expect(texts(editor)).toEqual(['dois', 'três']);

    expect(deleteBlock(editor, blockPos(editor, 0))).toBe(true);
    expect(deleteBlock(editor, blockPos(editor, 0))).toBe(true);

    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.doc.child(0).type.name).toBe('paragraph');
    expect(editorDocSchema.safeParse(editor.getJSON()).success).toBe(true);
  });

  it('transforma em título, checklist e código preservando o texto', () => {
    const editor = mountEditor();
    const pos = blockPos(editor, 0);

    expect(transformBlock(editor, pos, 'heading2')).toBe(true);
    const heading = editor.state.doc.child(0);
    expect(heading.type.name).toBe('heading');
    expect(heading.attrs['level']).toBe(2);
    expect(heading.textContent).toBe('um');

    expect(transformBlock(editor, blockPos(editor, 0), 'taskList')).toBe(true);
    const taskList = editor.state.doc.child(0);
    expect(taskList.type.name).toBe('taskList');
    expect(taskList.child(0).type.name).toBe('taskItem');
    expect(taskList.child(0).attrs['checked']).toBe(false);
    expect(taskList.textContent).toBe('um');

    expect(transformBlock(editor, blockPos(editor, 0), 'codeBlock')).toBe(true);
    expect(editor.state.doc.child(0).type.name).toBe('codeBlock');
    expect(editor.state.doc.child(0).textContent).toBe('um');
    expect(editorDocSchema.safeParse(editor.getJSON()).success).toBe(true);
  });

  it('transforma em texto de volta', () => {
    const editor = mountEditor();

    expect(transformBlock(editor, blockPos(editor, 0), 'blockquote')).toBe(true);
    expect(editor.state.doc.child(0).type.name).toBe('blockquote');

    expect(transformBlock(editor, blockPos(editor, 0), 'paragraph')).toBe(true);
    expect(editor.state.doc.child(0).type.name).toBe('paragraph');
    expect(editor.state.doc.child(0).textContent).toBe('um');
  });
});

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

function renderEditor() {
  const onSave = vi.fn<(doc: EditorDoc) => void>();
  render(
    <NoteEditor
      doc={DOC}
      revision={1}
      onSave={onSave}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
    />,
  );

  return { onSave, textbox: screen.getByRole('textbox') };
}

async function openMenuWithKeyboard(
  user: ReturnType<typeof userEvent.setup>,
): Promise<HTMLElement> {
  await user.keyboard('{Control>}{Shift>}b{/Shift}{/Control}');
  return screen.getByRole('menu', { name: 'Menu do bloco' });
}

describe('menu do bloco no celular (D7)', () => {
  it('toque longo abre o menu sem depender de hover', async () => {
    const { textbox } = renderEditor();

    fireEvent.pointerDown(textbox, { pointerType: 'touch', clientX: 24, clientY: 24 });

    const menu = await screen.findByRole('menu', { name: 'Menu do bloco' }, { timeout: 2_000 });
    expect(menu).toBeVisible();
  });
});

describe('menu do bloco pelo teclado (D3)', () => {
  it('Ctrl+Shift+B abre o menu com os itens da seção 7.5', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor();

    await user.click(textbox);
    const menu = await openMenuWithKeyboard(user);

    expect(document.activeElement).toBe(menu);
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items).toEqual([
      'Mover para cima',
      'Mover para baixo',
      'Duplicar',
      'Transformar em…',
      'Excluir',
    ]);
  });

  it('Enter duplica o bloco e devolve o foco ao editor', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor();

    await user.click(textbox);
    await openMenuWithKeyboard(user);

    await user.keyboard('{ArrowDown}{ArrowDown}{Enter}');

    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(textbox);
    });

    const saved = onSave.mock.calls.at(-1)?.[0];
    expect(saved).toBeDefined();
    if (saved === undefined) return;
    expect(saved.content).toHaveLength(4);
    expect(editorDocSchema.safeParse(saved).success).toBe(true);
  });

  it('Escape fecha o menu e volta o foco para o texto', async () => {
    const user = userEvent.setup();
    const { textbox } = renderEditor();

    await user.click(textbox);
    await openMenuWithKeyboard(user);

    await user.keyboard('{Escape}');

    expect(screen.queryByRole('menu')).toBeNull();
    await waitFor(() => {
      expect(document.activeElement).toBe(textbox);
    });
  });

  it('Transformar em… expande o submenu e navega com as setas', async () => {
    const user = userEvent.setup();
    const { onSave, textbox } = renderEditor();

    await user.click(textbox);
    await openMenuWithKeyboard(user);

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');

    expect(screen.getAllByRole('menuitem')).toHaveLength(13);
    expect(screen.getByRole('menuitem', { name: 'Checklist' })).toBeInTheDocument();

    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}{Enter}');

    // "Título 3": o primeiro parágrafo vira título de nível 3.
    expect(screen.queryByRole('menu')).toBeNull();

    const saved = onSave.mock.calls.at(-1)?.[0];
    expect(saved?.content[0]?.type).toBe('heading');
    if (saved?.content[0]?.type === 'heading') {
      expect(saved.content[0].attrs.level).toBe(3);
    }
  });
});
