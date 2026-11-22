import { formatBytes, t } from '@cupula/i18n';

import { fileContentUrl } from './file-info.ts';
import type { NoteFileInfo } from './file-info.ts';

export interface FileCardOptions {
  readonly fileId: string;
  readonly info: NoteFileInfo | null;
  readonly caption: string | null;
  readonly note?: string | null;
}

function cardName(info: NoteFileInfo | null, caption: string | null): string {
  const candidate = info?.name ?? caption ?? '';
  return candidate.trim().length > 0 ? candidate : t('editor.file.unnamed');
}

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
  // `<bdi>` isola o nome: uma marca de direção (U+202E) não inverte o trecho seguinte.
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
