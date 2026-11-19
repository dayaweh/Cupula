import { useT } from '@cupula/i18n/react';
import { Card, CardHeader, CardTitle, Progress } from '@cupula/ui';
import { FolderKanban } from 'lucide-react';
import { Link } from 'react-router';
import { useProjectOverview } from '../../api/projects-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { AREA_BY_PALETTE, formatProjectDay } from '../projects/project-format.ts';

/*
 * Cartão "Projetos" da Início (contrato da fase 6, seções 2.9/I6 e 7.9).
 *
 * O overview do servidor já traz os três projetos ativos e os prazos/marcos dos próximos 30
 * dias; a tela só mostra. Cada item leva ao detalhe do projeto.
 */

export function TodayProjects() {
  const t = useT();
  const overview = useProjectOverview();
  const data = overview.data;

  if (data !== undefined && data.active.length === 0 && data.upcoming.length === 0) return null;

  return (
    <Card
      padding="lg"
      role="region"
      aria-labelledby="inicio-projetos-titulo"
      data-area="projects"
      className="grid gap-3"
    >
      <CardHeader className="mb-0">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep"
        >
          <FolderKanban className="size-5" />
        </span>
        <CardTitle id="inicio-projetos-titulo">{t('projetos.pages.title')}</CardTitle>
      </CardHeader>

      {overview.isPending ? (
        <LoadingRows label={t('projetosInicio.loading')} rows={2} />
      ) : overview.isError ? (
        <LoadError
          size="sm"
          title={t('projetosInicio.errorTitle')}
          error={overview.error}
          onRetry={() => {
            void overview.refetch();
          }}
        />
      ) : data === undefined ? null : (
        <>
          {data.active.length === 0 ? null : (
            <section aria-labelledby="inicio-projetos-ativos" className="grid gap-2">
              <h3 id="inicio-projetos-ativos" className="text-sm font-medium text-ink-2">
                {t('projetosInicio.activeTitle')}
              </h3>
              <ul className="grid gap-2">
                {data.active.map((project) => (
                  <li
                    key={project.id}
                    data-area={AREA_BY_PALETTE[project.palette]}
                    className="grid min-w-0 gap-1.5 rounded-md border border-line p-3"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="grid size-7 shrink-0 place-items-center rounded-sm bg-area-soft text-area-deep">
                        {project.icon === null ? (
                          <FolderKanban aria-hidden="true" className="size-4" />
                        ) : (
                          <span aria-hidden="true" className="truncate text-base leading-none">
                            {project.icon}
                          </span>
                        )}
                      </span>
                      <Link
                        to={`/projetos/${project.id}`}
                        className="min-w-0 flex-1 truncate text-sm font-medium text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                      >
                        <bdi>{project.name}</bdi>
                      </Link>
                      <span className="shrink-0 text-sm tabular-nums text-ink-2">
                        {t('projetos.card.percent', { percent: project.progress.percent })}
                      </span>
                    </div>
                    <Progress
                      value={project.progress.percent}
                      label={t('projetos.card.progress', { name: project.name })}
                      size="sm"
                    />
                    <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-3">
                      {project.dueDay === null ? (
                        <span>{t('projetos.card.noDue')}</span>
                      ) : (
                        <span
                          className={
                            project.isOverdue ? 'font-medium text-danger-ink' : 'text-ink-2'
                          }
                        >
                          {t('projetos.card.due', { day: formatProjectDay(project.dueDay) })}
                          {project.isOverdue ? ` — ${t('projetos.card.overdue')}` : null}
                        </span>
                      )}
                      <span>{t('projetos.card.tasksOpen', { count: project.tasksOpen })}</span>
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.upcoming.length === 0 ? null : (
            <section aria-labelledby="inicio-projetos-prazos" className="grid gap-2">
              <h3 id="inicio-projetos-prazos" className="text-sm font-medium text-ink-2">
                {t('projetosInicio.upcomingTitle')}
              </h3>
              <ul className="grid gap-1.5">
                {data.upcoming.map((item) => (
                  <li
                    key={`${item.kind}-${item.milestoneId ?? item.projectId}`}
                    data-area={AREA_BY_PALETTE[item.palette]}
                    className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm"
                  >
                    <span className="shrink-0 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-ink-2">
                      {item.kind === 'milestone'
                        ? t('projetosInicio.milestone')
                        : t('projetosInicio.deadline')}
                    </span>
                    <Link
                      to={`/projetos/${item.projectId}`}
                      className="min-w-0 flex-1 truncate text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                    >
                      <bdi>
                        {item.kind === 'milestone'
                          ? t('projetosInicio.upcomingItem', {
                              project: item.projectName,
                              title: item.title,
                            })
                          : item.projectName}
                      </bdi>
                    </Link>
                    <span className="shrink-0 text-ink-3 tabular-nums">
                      {formatProjectDay(item.day)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {data === undefined ? null : (
        <p>
          <Link
            to="/projetos"
            className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {t('projetosInicio.seeAll')}
          </Link>
        </p>
      )}
    </Card>
  );
}
