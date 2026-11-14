import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';

/**
 * Estado do salvamento de uma nota (contrato da fase 1, seções 7.4, 7.5 e 9.4/D5).
 *
 * O autosave mora na tela (E3); aqui só existe o indicador. Ele é `aria-live="polite"` para o
 * leitor de tela anunciar "Salvando…" → "Salvo" sem interromper a digitação, e o `id` devolvido
 * por quem usa serve para o `aria-describedby` do editor (prop `describedBy` do `NoteEditor`).
 *
 * Os cinco estados são os do contrato: salvo, salvando, não salvo (alteração ainda no debounce),
 * conflito de revisão (`409`, seção 2.7) e erro de rede/500. Em `error`, "Tentar de novo" fica
 * fora da região viva: o botão é acionável, o anúncio não.
 */

/** Estados possíveis do indicador. */
export type SaveState = 'saved' | 'saving' | 'unsaved' | 'conflict' | 'error';

/**
 * Chave de i18n de cada estado. É o mapa que garante (em tempo de compilação) que todo estado
 * tem texto em pt-BR.
 */
export const SAVE_STATE_MESSAGE_KEYS = {
  saved: 'editor.save.saved',
  saving: 'editor.save.saving',
  unsaved: 'editor.save.unsaved',
  conflict: 'editor.save.conflict',
  error: 'editor.save.error',
} as const satisfies Readonly<Record<SaveState, MessageKey>>;

/** Chave de i18n de um estado; usado também por quem precisa anunciar por outro meio. */
export function saveStatusMessageKey(state: SaveState): MessageKey {
  return SAVE_STATE_MESSAGE_KEYS[state];
}

export interface SaveStatusProps {
  /** Estado atual do autosave. */
  readonly state: SaveState;
  /** `id` do parágrafo anunciado; ligue no `aria-describedby` do editor (seção 7.5). */
  readonly id?: string | undefined;
  /** Ação de "Tentar de novo"; sem ela, o estado de erro é só informativo. */
  readonly onRetry?: (() => void) | undefined;
  /** Classe extra para a tela compor a barra (sem cor fixa, só tokens no CSS). */
  readonly className?: string | undefined;
}

export function SaveStatus({ state, id, onRetry, className }: SaveStatusProps) {
  const translate = useT();
  const classes = className === undefined ? 'note-save-status' : `note-save-status ${className}`;

  return (
    <div className={classes} data-state={state}>
      <p
        id={id}
        className="note-save-status__text"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {translate(saveStatusMessageKey(state))}
      </p>
      {state === 'error' && onRetry !== undefined ? (
        <button type="button" className="note-save-status__retry" onClick={onRetry}>
          {translate('editor.save.retry')}
        </button>
      ) : null}
    </div>
  );
}
