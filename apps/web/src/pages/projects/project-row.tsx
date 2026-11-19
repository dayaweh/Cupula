import type { LifeArea, ProjectCard, ProjectStatus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Card, Progress, cn } from '@cupula/ui';
import { FolderKanban, MapPin, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ProjectCardMenu } from './project-card-menu.tsx';
import { AREA_BY_PALETTE, formatProjectDay, kindLabel, priorityLabel } from './project-format.ts';

/**
 * Linha da lista e do arquivo de Projetos (contrato da fase 6, seções 7.3 e 7.10).
 *
 * No desktop é uma linha; em 360 px os mesmos campos empilham dentro do cartão, sem tabela
 * que force rolagem horizontal. Progresso, atraso e área vêm do servidor; o menu do card é o
 * mesmo do quadro, então "Mover para…" funciona sem ponteiro fino.
 */

export interface ProjectRowProps {
  readonly project: ProjectCard;
  readonly areas: readonly LifeArea[];
  readonly statuses?: readonly ProjectStatus[];
  readonly reopen?: ReactNode;
  readonly onEdit?: (project: ProjectCard) => void;
  readonly canDelete?: boolean;
}

function RowIcon({ icon }: { readonly icon: string | null }) {
  if (icon === null) return <FolderKanban aria-hidden="true" className="size-5" />;
  return (
    <span aria-hidden="true" className="truncate text-lg leading-none">
      {icon}
    </span>
  );
}

export function ProjectRow({
  project,
  areas,
  statuses,
  reopen,
  onEdit,
  canDelete = false,
}: ProjectRowProps) {
  const t = useT();
  const area = areas.find((item) => item.id === project.lifeAreaId);

  return (
    <Card
      padding="md"
      data-area={AREA_BY_PALETTE[project.palette]}
      className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
    >
      <div className="grid min-w-0 gap-1">
        <div className="flex min-w-0 items-start gap-2.5">
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
            <RowIcon icon={project.icon} />
          </span>
          <div className="grid min-w-0 flex-1 gap-0.5">
            <Link
              to={`/projetos/${project.id}`}
              className="font-display text-lg leading-snug font-medium text-ink underline-offset-4 hover:underline"
            >
              <bdi>{project.name}</bdi>
            </Link>
            <p className="text-sm text-ink-3">
              <bdi>{project.status.name}</bdi>
              {' — '}
              {kindLabel(t, project.status.kind)}
              {' · '}
              {t('projetos.card.priority', {
                priority: priorityLabel(t, project.priority),
              })}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
          {project.dueDay === null ? null : (
            <span
              className={cn(
                'inline-flex items-center gap-1',
                project.isOverdue ? 'font-medium text-danger-ink' : undefined,
              )}
            >
              {project.isOverdue ? <TriangleAlert aria-hidden="true" className="size-3.5" /> : null}
              <span>{t('projetos.card.due', { day: formatProjectDay(project.dueDay) })}</span>
              {project.isOverdue ? <span>{t('projetos.card.overdue')}</span> : null}
            </span>
          )}
          {area === undefined ? null : (
            <span className="inline-flex min-w-0 items-center gap-1">
              <MapPin aria-hidden="true" className="size-3.5 shrink-0 text-ink-3" />
              <bdi className="truncate">{area.name}</bdi>
            </span>
          )}
          <span>{t('projetos.card.tasksOpen', { count: project.tasksOpen })}</span>
        </div>
      </div>

      <div className="flex items-center gap-3 sm:grid sm:w-44 sm:gap-1.5">
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="text-ink-2">
              {t('projetos.card.percent', { percent: project.progress.percent })}
            </span>
          </div>
          <Progress
            value={project.progress.percent}
            label={t('projetos.card.progress', { name: project.name })}
            size="sm"
          />
        </div>
        {reopen ??
          (statuses === undefined ? null : (
            <ProjectCardMenu
              project={project}
              statuses={statuses}
              canDelete={canDelete}
              {...(onEdit === undefined ? {} : { onEdit })}
            />
          ))}
      </div>
    </Card>
  );
}
