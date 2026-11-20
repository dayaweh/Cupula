import type { ProjectCard, ProjectStatus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useToast } from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useUpdateProject } from '../../api/projects-hooks.ts';
import { undoProjectUpdate } from './project-undo.ts';

export interface MoveProjectOptions {
  readonly project: ProjectCard;
  readonly status: ProjectStatus;
  readonly onMoved?: (status: ProjectStatus) => void;
  readonly onOptimistic?: () => void;
  readonly onError?: () => void;
  readonly successTitle?: string;
}

export type MoveProject = (options: MoveProjectOptions) => void;

export function useMoveProject(): MoveProject {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateProject();
  const client = useQueryClient();

  return useCallback<MoveProject>(
    (options) => {
      options.onOptimistic?.();
      update.mutate(
        {
          id: options.project.id,
          input: { baseRevision: options.project.revision, statusId: options.status.id },
        },
        {
          onSuccess: () => {
            options.onMoved?.(options.status);
            toast({
              tone: 'success',
              title:
                options.successTitle ?? t('projetos.move.moved', { status: options.status.name }),
              action: {
                label: t('projetos.move.undo'),
                altText: t('projetos.move.undoAlt', { name: options.project.name }),
                onClick: () => {
                  void (async () => {
                    try {
                      const restored = await undoProjectUpdate(options.project.id);
                      if (!restored) {
                        toast({ tone: 'danger', title: t('projetos.move.undoFailed') });
                        return;
                      }
                      await client.invalidateQueries();
                      toast({ tone: 'success', title: t('projetos.move.undone') });
                    } catch (error) {
                      notifyError(error, t('projetos.move.undoFailed'));
                    }
                  })();
                },
              },
            });
          },
          onError: (error) => {
            options.onError?.();
            notifyError(error, t('projetos.move.moveFailed'));
          },
        },
      );
    },
    [client, notifyError, t, toast, update],
  );
}
