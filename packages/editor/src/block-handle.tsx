import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import type { Editor } from '@tiptap/core';
import { DragHandle } from '@tiptap/extension-drag-handle-react';
import { Fragment, type Attrs, type Node as ProseMirrorNode, type Schema } from '@tiptap/pm/model';
import type { EditorState } from '@tiptap/pm/state';
import { Selection } from '@tiptap/pm/state';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

import { BLOCK_ID_ATTRIBUTE } from './extensions.ts';
import { isBlockMenuShortcut } from './shortcuts.ts';

/**
 * Alça de bloco do editor (contrato da fase 1, seções 7.2, 7.5 e 9.4/D3).
 *
 * - Arrastar: `@tiptap/extension-drag-handle-react` faz o arrasto real do ProseMirror, então
 *   soltar move o bloco com o histórico certo. A alça aparece no hover (no toque longo, no
 *   celular — seção 7.6).
 * - Menu: o mesmo botão abre "Mover para cima/baixo", "Duplicar", "Transformar em…" e "Excluir".
 *   Arrastar é atalho, nunca o único caminho (seção 7.5).
 * - Teclado: `Ctrl/Cmd+Shift+B` (documentado em `shortcuts.ts`) abre o menu do bloco atual com o
 *   foco indo para o menu; `Escape` fecha e devolve o foco ao texto. Setas, Enter e Espaço
 *   percorrem e acionam os itens (`role="menu"` + `aria-activedescendant`).
 *
 * As operações de estrutura são funções puras sobre uma transação do ProseMirror, o que permite
 * testar "mover" sem simular arrasto de DOM.
 */

export interface BlockPosition {
  /** Posição do início do bloco dentro do documento. */
  readonly pos: number;
  /** Índice do bloco entre os filhos do `doc`. */
  readonly index: number;
  readonly node: ProseMirrorNode;
}

/** Bloco de topo que contém `pos` (o `doc` é a lista de blocos da nota). */
export function blockAtPos(state: EditorState, pos: number): BlockPosition | null {
  const { doc } = state;
  if (pos < 0 || pos > doc.content.size) return null;

  const $pos = doc.resolve(pos);
  const index = $pos.index(0);
  if (index >= doc.childCount) return null;

  let start = 0;
  for (let child = 0; child < index; child += 1) start += doc.child(child).nodeSize;

  return { pos: start, index, node: doc.child(index) };
}

/** Bloco que contém a seleção atual (o que a alça representa). */
export function currentBlockPos(editor: Editor): number | null {
  const { selection } = editor.state;
  const { $from } = selection;
  if ($from.depth < 1) return null;
  return $from.before(1);
}

/**
 * Copia o bloco removendo os `blockId`s — o `UniqueID` gera ids novos na transação seguinte,
 * então duplicar não repete id (seção 6.1).
 */
function stripBlockIds(node: ProseMirrorNode): ProseMirrorNode {
  if (node.isText) return node;

  const attrs = node.type.spec.attrs;
  const hasBlockId = attrs !== undefined && Object.hasOwn(attrs, BLOCK_ID_ATTRIBUTE);
  const nextAttrs: Attrs = hasBlockId ? { ...node.attrs, [BLOCK_ID_ATTRIBUTE]: null } : node.attrs;

  const children: ProseMirrorNode[] = [];
  node.forEach((child) => {
    children.push(stripBlockIds(child));
  });

  return node.type.create(nextAttrs, children, node.marks);
}

/** Move o bloco `offset` posições (negativo sobe, positivo desce). */
export function moveBlockByOffset(editor: Editor, pos: number, offset: number): boolean {
  const { state } = editor;
  const block = blockAtPos(state, pos);
  if (block === null) return false;

  const target = block.index + offset;
  if (target < 0 || target >= state.doc.childCount) return false;

  const tr = state.tr;
  tr.delete(block.pos, block.pos + block.node.nodeSize);

  const positions: number[] = [];
  tr.doc.forEach((_child, start) => {
    positions.push(start);
  });

  const insertPos = target < positions.length ? positions[target] : tr.doc.content.size;
  if (insertPos === undefined) return false;

  tr.insert(insertPos, block.node);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(insertPos + 1, tr.doc.content.size))));
  tr.scrollIntoView();
  editor.view.dispatch(tr);
  return true;
}

/** Duplica o bloco logo abaixo dele, com `blockId`s novos. */
export function duplicateBlock(editor: Editor, pos: number): boolean {
  const { state } = editor;
  const block = blockAtPos(state, pos);
  if (block === null) return false;

  const copy = stripBlockIds(block.node);
  const insertPos = block.pos + block.node.nodeSize;
  const tr = state.tr.insert(insertPos, copy);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(insertPos + 1, tr.doc.content.size))));
  tr.scrollIntoView();
  editor.view.dispatch(tr);
  return true;
}

