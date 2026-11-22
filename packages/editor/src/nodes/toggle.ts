import { t } from '@cupula/i18n';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import type { Attrs, Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { Plugin, PluginKey } from '@tiptap/pm/state';

import { readBooleanAttribute, readStringAttribute } from './attributes.ts';

export const DETAILS_OPEN_CLASS = 'note-details--open';

const DETAILS_BLOCK_ID_PLUGIN_KEY = new PluginKey('detailsBlockId');

function attrsWithBlockId(attrs: Attrs, blockId: string): Attrs {
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(attrs)) next[key] = attrs[key];
  next['blockId'] = blockId;
  return next;
}

function nodeAtOrNull(doc: ProseMirrorNode, pos: number): ProseMirrorNode | null {
  if (pos < 0 || pos > doc.content.size) return null;
  return doc.nodeAt(pos);
}

export const NoteDetailsSummary = DetailsSummary.extend({
  content: 'inline*',
});

export const NoteDetailsContent = DetailsContent;

export const NoteDetails = Details.extend({
  addAttributes() {
    return {
      open: {
        default: false,
        parseHTML: (element) => element.hasAttribute('open'),
        renderHTML: (attributes) => (readBooleanAttribute(attributes, 'open') ? { open: '' } : {}),
      },
    };
  },
  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];

    return [
      ...parentPlugins,
      new Plugin({
        key: DETAILS_BLOCK_ID_PLUGIN_KEY,
        appendTransaction: (transactions, oldState, newState) => {
          if (!transactions.some((transaction) => transaction.docChanged)) return null;

          let appended: Transaction | null = null;

          newState.doc.descendants((node: ProseMirrorNode, pos: number) => {
            if (node.type.name !== 'details') return true;

            const before = nodeAtOrNull(oldState.doc, pos);
            if (before === null || before.type.name !== 'details') return true;

            const oldId = readStringAttribute(before.attrs, 'blockId');
            const newId = readStringAttribute(node.attrs, 'blockId');

            if (oldId === null || oldId === newId || !before.content.eq(node.content)) return true;

            appended ??= newState.tr;
            appended.setNodeMarkup(pos, undefined, attrsWithBlockId(node.attrs, oldId));
            return true;
          });

          return appended;
        },
      }),
    ];
  },
}).configure({
  persist: true,
  openClassName: DETAILS_OPEN_CLASS,
  HTMLAttributes: { role: 'group', 'aria-label': t('editor.details.label') },
  renderToggleButton: ({ element, isOpen }) => {
    element.setAttribute(
      'aria-label',
      isOpen ? t('editor.details.collapse') : t('editor.details.expand'),
    );
    element.setAttribute('aria-expanded', String(isOpen));
  },
});
