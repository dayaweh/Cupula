import type { EditorBlock, EditorDoc } from '@cupula/contracts';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NoteEditor } from './note-editor.tsx';

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

const BLOCKS: readonly EditorBlock[] = [
  {
    type: 'heading',
    attrs: { blockId: '00000000-0000-4000-8000-000000000001', level: 2 },
    content: [{ type: 'text', text: 'Resumo do dia' }],
  },
  {
    type: 'paragraph',
    attrs: { blockId: '00000000-0000-4000-8000-000000000002' },
    content: [{ type: 'text', text: 'Uma linha do resumo' }],
  },
];

const DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [
    {
      type: 'paragraph',
      attrs: { blockId: '00000000-0000-4000-8000-000000000003' },
      content: [{ type: 'text', text: 'Antes' }],
    },
  ],
};

function renderEditor() {
  const onSave = vi.fn();
  const onUpload = vi.fn();
  const view = render(
    <NoteEditor
      doc={DOC}
      revision={1}
      onSave={onSave}
      onUpload={onUpload}
      labelledBy="titulo-da-nota"
      insertRequest={{ id: 1, blocks: BLOCKS }}
    />,
  );
  return { onSave, onUpload, ...view };
}

describe('NoteEditor: inserir no fim', () => {
  it('insere os blocos no fim do documento e salva o texto novo', async () => {
    const { onSave } = renderEditor();

    expect(await screen.findByText('Resumo do dia')).toBeInTheDocument();
    expect(screen.getByText('Uma linha do resumo')).toBeInTheDocument();
    await waitFor(() => {
      expect(onSave).toHaveBeenCalled();
    });
    const saved = onSave.mock.calls.at(-1)?.[0] as { content: readonly { type: string }[] };
    expect(saved.content.slice(-2).map((node) => node.type)).toEqual(['heading', 'paragraph']);
    expect(JSON.stringify(saved.content)).toContain('Uma linha do resumo');
  });

  it('desfaz a inserção com Ctrl+Z no editor', async () => {
    const user = userEvent.setup();
    renderEditor();

    expect(await screen.findByText('Antes')).toBeInTheDocument();
    await screen.findByText('Resumo do dia');
    const editor = screen.getByRole('textbox');
    editor.focus();
    await user.keyboard('{Control>}z{/Control}');

    await waitFor(() => {
      expect(screen.queryByText('Resumo do dia')).toBeNull();
    });
    expect(screen.queryByText('Uma linha do resumo')).toBeNull();
    expect(screen.getByText('Antes')).toBeInTheDocument();
  });
});
