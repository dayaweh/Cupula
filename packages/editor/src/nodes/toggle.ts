import { t } from '@cupula/i18n';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import type { Attrs, Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { Transaction } from '@tiptap/pm/state';
import { Plugin, PluginKey } from '@tiptap/pm/state';

import { readBooleanAttribute, readStringAttribute } from './attributes.ts';

/**
 * Bloco `details` — o "toggle" do contrato (seções 6.1 e 7.5).
 *
 * Usa `@tiptap/extension-details` com os nomes reais da extensão (`details`, `detailsSummary`,
 * `detailsContent`), que são também os nomes do vocabulário em `@cupula/contracts`. O estado
 * aberto precisa entrar no documento (`persist: true`), porque `open` é atributo do contrato.
 *
 * Acessibilidade: o botão de abrir/fechar tem `aria-expanded` e rótulo em pt-BR; o resumo é
 * texto real (`detailsSummary`, `inline*`), portanto o nome do bloco vem do conteúdo digitado.
 */

/** Classe do estado aberto aplicada pelo node view da extensão. */
export const DETAILS_OPEN_CLASS = 'note-details--open';

const DETAILS_BLOCK_ID_PLUGIN_KEY = new PluginKey('detailsBlockId');

/**
 * Cópia dos atributos com o `blockId` original.
 *
 * O node view do `@tiptap/extension-details` grava `open` com
 * `tr.setNodeMarkup(pos, undefined, { open })`, que troca o objeto de atributos inteiro e
 * descarta o `blockId`. Sem conserto, cada clique no toggle daria um `blockId` novo e o lembrete
 * preso ao bloco (seção 2.11) perderia o vínculo.
 */
function attrsWithBlockId(attrs: Attrs, blockId: string): Attrs {
  const next: Record<string, unknown> = {};
  for (const key of Object.keys(attrs)) next[key] = attrs[key];
  next['blockId'] = blockId;
  return next;
}

/**
 * Nó na posição do documento *antigo*, ou `null` quando a posição nem existe lá.
 *
 * A posição vem do documento novo (`descendants`), e os dois documentos não têm o mesmo
 * tamanho: ao carregar uma nota salva o documento antigo é o parágrafo vazio de um editor
 * recém-criado. `Node.nodeAt` lança `RangeError` para posição além do fragment (QA-1-01:
 * `Position 21 outside of fragment (<paragraph>)`), derrubando o carregamento e mandando um
 * documento vazio para o autosave. Fora da faixa, não há nada a restaurar.
 */
function nodeAtOrNull(doc: ProseMirrorNode, pos: number): ProseMirrorNode | null {
  if (pos < 0 || pos > doc.content.size) return null;
  return doc.nodeAt(pos);
}

/** Resumo do bloco: aceita o `inline*` do contrato (inclusive `wikilink` e `hardBreak`). */
export const NoteDetailsSummary = DetailsSummary.extend({
  content: 'inline*',
});

/** Conteúdo recolhível: os blocos do contrato, um nível abaixo. */
export const NoteDetailsContent = DetailsContent;

/** O nó em si, com `open` persistido no documento e rótulos em pt-BR no botão. */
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
