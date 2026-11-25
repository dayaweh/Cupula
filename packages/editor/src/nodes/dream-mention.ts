import { LIMITS } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';

import { readStringAttribute } from './attributes.ts';

export interface DreamMentionOptions {
  readonly HTMLAttributes: Record<string, string>;
}

export function dreamHref(dreamId: string): string {
  return `/sonhos/sonho/${encodeURIComponent(dreamId)}`;
}

export function isSafeDreamMentionTitle(title: string): boolean {
  const value = title.trim();
  if (value.length === 0 || value.length > LIMITS.dreamTitle) return false;
  if (/\p{Cc}/u.test(value)) return false;
  return !/[<>]/u.test(value);
}

export const DreamMention = Node.create<DreamMentionOptions>({
  name: 'dreamMention',

  inline: true,

  group: 'inline',

  atom: true,

  addOptions() {
    return {
      HTMLAttributes: {},
    };
  },

  addAttributes() {
    return {
      dreamId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-dream-id'),
        renderHTML: (attributes) => {
          const dreamId = readStringAttribute(attributes, 'dreamId');
          return dreamId === null ? {} : { 'data-dream-id': dreamId };
        },
      },
      title: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-title'),
        renderHTML: (attributes) => {
          const title = readStringAttribute(attributes, 'title');
          return title === null ? {} : { 'data-title': title };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'a[data-type="dreamMention"]' }, { tag: 'span[data-type="dreamMention"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const title = readStringAttribute(node.attrs, 'title') ?? '';
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'dreamMention',
        role: 'link',
      }),
      title,
    ];
  },

  addNodeView() {
    return ({ node, editor }) => {
      let current = node;

      const dom = document.createElement('a');
      dom.className = 'note-person-mention note-dream-mention';
      dom.setAttribute('data-type', 'dreamMention');

      const dreamIdOf = (): string | null => readStringAttribute(current.attrs, 'dreamId');
      const titleOf = (): string => readStringAttribute(current.attrs, 'title') ?? '';

      const paint = (next: typeof current): void => {
        current = next;
        const dreamId = dreamIdOf();
        const title = titleOf();

        dom.replaceChildren();
        dom.className = 'note-person-mention note-dream-mention';

        if (dreamId === null || dreamId.length === 0) {
          dom.textContent = title;
          dom.classList.add('note-person-mention--deleted');
          dom.removeAttribute('href');
          dom.removeAttribute('data-dream-id');
          dom.removeAttribute('aria-label');
          return;
        }

        dom.setAttribute('href', dreamHref(dreamId));
        dom.setAttribute('data-dream-id', dreamId);
        dom.setAttribute('aria-label', t('editor.dreamMention.open', { title }));

        const mark = document.createElement('span');
        mark.className = 'note-person-mention__avatar note-dream-mention__mark';
        mark.setAttribute('aria-hidden', 'true');
        mark.textContent = '✦';
        dom.append(mark);

        const label = document.createElement('span');
        label.className = 'note-person-mention__name';
        label.textContent = title;
        dom.append(label);
      };

      dom.addEventListener('click', (event) => {
        if (editor.isEditable) event.preventDefault();
      });

      paint(node);

      return {
        dom,
        update: (updated) => {
          if (updated.type !== this.type) return false;
          paint(updated);
          return true;
        },
      };
    };
  },
});
