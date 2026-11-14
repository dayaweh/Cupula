import { formatBytes, t } from '@cupula/i18n';

import { fileContentUrl } from './file-info.ts';
import type { NoteFileInfo } from './file-info.ts';

/**
 * Cartão de arquivo compartilhado pelos blocos `imageBlock` e `fileBlock` (seções 2.10 e 6.3).
 *
 * O cartão é o caminho seguro para tudo o que não pode virar mídia embutida: SVG, PDF (enquanto a
 * prévia não é decidida pelo spike P1) e imagem sem metadados. Tudo é montado com `textContent`
 * — nome de arquivo e legenda nunca viram HTML (S5/S11).
 */

export interface FileCardOptions {
  readonly fileId: string;
  readonly info: NoteFileInfo | null;
  /** Texto digitado pelo usuário (legenda); pode faltar. */
  readonly caption: string | null;
  /** Aviso extra, como "SVG fica como download por segurança". */
  readonly note?: string | null;
}

/** Nome exibido: o do anexo, a legenda ou um rótulo neutro. */
function cardName(info: NoteFileInfo | null, caption: string | null): string {
  const candidate = info?.name ?? caption ?? '';
  return candidate.trim().length > 0 ? candidate : t('editor.file.unnamed');
}

/** Cartão de arquivo como elemento de DOM, pronto para o node view. */
export function createFileCard(document: Document, options: FileCardOptions): HTMLElement {
  const card = document.createElement('div');
  card.className = 'note-file';
  card.setAttribute('data-file-id', options.fileId);

  const badge = document.createElement('span');
  badge.className = 'note-file__badge';
  badge.setAttribute('aria-hidden', 'true');
  badge.textContent = '📎';
  card.append(badge);

  const body = document.createElement('div');
  body.className = 'note-file__body';
  card.append(body);

  const name = cardName(options.info, options.caption);
  const link = document.createElement('a');
  link.className = 'note-file__name';
  link.href = fileContentUrl(options.fileId);
  link.setAttribute('download', '');
  link.setAttribute('rel', 'noopener');
  // `<bdi>` isola o nome do resto da linha: uma marca de direção (U+202E) vinda do
  // servidor não inverte a ordem visual do trecho seguinte (SEG-1-04).
  const isolated = document.createElement('bdi');
  isolated.textContent = name;
  link.append(isolated);
  link.setAttribute('aria-label', t('editor.file.download', { name }));
  body.append(link);

  if (options.info !== null) {
    const meta = document.createElement('span');
    meta.className = 'note-file__meta';
    meta.textContent = t('editor.file.sizeAndType', {
      size: formatBytes(options.info.size),
      type: options.info.mime,
    });
    body.append(meta);
  }

  if (options.note !== undefined && options.note !== null && options.note.length > 0) {
    const note = document.createElement('span');
    note.className = 'note-file__note';
    note.textContent = options.note;
    body.append(note);
  }

  return card;
}