/** Apaga o bloco; se o documento ficar vazio, deixa um parágrafo (o schema exige `block+`). */
export function deleteBlock(editor: Editor, pos: number): boolean {
  const { state } = editor;
  const block = blockAtPos(state, pos);
  if (block === null) return false;

  const tr = state.tr.delete(block.pos, block.pos + block.node.nodeSize);

  if (tr.doc.childCount === 0) {
    const paragraph = state.schema.nodes['paragraph'];
    if (paragraph === undefined) return false;
    tr.insert(0, paragraph.create());
  }

  tr.setSelection(Selection.near(tr.doc.resolve(0)));
  tr.scrollIntoView();
  editor.view.dispatch(tr);
  return true;
}

/** Alvos de "Transformar em…" nesta fase. */
export type TransformTarget =
  | 'paragraph'
  | 'heading2'
  | 'heading3'
  | 'bulletList'
  | 'orderedList'
  | 'taskList'
  | 'blockquote'
  | 'codeBlock';

const TRANSFORM_LABEL_KEYS = {
  paragraph: 'editor.blockHandle.transforms.paragraph',
  heading2: 'editor.blockHandle.transforms.heading2',
  heading3: 'editor.blockHandle.transforms.heading3',
  bulletList: 'editor.blockHandle.transforms.bulletList',
  orderedList: 'editor.blockHandle.transforms.orderedList',
  taskList: 'editor.blockHandle.transforms.taskList',
  blockquote: 'editor.blockHandle.transforms.blockquote',
  codeBlock: 'editor.blockHandle.transforms.codeBlock',
} as const satisfies Readonly<Record<TransformTarget, MessageKey>>;

/** Ordem do submenu "Transformar em…". */
export const TRANSFORM_TARGETS: readonly TransformTarget[] = Object.freeze([
  'paragraph',
  'heading2',
  'heading3',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'codeBlock',
]);

function requireNodeType(schema: Schema, name: string) {
  const type = schema.nodes[name];
  if (type === undefined) {
    throw new Error(`O editor não tem o nó "${name}" registrado.`);
  }
  return type;
}

/** Conteúdo inline do bloco: o próprio, quando é de texto; senão, o texto extraído. */
function inlineContentOf(node: ProseMirrorNode): Fragment {
  if (node.isTextblock) return node.content;

  const text = node.textContent;
  return text.length > 0 ? Fragment.from(node.type.schema.text(text)) : Fragment.empty;
}

/**
 * Troca o tipo do bloco preservando o texto. Blocos com estrutura própria (callout, tabela)
 * viram texto; listas e citações ganham um item/parágrafo com o conteúdo inline.
 */
export function transformBlock(editor: Editor, pos: number, target: TransformTarget): boolean {
  const { state } = editor;
  const block = blockAtPos(state, pos);
  if (block === null) return false;

  const { schema } = state;
  const content = inlineContentOf(block.node);
  const paragraphType = requireNodeType(schema, 'paragraph');

  let next: ProseMirrorNode;

  switch (target) {
    case 'paragraph':
      next = paragraphType.create(null, content);
      break;
    case 'heading2':
      next = requireNodeType(schema, 'heading').create({ level: 2 }, content);
      break;
    case 'heading3':
      next = requireNodeType(schema, 'heading').create({ level: 3 }, content);
      break;
    case 'bulletList':
      next = requireNodeType(schema, 'bulletList').create(null, [
        requireNodeType(schema, 'listItem').create(null, [paragraphType.create(null, content)]),
      ]);
      break;
    case 'orderedList':
      next = requireNodeType(schema, 'orderedList').create({ start: 1 }, [
        requireNodeType(schema, 'listItem').create(null, [paragraphType.create(null, content)]),
      ]);
      break;
    case 'taskList':
      next = requireNodeType(schema, 'taskList').create(null, [
        requireNodeType(schema, 'taskItem').create({ checked: false }, [
          paragraphType.create(null, content),
        ]),
      ]);
      break;
    case 'blockquote':
      next = requireNodeType(schema, 'blockquote').create(null, [
        paragraphType.create(null, content),
      ]);
      break;
    case 'codeBlock': {
      const text = block.node.textContent;
      next = requireNodeType(schema, 'codeBlock').create(
        null,
        text.length > 0 ? schema.text(text) : null,
      );
      break;
    }
  }

  const tr = state.tr.replaceWith(block.pos, block.pos + block.node.nodeSize, next);
  tr.setSelection(Selection.near(tr.doc.resolve(Math.min(block.pos + 1, tr.doc.content.size))));
  tr.scrollIntoView();
  editor.view.dispatch(tr);
  return true;
}

