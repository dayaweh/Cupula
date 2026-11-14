import { t } from '@cupula/i18n';

import type { PdfPreviewContext, PdfPreviewRenderer } from './file-block.ts';
import { fileContentUrl, isPdfMime } from './file-info.ts';

/**
 * Prévia de PDF do bloco de arquivo (contrato da fase 1, seções 2.10 e 6.3; spike P1).
 *
 * O spike P1 (Chrome 157) mostrou que o visualizador nativo abre o PDF numa moldura **sem**
 * `sandbox`; qualquer `sandbox` — até `allow-scripts` — faz o Chrome cair em `chrome-error`. A
 * defesa não some: a resposta de `GET /api/v1/files/:id` para `application/pdf` leva
 * `X-Frame-Options: SAMEORIGIN`, CSP `sandbox; default-src 'none'; frame-ancestors 'self'` e
 * `nosniff` (`apps/server/src/routes/files.ts`), e todo o resto continua `DENY`.
 *
 * Só PDF ganha moldura; imagem, SVG, HTML e o resto continuam no cartão do `fileBlock`. O
 * `fileId` é conferido como UUID canônico em minúsculas antes de virar URL: `../`, maiúscula,
 * `?`, espaço e qualquer outro formato caem no cartão, sem `src` montado.
 *
 * Nada de `style` inline: a CSP da interface é `style-src 'self'`, então a altura fixa da
 * moldura é classe em `editor.css` com token.
 */

/** UUID canônico em minúsculas: `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`. */
const PDF_FILE_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const PDF_FILE_ID_LENGTH = 36;

/**
 * `fileId` que pode virar `src` da moldura. O comprimento é conferido junto do padrão porque
 * `$` casa antes de uma quebra de linha final.
 */
export function isPreviewablePdfFileId(fileId: string): boolean {
  return fileId.length === PDF_FILE_ID_LENGTH && PDF_FILE_ID_PATTERN.test(fileId);
}

/** Título acessível da moldura: rótulo traduzido + nome do anexo. */
function previewTitle(name: string): string {
  return `${t('editor.file.label')}: ${name}`;
}

/**
 * Renderizador padrão da prévia: devolve a moldura ou `null` quando o cartão deve ficar
 * (não é PDF, `fileId` fora do formato). Quem chama pode injetar outro renderizador — ou este
 * mesmo devolvendo `null` — para desligar a prévia.
 */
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
  // Sem `sandbox` de propósito (spike P1): o visualizador nativo não abre sob sandbox.
  figure.append(frame);

  return figure;
};
