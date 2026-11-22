import type { MessageKey } from '@cupula/i18n';

export const BLOCK_MENU_SHORTCUT = 'Mod+Shift+B';

export const SLASH_MENU_CHARACTER = '/';

export interface EditorShortcut {
  readonly keys: string;
  readonly labelKey: MessageKey;
}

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

export interface ShortcutEventLike {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}

export function isBlockMenuShortcut(event: ShortcutEventLike): boolean {
  const modifier = event.ctrlKey || event.metaKey;
  return modifier && event.shiftKey && !event.altKey && event.key.toLowerCase() === 'b';
}