/** Ações imediatas do menu do bloco. */
export type BlockActionId = 'move-up' | 'move-down' | 'duplicate' | 'delete';

/** Executa uma ação do menu; devolve `false` quando não havia o que fazer (primeiro/último bloco). */
export function runBlockAction(editor: Editor, pos: number, id: BlockActionId): boolean {
  switch (id) {
    case 'move-up':
      return moveBlockByOffset(editor, pos, -1);
    case 'move-down':
      return moveBlockByOffset(editor, pos, 1);
    case 'duplicate':
      return duplicateBlock(editor, pos);
    case 'delete':
      return deleteBlock(editor, pos);
  }
}

interface BlockMenuActionEntry {
  readonly kind: 'action';
  readonly id: BlockActionId;
  readonly labelKey: MessageKey;
  readonly disabled: boolean;
}

interface BlockMenuTransformToggleEntry {
  readonly kind: 'transform-toggle';
  readonly labelKey: MessageKey;
}

interface BlockMenuTransformEntry {
  readonly kind: 'transform';
  readonly target: TransformTarget;
  readonly labelKey: MessageKey;
}

type BlockMenuEntry =
  BlockMenuActionEntry | BlockMenuTransformToggleEntry | BlockMenuTransformEntry;

/** Identificador do menu do bloco (referenciado por `aria-controls`/`aria-activedescendant`). */
export const BLOCK_MENU_ID = 'note-block-menu';

/** Tempo do toque longo no celular antes de abrir o menu do bloco (seção 7.6). */
export const LONG_PRESS_MS = 500;

function entryId(entry: BlockMenuEntry): string {
  if (entry.kind === 'transform') return `${BLOCK_MENU_ID}-transform-${entry.target}`;
  if (entry.kind === 'transform-toggle') return `${BLOCK_MENU_ID}-transform-toggle`;
  return `${BLOCK_MENU_ID}-action-${entry.id}`;
}

function buildEntries(editor: Editor, pos: number, expanded: boolean): readonly BlockMenuEntry[] {
  const block = blockAtPos(editor.state, pos);
  const index = block?.index ?? 0;
  const last = editor.state.doc.childCount - 1;

  const entries: BlockMenuEntry[] = [
    {
      kind: 'action',
      id: 'move-up',
      labelKey: 'editor.blockHandle.moveUp',
      disabled: index <= 0,
    },
    {
      kind: 'action',
      id: 'move-down',
      labelKey: 'editor.blockHandle.moveDown',
      disabled: index >= last,
    },
    { kind: 'action', id: 'duplicate', labelKey: 'editor.blockHandle.duplicate', disabled: false },
    { kind: 'transform-toggle', labelKey: 'editor.blockHandle.transform' },
  ];

  if (expanded) {
    for (const target of TRANSFORM_TARGETS) {
      entries.push({
        kind: 'transform',
        target,
        labelKey: TRANSFORM_LABEL_KEYS[target],
      });
    }
  }

  entries.push({
    kind: 'action',
    id: 'delete',
    labelKey: 'editor.blockHandle.delete',
    disabled: false,
  });
  return entries;
}

interface BlockMenuProps {
  readonly editor: Editor;
  readonly pos: number;
  readonly onClose: () => void;
}

function BlockMenu({ editor, pos, onClose }: BlockMenuProps) {
  const translate = useT();
  const [expanded, setExpanded] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const entries = useMemo(() => buildEntries(editor, pos, expanded), [editor, pos, expanded]);

  const safeIndex = entries.length === 0 ? 0 : Math.min(activeIndex, entries.length - 1);
  const active = entries[safeIndex];

  useEffect(() => {
    menuRef.current?.focus();
  }, []);

  useEffect(() => {
    const menu = menuRef.current;
    if (menu === null) return;

    const { view } = editor;
    try {
      const coords = view.coordsAtPos(pos + 1);
      const rect = view.dom.getBoundingClientRect();
      menu.style.setProperty('--note-menu-left', `${Math.max(0, coords.left - rect.left)}px`);
      menu.style.setProperty('--note-menu-top', `${Math.max(0, coords.bottom - rect.top + 4)}px`);
    } catch {
      // jsdom não mede layout: sem coordenadas, o CSS posiciona o menu no começo do bloco.
    }
  }, [editor, pos]);

  const activate = (entry: BlockMenuEntry | undefined): void => {
    if (entry === undefined) return;

    if (entry.kind === 'transform-toggle') {
      setExpanded((value) => !value);
      setActiveIndex(3);
      return;
    }

    if (entry.kind === 'action') {
      if (entry.disabled) return;
      runBlockAction(editor, pos, entry.id);
      onClose();
      return;
    }

    transformBlock(editor, pos, entry.target);
    onClose();
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((current) => (current + 1) % entries.length);
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((current) => (current - 1 + entries.length) % entries.length);
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      setActiveIndex(entries.length - 1);
      return;
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      activate(active);
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div
      id={BLOCK_MENU_ID}
      ref={menuRef}
      className="note-block-menu"
      role="menu"
      aria-label={translate('editor.blockHandle.openMenu')}
      aria-activedescendant={active === undefined ? undefined : entryId(active)}
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      {entries.map((entry, index) => (
        <button
          key={entryId(entry)}
          id={entryId(entry)}
          type="button"
          role="menuitem"
          tabIndex={-1}
          className="note-block-menu__item"
          data-active={index === safeIndex}
          aria-disabled={entry.kind === 'action' && entry.disabled ? true : undefined}
          onMouseEnter={() => {
            setActiveIndex(index);
          }}
          onClick={() => {
            activate(entry);
          }}
        >
          {translate(entry.labelKey)}
        </button>
      ))}
    </div>
  );
}

