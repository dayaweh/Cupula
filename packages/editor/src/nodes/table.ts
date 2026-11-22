import { Table } from '@tiptap/extension-table';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import { readNumberAttribute } from './attributes.ts';

export function tableColumnCount(node: ProseMirrorNode): number {
  let columns = 0;

  node.forEach((row) => {
    let rowColumns = 0;
    row.forEach((cell) => {
      rowColumns += readNumberAttribute(cell.attrs, 'colspan') ?? 1;
    });
    if (rowColumns > columns) columns = rowColumns;
  });

  return columns;
}

function tableElementOf(view: EditorView, pos: number): HTMLElement | null {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return null;
  if (dom.tagName === 'TABLE') return dom;
  return dom.querySelector('table');
}

function setAttributeIfChanged(element: HTMLElement, name: string, value: string): void {
  if (element.getAttribute(name) === value) return;
  element.setAttribute(name, value);
}

export function syncTableAriaAttributes(view: EditorView): void {
  if (view.isDestroyed || !view.dom.isConnected) return;

  view.state.doc.descendants((node: ProseMirrorNode, pos: number) => {
    if (node.type.name !== 'table') return true;

    const table = tableElementOf(view, pos);
    if (table === null) return true;

    setAttributeIfChanged(table, 'role', 'grid');
    setAttributeIfChanged(table, 'aria-rowcount', String(node.childCount));
    setAttributeIfChanged(table, 'aria-colcount', String(tableColumnCount(node)));

    return true;
  });
}

export function tableAriaPlugin(): Plugin {
  return new Plugin({
    view: (view) => {
      syncTableAriaAttributes(view);

      let scheduled = false;

      const schedule = (): void => {
        if (scheduled) return;
        scheduled = true;
        queueMicrotask(() => {
          scheduled = false;
          syncTableAriaAttributes(view);
        });
      };

      return { update: schedule };
    },
  });
}

export const NoteTable = Table.extend({
  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];

    return [...parentPlugins, tableAriaPlugin()];
  },
});
