import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import type { Editor } from '@tiptap/core';
import type { Mark } from '@tiptap/pm/model';
import { useEditorState } from '@tiptap/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';

import { LinkDialog } from './link-dialog.tsx';
import { EDITOR_SHORTCUTS } from './shortcuts.ts';
import type { ShortcutEventLike } from './shortcuts.ts';

/**
 * Barra de formatação do editor (contrato da fase 1, seções 7.5, 7.6 e 9.4/D5).
 *
 * - `role="toolbar"` com **roving tabindex**: o Tab entra uma vez e as setas ←/→ (Home/End)
 *   percorrem os botões, como o padrão ARIA de toolbar pede.
 * - Cada marca é um `aria-pressed` de verdade: o estado vem do editor (`isActive`), não de uma
 *   cópia local que poderia divergir do documento.
 * - `Mod+K` abre o diálogo de link (seção 7.5) tanto com o foco no texto quanto na barra; o
 *   atalho é publicado em `TOOLBAR_SHORTCUTS` para a tela de atalhos (`Ctrl/Cmd+/`).
 * - No celular (seção 7.6) a barra fica fixa no topo, com os comandos essenciais visíveis e o
 *   menu "⋯" com a transformação de bloco; o CSS garante alvo de 44 px e rolagem horizontal.
 * - `readOnly` devolve `null`: prévia e lixeira não ganham barra.
 *
 * Nada aqui importa de `packages/ui`: o pacote do editor não depende da biblioteca visual, então
 * os botões são `<button>` nativos com tokens do design system em `editor.css` (zero cor fixa).
 */

export type ToolbarMarkId = 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'highlight';

export type ToolbarItemId = ToolbarMarkId | 'link';

export interface ToolbarItemDefinition {
  readonly id: ToolbarItemId;
  readonly labelKey: MessageKey;
  /** Teclas do TipTap, em notação `Mod+B`, para `aria-keyshortcuts` e documentação. */
  readonly keys: string;
  /** Glifo visível (o nome acessível vem de `labelKey`). */
  readonly glyph: string;
  readonly run: (editor: Editor) => void;
  readonly isActive: (editor: Editor) => boolean;
}

/**
 * Marcas da barra, na ordem do contrato 7.5: negrito, itálico, sublinhado, riscado, código,
 * realce e link. Cada `run` encadeia `focus()` para a digitação continuar de onde parou.
 */
export const TOOLBAR_ITEMS: readonly ToolbarItemDefinition[] = Object.freeze([
  {
    id: 'bold',
    labelKey: 'editor.toolbar.bold',
    keys: 'Mod+B',
    glyph: 'B',
    run: (editor) => {
      editor.chain().focus().toggleBold().run();
    },
    isActive: (editor) => editor.isActive('bold'),
  },
  {
    id: 'italic',
    labelKey: 'editor.toolbar.italic',
    keys: 'Mod+I',
    glyph: 'I',
    run: (editor) => {
      editor.chain().focus().toggleItalic().run();
    },
    isActive: (editor) => editor.isActive('italic'),
  },
  {
    id: 'underline',
    labelKey: 'editor.toolbar.underline',
    keys: 'Mod+U',
    glyph: 'U',
    run: (editor) => {
      editor.chain().focus().toggleUnderline().run();
    },
    isActive: (editor) => editor.isActive('underline'),
  },
  {
    id: 'strike',
    labelKey: 'editor.toolbar.strike',
    keys: 'Mod+Shift+S',
    glyph: 'S',
    run: (editor) => {
      editor.chain().focus().toggleStrike().run();
    },
    isActive: (editor) => editor.isActive('strike'),
  },
  {
    id: 'code',
    labelKey: 'editor.toolbar.code',
    keys: 'Mod+E',
    glyph: '</>',
    run: (editor) => {
      editor.chain().focus().toggleCode().run();
    },
    isActive: (editor) => editor.isActive('code'),
  },
  {
    id: 'highlight',
    labelKey: 'editor.toolbar.highlight',
    keys: 'Mod+Shift+H',
    glyph: 'A',
    run: (editor) => {
      editor.chain().focus().toggleHighlight().run();
    },
    isActive: (editor) => editor.isActive('highlight'),
  },
  {
    id: 'link',
    labelKey: 'editor.toolbar.link',
    keys: 'Mod+K',
    glyph: '',
    run: () => {
      // Quem abre o diálogo é o componente: a marca só entra depois da validação.
    },
    isActive: (editor) => editor.isActive('link'),
  },
]);

