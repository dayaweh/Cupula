import { LIMITS } from '@cupula/contracts';
import type { PersonMentionResolved } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { readStringAttribute } from './attributes.ts';
import { fileContentUrl } from './file-info.ts';
import { createNoteNodeLiveOptions } from './live-options.ts';
import type { NoteNodeLiveOptions } from './live-options.ts';

export interface PersonMentionOptions {
  readonly HTMLAttributes: Record<string, string>;
  readonly onOpenPerson?: ((personId: string) => void) | undefined;
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

export function personHref(personId: string): string {
  return `/pessoas/${encodeURIComponent(personId)}`;
}

export function personInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/u)
    .filter((word) => word.length > 0);
  const first = Array.from(words[0] ?? '');
  const last = Array.from(words.length > 1 ? (words[words.length - 1] ?? '') : '');
  const letters =
    last.length > 0 ? `${first[0] ?? ''}${last[0] ?? ''}` : first.slice(0, 2).join('');
  return letters.toLocaleUpperCase('pt-BR');
}

export function isSafePersonMentionName(name: string): boolean {
  const value = name.trim();
  if (value.length === 0 || value.length > LIMITS.peopleName) return false;
  if (/\p{Cc}/u.test(value)) return false;
  return !/[<>]/u.test(value);
}

export const PersonMention = Node.create<PersonMentionOptions>({
  name: 'personMention',

  inline: true,

  group: 'inline',

  atom: true,

  addOptions() {
    return {
      HTMLAttributes: {},
      onOpenPerson: undefined,
      liveOptions: undefined,
    };
  },

  addAttributes() {
    return {
      personId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-person-id'),
        renderHTML: (attributes) => {
          const personId = readStringAttribute(attributes, 'personId');
          return personId === null ? {} : { 'data-person-id': personId };
        },
      },
      name: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-name'),
        renderHTML: (attributes) => {
          const name = readStringAttribute(attributes, 'name');
          return name === null ? {} : { 'data-name': name };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'a[data-type="personMention"]' }, { tag: 'span[data-type="personMention"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const name = readStringAttribute(node.attrs, 'name') ?? '';
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'personMention',
        role: 'link',
      }),
      name,
    ];
  },

  addNodeView() {
    const options = this.options;
    const live =
      options.liveOptions ??
      createNoteNodeLiveOptions({
        onOpenPerson: options.onOpenPerson,
      });

    return ({ node, editor }) => {
      let current: ProseMirrorNode = node;

      const dom = document.createElement('a');
      dom.className = 'note-person-mention';
      dom.setAttribute('data-type', 'personMention');

      const personIdOf = (): string | null => readStringAttribute(current.attrs, 'personId');
      const nameOf = (): string => readStringAttribute(current.attrs, 'name') ?? '';
      const resolvedOf = (personId: string): PersonMentionResolved | null =>
        live.values().resolveMention?.(personId) ?? null;

      const avatar = (name: string, photoFileId: string | null): HTMLElement => {
        const wrapper = document.createElement('span');
        wrapper.className = 'note-person-mention__avatar';
        wrapper.setAttribute('aria-hidden', 'true');
        if (photoFileId === null) {
          wrapper.textContent = personInitials(name);
          return wrapper;
        }
        const image = document.createElement('img');
        image.src = fileContentUrl(photoFileId);
        image.alt = '';
        image.decoding = 'async';
        wrapper.append(image);
        return wrapper;
      };

      const paint = (next: ProseMirrorNode): void => {
        current = next;
        const personId = personIdOf();
        const fallbackName = nameOf();
        const resolved = personId === null ? null : resolvedOf(personId);
        const name = resolved?.name ?? fallbackName;

        dom.replaceChildren();
        dom.className = 'note-person-mention';

        if (resolved?.deleted === true || personId === null || personId.length === 0) {
          dom.textContent = name;
          dom.classList.add('note-person-mention--deleted');
          dom.removeAttribute('href');
          dom.removeAttribute('data-person-id');
          dom.removeAttribute('aria-label');
          dom.removeAttribute('tabindex');
          return;
        }

        dom.setAttribute('href', personHref(personId));
        dom.setAttribute('data-person-id', personId);
        dom.setAttribute('aria-label', t('editor.personMention.open', { name }));
        dom.removeAttribute('role');
        dom.removeAttribute('tabindex');
        dom.append(avatar(name, resolved?.photoFileId ?? null));

        const label = document.createElement('span');
        label.className = 'note-person-mention__name';
        label.textContent = name;
        dom.append(label);
      };

      dom.addEventListener('click', (event) => {
        const personId = personIdOf();
        if (personId === null || personId.length === 0) return;
        const open = live.values().onOpenPerson;
        if (open !== undefined) {
          event.preventDefault();
          open(personId);
          return;
        }
        if (editor.isEditable) event.preventDefault();
      });

      const unsubscribe = live.subscribe(() => {
        paint(current);
      });

      paint(node);

      return {
        dom,
        update: (updated: ProseMirrorNode) => {
          if (updated.type !== this.type) return false;
          paint(updated);
          return true;
        },
        destroy: () => {
          unsubscribe();
        },
      };
    };
  },
});
