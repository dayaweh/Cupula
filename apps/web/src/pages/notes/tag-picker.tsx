import { taggingsSchema, type Tag } from '@cupula/contracts';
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
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useCreateTag, useTags } from '../../api/hooks.ts';

/**
 * Seletor de tags da nota (contrato da fase 1, seções 2.4, 7.2 e 9.5/E3).
 *
 * Tags são transversais e já existiam na fase 0: a lista vem de `GET /tags` e o conjunto da
 * página de `GET/PUT /taggings` com `entityType: 'page'`. Cada marcação substitui o conjunto
 * inteiro (é o contrato da rota), então o estado local é sempre o que o servidor devolveu.
 */

const pageTaggingsKey = (pageId: string) => ['taggings', 'page', pageId] as const;

export interface TagPickerProps {
  readonly pageId: string;
  readonly readOnly?: boolean | undefined;
}

export function TagPicker({ pageId, readOnly = false }: TagPickerProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const tags = useTags();
  const key = pageTaggingsKey(pageId);

  const taggings = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      apiRequest({
        path: '/taggings',
        query: { entityType: 'page', entityId: pageId },
        schema: taggingsSchema,
        signal,
      }),
  });

  const setTaggings = useMutation({
    mutationFn: (tagIds: readonly string[]) =>
      apiRequest({
        method: 'PUT',
        path: '/taggings',
        body: { entityType: 'page', entityId: pageId, tagIds },
        schema: taggingsSchema,
      }),
    onSuccess: (data) => {
      client.setQueryData(key, data);
    },
    onError: (error) => {
      notifyError(error, t('notes.tags.updateFailed'));
    },
  });

  const create = useCreateTag();
  const [newName, setNewName] = useState('');
  const selectedIds = taggings.data?.tagIds ?? [];
  const allTags: readonly Tag[] = tags.data?.items ?? [];
  const selected = allTags.filter((tag) => selectedIds.includes(tag.id));
  const busy = setTaggings.isPending || create.isPending;

  const toggle = (tagId: string, checked: boolean) => {
    const next = checked
      ? [...selectedIds.filter((id) => id !== tagId), tagId]
      : selectedIds.filter((id) => id !== tagId);
    setTaggings.mutate(next);
  };

  const createTag = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = newName.trim();
    if (name.length === 0) return;

    create.mutate(
      { name },
      {
        onSuccess: (tag) => {
          setNewName('');
          toast({ title: t('notes.tags.created') });
          setTaggings.mutate([...selectedIds, tag.id]);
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
            aria-label={t('notes.tags.label')}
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
          align="end"
          className="max-w-[calc(100vw-1.5rem)] max-lg:[&_button]:min-h-12 max-lg:[&_input]:h-12"
        >
          <div className="grid gap-3">
            <p className="text-sm font-medium text-ink">{t('notes.tags.label')}</p>

            {tags.isPending || taggings.isPending ? (
              <div role="status" aria-label={t('common.loading')} className="grid gap-2">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ) : tags.isError || taggings.isError ? (
              <div role="alert" className="grid justify-items-start gap-2 text-sm text-ink-2">
                <p>{t('notes.tags.updateFailed')}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void tags.refetch();
                    void taggings.refetch();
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
                {allTags.map((tag) => (
                  <li key={tag.id}>
                    <label className="flex min-h-8 cursor-pointer items-center gap-2.5 rounded-sm px-1.5 text-md text-ink hover:bg-surface-3 max-lg:min-h-12">
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-action"
                        checked={selectedIds.includes(tag.id)}
                        disabled={readOnly || busy}
                        aria-label={
                          selectedIds.includes(tag.id)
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
                ))}
              </ul>
            )}

            {readOnly ? null : (
              <form onSubmit={createTag} className="grid gap-2 border-t border-line pt-3">
                <Field label={t('notes.tags.newLabel')}>
                  <Input
                    size="sm"
                    dir="auto"
                    value={newName}
                    maxLength={64}
                    placeholder={t('notes.tags.newPlaceholder')}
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
                  disabled={newName.trim().length === 0}
                >
                  {t('notes.tags.create')}
                </Button>
              </form>
            )}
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