/** Atalho que abre o diálogo de link (documentado na lista publicada). */
export const LINK_SHORTCUT = 'Mod+K';

/** Forma ARIA de um atalho: `Mod+B` vira `Control+B Meta+B` (Windows e macOS). */
export function ariaKeyShortcuts(keys: string): string {
  const tokens = keys.split('+');
  const withMod = tokens.includes('Mod');
  const rest = tokens.filter((token) => token !== 'Mod');

  if (!withMod) return rest.join('+');

  return [['Control', ...rest].join('+'), ['Meta', ...rest].join('+')].join(' ');
}

export interface ToolbarShortcut {
  readonly keys: string;
  readonly labelKey: MessageKey;
}

/**
 * Atalhos publicados da barra de formatação. É a lista que a tela de atalhos (`Ctrl/Cmd+/`)
 * mostra; `a11y.test.tsx` confere que toda chave tem texto em pt-BR. O `Mod` significa `Ctrl`
 * no Windows/Linux e `Cmd` no macOS.
 */
export const TOOLBAR_SHORTCUTS: readonly ToolbarShortcut[] = Object.freeze([
  { keys: 'Mod+B', labelKey: 'editor.toolbar.bold' },
  { keys: 'Mod+I', labelKey: 'editor.toolbar.italic' },
  { keys: 'Mod+U', labelKey: 'editor.toolbar.underline' },
  { keys: 'Mod+Shift+S', labelKey: 'editor.toolbar.strike' },
  { keys: 'Mod+E', labelKey: 'editor.toolbar.code' },
  { keys: 'Mod+Shift+H', labelKey: 'editor.toolbar.highlight' },
  { keys: LINK_SHORTCUT, labelKey: 'editor.toolbar.link' },
  { keys: 'Mod+Alt+1', labelKey: 'editor.toolbar.heading1' },
  { keys: 'Mod+Alt+2', labelKey: 'editor.toolbar.heading2' },
  { keys: 'Mod+Alt+3', labelKey: 'editor.toolbar.heading3' },
]);

const TOOLBAR_SHORTCUT_KEYS = new Set(TOOLBAR_SHORTCUTS.map((shortcut) => shortcut.keys));

/**
 * Lista completa para o painel de atalhos (`Ctrl/Cmd+/`): a barra de formatação primeiro e, em
 * seguida, os atalhos do editor que ainda não apareceram (`/`, menu do bloco, Tab, desfazer…).
 * A chave repetida (`Mod+B`, `Mod+I`, `Mod+U`) fica com o rótulo da barra, sem duplicar linha.
 */
export const ALL_EDITOR_SHORTCUTS: readonly ToolbarShortcut[] = Object.freeze([
  ...TOOLBAR_SHORTCUTS,
  ...EDITOR_SHORTCUTS.filter((shortcut) => !TOOLBAR_SHORTCUT_KEYS.has(shortcut.keys)),
]);

/** `Mod+K` sem `Alt`/`Shift`: no Windows, `AltGr` chega como `Ctrl+Alt` e não deve abrir link. */
export function isLinkShortcut(event: ShortcutEventLike): boolean {
  const modifier = event.ctrlKey || event.metaKey;
  return modifier && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'k';
}

export type ToolbarBlockId = 'paragraph' | 'heading1' | 'heading2' | 'heading3';

export interface ToolbarBlockDefinition {
  readonly id: ToolbarBlockId;
  readonly labelKey: MessageKey;
  readonly run: (editor: Editor) => void;
  readonly isActive: (editor: Editor) => boolean;
}

/** Menu "⋯" do celular (7.6) e transformação de bloco por teclado. */
export const TOOLBAR_BLOCK_ITEMS: readonly ToolbarBlockDefinition[] = Object.freeze([
  {
    id: 'paragraph',
    labelKey: 'editor.toolbar.paragraph',
    run: (editor) => {
      editor.chain().focus().setParagraph().run();
    },
    isActive: (editor) => editor.isActive('paragraph'),
  },
  {
    id: 'heading1',
    labelKey: 'editor.toolbar.heading1',
    run: (editor) => {
      editor.chain().focus().toggleHeading({ level: 1 }).run();
    },
    isActive: (editor) => editor.isActive('heading', { level: 1 }),
  },
  {
    id: 'heading2',
    labelKey: 'editor.toolbar.heading2',
    run: (editor) => {
      editor.chain().focus().toggleHeading({ level: 2 }).run();
    },
    isActive: (editor) => editor.isActive('heading', { level: 2 }),
  },
  {
    id: 'heading3',
    labelKey: 'editor.toolbar.heading3',
    run: (editor) => {
      editor.chain().focus().toggleHeading({ level: 3 }).run();
    },
    isActive: (editor) => editor.isActive('heading', { level: 3 }),
  },
]);

