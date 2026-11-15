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

/**
 * `wikilink` inline (contrato da fase 1, seções 2.5, 6.1, 7.5 e resposta 4 do dono).
 *
 * - Com `pageId`: link interno para `/anotacoes/<id>`; `onOpenPage` permite à tela navegar sem
 *   recarregar. Em edição, o clique não navega por acidente.
 * - Sem `pageId`: mostra o título digitado como botão "criar a nota"; o clique dispara
 *   `onCreateFromWikilink(title)`, e a tela cria a nota na hora (resposta 4 do dono).
 *
 * **Como o vínculo nasce ao digitar** (seção 5.1, `GET /pages/link-targets`):
 * - `[[` abre a lista de sugestões (`wikilink-menu.tsx`), com o foco sempre no editor.
 * - `Enter` na sugestão insere o nó já com `pageId`.
 * - `[[título]]` digitado por inteiro vira o nó pela regra de entrada; o `pageId` é resolvido na
 *   hora por `searchLinkTargets` quando existe exatamente uma página com o título normalizado.
 *   Sem correspondência, o nó fica pendente (o domínio resolve na gravação, seção 2.5).
 *
 * O título é sempre `textContent`: nunca vira HTML (S11), mesmo que o documento traga algo
 * hostil vindo de fora do schema.
 */

export interface WikilinkOptions {
  readonly HTMLAttributes: Record<string, string>;
  readonly onCreateFromWikilink?: ((title: string) => void) | undefined;
  readonly onOpenPage?: ((pageId: string) => void) | undefined;
  /** Suporte estável das opções que mudam sem recriar o editor. */
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

/** Rota interna da nota. */
export function noteHref(pageId: string): string {
  return `/anotacoes/${encodeURIComponent(pageId)}`;
}

/** Sequência que abre o autocomplete. */
export const WIKILINK_TRIGGER = '[[';

/** Regra de entrada: `[[título]]` no fim do texto antes do cursor. */
export const WIKILINK_INPUT_PATTERN = /\[\[([^\[\]\n]{1,300})\]\]$/u;

const CONTROL_CHARS = /\p{Cc}/u;
const URL_SCHEME = /^\s*(?:javascript|data|vbscript|file|blob)\s*:/iu;

/**
 * Chave de comparação de título, igual à do domínio (`tagNameKey`): sem espaços nas pontas,
 * acentos, maiúsculas ou forma Unicode. Só serve para achar a correspondência exata no
 * autocomplete; a autoridade da resolução continua sendo o servidor (seção 2.5).
 */
export function wikilinkTitleKey(title: string): string {
  return title
    .trim()
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR');
}

/**
 * O título pode virar `wikilink`? Mesmas regras de `wikilinkTargetSchema` (seção 6.1): sem
 * esquema de URL, `<`/`>`, quebra de linha ou caractere de controle, e até 300 caracteres.
 */
export function isSafeWikilinkTarget(target: string): boolean {
  const value = target.trim();
  if (value.length === 0 || value.length > NOTE_LIMITS.wikilinkTarget) return false;
  if (CONTROL_CHARS.test(value)) return false;
  if (/[<>]/u.test(value)) return false;
  if (value.includes('://')) return false;
  return !URL_SCHEME.test(value);
}

/**
 * Página devolvida pelo autocomplete que corresponde exatamente ao título digitado. Título
 * ambíguo (mais de uma página viva com o mesmo título normalizado) devolve `null`: escolher "a
 * primeira" seria adivinhação, e o contrato (2.5) manda o vínculo ficar pendente.
 */
export function exactLinkTarget(
  targets: readonly PageLinkTarget[],
  target: string,
): PageLinkTarget | null {
  const key = wikilinkTitleKey(target);
  if (key.length === 0) return null;
  const matches = targets.filter((item) => wikilinkTitleKey(item.title) === key);
  return matches.length === 1 ? (matches[0] ?? null) : null;
}

/** Cria o nó de vínculo; nunca gera atributo fora do contrato. */
function wikilinkNode(
  doc: ProseMirrorNode,
  target: string,
  pageId: string | null,
): ProseMirrorNode | null {
  const type = doc.type.schema.nodes['wikilink'];
  if (type === undefined) return null;
  return type.create({ target, pageId });
}

/**
 * Resolve, no documento aberto, os vínculos pendentes daquele título. Roda depois do
 * `searchLinkTargets` e só troca o atributo (documento e seleção continuam válidos).
 */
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
    // Busca falhou (rede, sessão): o vínculo fica pendente, como o domínio resolve na gravação.
    return;
  }

  const match = exactLinkTarget(targets, target);
  if (match === null) return;

  // O editor pode ter sido desmontado durante a busca (troca de nota, desmonte da tela).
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
    // Resolver um vínculo pendente não é uma edição da pessoa: não entra no desfazer (QA-1-08).
    // O autosave recebe a transação normalmente e grava o `pageId` no documento.
    transaction.setMeta('addToHistory', false);
    editor.view.dispatch(transaction);
  } catch {
    // Editor desmontado no meio da resposta: o vínculo fica como está.
  }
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

          // A busca é assíncrona: o vínculo nasce pendente e ganha `pageId` quando ela responde.
          // O `queueMicrotask` roda depois de a regra despachar a transação acima.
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

      /**
       * Re-resolve o vínculo pendente ao abrir a nota (QA-1-08). O servidor não reescreve o
       * documento quando a página alvo nasce depois; quem resolve é a mesma busca do autocomplete
       * (`searchLinkTargets`), com a mesma regra exata e única da inserção. Uma tentativa por
       * título e por bloco: sem correspondência, o nó continua "criar"; ao recarregar a nota, a
       * tentativa acontece de novo.
       */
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
        // Lê os callbacks atuais: a tela pode ter trocado a função sem recriar o editor.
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
