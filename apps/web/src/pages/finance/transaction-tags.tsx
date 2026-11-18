import type { Tag } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Field,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Skeleton,
  useToast,
} from '@cupula/ui';
import { Tags } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useCreateTag, useTags } from '../../api/hooks.ts';

/**
 * Seletor de tags do lançamento (contrato da fase 5, I6 e 7.2).
 *
 * Tags são transversais desde a fase 0 e o lançamento as carrega em `tagIds` (2.3), então o
 * seletor trabalha com o conjunto local e a escrita manda tudo junto. O desenho é o mesmo do
 * seletor da nota — lista com caixas e criação rápida —, sem o vínculo por página, que só
 * existe para Anotações.
 */

export interface TransactionTagsProps {
  readonly value: readonly string[];
  readonly onChange: (next: string[]) => void;
  readonly disabled?: boolean;
}

export function TransactionTags({ value, onChange, disabled = false }: TransactionTagsProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const tags = useTags();
  const create = useCreateTag();
  const [newName, setNewName] = useState('');

  const allTags: readonly Tag[] = tags.data?.items ?? [];
  const selected = allTags.filter((tag) => value.includes(tag.id));
  const busy = create.isPending || disabled;

  const toggle = (tagId: string, checked: boolean) => {
    onChange(
      checked ? [...value.filter((id) => id !== tagId), tagId] : value.filter((id) => id !== tagId),
    );
  };

  const createTag = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newName.trim();
    if (name.length === 0 || create.isPending) return;
    create.mutate(
      { name },
      {
        onSuccess: (tag) => {
          setNewName('');
          toast({ title: t('notes.tags.created') });
          onChange([...value, tag.id]);
        },
        onError: (error) => {
          notifyError(error, t('notes.tags.createFailed'));
        },
      },
    );
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Popover>
        <PopoverTrigger asChild>
          <Button
            variant="secondary"
            size="sm"
            iconStart={<Tags aria-hidden="true" />}
            aria-label={t('finance.transactions.form.tagsLabel')}
            disabled={busy}
          >
            {t('notes.tags.open')}
            {selected.length > 0 ? (
              <Badge tone="area" size="sm">
                {selected.length}
              </Badge>
            ) : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent
          size="md"
          align="start"
          className="max-w-[calc(100vw-1.5rem)] max-lg:[&_button]:min-h-12 max-lg:[&_input]:h-12"
        >
          <div className="grid gap-3">
            <p className="text-sm font-medium text-ink">
              {t('finance.transactions.form.tagsLabel')}
            </p>

            {tags.isPending ? (
              <div role="status" aria-label={t('common.loading')} className="grid gap-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ) : tags.isError ? (
              <div role="alert" className="grid justify-items-start gap-2 text-sm text-ink-2">
                <p>{t('notes.tags.updateFailed')}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void tags.refetch();
                  }}
                >
                  {t('common.retry')}
                </Button>
              </div>
            ) : allTags.length === 0 ? (
              <div className="grid gap-1">
                <p className="text-sm font-medium text-ink">{t('notes.tags.empty')}</p>
                <p className="text-sm text-ink-3">{t('notes.tags.emptyDescription')}</p>
              </div>
            ) : (
              <ul className="grid max-h-56 gap-0.5 overflow-y-auto">
                {allTags.map((tag) => {
                  const checked = value.includes(tag.id);
                  return (
                    <li key={tag.id}>
                      <label className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-sm px-1.5 text-md text-ink hover:bg-surface-3 max-lg:min-h-12">
                        <input
                          type="checkbox"
                          className="size-4 shrink-0 accent-action"
                          checked={checked}
                          disabled={busy}
                          aria-label={
                            checked
                              ? t('notes.tags.untoggle', { name: tag.name })
                              : t('notes.tags.toggle', { name: tag.name })
                          }
                          onChange={(event) => {
                            toggle(tag.id, event.target.checked);
                          }}
                        />
                        <span className="min-w-0 flex-1 truncate">
                          <bdi>{tag.name}</bdi>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}

            <form onSubmit={createTag} className="grid gap-2 border-t border-line pt-3">
              <Field label={t('notes.tags.newLabel')}>
                <Input
                  size="sm"
                  dir="auto"
                  value={newName}
                  maxLength={64}
                  placeholder={t('notes.tags.newPlaceholder')}
                  disabled={busy}
                  onChange={(event) => {
                    setNewName(event.target.value);
                  }}
                />
              </Field>
              <Button
                type="submit"
                variant="secondary"
                size="sm"
                loading={create.isPending}
                disabled={busy || newName.trim().length === 0}
              >
                {t('notes.tags.create')}
              </Button>
            </form>
          </div>
        </PopoverContent>
      </Popover>

      {selected.map((tag) => (
        <Badge key={tag.id} tone="area" size="sm">
          <bdi>{tag.name}</bdi>
        </Badge>
      ))}
    </div>
  );
}
