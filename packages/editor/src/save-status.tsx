import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';

export type SaveState = 'saved' | 'saving' | 'unsaved' | 'conflict' | 'error';

export const SAVE_STATE_MESSAGE_KEYS = {
  saved: 'editor.save.saved',
  saving: 'editor.save.saving',
  unsaved: 'editor.save.unsaved',
  conflict: 'editor.save.conflict',
  error: 'editor.save.error',
} as const satisfies Readonly<Record<SaveState, MessageKey>>;

export function saveStatusMessageKey(state: SaveState): MessageKey {
  return SAVE_STATE_MESSAGE_KEYS[state];
}

export interface SaveStatusProps {
  readonly state: SaveState;
  readonly id?: string | undefined;
  readonly onRetry?: (() => void) | undefined;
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
