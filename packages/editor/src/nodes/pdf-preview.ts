import { t } from '@cupula/i18n';

import type { PdfPreviewContext, PdfPreviewRenderer } from './file-block.ts';
import { fileContentUrl, isPdfMime } from './file-info.ts';

/**
 * O visualizador nativo de PDF do Chrome não abre sob `sandbox` (qualquer valor cai em
 * `chrome-error`); a defesa vem dos cabeçalhos de `GET /api/v1/files/:id`.
 */

const PDF_FILE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const PDF_FILE_ID_LENGTH = 36;

export function isPreviewablePdfFileId(fileId: string): boolean {
  return fileId.length === PDF_FILE_ID_LENGTH && PDF_FILE_ID_PATTERN.test(fileId);
}

function previewTitle(name: string): string {
  return `${t('editor.file.label')}: ${name}`;
}

export const createPdfPreview: PdfPreviewRenderer = (context: PdfPreviewContext) => {
  const { document, fileId, info } = context;

  if (!isPdfMime(info.mime) || !isPreviewablePdfFileId(fileId)) return null;

  const figure = document.createElement('figure');
  figure.className = 'note-pdf';

  const frame = document.createElement('iframe');
  frame.className = 'note-pdf__frame';
  frame.setAttribute('src', fileContentUrl(fileId));
  frame.setAttribute('title', previewTitle(info.name));
  frame.setAttribute('loading', 'lazy');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  figure.append(frame);

  return figure;
};
