import { docToPlainText, editorDocSchema } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { NoteEditor, keyboardOpened } from './note-editor.tsx';
import { createEmptyNoteDoc } from './extensions.ts';

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

const SAMPLE_DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [
    {
      type: 'heading',
      attrs: { blockId: blockId(1), level: 2 },
      content: [{ type: 'text', text: 'Reunião de sexta' }],
    },
    {
      type: 'paragraph',
      attrs: { blockId: blockId(2) },
      content: [
        { type: 'text', text: 'Pauta com ' },
        { type: 'text', text: 'destaque', marks: [{ type: 'bold' }] },
        { type: 'text', text: ' e ' },
        {
          type: 'text',
          text: 'link',
          marks: [{ type: 'link', attrs: { href: 'https://example.test/pauta' } }],
        },
      ],
    },
    {
      type: 'bulletList',
      attrs: { blockId: blockId(3) },
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              attrs: { blockId: blockId(4) },
              content: [{ type: 'text', text: 'primeiro' }],
            },
          ],
        },
      ],
    },
    {
      type: 'codeBlock',
      attrs: { blockId: blockId(5), language: 'ts' },
      content: [{ type: 'text', text: 'const pauta = 1;' }],
    },
    {
      type: 'table',
      attrs: { blockId: blockId(6) },
      content: [
        {
          type: 'tableRow',
          content: [
            {
              type: 'tableHeader',
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: blockId(7) },
                  content: [{ type: 'text', text: 'assunto' }],
                },
              ],
            },
            {
              type: 'tableCell',
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: blockId(8) },
                  content: [{ type: 'text', text: 'dono' }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

function renderEditor(overrides: {
  readonly doc?: EditorDoc;
  readonly revision?: number;
  readonly readOnly?: boolean;
  readonly labelledBy?: string;
}) {
  const onSave = vi.fn<(doc: EditorDoc) => void>();
  const onUpload = vi.fn<(files: readonly File[]) => void>();
  const view = render(
    <NoteEditor
      doc={overrides.doc ?? createEmptyNoteDoc()}
      revision={overrides.revision ?? 1}
      onSave={onSave}
      onUpload={onUpload}
      readOnly={overrides.readOnly ?? false}
      labelledBy={overrides.labelledBy ?? 'titulo-da-nota'}
    />,
  );

  return { onSave, onUpload, ...view };
}

describe('NoteEditor (D1)', () => {
  it('monta com documento vazio válido e expõe a caixa de texto acessível', () => {
    renderEditor({});

    const textbox = screen.getByRole('textbox');
    expect(textbox).toHaveAttribute('aria-multiline', 'true');
    expect(textbox).toHaveAttribute('aria-labelledby', 'titulo-da-nota');
    expect(textbox).toHaveAttribute('contenteditable', 'true');
    expect(textbox.textContent).toBe('');
  });

  it('não injeta elemento <style> no documento (CSP style-src self)', () => {
    renderEditor({});

    expect(document.querySelectorAll('style')).toHaveLength(0);
    expect(document.head.querySelectorAll('style')).toHaveLength(0);
    expect(document.querySelectorAll('link[rel="stylesheet"]')).toHaveLength(0);
  });

  it('monta com documento de exemplo e mostra o texto', () => {
    renderEditor({ doc: SAMPLE_DOC });

    expect(docToPlainText(SAMPLE_DOC)).toContain('Reunião de sexta');
    expect(screen.getByRole('textbox').textContent).toContain('Reunião de sexta');
    expect(document.querySelector('table th')?.textContent).toBe('assunto');
    expect(document.querySelector('.tableWrapper table th')?.textContent).toBe('assunto');
  });

  it('reconhece o teclado virtual pelo encolhimento do visualViewport', () => {
    expect(keyboardOpened(800, 800)).toBe(false);
    expect(keyboardOpened(800, 760)).toBe(false);
    expect(keyboardOpened(800, 500)).toBe(true);
  });

  it('toda saída de onSave passa no editorDocSchema', async () => {
    const user = userEvent.setup();
    const { onSave } = renderEditor({ doc: SAMPLE_DOC });

    await user.click(screen.getByRole('textbox'));
    await user.type(screen.getByRole('textbox'), ' complemento');
    await user.keyboard('{Enter}segundo parágrafo');

    expect(onSave).toHaveBeenCalled();

    for (const call of onSave.mock.calls) {
      const [saved] = call;
      expect(editorDocSchema.safeParse(saved).success).toBe(true);
    }

    const last = onSave.mock.calls.at(-1)?.[0];
    expect(last).toBeDefined();
    if (last !== undefined) {
      expect(editorDocSchema.safeParse(last).success).toBe(true);
      expect(docToPlainText(last)).toContain('complemento');
      expect(docToPlainText(last)).toContain('segundo parágrafo');

      const blockIds =
        JSON.stringify(last).match(
          /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g,
        ) ?? [];
      expect(new Set(blockIds).size).toBe(blockIds.length);
    }
  });

  it('readOnly monta sem edição (prévia e lixeira)', () => {
    renderEditor({ doc: SAMPLE_DOC, readOnly: true });

    expect(screen.getByRole('textbox')).toHaveAttribute('contenteditable', 'false');
    expect(document.querySelector('.note-editor')).toHaveAttribute('data-read-only', 'true');
  });

  it('aplica o documento novo quando a revisão muda (conflito entre abas)', () => {
    const { rerender } = renderEditor({ doc: createEmptyNoteDoc(), revision: 1 });

    expect(screen.getByRole('textbox').textContent).toBe('');

    rerender(
      <NoteEditor
        doc={SAMPLE_DOC}
        revision={2}
        onSave={() => undefined}
        onUpload={() => undefined}
        labelledBy="titulo-da-nota"
      />,
    );

    expect(screen.getByRole('textbox').textContent).toContain('Reunião de sexta');
  });

  it('abre documento salvo com Toggle depois de um título (QA-1-01)', () => {
    const document: EditorDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'heading',
          attrs: { blockId: blockId(20), level: 1 },
          content: [{ type: 'text', text: 'Título do documento' }],
        },
        {
          type: 'details',
          attrs: { blockId: blockId(21), open: false },
          content: [
            { type: 'detailsSummary', content: [{ type: 'text', text: 'Resumo do toggle' }] },
            {
              type: 'detailsContent',
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: blockId(22) },
                  content: [{ type: 'text', text: 'Conteúdo escondido que não pode sumir.' }],
                },
              ],
            },
          ],
        },
        {
          type: 'paragraph',
          attrs: { blockId: blockId(23) },
          content: [{ type: 'text', text: 'Fim da nota.' }],
        },
      ],
    };

    const { onSave } = renderEditor({ doc: document });

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('textbox').textContent).toContain('Resumo do toggle');
    expect(onSave).not.toHaveBeenCalled();
  });
});