/** Identificador do menu "⋯" e prefixo dos itens (`aria-controls`/`id`). */
export const NOTE_TOOLBAR_MENU_ID = 'note-toolbar-menu';

/** Href da marca de link sob a seleção, sem depender do `any` de `getAttributes`. */
function linkHrefAtSelection(editor: Editor): string | null {
  const { state } = editor;
  const { selection } = state;

  const hrefOf = (marks: readonly Mark[]): string | null => {
    for (const mark of marks) {
      if (mark.type.name !== 'link') continue;
      const value: unknown = mark.attrs['href'];
      if (typeof value === 'string' && value.length > 0) return value;
    }
    return null;
  };

  if (selection.empty) {
    const atCursor = hrefOf(selection.$from.marks());
    if (atCursor !== null) return atCursor;
    const after = selection.$from.nodeAfter;
    return after === null ? null : hrefOf(after.marks);
  }

  let found: string | null = null;
  state.doc.nodesBetween(selection.from, selection.to, (node) => {
    if (found !== null) return false;
    found = hrefOf(node.marks);
    return found === null;
  });

  return found;
}

export interface EditorToolbarProps {
  readonly editor: Editor;
  /** Nota somente leitura (prévia, versão antiga, lixeira): sem barra. */
  readonly readOnly?: boolean | undefined;
}

