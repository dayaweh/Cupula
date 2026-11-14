// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import type { PdfPreviewContext } from './file-block.ts';
import type { NoteFileInfo } from './file-info.ts';
import { createPdfPreview, isPreviewablePdfFileId } from './pdf-preview.ts';

/*
 * Renderizador padrão da prévia de PDF (D6, spike P1). A moldura aponta para
 * `GET /api/v1/files/:id`, NÃO leva `sandbox` (o visualizador nativo do Chrome não abre sob
 * sandbox) e não usa `style` inline: a altura fica em `editor.css`.
 */

const FILE_ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PDF_INFO: NoteFileInfo = { name: 'contrato.pdf', mime: 'application/pdf', size: 5_242_880 };

function pdfContext(fileId = FILE_ID, info: NoteFileInfo = PDF_INFO): PdfPreviewContext {
  return { fileId, info, document };
}

describe('prévia de PDF (D6)', () => {
  it('monta a moldura sem sandbox, com src da rota, title, lazy e no-referrer', () => {
    const preview = createPdfPreview(pdfContext());
    if (preview === null) throw new Error('PDF deveria gerar prévia');

    expect(preview.tagName).toBe('FIGURE');
    expect(preview.className).toBe('note-pdf');

    const frame = preview.querySelector('iframe');
    if (frame === null) throw new Error('a prévia de PDF deveria ter uma moldura');

    expect(frame.className).toBe('note-pdf__frame');
    expect(frame.getAttribute('src')).toBe(`/api/v1/files/${FILE_ID}`);
    expect(frame.getAttribute('title')).toBe('Arquivo: contrato.pdf');
    expect(frame.getAttribute('loading')).toBe('lazy');
    expect(frame.getAttribute('referrerpolicy')).toBe('no-referrer');
    // Spike P1: qualquer `sandbox`, até `allow-scripts`, vira `chrome-error` no Chrome 157.
    expect(frame.getAttribute('sandbox')).toBeNull();
  });

  it('não usa style inline em nenhum elemento (CSP style-src self)', () => {
    const preview = createPdfPreview(pdfContext());
    if (preview === null) throw new Error('PDF deveria gerar prévia');

    expect(preview.getAttribute('style')).toBeNull();
    expect(preview.querySelectorAll('[style]')).toHaveLength(0);
  });

  it.each(['image/png', 'image/svg+xml', 'text/html', 'text/plain'])(
    'fora de PDF (%s) devolve null e o cartão fica',
    (mime) => {
      const preview = createPdfPreview(
        pdfContext(FILE_ID, { name: 'anexo.bin', mime, size: 1024 }),
      );

      expect(preview).toBeNull();
    },
  );

  it.each([
    '../x',
    `/api/v1/files/${FILE_ID}`,
    FILE_ID.toUpperCase(),
    `${FILE_ID}?x=1`,
    `${FILE_ID}\n`,
    `${FILE_ID}0`,
    '0f8fad5b-d9cb-469f-a165-70867728950g',
  ])('fileId fora do UUID canônico (%s) devolve null', (fileId) => {
    expect(createPdfPreview(pdfContext(fileId))).toBeNull();
  });

  it('aceita só UUID canônico em minúsculas', () => {
    expect(isPreviewablePdfFileId(FILE_ID)).toBe(true);
    expect(isPreviewablePdfFileId('00000000-0000-4000-8000-000000000002')).toBe(true);

    expect(isPreviewablePdfFileId(FILE_ID.toUpperCase())).toBe(false);
    expect(isPreviewablePdfFileId(`${FILE_ID}\n`)).toBe(false);
    expect(isPreviewablePdfFileId(`${FILE_ID}/`)).toBe(false);
    expect(isPreviewablePdfFileId('../x')).toBe(false);
    expect(isPreviewablePdfFileId('')).toBe(false);
  });
});
