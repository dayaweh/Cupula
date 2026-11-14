import type { EditorDoc } from '@cupula/contracts';
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import type { NoteFileInfo } from './file-info.ts';
import { NoteEditor } from '../note-editor.tsx';
import type { PdfPreviewContext } from './file-block.ts';

/*
 * Anexos que repintam quando os metadados chegam (fase 1, seções 2.10 e 5.5).
 *
 * Regressão do bug encontrado pelo e2e: o `useEditor` só aplica `setOptions` e o node view
 * guardava o `resolveFile` do primeiro render. O `GET /files/:id/meta` respondia 200, mas o
 * bloco continuava em cartão (imagem sem `<img>`, PDF sem `<iframe>`).
 *
 * O teste usa o `NoteEditor` de verdade e troca a prop `resolveFile` por outra função, que é o
 * que a tela faz quando o React Query resolve os metadados.
 */

function emptyRectList(): DOMRectList {
  return { length: 0, item: () => null, [Symbol.iterator]: () => [][Symbol.iterator]() };
}

Range.prototype.getClientRects = emptyRectList;
Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
Element.prototype.getClientRects = emptyRectList;
Element.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
document.elementFromPoint = () => null;

function blockId(index: number): string {
  return `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
}

const FILE_ID = blockId(2);
const IMAGE_INFO: NoteFileInfo = { name: 'foto.png', mime: 'image/png', size: 2048 };
const PDF_INFO: NoteFileInfo = { name: 'contrato.pdf', mime: 'application/pdf', size: 4096 };

const IMAGE_DOC: EditorDoc = {
  type: 'doc',
  attrs: { version: 1 },
  content: [
    {
      type: 'imageBlock',
      attrs: {
        blockId: blockId(1),
        fileId: FILE_ID,
        alt: 'Foto do produto',
      },
    },
    { type: 'paragraph', attrs: { blockId: blockId(3) } },
  ],
};

const PDF_DOC: EditorDoc = {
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

function renderEditor(
  doc: EditorDoc,
  resolveFile: ((fileId: string) => NoteFileInfo | null) | undefined,
  renderPdfPreview?: (context: PdfPreviewContext) => HTMLElement | null,
) {
  const view = render(
    <NoteEditor
      doc={doc}
      revision={1}
      onSave={() => undefined}
      onUpload={() => undefined}
      labelledBy="titulo-da-nota"
      resolveFile={resolveFile}
      renderPdfPreview={renderPdfPreview}
    />,
  );

  return view;
}

describe('blocos de anexo repintam quando os metadados chegam', () => {
  it('imagem sem metadados vira <img> quando o resolvedor passa a responder', async () => {
    const { rerender } = renderEditor(IMAGE_DOC, undefined);

    expect(screen.getByText('Imagem fora do documento')).toBeInTheDocument();
    expect(document.querySelector('.note-image img')).toBeNull();

    rerender(
      <NoteEditor
        doc={IMAGE_DOC}
        revision={1}
        onSave={() => undefined}
        onUpload={() => undefined}
        labelledBy="titulo-da-nota"
        resolveFile={() => IMAGE_INFO}
      />,
    );

    const image = await screen.findByRole('img', { name: 'Foto do produto' });
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('decoding', 'async');
    await waitFor(() => {
      expect(image).toHaveAttribute('src', `/api/v1/files/${FILE_ID}`);
    });
  });

  it('imagem resolve com o resolvedor trocado (primeiro devolvia null)', async () => {
    const empty = () => null;
    const { rerender } = renderEditor(IMAGE_DOC, empty);

    expect(document.querySelector('.note-image img')).toBeNull();

    rerender(
      <NoteEditor
        doc={IMAGE_DOC}
        revision={1}
        onSave={() => undefined}
        onUpload={() => undefined}
        labelledBy="titulo-da-nota"
        resolveFile={(fileId) => (fileId === FILE_ID ? IMAGE_INFO : null)}
      />,
    );

    expect(await screen.findByRole('img', { name: 'Foto do produto' })).toBeInTheDocument();
  });

  it('PDF sem metadados ganha a moldura quando o resolvedor responde', async () => {
    const { rerender } = renderEditor(PDF_DOC, undefined);

    expect(document.querySelector('iframe')).toBeNull();
    expect(screen.getByRole('group', { name: 'Arquivo' })).toBeInTheDocument();

    rerender(
      <NoteEditor
        doc={PDF_DOC}
        revision={1}
        onSave={() => undefined}
        onUpload={() => undefined}
        labelledBy="titulo-da-nota"
        resolveFile={() => PDF_INFO}
      />,
    );

    const frame = await screen.findByTitle('Arquivo: contrato.pdf');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame).toHaveAttribute('src', `/api/v1/files/${FILE_ID}`);
    expect(frame.hasAttribute('sandbox')).toBe(false);
  });

  it('não repinta quando os metadados continuam iguais (cursor e prévia preservados)', async () => {
    const renderPdfPreview = vi.fn<(context: PdfPreviewContext) => HTMLElement | null>(() => null);
    const resolver = () => PDF_INFO;
    const { rerender } = renderEditor(PDF_DOC, resolver, renderPdfPreview);

    // A montagem pode pintar mais de uma vez (conteúdo entra depois do editor criado); o que
    // importa é que a tela renderizando de novo com os mesmos metadados não repinte.
    const callsBefore = renderPdfPreview.mock.calls.length;
    expect(callsBefore).toBeGreaterThan(0);

    rerender(
      <NoteEditor
        doc={PDF_DOC}
        revision={1}
        onSave={() => undefined}
        onUpload={() => undefined}
        labelledBy="titulo-da-nota"
        resolveFile={() => ({ ...PDF_INFO })}
        renderPdfPreview={renderPdfPreview}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole('group', { name: 'Arquivo' })).toBeInTheDocument();
    });
    expect(renderPdfPreview.mock.calls.length).toBe(callsBefore);
  });
});
