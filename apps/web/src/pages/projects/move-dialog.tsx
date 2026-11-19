import type { ProjectCard, ProjectStatus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@cupula/ui';
import { ArrowRight } from 'lucide-react';
import { kindLabel } from './project-format.ts';
import { useMoveProject } from './project-move.ts';

/**
 * "Mover para…" do card (contrato da fase 6, seções 7.2 e 7.10).
 *
 * É o caminho de teclado e de leitor de tela para mudar o status, sem depender de arrastar:
 * o diálogo prende o foco, lista os status permitidos e anuncia o resultado no `aria-live` da
 * tela. O tipo do status vai junto do nome para a pessoa saber o efeito da mudança.
 */

export interface MoveProjectDialogProps {
  readonly project: ProjectCard | null;
  readonly statuses: readonly ProjectStatus[];
  readonly onOpenChange: (open: boolean) => void;
  /** Entram só estes tipos; o arquivo usa para reabrir sem voltar ao cancelado. */
  readonly allowedKinds?: readonly ProjectStatus['kind'][];
  readonly title?: string;
  readonly description?: string;
  readonly successTitle?: string;
}

export function MoveProjectDialog({
  project,
  statuses,
  onOpenChange,
  allowedKinds,
  title,
  description,
  successTitle,
}: MoveProjectDialogProps) {
  const t = useT();
  const move = useMoveProject();
  const options = statuses.filter(
    (status) =>
      project !== null &&
      status.id !== project.status.id &&
      (allowedKinds === undefined || allowedKinds.includes(status.kind)),
  );

  return (
    <Dialog
      open={project !== null}
      onOpenChange={(open) => {
        if (!open) onOpenChange(false);
      }}
    >
      <DialogContent closeLabel={t('projetos.move.cancel')}>
        <DialogHeader>
          <DialogTitle>{title ?? t('projetos.move.title')}</DialogTitle>
          <DialogDescription>
            {project === null
              ? ''
              : (description ?? t('projetos.move.description', { name: project.name }))}
          </DialogDescription>
        </DialogHeader>
        {project === null ? null : (
          <p className="text-sm text-ink-3">
            {t('projetos.move.current', { status: project.status.name })}
          </p>
        )}
        {options.length === 0 ? (
          <p className="text-sm text-ink-2">{t('projetos.move.noStatuses')}</p>
        ) : (
          <ul className="grid gap-1">
            {options.map((status) => (
              <li key={status.id}>
                <button
                  type="button"
                  aria-label={status.name}
                  onClick={() => {
                    if (project === null) return;
                    move({
                      project,
                      status,
                      ...(successTitle === undefined ? {} : { successTitle }),
                      onMoved: () => {
                        onOpenChange(false);
                      },
                    });
                  }}
                  className="flex min-h-11 w-full items-center gap-2 rounded-md border border-line bg-surface px-3 py-2 text-left text-md text-ink hover:border-line-strong hover:bg-surface-2"
                >
                  <ArrowRight aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <bdi className="min-w-0 flex-1 truncate">{status.name}</bdi>
                  <span className="shrink-0 text-sm text-ink-3">{kindLabel(t, status.kind)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}
