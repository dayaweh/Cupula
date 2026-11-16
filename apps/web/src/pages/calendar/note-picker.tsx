import { LINK_TARGET_QUERY_MAX } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
} from '@cupula/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { listLinkTargets } from '../../api/notes.ts';

/**
 * Seletor de nota por busca (contrato da fase 2, seção 2.13 e QA-2-10).
 *
 * A mesma janela serve para ligar a nota de um evento e para filtrar tarefas por nota: quem
 * lista é `GET /pages/link-targets`, a rota de autocomplete que as Anotações já usam. O
 * componente não conhece entidade nenhuma — devolve `{ id, title }` e quem chamou decide.
 */

/** Nota escolhida: o suficiente para o rótulo e para o `pageId` da escrita. */
export interface NoteTarget {
  readonly id: string;
  readonly title: string;
}

export interface NotePickerDialogProps {
  readonly onOpenChange: (open: boolean) => void;
  readonly onSelect: (page: NoteTarget) => void;
}

export function NotePickerDialog({ onOpenChange, onSelect }: NotePickerDialogProps) {
  const t = useT();
  const [term, setTerm] = useState('');
  const query = term.trim();
  const search = useQuery({
    queryKey: ['calendar', 'note-picker', query] as const,
    queryFn: ({ signal }) => listLinkTargets(query, signal),
    enabled: query.length > 0,
  });
  const results = search.data?.items ?? [];

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('calendar.shell.pagePickerTitle')}</DialogTitle>
          <DialogDescription>{t('calendar.shell.pagePickerDescription')}</DialogDescription>
        </DialogHeader>

        <Field label={t('calendar.shell.pagePickerField')}>
          <Input
            autoFocus
            value={term}
            maxLength={LINK_TARGET_QUERY_MAX}
            dir="auto"
            placeholder={t('calendar.shell.pagePickerPlaceholder')}
            onChange={(event) => {
              setTerm(event.target.value);
            }}
          />
        </Field>

        <div className="grid min-h-24 content-start gap-1" aria-live="polite">
          {query.length === 0 ? (
            <p className="text-sm text-ink-3">{t('calendar.shell.pagePickerHint')}</p>
          ) : search.isPending ? (
            <p className="text-sm text-ink-3">{t('calendar.shell.pagePickerLoading')}</p>
          ) : search.isError ? (
            <p className="text-sm font-medium text-danger-ink">
              {t('calendar.shell.pagePickerError')}
            </p>
          ) : results.length === 0 ? (
            <p className="text-sm text-ink-3">{t('calendar.shell.pagePickerEmpty')}</p>
          ) : (
            <ul className="grid gap-1">
              {results.map((item) => (
                <li key={item.id}>
                  <Button
                    variant="ghost"
                    className="w-full justify-start"
                    onClick={() => {
                      onSelect({ id: item.id, title: item.title });
                    }}
                  >
                    {item.title}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">{t('common.close')}</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