export interface BlockHandleProps {
  readonly editor: Editor;
}

export function BlockHandle({ editor }: BlockHandleProps) {
  const translate = useT();
  const [hoverPos, setHoverPos] = useState<number | null>(null);
  const [menuPos, setMenuPos] = useState<number | null>(null);

  const openMenu = useCallback((pos: number) => {
    setMenuPos(pos);
  }, []);

  const closeMenu = useCallback(() => {
    setMenuPos(null);
    // Fechar remove o elemento focado; o foco volta ao texto no microtask seguinte, depois da
    // remoção (senão o navegador joga o foco no `body`).
    queueMicrotask(() => {
      editor.commands.focus();
    });
  }, [editor]);

  useEffect(() => {
    const surface = editor.view.dom;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isBlockMenuShortcut(event)) return;

      const pos = currentBlockPos(editor);
      if (pos === null) return;

      event.preventDefault();
      event.stopPropagation();
      openMenu(pos);
    };

    surface.addEventListener('keydown', onKeyDown, true);
    return () => {
      surface.removeEventListener('keydown', onKeyDown, true);
    };
  }, [editor, openMenu]);

  // Celular (7.6): a alça não depende de hover. O toque longo no bloco abre o menu, que é o
  // caminho principal; arrastar continua sendo atalho e o teclado tem Ctrl/Cmd+Shift+B.
  useEffect(() => {
    const surface = editor.view.dom;
    let timer: number | null = null;
    let start: { readonly x: number; readonly y: number } | null = null;

    const clear = (): void => {
      if (timer !== null) {
        window.clearTimeout(timer);
        timer = null;
      }
      start = null;
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (event.pointerType !== 'touch') return;
      clear();
      const x = event.clientX;
      const y = event.clientY;
      start = { x, y };
      timer = window.setTimeout(() => {
        timer = null;
        let pos: number | null = null;
        try {
          const at = editor.view.posAtCoords({ left: x, top: y });
          pos =
            at === null ? currentBlockPos(editor) : (blockAtPos(editor.state, at.pos)?.pos ?? null);
        } catch {
          pos = currentBlockPos(editor);
        }
        if (pos !== null) openMenu(pos);
      }, LONG_PRESS_MS);
    };

    const onPointerMove = (event: PointerEvent): void => {
      if (start === null) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) clear();
    };

    const onPointerUp = (): void => {
      clear();
    };

    surface.addEventListener('pointerdown', onPointerDown);
    surface.addEventListener('pointermove', onPointerMove);
    surface.addEventListener('pointerup', onPointerUp);
    surface.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('scroll', onPointerUp, { passive: true });

    return () => {
      clear();
      surface.removeEventListener('pointerdown', onPointerDown);
      surface.removeEventListener('pointermove', onPointerMove);
      surface.removeEventListener('pointerup', onPointerUp);
      surface.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('scroll', onPointerUp);
    };
  }, [editor, openMenu]);

  return (
    <>
      <DragHandle
        editor={editor}
        className="note-block-handle__slot"
        onNodeChange={({ node, pos }) => {
          setHoverPos(node === null ? null : pos);
        }}
      >
        <button
          type="button"
          className="note-block-handle"
          aria-label={translate('editor.blockHandle.label')}
          aria-haspopup="menu"
          aria-expanded={menuPos !== null}
          onClick={() => {
            const pos = hoverPos ?? currentBlockPos(editor);
            if (pos !== null) openMenu(pos);
          }}
        >
          <span className="note-block-handle__grip" aria-hidden="true" />
        </button>
      </DragHandle>
      {menuPos === null ? null : <BlockMenu editor={editor} pos={menuPos} onClose={closeMenu} />}
    </>
  );
}
