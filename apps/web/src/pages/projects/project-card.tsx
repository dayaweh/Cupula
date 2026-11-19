import type { LifeArea, ProjectCard } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Card, Progress, cn } from '@cupula/ui';
import { FolderKanban, MapPin, Repeat2, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { AREA_BY_PALETTE, formatProjectDay, priorityLabel } from './project-format.ts';

/**
 * Card do projeto (contrato da fase 6, seções 2.5 e 7.2).
 *
 * O servidor manda `progress`, `tasksOpen`, `tasksRecurring` e `isOverdue`; a tela não soma
 * tarefas nem recalcula percentual. Cor sempre com texto: o atraso leva ícone e a palavra
 * "Atrasado", a recorrente leva o selo "recorrente" e a área aparece pelo nome.
 */

export interface ProjectCardItemProps {
  readonly project: ProjectCard;
  readonly areas: readonly LifeArea[];
  /** Rótulo do menu do card; o "Mover para…" entra quando a tela oferece os status. */
  readonly menu?: (project: ProjectCard) => ReactNode;
  readonly dragging?: boolean;
}

function ProjectIcon({ icon }: { readonly icon: string | null }) {
  if (icon === null) return <FolderKanban aria-hidden="true" className="size-5" />;
  // O contrato aceita emoji ou nome curto de ícone (2.2); a tela mostra o texto recebido.
  return (
    <span aria-hidden="true" className="truncate text-lg leading-none">
      {icon}
    </span>
  );
}

export function ProjectCardItem({ project, areas, menu, dragging = false }: ProjectCardItemProps) {
  const t = useT();
  const area = areas.find((item) => item.id === project.lifeAreaId);

  return (
    <Card
      padding="md"
      variant="surface"
      data-area={AREA_BY_PALETTE[project.palette]}
      className={cn('grid gap-3', dragging && 'opacity-50')}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <ProjectIcon icon={project.icon} />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <Link
            to={`/projetos/${project.id}`}
            className="font-display text-lg leading-snug font-medium text-ink underline-offset-4 hover:underline"
          >
            <bdi>{project.name}</bdi>
          </Link>
          <p className="text-sm text-ink-3">
            {t('projetos.card.priority', {
              priority: priorityLabel(t, project.priority),
            })}
          </p>
        </div>
        {menu?.(project)}
      </div>

      <div className="grid gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm text-ink-2">
            {t('projetos.card.percent', { percent: project.progress.percent })}
          </span>
          <span className="text-sm text-ink-3">
            {t('projetos.card.tasksOpen', { count: project.tasksOpen })}
          </span>
        </div>
        <Progress
          value={project.progress.percent}
          label={t('projetos.card.progress', { name: project.name })}
          size="sm"
        />
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
        {project.dueDay === null ? (
          <span className="text-ink-3">{t('projetos.card.noDue')}</span>
        ) : (
          <span
            className={cn(
              'inline-flex items-center gap-1',
              project.isOverdue ? 'font-medium text-danger-ink' : 'text-ink-2',
            )}
          >
            {project.isOverdue ? <TriangleAlert aria-hidden="true" className="size-3.5" /> : null}
            <span>{t('projetos.card.due', { day: formatProjectDay(project.dueDay) })}</span>
            {project.isOverdue ? <span>{t('projetos.card.overdue')}</span> : null}
          </span>
        )}
        {area === undefined ? null : (
          <span className="inline-flex min-w-0 items-center gap-1 text-ink-2">
            <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-ink-3" />
            <bdi className="truncate">{area.name}</bdi>
          </span>
        )}
        {project.tasksRecurring === 0 ? null : (
          <Badge tone="info" size="sm" shape="pill">
            <Repeat2 aria-hidden="true" />
            {t('projetos.card.recurring', { count: project.tasksRecurring })}
          </Badge>
        )}
      </div>
    </Card>
  );
}
