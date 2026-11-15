import { Table } from '@tiptap/extension-table';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import { Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';

import { readNumberAttribute } from './attributes.ts';

/**
 * Tabela do editor com o contrato de acessibilidade 7.5.
 *
 * O `<table>` ganha `role="grid"` e as contagens `aria-rowcount`/`aria-colcount`; os `<th>` já
 * são cabeçalhos reais. As contagens dependem do documento (linhas e `colspan` das células), então
 * não cabem no `renderHTML` estático: um plugin do editor sincroniza os atributos a cada mudança
 * de documento, sem tocar no `Tab` entre células (o keymap é o da extensão de tabela).
 *
 * `aria-rowcount`/`aria-colcount` são o tamanho *total* da grade; não existe rolagem virtual nesta
 * fase, então o total é o próprio documento.
 */

/** Quantas colunas a tabela ocupa: a maior soma de `colspan` entre as linhas. */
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

/** Elemento `<table>` de um nó de tabela (o node view entrega o `.tableWrapper`). */
function tableElementOf(view: EditorView, pos: number): HTMLElement | null {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return null;
  if (dom.tagName === 'TABLE') return dom;
  return dom.querySelector('table');
}

/** Escreve o atributo só quando ele muda: `setAttribute` repetido gera mutação de DOM à toa. */
function setAttributeIfChanged(element: HTMLElement, name: string, value: string): void {
  if (element.getAttribute(name) === value) return;
  element.setAttribute(name, value);
}

/**
 * Aplica `role`/`aria-rowcount`/`aria-colcount` a todas as tabelas do documento aberto.
 *
 * Fora do documento (`view.dom` desconectado) não há o que sincronizar: o node view nem existe
 * no DOM e `nodeDOM` recriaria uma tabela solta a cada chamada. Isso acontece no desmonte do
 * editor e no editor ainda não montado pelo React.
 */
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

/** Plugin que mantém as contagens em dia depois de cada transação aplicada. */
export function tableAriaPlugin(): Plugin {
  return new Plugin({
    view: (view) => {
      // Primeiro desenho: escreve na hora, para a tabela já nascer anunciada como grade.
      syncTableAriaAttributes(view);

      let scheduled = false;

      // A escrita é adiada para depois da atualização da view: mexer nos atributos do `<table>`
      // no meio do `updateState` faz o observador de DOM reabrir a atualização. Fora do ciclo, a
      // mutação é ignorada pelo node view da tabela e o documento não muda.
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

/**
 * `Table` do TipTap com os papéis ARIA do contrato. `HTMLAttributes` põe `role="grid"` também na
 * serialização para HTML; o plugin cuida das contagens no editor.
 */
export const NoteTable = Table.extend({
  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];

    return [...parentPlugins, tableAriaPlugin()];
  },
});
