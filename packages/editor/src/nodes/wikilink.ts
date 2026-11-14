import { t } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';

import { readStringAttribute } from './attributes.ts';

/**
 * `wikilink` inline (contrato da fase 1, seções 2.5, 6.1, 7.5 e resposta 4 do dono).
 *
 * - Com `pageId`: link interno para `/anotacoes/<id>`; `onOpenPage` permite à tela navegar sem
 *   recarregar. Em edição, o clique não navega por acidente.
 * - Sem `pageId`: mostra o título digitado como botão "criar a nota"; o clique dispara
 *   `onCreateFromWikilink(title)`, e a tela cria a nota na hora (resposta 4 do dono).
 *
 * O título é sempre `textContent`: nunca vira HTML (S11), mesmo que o documento traga algo
 * hostil vindo de fora do schema.
 */

export interface WikilinkOptions {
  readonly HTMLAttributes: Record<string, string>;
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
}

/** Rota interna da nota. */
export function noteHref(pageId: string): string {
  return `/anotacoes/${encodeURIComponent(pageId)}`;
}

export const Wikilink = Node.create<WikilinkOptions>({
  name: 'wikilink',

  inline: true,

  group: 'inline',

  atom: true,

  addOptions() {
    return {
      HTMLAttributes: {},
      onCreateFromWikilink: undefined,
      onOpenPage: undefined,
    };
  },

  addAttributes() {
    return {
      target: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-target'),
        renderHTML: (attributes) => {
          const target = readStringAttribute(attributes, 'target');
          return target === null ? {} : { 'data-target': target };
        },
      },
      pageId: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-page-id'),
        renderHTML: (attributes) => {
          const pageId = readStringAttribute(attributes, 'pageId');
          return pageId === null ? {} : { 'data-page-id': pageId };
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'a[data-type="wikilink"]' }, { tag: 'span[data-type="wikilink"]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const target = readStringAttribute(node.attrs, 'target') ?? '';
    return [
      'span',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'wikilink',
        role: 'link',
      }),
      target,
    ];
  },

  addNodeView() {
    const options = this.options;

    return ({ node, editor }) => {
      let current: ProseMirrorNode = node;

      const dom = document.createElement('a');
      dom.className = 'note-wikilink';
      dom.setAttribute('data-type', 'wikilink');

      const titleOf = (): string => readStringAttribute(current.attrs, 'target') ?? '';
      const pageIdOf = (): string | null => readStringAttribute(current.attrs, 'pageId');

      const paint = (next: ProseMirrorNode): void => {
        current = next;
        const title = titleOf();
        const pageId = pageIdOf();

        dom.textContent = title;
        dom.setAttribute('data-target', title);

        if (pageId !== null && pageId.length > 0) {
          dom.href = noteHref(pageId);
          dom.setAttribute('data-page-id', pageId);
          dom.setAttribute('aria-label', t('editor.wikilink.open', { title }));
          dom.removeAttribute('role');
          dom.removeAttribute('tabindex');
          dom.classList.remove('note-wikilink--missing');
        } else {
          dom.removeAttribute('href');
          dom.removeAttribute('data-page-id');
          dom.setAttribute('role', 'button');
          dom.setAttribute('tabindex', '0');
          dom.setAttribute('aria-label', t('editor.wikilink.create', { title }));
          dom.classList.add('note-wikilink--missing');
        }
      };

      const createOrOpen = (): void => {
        const pageId = pageIdOf();
        if (pageId !== null && pageId.length > 0) {
          options.onOpenPage?.(pageId);
          return;
        }
        options.onCreateFromWikilink?.(titleOf());
      };

      dom.addEventListener('click', (event) => {
        const pageId = pageIdOf();
        if (pageId !== null && pageId.length > 0) {
          if (options.onOpenPage !== undefined) {
            event.preventDefault();
            createOrOpen();
            return;
          }
          // Em edição, clicar num link posiciona o cursor em vez de sair da nota.
          if (editor.isEditable) event.preventDefault();
          return;
        }
        event.preventDefault();
        createOrOpen();
      });

      dom.addEventListener('keydown', (event) => {
        if (pageIdOf() !== null) return;
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        createOrOpen();
      });

      paint(node);

      return {
        dom,
        update: (updated: ProseMirrorNode) => {
          if (updated.type !== this.type) return false;
          paint(updated);
          return true;
        },
      };
    };
  },
});
