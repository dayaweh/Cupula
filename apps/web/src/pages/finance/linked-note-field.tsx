import { useT } from '@cupula/i18n/react';
import { Button } from '@cupula/ui';
import { useState } from 'react';
import { usePage } from '../../api/notes-hooks.ts';
import { NotePickerDialog, type NoteTarget } from '../calendar/note-picker.tsx';

/**
 * Campo "Nota ligada" dos formulários de conta e de recorrência (contrato da fase 5, I4).
 *
 * O caminho é o mesmo do lançamento (`transaction-form.tsx`): busca pelo `NotePickerDialog`,
 * mostra o título da nota escolhida e deixa desligar. O `pageId` entra no rascunho e vai no
 * `create`/`update`; o painel da nota já lista contas, lançamentos e recorrências (QA-5-08).
 */

export interface LinkedNoteFieldProps {
  /** Nota ligada; vazio quando não há vínculo. */
  readonly pageId: string;
  readonly onChange: (pageId: string) => void;
  readonly disabled?: boolean;
}

export function LinkedNoteField({ pageId, onChange, disabled = false }: LinkedNoteFieldProps) {
  const t = useT();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedTitle, setPickedTitle] = useState<string | null>(null);
  const page = usePage(pageId);
  const linked = pageId.length > 0;
  const title = pickedTitle ?? page.data?.title ?? null;

  const choose = (target: NoteTarget) => {
    setPickedTitle(target.title);
    onChange(target.id);
    setPickerOpen(false);
  };

  return (
    <div className="grid gap-2 rounded-lg border border-line bg-surface p-3">
      <p className="text-md font-medium text-ink">{t('finance.linkedNote.title')}</p>
      {linked ? (
        <p className="min-w-0 text-sm text-ink-2">
          <bdi>{title ?? t('finance.linkedNote.linked')}</bdi>
        </p>
      ) : (
        <p className="text-sm text-ink-3">{t('finance.linkedNote.hint')}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled}
          onClick={() => {
            setPickerOpen(true);
          }}
        >
          {linked ? t('finance.linkedNote.change') : t('finance.linkedNote.pick')}
        </Button>
        {linked ? (
          <Button
            size="sm"
            variant="ghost"
            disabled={disabled}
            onClick={() => {
              setPickedTitle(null);
              onChange('');
            }}
          >
            {t('finance.linkedNote.remove')}
          </Button>
        ) : null}
      </div>

      {pickerOpen ? <NotePickerDialog onOpenChange={setPickerOpen} onSelect={choose} /> : null}
    </div>
  );
}