export function EditorToolbar({ editor, readOnly = false }: EditorToolbarProps) {
  const translate = useT();

  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive('bold'),
      italic: current.isActive('italic'),
      underline: current.isActive('underline'),
      strike: current.isActive('strike'),
      code: current.isActive('code'),
      highlight: current.isActive('highlight'),
      link: current.isActive('link'),
      paragraph: current.isActive('paragraph'),
      heading1: current.isActive('heading', { level: 1 }),
      heading2: current.isActive('heading', { level: 2 }),
      heading3: current.isActive('heading', { level: 3 }),
    }),
  });

  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [linkOpen, setLinkOpen] = useState(false);
  const [linkHref, setLinkHref] = useState<string | null>(null);

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuIndex, setMenuIndex] = useState(0);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const menuItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const isActiveFor = useCallback(
    (id: ToolbarItemId | ToolbarBlockId): boolean => state[id],
    [state],
  );

  const focusItem = useCallback((index: number) => {
    const count = TOOLBAR_ITEMS.length;
    if (count === 0) return;
    const next = ((index % count) + count) % count;
    setActiveIndex(next);
    itemRefs.current[next]?.focus();
  }, []);

  const openLink = useCallback(() => {
    setLinkHref(linkHrefAtSelection(editor));
    setLinkOpen(true);
  }, [editor]);

  const closeLink = useCallback(() => {
    setLinkOpen(false);
    setLinkHref(null);
  }, []);

  const submitLink = useCallback(
    (href: string) => {
      editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
    },
    [editor],
  );

  const removeLink = useCallback(() => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
  }, [editor]);

  const activate = useCallback(
    (item: ToolbarItemDefinition) => {
      if (item.id === 'link') {
        openLink();
        return;
      }
      item.run(editor);
    },
    [editor, openLink],
  );

  // `Mod+K` com o foco no texto: captura antes do ProseMirror, que não trata o atalho.
  useEffect(() => {
    if (readOnly) return;

    const surface = editor.view.dom;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!isLinkShortcut(event)) return;
      event.preventDefault();
      event.stopPropagation();
      openLink();
    };

    surface.addEventListener('keydown', onKeyDown, true);
    return () => {
      surface.removeEventListener('keydown', onKeyDown, true);
    };
  }, [editor, openLink, readOnly]);

  // Abrir o menu "⋯" leva o foco ao primeiro item; fechar devolve ao gatilho.
  useEffect(() => {
    if (!menuOpen) return;
    menuItemRefs.current[0]?.focus();
  }, [menuOpen]);

  const closeMenu = useCallback((returnFocus: boolean) => {
    setMenuOpen(false);
    if (returnFocus) menuTriggerRef.current?.focus();
  }, []);

  const activateBlock = useCallback(
    (item: ToolbarBlockDefinition) => {
      item.run(editor);
      closeMenu(false);
    },
    [closeMenu, editor],
  );

  const onToolbarKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (isLinkShortcut(event)) {
      event.preventDefault();
      openLink();
      return;
    }

    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        focusItem(activeIndex + 1);
        return;
      case 'ArrowLeft':
        event.preventDefault();
        focusItem(activeIndex - 1);
        return;
      case 'Home':
        event.preventDefault();
        focusItem(0);
        return;
      case 'End':
        event.preventDefault();
        focusItem(TOOLBAR_ITEMS.length - 1);
        return;
      default:
        return;
    }
  };

  const onMenuKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        setMenuIndex((current) => {
          const next = (current + 1) % TOOLBAR_BLOCK_ITEMS.length;
          menuItemRefs.current[next]?.focus();
          return next;
        });
        return;
      case 'ArrowUp':
        event.preventDefault();
        setMenuIndex((current) => {
          const next = (current - 1 + TOOLBAR_BLOCK_ITEMS.length) % TOOLBAR_BLOCK_ITEMS.length;
          menuItemRefs.current[next]?.focus();
          return next;
        });
        return;
      case 'Home':
        event.preventDefault();
        setMenuIndex(0);
        menuItemRefs.current[0]?.focus();
        return;
      case 'End':
        event.preventDefault();
        setMenuIndex(TOOLBAR_BLOCK_ITEMS.length - 1);
        menuItemRefs.current[TOOLBAR_BLOCK_ITEMS.length - 1]?.focus();
        return;
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        closeMenu(true);
        return;
      case 'Tab':
        // Menu é um controle transitório: o Tab fecha e volta ao gatilho, sem prender o foco.
        closeMenu(true);
        return;
      default:
        return;
    }
  };

  if (readOnly) return null;

  return (
    <div className="note-toolbar-shell">
      <div
        className="note-toolbar"
        role="toolbar"
        aria-label={translate('editor.toolbar.label')}
        aria-orientation="horizontal"
        onKeyDown={onToolbarKeyDown}
      >
        {TOOLBAR_ITEMS.map((item, index) => {
          const active = isActiveFor(item.id);
          return (
            <button
              key={item.id}
              ref={(element) => {
                itemRefs.current[index] = element;
              }}
              type="button"
              className="note-toolbar__button"
              data-item={item.id}
              aria-label={translate(item.labelKey)}
              aria-pressed={active}
              aria-keyshortcuts={ariaKeyShortcuts(item.keys)}
              aria-haspopup={item.id === 'link' ? 'dialog' : undefined}
              tabIndex={index === activeIndex ? 0 : -1}
              onFocus={() => {
                setActiveIndex(index);
              }}
              onClick={() => {
                activate(item);
              }}
            >
              {item.id === 'link' ? (
                <svg
                  className="note-toolbar__icon"
                  viewBox="0 0 16 16"
                  width="16"
                  height="16"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path
                    d="M6.5 9.5l3-3M7 5.5l1-1a2.5 2.5 0 013.5 3.5l-1 1M9 10.5l-1 1A2.5 2.5 0 014.5 8l1-1"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              ) : (
                <span className="note-toolbar__glyph" aria-hidden="true">
                  {item.glyph}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <div className="note-toolbar__more">
        <button
          ref={menuTriggerRef}
          type="button"
          className="note-toolbar__button note-toolbar__button--more"
          aria-label={translate('editor.toolbar.more')}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-controls={NOTE_TOOLBAR_MENU_ID}
          onClick={() => {
            if (menuOpen) {
              setMenuOpen(false);
              return;
            }
            setMenuIndex(0);
            setMenuOpen(true);
          }}
        >
          <span aria-hidden="true">⋯</span>
        </button>
        {menuOpen ? (
          <div
            id={NOTE_TOOLBAR_MENU_ID}
            ref={menuRef}
            className="note-toolbar__menu"
            role="menu"
            aria-label={translate('editor.toolbar.menuLabel')}
            onKeyDown={onMenuKeyDown}
          >
            {TOOLBAR_BLOCK_ITEMS.map((item, index) => (
              <button
                key={item.id}
                ref={(element) => {
                  menuItemRefs.current[index] = element;
                }}
                type="button"
                className="note-toolbar__menu-item"
                role="menuitemradio"
                aria-checked={isActiveFor(item.id)}
                tabIndex={-1}
                data-active={index === menuIndex}
                onMouseEnter={() => {
                  setMenuIndex(index);
                }}
                onClick={() => {
                  activateBlock(item);
                }}
              >
                {translate(item.labelKey)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      {linkOpen ? (
        <LinkDialog
          initialHref={linkHref}
          onSubmit={submitLink}
          onRemove={linkHref === null ? undefined : removeLink}
          onClose={closeLink}
        />
      ) : null}
    </div>
  );
}
