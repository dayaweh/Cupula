import { t } from '@cupula/i18n';
import { describe, expect, it } from 'vitest';

import {
  BLOCK_MENU_SHORTCUT,
  EDITOR_SHORTCUTS,
  SLASH_MENU_CHARACTER,
  isBlockMenuShortcut,
} from './shortcuts.ts';
import type { ShortcutEventLike } from './shortcuts.ts';

/*
 * Atalhos do editor (contrato da fase 1, seção 7.5).
 *
 * A lista é a fonte que a tela de atalhos (`Ctrl/Cmd+/`, D5) vai ler: aqui garantimos que o
 * atalho do menu do bloco está documentado e reconhecido, e que toda legenda tem texto em pt-BR.
 */

function event(overrides: Partial<ShortcutEventLike> = {}): ShortcutEventLike {
  return {
    key: 'b',
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...overrides,
  };
}

describe('atalhos do editor (D3)', () => {
  it('documenta o menu do bloco e o menu de barra', () => {
    expect(BLOCK_MENU_SHORTCUT).toBe('Mod+Shift+B');
    expect(SLASH_MENU_CHARACTER).toBe('/');

    const keys = EDITOR_SHORTCUTS.map((shortcut) => shortcut.keys);
    expect(keys).toContain(BLOCK_MENU_SHORTCUT);
    expect(keys).toContain(SLASH_MENU_CHARACTER);
  });

  it('toda legenda tem texto em pt-BR, sem chave repetida', () => {
    const labels = EDITOR_SHORTCUTS.map((shortcut) => shortcut.labelKey);
    expect(new Set(labels).size).toBe(labels.length);

    for (const shortcut of EDITOR_SHORTCUTS) {
      expect(t(shortcut.labelKey), shortcut.keys).not.toBe(shortcut.labelKey);
    }
  });

  it('reconhece Ctrl+Shift+B e Cmd+Shift+B', () => {
    expect(isBlockMenuShortcut(event({ ctrlKey: true, shiftKey: true }))).toBe(true);
    expect(isBlockMenuShortcut(event({ metaKey: true, shiftKey: true, key: 'B' }))).toBe(true);
  });

  it('não confunde negrito nem AltGr com o menu do bloco', () => {
    expect(isBlockMenuShortcut(event({ ctrlKey: true }))).toBe(false);
    expect(isBlockMenuShortcut(event({ ctrlKey: true, altKey: true, shiftKey: true }))).toBe(false);
    expect(isBlockMenuShortcut(event({ shiftKey: true }))).toBe(false);
    expect(isBlockMenuShortcut(event({ key: 'm', ctrlKey: true, shiftKey: true }))).toBe(false);
  });
});
