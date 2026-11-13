import { LIMITS, type LifeArea } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState, useToast } from '@cupula/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreateLifeArea,
  useDeleteLifeArea,
  useLifeAreas,
  useReorderLifeAreas,
  useUpdateLifeArea,
} from '../../api/hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import {
  ConfirmDelete,
  EntityDialog,
  EntityList,
  SettingsCard,
  type EntityValues,
} from './parts.tsx';

type Editing = { mode: 'create' } | { mode: 'edit'; area: LifeArea };

export function LifeAreasSection() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const areas = useLifeAreas();
  const create = useCreateLifeArea();
  const update = useUpdateLifeArea();
  const remove = useDeleteLifeArea();
  const reorder = useReorderLifeAreas();
  const [editing, setEditing] = useState<Editing | null>(null);
  const [deleting, setDeleting] = useState<LifeArea | null>(null);

  const items = [...(areas.data?.items ?? [])].sort(
    (a, b) => a.position - b.position || a.createdAt - b.createdAt,
  );

  const submit = (values: EntityValues) => {
    const onError = (error: unknown) => {
      notifyError(error, t('settings.areas.saveFailed'));
    };
    if (editing?.mode === 'edit') {
      update.mutate(
        { id: editing.area.id, input: values },
        {
          onSuccess: () => {
            setEditing(null);
            toast({ tone: 'success', title: t('settings.areas.saved') });
          },
          onError,
        },
      );
      return;
    }
    create.mutate(
      // A área nova entra no fim da lista.
      { ...values, position: items.length },
      {
        onSuccess: () => {
          setEditing(null);
          toast({ tone: 'success', title: t('settings.areas.created') });
        },
        onError,
      },
    );
  };

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    const moved = items[index];
    const other = items[target];
    if (!moved || !other) return;
    const next = [...items];
    next[index] = other;
    next[target] = moved;
    reorder.mutate(
      next.map((area) => ({ id: area.id, position: area.position })),
      {
        onError: (error) => {
          notifyError(error, t('settings.areas.moveFailed'));
        },
      },
    );
  };

  return (
    <>
      <SettingsCard
        description={t('settings.areas.description')}
        action={
          <Button
            iconStart={<Plus aria-hidden="true" />}
            onClick={() => {
              setEditing({ mode: 'create' });
            }}
          >
            {t('settings.areas.create')}
          </Button>
        }
      >
        {areas.isPending ? (
          <LoadingRows label={t('settings.areas.loading')} />
        ) : areas.isError ? (
          <LoadError
            size="sm"
            title={t('errors.loadTitle')}
            error={areas.error}
            onRetry={() => {
              void areas.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            size="sm"
            title={t('settings.areas.emptyTitle')}
            description={t('settings.areas.emptyDescription')}
          />
        ) : (
          <EntityList
            items={items}
            label={t('settings.sections.areas')}
            editLabel={(name) => t('settings.areas.editOf', { name })}
            deleteLabel={(name) => t('settings.areas.deleteOf', { name })}
            onEdit={(area) => {
              setEditing({ mode: 'edit', area });
            }}
            onDelete={setDeleting}
            move={{
              upLabel: (name) => t('settings.areas.moveUp', { name }),
              downLabel: (name) => t('settings.areas.moveDown', { name }),
              onMove: move,
              disabled: reorder.isPending || areas.isFetching,
            }}
          />
        )}
      </SettingsCard>

      <EntityDialog
        key={editing?.mode === 'edit' ? editing.area.id : 'new'}
        open={editing !== null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        title={
          editing?.mode === 'edit' ? t('settings.areas.editTitle') : t('settings.areas.createTitle')
        }
        initial={
          editing?.mode === 'edit'
            ? { name: editing.area.name, color: editing.area.color }
            : { name: '', color: null }
        }
        maxNameLength={LIMITS.name}
        submitLabel={editing?.mode === 'edit' ? t('common.save') : t('settings.areas.create')}
        pending={create.isPending || update.isPending}
        onSubmit={submit}
      />

      <ConfirmDelete
        key={deleting?.id ?? 'none'}
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
        title={t('settings.areas.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('settings.areas.deleteDescription')}
        onConfirm={() => {
          if (!deleting) return;
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast({ title: t('settings.areas.deleted') });
            },
            onError: (error) => {
              notifyError(error, t('settings.areas.deleteFailed'));
            },
          });
        }}
      />
    </>
  );
}
