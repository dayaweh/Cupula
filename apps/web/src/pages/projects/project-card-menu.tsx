import type { ProjectCard, ProjectStatus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
} from '@cupula/ui';
import { ArrowRight, MoreHorizontal, Pencil } from 'lucide-react';
import { useState } from 'react';
import { MoveProjectDialog } from './move-dialog.tsx';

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
}

export function ProjectCardMenu({ project, statuses, allowedKinds, onEdit }: ProjectCardMenuProps) {
  const t = useT();
  const [moving, setMoving] = useState(false);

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
    </>
  );
}
