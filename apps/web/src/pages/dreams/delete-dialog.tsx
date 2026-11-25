import type { Dream } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useDeleteDream, useDreamImpact } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { undoLatestActivity } from './dream-undo.ts';

export interface DeleteDreamDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly dream: Dream;
  readonly onDeleted?: () => void;
}

export function DeleteDreamDialog({
  open,
  onOpenChange,
  dream,
  onDeleted,
}: DeleteDreamDialogProps) {
  const t = useT();
  const remove = useDeleteDream();
  const impact = useDreamImpact(dream.id, open);
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const client = useQueryClient();

  const confirm = () => {
    remove.mutate(dream.id, {
      onSuccess: () => {
        onOpenChange(false);
        onDeleted?.();
        toast({
          tone: 'neutral',
          title: t('dreams.delete.deleted'),
          description: dream.title,
          action: {
            label: t('dreams.delete.undo'),
            altText: t('dreams.delete.undoAlt', { title: dream.title }),
            onClick: () => {
              void (async () => {
                try {
                  const restored = await undoLatestActivity(['dream_delete'], dream.id);
                  if (!restored) {
                    toast({ tone: 'danger', title: t('dreams.delete.undoFailed') });
                    return;
                  }
                  await client.invalidateQueries();
                  toast({ tone: 'success', title: t('dreams.delete.undone') });
                } catch (error) {
                  notifyError(error, t('dreams.delete.undoFailed'));
                }
              })();
            },
          },
        });
      },
      onError: (error) => {
        notifyError(error, t('dreams.delete.failed'));
      },
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogTitle>{t('dreams.delete.title', { title: dream.title })}</AlertDialogTitle>
        <AlertDialogDescription>{t('dreams.delete.intro')}</AlertDialogDescription>
        {impact.isPending ? (
          <p role="status" className="text-sm text-ink-3">
            {t('dreams.delete.loadingImpact')}
          </p>
        ) : impact.isError ? (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {t('dreams.delete.impactFailed')}
          </p>
        ) : impact.data.boards + impact.data.links + impact.data.mentions === 0 ? (
          <p className="text-sm text-ink-2">{t('dreams.delete.noImpact')}</p>
        ) : (
          <ul className="grid gap-1.5 text-sm text-ink-2">
            {impact.data.boards === 0 ? null : (
              <li>{t('dreams.delete.boards', { count: impact.data.boards })}</li>
            )}
            {impact.data.links === 0 ? null : (
              <li>{t('dreams.delete.links', { count: impact.data.links })}</li>
            )}
            {impact.data.mentions === 0 ? null : (
              <li>{t('dreams.delete.mentions', { count: impact.data.mentions })}</li>
            )}
          </ul>
        )}
        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel asChild>
            <Button variant="secondary">{t('common.cancel')}</Button>
          </AlertDialogCancel>
          <Button
            variant="danger"
            loading={remove.isPending}
            disabled={impact.isPending}
            onClick={confirm}
          >
            {t('dreams.delete.confirm')}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
