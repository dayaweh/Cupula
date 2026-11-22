import { NOTE_LIMITS, safeHref } from '@cupula/contracts';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import DOMPurify from 'dompurify';
import type { Config } from 'dompurify';

export const PASTE_ALLOWED_TAGS = [
  'p',
  'h1',
  'h2',
  'h3',
  'ul',
  'ol',
  'li',
  'blockquote',
  'pre',
  'code',
  'hr',
  'br',
  'strong',
  'b',
  'em',
  'i',
  's',
  'strike',
  'del',
  'u',
  'mark',
  'a',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'div',
  'span',
  'figure',
  'figcaption',
  'aside',
] as const;

export const PASTE_ALLOWED_ATTRIBUTES = [
  'href',
  'title',
  'start',
  'colspan',
  'rowspan',
  'colwidth',
] as const;

const PASTE_FORBIDDEN_TAGS = [
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'form',
  'input',
  'button',
  'select',
  'textarea',
  'link',
  'meta',
  'base',
  'svg',
  'math',
  'img',
  'picture',
  'source',
  'video',
  'audio',
  'canvas',
  'template',
  'slot',
] as const;

const PASTE_FORBIDDEN_ATTRIBUTES = ['style', 'class', 'id', 'src', 'srcset', 'data'] as const;

export const SAFE_NOTE_HREF_PATTERN = /^(?:(?:https?|mailto):[^\s]+|\/(?!\/)[^\s\\]+)$/iu;

const PASTE_PURIFY_CONFIG = {
  ALLOWED_TAGS: [...PASTE_ALLOWED_TAGS],
  ALLOWED_ATTR: [...PASTE_ALLOWED_ATTRIBUTES],
  FORBID_TAGS: [...PASTE_FORBIDDEN_TAGS],
  FORBID_ATTR: [...PASTE_FORBIDDEN_ATTRIBUTES],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false,
  ALLOW_UNKNOWN_PROTOCOLS: false,
  ALLOWED_URI_REGEXP: SAFE_NOTE_HREF_PATTERN,
  KEEP_CONTENT: true,
} satisfies Config;

function parseIntInRange(value: string | null, min: number, max: number): number | null {
  if (value === null) return null;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) return null;
  return parsed;
}

function normalizeSpan(element: Element, name: 'colspan' | 'rowspan'): void {
  const raw = element.getAttribute(name);
  if (raw === null) return;
  const value = parseIntInRange(raw, 1, NOTE_LIMITS.tableSpanMax);
  if (value === null) element.removeAttribute(name);
  else element.setAttribute(name, String(value));
}

function normalizeColwidth(element: Element): void {
  const raw = element.getAttribute('colwidth');
  if (raw === null) return;

  const widths: number[] = [];
  for (const part of raw.split(',')) {
    const value = parseIntInRange(part.trim(), NOTE_LIMITS.colwidthMin, NOTE_LIMITS.colwidthMax);
    if (value !== null) widths.push(value);
    if (widths.length >= NOTE_LIMITS.colwidthCount) break;
  }

  if (widths.length === 0) element.removeAttribute('colwidth');
  else element.setAttribute('colwidth', widths.join(','));
}

function normalizePastedFragment(fragment: DocumentFragment): void {
  for (const anchor of fragment.querySelectorAll('a')) {
    const href = anchor.getAttribute('href');
    if (href === null || !safeHref(href)) anchor.removeAttribute('href');

    const title = anchor.getAttribute('title');
    if (title !== null && title.length > NOTE_LIMITS.linkTitle) {
      anchor.setAttribute('title', title.slice(0, NOTE_LIMITS.linkTitle));
    }
  }

  for (const list of fragment.querySelectorAll('ol[start]')) {
    const raw = list.getAttribute('start');
    const start = parseIntInRange(raw, 1, NOTE_LIMITS.orderedListStartMax);
    if (start === null) list.removeAttribute('start');
    else list.setAttribute('start', String(start));
  }

  for (const cell of fragment.querySelectorAll(
    'th[colspan], th[rowspan], th[colwidth], td[colspan], td[rowspan], td[colwidth]',
  )) {
    normalizeSpan(cell, 'colspan');
    normalizeSpan(cell, 'rowspan');
    normalizeColwidth(cell);
  }
}

export function sanitizePastedHtml(html: string): string {
  const fragment = DOMPurify.sanitize(html, {
    ...PASTE_PURIFY_CONFIG,
    RETURN_DOM_FRAGMENT: true,
  });

  normalizePastedFragment(fragment);

  const holder = fragment.ownerDocument.createElement('div');
  holder.append(fragment);
  return holder.innerHTML;
}

export interface TransferItemLike {
  readonly kind: string;
  getAsFile(): File | null;
}

export interface FileTransferLike {
  readonly files?: ArrayLike<File> | null | undefined;
  readonly items?: ArrayLike<TransferItemLike> | null | undefined;
}

/**
 * `items` é a reserva para o Safari, que expõe a imagem em `items` com `files` vazio.
 */
export function filesFromTransfer(transfer: FileTransferLike | null | undefined): File[] {
  if (transfer === null || transfer === undefined) return [];

  const files: File[] = [];
  const seen = new Set<File>();

  const list = transfer.files;
  if (list !== undefined && list !== null) {
    for (let index = 0; index < list.length; index += 1) {
      const file = list[index];
      if (file === undefined || seen.has(file)) continue;
      seen.add(file);
      files.push(file);
    }
  }

  const items = transfer.items;
  if (items !== undefined && items !== null) {
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (item === undefined || item.kind !== 'file') continue;
      const file = item.getAsFile();
      if (file === null || seen.has(file)) continue;
      seen.add(file);
      files.push(file);
    }
  }

  return files;
}

export const NotePaste = Extension.create({
  name: 'notePaste',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey('notePaste'),
        props: {
          transformPastedHTML: (html) => sanitizePastedHtml(html),
        },
      }),
    ];
  },
});
