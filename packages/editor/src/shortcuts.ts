import type { MessageKey } from '@cupula/i18n';

/**
 * Atalhos do editor (contrato da fase 1, seção 7.5).
 *
 * Esta lista é a fonte única do que existe hoje: a tela de atalhos (`Ctrl/Cmd+/`, D5) lê daqui e
 * o teste confere que toda chave tem texto em pt-BR. Nenhum atalho desta lista depende de cor ou
 * de mouse; a alça de arrastar é atalho, nunca o único caminho (seção 7.5).
 *
 * `Mod` significa `Ctrl` no Windows/Linux e `Cmd` no macOS, como nos atalhos do TipTap.
 */

/** Atalho que abre o menu do bloco atual com o foco ainda no editor (seção 7.5). */
export const BLOCK_MENU_SHORTCUT = 'Mod+Shift+B';

/** Caractere que abre o menu de blocos no começo de um bloco vazio (seção 7.5). */
export const SLASH_MENU_CHARACTER = '/';

export interface EditorShortcut {
  /** Teclas em notação `Mod+Shift+B`, para exibição e para o painel de atalhos. */
  readonly keys: string;
  /** Texto em pt-BR do que o atalho faz. */
  readonly labelKey: MessageKey;
}

/**
 * Lista publicada para a interface. A ordem é a da seção 7.5: formatação, títulos, listas,
 * navegação e menus.
 */
export const EDITOR_SHORTCUTS: readonly EditorShortcut[] = Object.freeze([
  { keys: 'Mod+B', labelKey: 'editor.shortcuts.bold' },
  { keys: 'Mod+I', labelKey: 'editor.shortcuts.italic' },
  { keys: 'Mod+U', labelKey: 'editor.shortcuts.underline' },
  { keys: 'Mod+Alt+1', labelKey: 'editor.shortcuts.heading1' },
  { keys: 'Mod+Alt+2', labelKey: 'editor.shortcuts.heading2' },
  { keys: 'Mod+Alt+3', labelKey: 'editor.shortcuts.heading3' },
  { keys: 'Mod+Shift+8', labelKey: 'editor.shortcuts.bulletList' },
  { keys: 'Mod+Shift+7', labelKey: 'editor.shortcuts.orderedList' },
  { keys: 'Mod+Shift+9', labelKey: 'editor.shortcuts.blockquote' },
  { keys: 'Tab', labelKey: 'editor.shortcuts.indent' },
  { keys: 'Shift+Tab', labelKey: 'editor.shortcuts.outdent' },
  { keys: SLASH_MENU_CHARACTER, labelKey: 'editor.shortcuts.slash' },
  { keys: BLOCK_MENU_SHORTCUT, labelKey: 'editor.shortcuts.blockMenu' },
  { keys: 'Mod+Z', labelKey: 'editor.shortcuts.undo' },
  { keys: 'Mod+Shift+Z', labelKey: 'editor.shortcuts.redo' },
]);

/** Dados de teclado que interessam ao atalho do menu do bloco (testável sem DOM). */
export interface ShortcutEventLike {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

/**
 * `Ctrl/Cmd+Shift+B` abre o menu do bloco. `Alt` junto fica de fora de propósito: no Windows,
 * `AltGr` chega como `Ctrl+Alt` e não deve abrir menu enquanto a pessoa acentua uma palavra.
 */
export function isBlockMenuShortcut(event: ShortcutEventLike): boolean {
  const modifier = event.ctrlKey || event.metaKey;
  return modifier && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'b';
}
