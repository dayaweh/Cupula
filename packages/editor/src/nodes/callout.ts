import { EDITOR_CALLOUT_TONES } from '@cupula/contracts';
import type { EditorCalloutTone } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import type { MessageKey } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { readStringAttribute } from './attributes.ts';

export interface CalloutOptions {
  readonly HTMLAttributes: Record<string, string>;
}

export const CALLOUT_DEFAULT_EMOJI: Readonly<Record<EditorCalloutTone, string>> = Object.freeze({
  info: '💡',
  warning: '⚠️',
  success: '✅',
  danger: '⛔',
});

const TONE_LABEL_KEYS = {
  info: 'editor.callout.tone.info',
  warning: 'editor.callout.tone.warning',
  success: 'editor.callout.tone.success',
  danger: 'editor.callout.tone.danger',
} as const satisfies Readonly<Record<EditorCalloutTone, MessageKey>>;

export function isCalloutTone(value: string | null): value is EditorCalloutTone {
  if (value === null) return false;
  return EDITOR_CALLOUT_TONES.some((tone) => tone === value);
}

export function calloutToneLabel(tone: EditorCalloutTone): string {
  return t(TONE_LABEL_KEYS[tone]);
}

function calloutToneOf(node: ProseMirrorNode): EditorCalloutTone {
  const tone = readStringAttribute(node.attrs, 'tone');
  return isCalloutTone(tone) ? tone : 'info';
}

function calloutEmojiOf(node: ProseMirrorNode, tone: EditorCalloutTone): string {
  const emoji = readStringAttribute(node.attrs, 'emoji');
  return emoji !== null && emoji.length > 0 ? emoji : CALLOUT_DEFAULT_EMOJI[tone];
}

export const Callout = Node.create<CalloutOptions>({
  name: 'callout',

  group: 'block',

  content: 'block+',

  defining: true,

  addOptions() {
    return { HTMLAttributes: {} };
  },

  addAttributes() {
    return {
      tone: {
        default: 'info',
        parseHTML: (element) => element.getAttribute('data-tone'),
        renderHTML: (attributes) => {
          const tone = readStringAttribute(attributes, 'tone');
          return { 'data-tone': isCalloutTone(tone) ? tone : 'info' };
        },
      },
      emoji: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-emoji')?.slice(0, 8) ?? null,
        renderHTML: (attributes) => {
          const emoji = readStringAttribute(attributes, 'emoji');
          return emoji === null || emoji.length === 0 ? {} : { 'data-emoji': emoji };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'aside[data-type="callout"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const tone = calloutToneOf(node);
    const emoji = calloutEmojiOf(node, tone);

    return [
      'aside',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'callout',
        role: 'note',
        'aria-label': calloutToneLabel(tone),
      }),
      [
        'span',
        { class: 'note-callout__head' },
        ['span', { class: 'note-callout__icon', 'aria-hidden': 'true' }, emoji],
        ['span', { class: 'note-callout__label' }, calloutToneLabel(tone)],
      ],
      ['div', { class: 'note-callout__body' }, 0],
    ];
  },
});
