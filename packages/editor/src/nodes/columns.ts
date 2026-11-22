import { t } from '@cupula/i18n';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { EditorState, Transaction } from '@tiptap/pm/state';
import { Plugin, PluginKey } from '@tiptap/pm/state';

import { readNumberAttribute } from './attributes.ts';

const NO_NESTED_COLUMNS_PLUGIN_KEY = new PluginKey('columnsNoNesting');

export interface BlockOptions {
  readonly HTMLAttributes: Record<string, string>;
}

function hasNestedColumns(node: ProseMirrorNode, insideColumns = false): boolean {
  let found = false;

  node.forEach((child) => {
    if (found) return;
    const childIsColumns = child.type.name === 'columns';

    if (childIsColumns && insideColumns) {
      found = true;
      return;
    }

    if (hasNestedColumns(child, insideColumns || childIsColumns)) found = true;
  });

  return found;
}

function clampColumnWidth(value: number | null): number {
  if (value === null || !Number.isInteger(value)) return 6;
  return Math.min(12, Math.max(1, value));
}

export const Column = Node.create<BlockOptions>({
  name: 'column',

  content: 'block+',

  isolating: true,

  defining: true,

  addOptions() {
    return { HTMLAttributes: {} };
  },

  addAttributes() {
    return {
      width: {
        default: 6,
        parseHTML: (element) => {
          const value = element.getAttribute('data-width');
          return value === null ? 6 : clampColumnWidth(Number.parseInt(value, 10));
        },
        renderHTML: (attributes) => ({
          'data-width': String(clampColumnWidth(readNumberAttribute(attributes, 'width'))),
        }),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="column"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'column',
        role: 'group',
        'aria-label': t('editor.columns.column'),
      }),
      0,
    ];
  },
});

export const Columns = Node.create<BlockOptions>({
  name: 'columns',

  group: 'block',

  content: 'column{2,3}',

  defining: true,

  isolating: true,

  addOptions() {
    return { HTMLAttributes: {} };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="columns"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'columns',
        role: 'group',
        'aria-label': t('editor.columns.label'),
      }),
      0,
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: NO_NESTED_COLUMNS_PLUGIN_KEY,
        filterTransaction: (transaction: Transaction, state: EditorState) => {
          if (!transaction.docChanged) return true;
          if (!hasNestedColumns(transaction.doc)) return true;
          return hasNestedColumns(state.doc);
        },
      }),
    ];
  },
});
