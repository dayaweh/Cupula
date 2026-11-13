import { MAX_TAG_NAME_LENGTH, type Tag } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState, useToast } from '@cupula/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useCreateTag, useDeleteTag, useTags, useUpdateTag } from '../../api/hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import {
  ConfirmDelete,
  EntityDialog,
  EntityList,
  SettingsCard,
  type EntityValues,
} from './parts.tsx';

type Editing = { mode: 'create' } | { mode: 'edit'; tag: Tag };

export function TagsSection() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const tags = useTags();
  const create = useCreateTag();
  const update = useUpdateTag();
  const remove = useDeleteTag();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<Tag | null>(null);
  const [conflict, setConflict] = useState(false);

  const closeDialog = () => {
    setEditing(null);
    setConflict(false);
  };

  const onError = (error: unknown) => {
    // Nome repetido é o erro esperado aqui: aparece no próprio campo, sem toast.
    if (isApiError(error) && error.code === 'conflict') setConflict(true);
    else notifyError(error, t('settings.tags.saveFailed'));
  };

  const submit = (values: EntityValues) => {
    setConflict(false);
    if (editing?.mode === 'edit') {
      update.mutate(
        { id: editing.tag.id, input: values },
        {
          onSuccess: () => {
            closeDialog();
            toast({ tone: 'success', title: t('settings.tags.saved') });
          },
          onError,
        },
      );
      return;
    }
    create.mutate(values, {
      onSuccess: () => {
        closeDialog();
        toast({ tone: 'success', title: t('settings.tags.created') });
      },
      onError,
    });
  };

  const items = tags.data?.items ?? [];

  return (
    <>
      <SettingsCard
        description={t('settings.tags.description')}
        action={
          <Button
            iconStart={<Plus aria-hidden="true" />}
            onClick={() => {
              setEditing({ mode: 'create' });
            }}
          >
            {t('settings.tags.create')}
          </Button>
        }
      >
        {tags.isPending ? (
          <LoadingRows label={t('settings.tags.loading')} />
        ) : tags.isError ? (
          <LoadError
            size="sm"
            title={t('errors.loadTitle')}
            error={tags.error}
            onRetry={() => {
              void tags.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            size="sm"
            title={t('settings.tags.emptyTitle')}
            description={t('settings.tags.emptyDescription')}
          />
        ) : (
          <EntityList
            items={items}
            label={t('settings.sections.tags')}
            editLabel={(name) => t('settings.tags.editOf', { name })}
            deleteLabel={(name) => t('settings.tags.deleteOf', { name })}
            onEdit={(tag) => {
              setEditing({ mode: 'edit', tag });
            }}
            onDelete={setDeleting}
          />
        )}
      </SettingsCard>

      <EntityDialog
        // A chave refaz o formulário a cada abertura, já com os valores do item.
        key={editing?.mode === 'edit' ? editing.tag.id : 'new'}
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) closeDialog();
        }}
        title={
          editing?.mode === 'edit' ? t('settings.tags.editTitle') : t('settings.tags.createTitle')
        }
        initial={
          editing?.mode === 'edit'
            ? { name: editing.tag.name, color: editing.tag.color }
            : { name: '', color: null }
        }
        maxNameLength={MAX_TAG_NAME_LENGTH}
        submitLabel={editing?.mode === 'edit' ? t('common.save') : t('settings.tags.create')}
        pending={create.isPending || update.isPending}
        nameError={conflict ? t('settings.tags.duplicate') : undefined}
        onSubmit={submit}
      />

      <ConfirmDelete
        // Ao fechar, a chave muda e o diálogo some já, sem mostrar o título sem nome.
        key={deleting?.id ?? 'none'}
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t('settings.tags.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('settings.tags.deleteDescription')}
        onConfirm={() => {
          if (!deleting) return;
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast({ title: t('settings.tags.deleted') });
            },
            onError: (error) => {
              notifyError(error, t('settings.tags.deleteFailed'));
            },
          });
        }}
      />
    </>
  );
}
