import { useEffect } from 'react';

/**
 * Atalho `N` para criar projeto (contrato da fase 6, seções 7.2 e 7.10).
 *
 * O calendário já usa `N` para o novo evento, então Projetos fala a mesma língua. O atalho
 * não dispara enquanto a pessoa digita (input, textarea, select ou conteúdo editável) nem com
 * modificadores; o botão equivalente anuncia `aria-keyshortcuts="N"`.
 */

export const NEW_PROJECT_SHORTCUT = 'N';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

export function useNewProjectShortcut(onOpen: () => void, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() !== 'n') return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      onOpen();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled, onOpen]);
}
