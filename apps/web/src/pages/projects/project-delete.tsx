import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  useToast,
} from '@cupula/ui';
import { useT } from '@cupula/i18n/react';
import { useQueryClient } from '@tanstack/react-query';
import { useErrorToast } from '../../api/feedback.ts';
import { useDeleteProject } from '../../api/projects-hooks.ts';
import { undoProjectDelete } from './project-undo.ts';

export interface ProjectDeleteDialogProps {
  readonly open: boolean;
  readonly projectId: string;
  readonly projectName: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly onDeleted?: (() => void) | undefined;
}

export function ProjectDeleteDialog({
  open,
  projectId,
  projectName,
  onOpenChange,
  onDeleted,
}: ProjectDeleteDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const remove = useDeleteProject();
  const client = useQueryClient();

  const confirm = () => {
    remove.mutate(projectId, {
      onSuccess: () => {
        onOpenChange(false);
        onDeleted?.();
        toast({
          tone: 'neutral',
          title: t('projetosAjustes.deleted'),
          description: projectName,
          action: {
            label: t('projetos.move.undo'),
            altText: t('projetos.move.undoAlt', { name: projectName }),
            onClick: () => {
              void (async () => {
                try {
                  const restored = await undoProjectDelete(projectId);
                  if (!restored) {
                    toast({ tone: 'danger', title: t('projetosAjustes.undoFailed') });
                    return;
                  }
                  await client.invalidateQueries();
                  toast({ tone: 'success', title: t('projetosAjustes.undone') });
                } catch (error) {
                  notifyError(error, t('projetosAjustes.undoFailed'));
                }
              })();
            },
          },
        });
      },
      onError: (error) => {
        notifyError(error, t('projetosAjustes.deleteFailed'));
      },
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-lg:[&_button]:min-h-12">
        <AlertDialogTitle>{t('projetosAjustes.deleteTitle')}</AlertDialogTitle>
        <AlertDialogDescription>
          <bdi>{t('projetosAjustes.deleteDescription', { name: projectName })}</bdi>
        </AlertDialogDescription>
        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel asChild>
            <Button variant="secondary">{t('common.cancel')}</Button>
          </AlertDialogCancel>
          <Button variant="danger" loading={remove.isPending} onClick={confirm}>
            {t('projetosAjustes.deleteConfirm')}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
