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
 * Bloco `fileBlock` (D2 e D6): cartão com nome, tamanho e tipo em todos os tipos, mais a prévia
 * de PDF do spike P1 quando o anexo é PDF e o `fileId` é um UUID canônico em minúsculas. A
 * moldura vai SEM `sandbox` (com qualquer `sandbox` o Chrome cai em `chrome-error`), com altura
 * por classe em `editor.css` — nunca `style` inline (CSP `style-src 'self'`).
 */

const editors: Editor[] = [];

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

/** UUID do anexo (com letras, para o caso de maiúsculas ser de fato diferente). */
const FILE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PDF_INFO: NoteFileInfo = { name: 'contrato.pdf', mime: 'application/pdf', size: 5_242_880 };

function fileDoc(fileId = FILE_ID): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'fileBlock',
        attrs: { blockId: blockId(1), fileId, caption: 'Contrato assinado' },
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

function framesOf(element: HTMLElement): HTMLIFrameElement[] {
  return Array.from(element.querySelectorAll<HTMLIFrameElement>('iframe'));
}

/** Nenhum elemento do bloco pode carregar `style` inline (CSP `style-src 'self'`). */
function styledElements(element: HTMLElement): Element[] {
  return Array.from(element.querySelectorAll('[style]'));
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe('fileBlock (D2)', () => {
  it('mostra cartão com nome, tamanho, tipo e link para o anexo', () => {
    const element = mount(fileDoc(), {
      resolveFile: () => PDF_INFO,
      renderPdfPreview: () => null,
    });

    const group = screen.getByRole('group', { name: 'Arquivo' });
    expect(group).toHaveTextContent('contrato.pdf');
    expect(group).toHaveTextContent('Contrato assinado');
    expect(group).toHaveTextContent('application/pdf');
    expect(group).toHaveTextContent('MB');

    const link = screen.getByRole('link', { name: 'Baixar contrato.pdf' });
    expect(link).toHaveAttribute('href', `/api/v1/files/${FILE_ID}`);
    expect(framesOf(element)).toHaveLength(0);
  });

  it('sem metadados mantém o cartão com o rótulo neutro', () => {
    mount(fileDoc());

    const group = screen.getByRole('group', { name: 'Arquivo' });
    expect(group).toHaveTextContent('Contrato assinado');
    expect(screen.queryByText('application/pdf')).toBeNull();
  });
});

describe('fileBlock (D6): prévia de PDF', () => {
  const HOSTILE_IDS: readonly (readonly [string, string])[] = [
    ['caminho relativo', '../x'],
    ['UUID em maiúsculas', FILE_ID.toUpperCase()],
    ['consulta colada', `${FILE_ID}?x=1`],
    ['quebra de linha final', `${FILE_ID}\n`],
    ['barra no fim', `${FILE_ID}/`],
  ];

  const NON_PDF_MIMES: readonly (readonly [string, string])[] = [
    ['imagem raster', 'image/png'],
    ['SVG', 'image/svg+xml'],
    ['HTML', 'text/html'],
    ['texto', 'text/plain'],
  ];

  it('PDF ganha a moldura padrão, sem sandbox, com o cartão logo abaixo', () => {
    const element = mount(fileDoc(), { resolveFile: () => PDF_INFO });

    const frame = framesOf(element)[0];
    expect(frame).toBeDefined();
    if (frame === undefined) return;
    expect(frame).toHaveAttribute('src', `/api/v1/files/${FILE_ID}`);
    expect(frame).toHaveAttribute('title', 'Arquivo: contrato.pdf');
    expect(frame).toHaveAttribute('loading', 'lazy');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    // Spike P1: qualquer `sandbox` faz o visualizador do Chrome virar `chrome-error`.
    expect(frame.hasAttribute('sandbox')).toBe(false);
    expect(styledElements(element)).toHaveLength(0);

    const group = screen.getByRole('group', { name: 'Arquivo' });
    expect(group.firstElementChild).toHaveClass('note-pdf');
    expect(group.lastElementChild).toHaveClass('note-file');
    expect(screen.getByRole('link', { name: 'Baixar contrato.pdf' })).toBeInTheDocument();
  });

  it.each(HOSTILE_IDS)(
    'fileId hostil (%s) não monta a moldura e mantém o cartão',
    (_case, hostileId) => {
      const element = mount(fileDoc(hostileId), { resolveFile: () => PDF_INFO });

      expect(framesOf(element)).toHaveLength(0);
      expect(screen.getByRole('group', { name: 'Arquivo' })).toBeInTheDocument();
      expect(element.querySelector('.note-file')).not.toBeNull();
    },
  );

  it.each(NON_PDF_MIMES)('não-PDF (%s) continua cartão, sem moldura', (_case, mime) => {
    const element = mount(fileDoc(), {
      resolveFile: () => ({ name: 'anexo.bin', mime, size: 2048 }),
    });

    expect(framesOf(element)).toHaveLength(0);
    expect(element.querySelector('.note-file')).not.toBeNull();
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
    expect(framesOf(element)).toHaveLength(0);
    expect(screen.getByText('prévia do PDF')).toBeInTheDocument();
  });

  it('renderPdfPreview que devolve null desliga a prévia', () => {
    const element = mount(fileDoc(), {
      resolveFile: () => PDF_INFO,
      renderPdfPreview: () => null,
    });

    expect(framesOf(element)).toHaveLength(0);
    expect(screen.getByRole('group', { name: 'Arquivo' })).toBeInTheDocument();
  });
});
