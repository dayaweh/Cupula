import { NOTE_LIMITS } from '@cupula/contracts';
import type { PageLinkTarget } from '@cupula/contracts';
import { t } from '@cupula/i18n';
import { InputRule, mergeAttributes, Node } from '@tiptap/core';
import type { Editor } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';

import { readStringAttribute } from './attributes.ts';
import { createNoteNodeLiveOptions } from './live-options.ts';
import type { NoteLinkTargetSearch, NoteNodeLiveOptions } from './live-options.ts';

export interface WikilinkOptions {
  readonly HTMLAttributes: Record<string, string>;
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

export function noteHref(pageId: string): string {
  return `/anotacoes/${encodeURIComponent(pageId)}`;
}

export const WIKILINK_TRIGGER = '[[';

export const WIKILINK_INPUT_PATTERN = /\[\[([^\[\]\n]{1,300})\]\]$/u;

const CONTROL_CHARS = /\p{Cc}/u;
const URL_SCHEME = /^\s*(?:javascript|data|vbscript|file|blob)\s*:/iu;

export function wikilinkTitleKey(title: string): string {
  return title
    .trim()
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR');
}

export function isSafeWikilinkTarget(target: string): boolean {
  const value = target.trim();
  if (value.length === 0 || value.length > NOTE_LIMITS.wikilinkTarget) return false;
  if (CONTROL_CHARS.test(value)) return false;
  if (/[<>]/u.test(value)) return false;
  if (value.includes('://')) return false;
  return !URL_SCHEME.test(value);
}

export function exactLinkTarget(
  targets: readonly PageLinkTarget[],
  target: string,
): PageLinkTarget | null {
  const key = wikilinkTitleKey(target);
  if (key.length === 0) return null;
  const matches = targets.filter((item) => wikilinkTitleKey(item.title) === key);
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

function wikilinkNode(
  doc: ProseMirrorNode,
  target: string,
  pageId: string | null,
): ProseMirrorNode | null {
  const type = doc.type.schema.nodes['wikilink'];
  if (type === undefined) return null;
  return type.create({ target, pageId });
}

export async function resolvePendingWikilinks(
  editor: Editor,
  target: string,
  search: NoteLinkTargetSearch | undefined,
): Promise<void> {
  if (search === undefined || editor.isDestroyed) return;

  let targets: readonly PageLinkTarget[];
  try {
    targets = await search(target);
  } catch {
    return;
  }

  const match = exactLinkTarget(targets, target);
  if (match === null) return;

  try {
    const { state } = editor;
    const positions: number[] = [];

    state.doc.descendants((node, pos) => {
      if (node.type.name !== 'wikilink') return true;
      const nodeTarget = readStringAttribute(node.attrs, 'target');
      const pageId = readStringAttribute(node.attrs, 'pageId');
      if (
        pageId === null &&
        nodeTarget !== null &&
        wikilinkTitleKey(nodeTarget) === wikilinkTitleKey(target)
      ) {
        positions.push(pos);
      }
      return false;
    });

    if (positions.length === 0) return;

    let transaction = state.tr;
    for (const pos of positions) {
      transaction = transaction.setNodeAttribute(pos, 'pageId', match.id);
    }
    transaction.setMeta('addToHistory', false);
    editor.view.dispatch(transaction);
  } catch {}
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
      liveOptions: undefined,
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

  addInputRules() {
    const live =
      this.options.liveOptions ??
      createNoteNodeLiveOptions({
        onCreateFromWikilink: this.options.onCreateFromWikilink,
        onOpenPage: this.options.onOpenPage,
      });
    const editor = this.editor;

    return [
      new InputRule({
        find: WIKILINK_INPUT_PATTERN,
        handler: ({ state, range, match }) => {
          const target = (match[1] ?? '').trim();
          if (!isSafeWikilinkTarget(target)) return;

          const node = wikilinkNode(state.doc, target, null);
          if (node === null) return;

          const tr = state.tr.replaceWith(range.from, range.to, node);
          tr.setSelection(TextSelection.create(tr.doc, range.from + node.nodeSize));
          tr.scrollIntoView();

          queueMicrotask(() => {
            void resolvePendingWikilinks(editor, target, live.values().searchLinkTargets);
          });
        },
      }),
    ];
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
    const live =
      options.liveOptions ??
      createNoteNodeLiveOptions({
        onCreateFromWikilink: options.onCreateFromWikilink,
        onOpenPage: options.onOpenPage,
      });

    return ({ node, editor }) => {
      let current: ProseMirrorNode = node;

      const dom = document.createElement('a');
      dom.className = 'note-wikilink';
      dom.setAttribute('data-type', 'wikilink');

      const titleOf = (): string => readStringAttribute(current.attrs, 'target') ?? '';
      const pageIdOf = (): string | null => readStringAttribute(current.attrs, 'pageId');

      let requestedTarget: string | null = null;
      const requestResolution = (target: string): void => {
        if (target.length === 0 || requestedTarget === target) return;
        if (live.values().searchLinkTargets === undefined) return;
        requestedTarget = target;
        queueMicrotask(() => {
          void resolvePendingWikilinks(editor, target, live.values().searchLinkTargets);
        });
      };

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
          requestResolution(title);
        }
      };

      const createOrOpen = (): void => {
        const pageId = pageIdOf();
        const values = live.values();
        if (pageId !== null && pageId.length > 0) {
          values.onOpenPage?.(pageId);
          return;
        }
        values.onCreateFromWikilink?.(titleOf());
      };

      dom.addEventListener('click', (event) => {
        const pageId = pageIdOf();
        if (pageId !== null && pageId.length > 0) {
          if (live.values().onOpenPage !== undefined) {
            event.preventDefault();
            createOrOpen();
            return;
          }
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
