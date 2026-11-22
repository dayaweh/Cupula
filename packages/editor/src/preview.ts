import { docToPlainText } from '@cupula/contracts';
import type { EditorDoc } from '@cupula/contracts';

export const NOTE_PREVIEW_MAX_LENGTH = 160;

const WORD_PATTERN = /[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu;

export function countWords(text: string): number {
  return text.match(WORD_PATTERN)?.length ?? 0;
}

export function excerptFromText(text: string, maxLength = NOTE_PREVIEW_MAX_LENGTH): string {
  const collapsed = text.replace(/\s+/gu, ' ').trim();
  if (collapsed.length === 0) return '';

  const limit = Number.isFinite(maxLength)
    ? Math.max(1, Math.trunc(maxLength))
    : NOTE_PREVIEW_MAX_LENGTH;
  if (collapsed.length <= limit) return collapsed;

  const head = collapsed.slice(0, limit + 1);
  const lastSpace = head.lastIndexOf(' ');
  const cut = lastSpace > 0 ? head.slice(0, lastSpace) : collapsed.slice(0, limit);

  return `${cut.trimEnd()}…`;
}

export interface NotePreview {
  readonly words: number;
  readonly excerpt: string;
}

export interface NotePreviewOptions {
  readonly maxLength?: number | undefined;
}

export function notePreview(doc: EditorDoc, options: NotePreviewOptions = {}): NotePreview {
  const text = docToPlainText(doc);
  const maxLength = options.maxLength ?? NOTE_PREVIEW_MAX_LENGTH;

  return {
    words: countWords(text),
    excerpt: excerptFromText(text, maxLength),
  };
}
