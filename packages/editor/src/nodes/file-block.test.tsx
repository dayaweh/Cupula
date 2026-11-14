import type { EditorDoc } from '@cupula/contracts';
import { Editor } from '@tiptap/core';
import { screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createNoteExtensions } from '../extensions.ts';
import type { NoteExtensionsOptions } from '../extensions.ts';
import type { PdfPreviewContext } from './file-block.ts';
import type { NoteFileInfo } from './file-info.ts';

/*
 * Bloco `fileBlock` (D2): cartão com nome, tamanho e tipo; a prévia de PDF é só um ponto de
 * encaixe (spike P1) — o padrão continua sendo o cartão, nunca um `<iframe>` improvisado.
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const FILE_ID = blockId(2);
const PDF_INFO: NoteFileInfo = { name: 'contrato.pdf', mime: 'application/pdf', size: 5_242_880 };

function fileDoc(): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'fileBlock',
        attrs: { blockId: blockId(1), fileId: FILE_ID, caption: 'Contrato assinado' },
      },
      { type: 'paragraph', attrs: { blockId: blockId(3) } },
    ],
  };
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

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('fileBlock (D2)', () => {
  it('mostra cartão com nome, tamanho, tipo e link para o anexo', () => {
    const element = mount(fileDoc(), { resolveFile: () => PDF_INFO });

    const group = screen.getByRole('group', { name: 'Arquivo' });
    expect(group).toHaveTextContent('contrato.pdf');
    expect(group).toHaveTextContent('Contrato assinado');
    expect(group).toHaveTextContent('application/pdf');
    expect(group).toHaveTextContent('MB');

    const link = screen.getByRole('link', { name: 'Baixar contrato.pdf' });
    expect(link).toHaveAttribute('href', `/api/v1/files/${FILE_ID}`);
    expect(element.querySelector('iframe')).toBeNull();
  });

  it('PDF fica no cartão enquanto ninguém injeta a prévia', () => {
    const element = mount(fileDoc(), { resolveFile: () => PDF_INFO });

    expect(element.querySelector('iframe')).toBeNull();
    expect(screen.getByRole('group', { name: 'Arquivo' })).toBeInTheDocument();
  });

  it('usa o ponto de encaixe da prévia de PDF quando injetado', () => {
    const renderPdfPreview = vi.fn<(context: PdfPreviewContext) => HTMLElement | null>(
      ({ document }) => {
        const preview = document.createElement('div');
        preview.className = 'note-pdf-preview';
        preview.textContent = 'prévia do PDF';
        return preview;
      },
    );

    const element = mount(fileDoc(), { resolveFile: () => PDF_INFO, renderPdfPreview });

    expect(renderPdfPreview).toHaveBeenCalledTimes(1);
    expect(renderPdfPreview.mock.calls[0]?.[0].fileId).toBe(FILE_ID);
    expect(element.querySelector('iframe')).toBeNull();
    expect(screen.getByText('prévia do PDF')).toBeInTheDocument();
  });

  it('sem metadados mantém o cartão com o rótulo neutro', () => {
    mount(fileDoc());

    const group = screen.getByRole('group', { name: 'Arquivo' });
    expect(group).toHaveTextContent('Contrato assinado');
    expect(screen.queryByText('application/pdf')).toBeNull();
  });
});
