import type { ProjectCard, ProjectStatus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
} from '@cupula/ui';
import { ArrowRight, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { MoveProjectDialog } from './move-dialog.tsx';
import { ProjectDeleteDialog } from './project-delete.tsx';

/**
 * Menu do card do projeto (contrato da fase 6, seções 7.2 e 7.10): o mesmo destino para
 * ponteiro, teclado e leitor de tela. O quadro e a lista compartilham este menu, e o diálogo
 * "Mover para…" é o caminho sem arrastar.
 */

export interface ProjectCardMenuProps {
  readonly project: ProjectCard;
  /** Todos os status da cúpula, inclusive o cancelado (mover para o arquivo). */
  readonly statuses: readonly ProjectStatus[];
  readonly allowedKinds?: readonly ProjectStatus['kind'][];
  readonly onEdit?: (project: ProjectCard) => void;
  /** Só o dono da cúpula apaga projeto (2.1); o menu nem oferece para os outros papéis. */
  readonly canDelete?: boolean;
}

export function ProjectCardMenu({
  project,
  statuses,
  allowedKinds,
  onEdit,
  canDelete = false,
}: ProjectCardMenuProps) {
  const t = useT();
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            label={t('projetos.card.menu', { name: project.name })}
            size="sm"
            className="max-sm:min-h-11"
          >
            <MoreHorizontal aria-hidden="true" />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" size="sm">
          {onEdit === undefined ? null : (
            <DropdownMenuItem
              onSelect={() => {
                onEdit(project);
              }}
            >
              <Pencil aria-hidden="true" />
              {t('projetos.card.edit')}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onSelect={() => {
              setMoving(true);
            }}
          >
            <ArrowRight aria-hidden="true" />
            {t('projetos.card.moveTo')}
          </DropdownMenuItem>
          {canDelete ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                tone="danger"
                onSelect={() => {
                  setDeleting(true);
                }}
              >
                <Trash2 aria-hidden="true" />
                {t('projetosAjustes.delete')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <MoveProjectDialog
        project={moving ? project : null}
        statuses={statuses}
        {...(allowedKinds === undefined ? {} : { allowedKinds })}
        onOpenChange={(open) => {
          if (!open) setMoving(false);
        }}
      />
      <ProjectDeleteDialog
        open={deleting}
        projectId={project.id}
        projectName={project.name}
        onOpenChange={setDeleting}
      />
    </>
  );
}
