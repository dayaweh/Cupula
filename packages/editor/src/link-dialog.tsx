import { safeHref } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { SubmitEventHandler, KeyboardEvent as ReactKeyboardEvent } from 'react';

/**
 * Diálogo de link do editor (contrato da fase 1, seções 6.1, 7.5 e 9.4/D5).
 *
 * - Abre por `Mod+K` ou pelo botão "Link" da barra de formatação.
 * - Valida com `safeHref` do contrato **antes** de aplicar: `javascript:`, `data:`, `vbscript:`
 *   e qualquer coisa fora de http/https/mailto/caminho interno não viram marca de link. O
 *   `Link` do TipTap valida de novo, mas a barreira que a pessoa vê é esta.
 * - `role="dialog"` + `aria-modal`, título e dica ligados por `aria-labelledby`/`aria-describedby`,
 *   foco preso (Tab/Shift+Tab circulam) e Escape fecha.
 * - Ao fechar sem aplicar, o foco volta para quem abriu. Ao aplicar, o foco já foi para o editor;
 *   o retorno só acontece quando o diálogo ainda segurava o foco (Escape/Cancelar).
 */

export const NOTE_LINK_DIALOG_ID = 'note-link-dialog';

/** Elementos focáveis dentro do diálogo, na ordem do Tab. */
const FOCUSABLE_SELECTOR = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]';

/** Endereço inicial do campo: `null`/`undefined` vira string vazia. */
function initialValueOf(href: string | null | undefined): string {
  return typeof href === 'string' ? href : '';
}

export interface LinkDialogProps {
  /** Chamado com um `href` que passou em `safeHref`. */
  readonly onSubmit: (href: string) => void;
  /** Fecha sem aplicar. */
  readonly onClose: () => void;
  /** `href` atual da seleção, para editar; `null` quando não há link. */
  readonly initialHref?: string | null | undefined;
  /** Remove a marca de link; ausente esconde o botão. */
  readonly onRemove?: (() => void) | undefined;
}

export function LinkDialog({ onSubmit, onClose, initialHref, onRemove }: LinkDialogProps) {
  const translate = useT();
  const titleId = `${NOTE_LINK_DIALOG_ID}-title`;
  const urlId = `${NOTE_LINK_DIALOG_ID}-url`;
  const hintId = `${NOTE_LINK_DIALOG_ID}-hint`;
  const errorId = `${NOTE_LINK_DIALOG_ID}-error`;

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  /** O foco foi entregue ao editor ao aplicar? Então o desmonte não devolve para quem abriu. */
  const focusMoved = useRef(false);
  const [value, setValue] = useState(() => initialValueOf(initialHref));
  const [invalid, setInvalid] = useState(false);

  // Foco inicial no campo e retorno ao elemento que abriu o diálogo.
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
    inputRef.current?.select();

    return () => {
      if (focusMoved.current) return;
      if (opener !== null && opener.isConnected) opener.focus();
    };
  }, []);

  const close = useCallback(() => {
    onClose();
  }, [onClose]);

  const submit = useCallback<SubmitEventHandler<HTMLFormElement>>(
    (event) => {
      event.preventDefault();
      const href = value.trim();

      if (!safeHref(href)) {
        setInvalid(true);
        inputRef.current?.focus();
        return;
      }

      focusMoved.current = true;
      onSubmit(href);
      onClose();
    },
    [onClose, onSubmit, value],
  );

  const remove = useCallback(() => {
    focusMoved.current = true;
    onRemove?.();
    onClose();
  }, [onClose, onRemove]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }

    if (event.key !== 'Tab') return;

    const dialog = dialogRef.current;
    if (dialog === null) return;

    const focusables = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
      (element) => element.tabIndex !== -1,
    );
    const first = focusables[0];
    const last = focusables.at(-1);
    if (first === undefined || last === undefined) return;

    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === null)) {
      event.preventDefault();
      last.focus();
      return;
    }

    if (!event.shiftKey && active === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <div className="note-link-dialog__backdrop">
      <div
        id={NOTE_LINK_DIALOG_ID}
        ref={dialogRef}
        className="note-link-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={hintId}
        onKeyDown={onKeyDown}
      >
        <h2 id={titleId} className="note-link-dialog__title">
          {translate('editor.link.title')}
        </h2>
        <form className="note-link-dialog__form" onSubmit={submit} noValidate>
          <label className="note-link-dialog__label" htmlFor={urlId}>
            {translate('editor.link.urlLabel')}
          </label>
          <input
            id={urlId}
            ref={inputRef}
            className="note-link-dialog__input"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder={translate('editor.link.placeholder')}
            value={value}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${hintId} ${errorId}` : hintId}
            onChange={(event) => {
              setValue(event.target.value);
              if (invalid) setInvalid(false);
            }}
          />
          <p id={hintId} className="note-link-dialog__hint">
            {translate('editor.link.hint')}
          </p>
          {invalid ? (
            <p id={errorId} className="note-link-dialog__error" role="alert">
              {translate('editor.link.invalid')}
            </p>
          ) : null}
          <div className="note-link-dialog__actions">
            {onRemove === undefined ? null : (
              <button type="button" className="note-link-dialog__button" onClick={remove}>
                {translate('editor.link.remove')}
              </button>
            )}
            <button type="button" className="note-link-dialog__button" onClick={close}>
              {translate('editor.link.cancel')}
            </button>
            <button type="submit" className="note-link-dialog__button" data-primary="true">
              {translate('editor.link.apply')}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
