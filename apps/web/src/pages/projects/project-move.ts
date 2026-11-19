import type { ProjectCard, ProjectStatus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useToast } from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useUpdateProject } from '../../api/projects-hooks.ts';
import { undoProjectUpdate } from './project-undo.ts';

/**
 * Mover um projeto de status (contrato da fase 6, seções 2.3 e 7.2).
 *
 * O `PATCH` leva `baseRevision` e o `statusId`; o servidor recalcula `closed_at` quando o tipo
 * muda (2.3). A tela oferece "Desfazer" por 5 s, e o desfazer chama a atividade — nunca uma
 * segunda gravação que perderia o retrato. O `onOptimistic` deixa o quadro responder na hora;
 * `onError` devolve o retrato anterior quando o servidor recusa.
 */

export interface MoveProjectOptions {
  readonly project: ProjectCard;
  readonly status: ProjectStatus;
  readonly onMoved?: (status: ProjectStatus) => void;
  readonly onOptimistic?: () => void;
  readonly onError?: () => void;
  /** Título do aviso; o arquivo usa "Projeto reaberto" em vez de "movido". */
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
