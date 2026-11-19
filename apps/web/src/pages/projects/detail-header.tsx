import type { CupolaRole, LifeArea, ProjectDetail, ProjectStatus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Progress, Select, useToast } from '@cupula/ui';
import { ArrowLeft, FolderKanban, MapPin, TriangleAlert, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useSetProjectArea, useUpdateProject } from '../../api/projects-hooks.ts';
import { DetailManualProgress } from './detail-manual-progress.tsx';
import { DETAIL_AREA_BY_PALETTE, DETAIL_PRIORITY_KEY, formatDetailDay } from './detail-format.ts';
import { ProjectDeleteDialog } from './project-delete.tsx';

/**
 * Cabeçalho do detalhe do projeto (contrato da fase 6, seções 2.2, 2.3, 2.5 e 7.4).
 *
 * Ícone/cor, nome, cúpula, status, prioridade, datas, a área de quem vê, o progresso e o
 * controle manual quando não há tarefa contável. O status muda pelo seletor "Mover para…"
 * (o mesmo caminho de teclado do quadro); a área é pessoal e qualquer papel pode trocar a
 * sua, inclusive o leitor. Cor sempre com texto: atraso leva ícone e a palavra "Atrasado".
 */

export interface DetailHeaderProps {
  readonly project: ProjectDetail;
  readonly cupolaName: string | null;
  readonly role: CupolaRole;
  readonly statuses: readonly ProjectStatus[];
  readonly areas: readonly LifeArea[];
}

const ROLE_KEY = {
  owner: 'projetos.detail.role.owner',
  editor: 'projetos.detail.role.editor',
  viewer: 'projetos.detail.role.viewer',
} as const;

export function DetailHeader({ project, cupolaName, role, statuses, areas }: DetailHeaderProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateProject();
  const setArea = useSetProjectArea();
  const [announcement, setAnnouncement] = useState('');
  const [deleting, setDeleting] = useState(false);
  const navigate = useNavigate();

  const canEdit = role !== 'viewer';
  const area = areas.find((item) => item.id === project.lifeAreaId);

  const changeStatus = (statusId: string) => {
    const status = statuses.find((item) => item.id === statusId);
    if (status === undefined || status.id === project.status.id) return;
    update.mutate(
      { id: project.id, input: { baseRevision: project.revision, statusId: status.id } },
      {
        onSuccess: () => {
          setAnnouncement(t('projetos.detail.statusChanged', { status: status.name }));
        },
        onError: (error) => {
          notifyError(error, t('projetos.detail.statusFailed'));
        },
      },
    );
  };

  const changeArea = (lifeAreaId: string) => {
    setArea.mutate(
      { id: project.id, input: { lifeAreaId: lifeAreaId.length === 0 ? null : lifeAreaId } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('projetos.detail.areaSaved') });
        },
        onError: (error) => {
          notifyError(error, t('projetos.detail.areaFailed'));
        },
      },
    );
  };

  return (
    <header data-area={DETAIL_AREA_BY_PALETTE[project.palette]} className="grid min-w-0 gap-5">
      <div>
        <Link
          to="/projetos"
          className="inline-flex min-h-9 items-center gap-1.5 text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('projetos.detail.back')}
        </Link>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
          <span className="mt-0.5 inline-grid size-12 shrink-0 place-items-center rounded-lg bg-area-soft text-area-deep">
            {project.icon === null ? (
              <FolderKanban aria-hidden="true" className="size-6" />
            ) : (
              <span aria-hidden="true" className="truncate text-xl leading-none">
                {project.icon}
              </span>
            )}
          </span>
          <div className="grid min-w-0 gap-2">
            <h1 className="font-display text-3xl leading-snug font-normal break-words text-ink sm:text-4xl">
              <bdi>{project.name}</bdi>
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              {cupolaName === null ? null : <Badge tone="outline">{cupolaName}</Badge>}
              <Badge tone="neutral">
                {t('projetos.detail.priority', {
                  priority: t(DETAIL_PRIORITY_KEY[project.priority]),
                })}
              </Badge>
              {project.isOverdue ? (
                <Badge tone="danger">
                  <TriangleAlert aria-hidden="true" />
                  {t('projetos.detail.overdue')}
                </Badge>
              ) : null}
              <Badge tone="area">{t(ROLE_KEY[role])}</Badge>
            </div>
            {project.description === null ? null : (
              <p className="max-w-[62ch] text-base break-words text-pretty text-ink-2">
                <bdi>{project.description}</bdi>
              </p>
            )}
          </div>
        </div>

        <div className="grid w-full max-w-sm gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-lg text-ink tabular-nums">
              {t('projetos.detail.progressPercent', { percent: project.progress.percent })}
            </span>
            <span className="text-sm text-ink-3">
              {project.progress.mode === 'tasks'
                ? t('projetos.detail.progressTasks', {
                    done: project.progress.done,
                    total: project.progress.total,
                  })
                : t('projetos.detail.progressEmpty')}
            </span>
          </div>
          <Progress
            value={project.progress.percent}
            label={t('projetos.detail.progress', { name: project.name })}
          />
          <p className="text-sm text-ink-3 tabular-nums">
            {t('projetos.detail.counters', {
              open: project.tasksOpen,
              done: project.tasksDone,
              cancelled: project.tasksCancelled,
            })}
          </p>
          {project.tasksRecurring === 0 ? null : (
            <p className="text-sm text-ink-3">
              {t('projetos.detail.recurringCount', { count: project.tasksRecurring })}
            </p>
          )}
        </div>
      </div>

      <dl className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('projetos.detail.status')}</dt>
          <dd>
            <Select
              aria-label={t('projetos.detail.statusMenu')}
              value={project.status.id}
              disabled={!canEdit || update.isPending}
              onChange={(event) => {
                changeStatus(event.target.value);
              }}
            >
              {statuses.map((status) => (
                <option key={status.id} value={status.id}>
                  {status.name}
                </option>
              ))}
            </Select>
          </dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('projetos.detail.startDay')}</dt>
          <dd className="text-md text-ink tabular-nums">
            {project.startDay === null ? '—' : formatDetailDay(project.startDay)}
          </dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('projetos.detail.dueDay')}</dt>
          <dd
            className={
              project.isOverdue
                ? 'inline-flex items-center gap-1 text-md font-medium text-danger-ink tabular-nums'
                : 'text-md text-ink tabular-nums'
            }
          >
            {project.isOverdue ? <TriangleAlert aria-hidden="true" className="size-4" /> : null}
            {project.dueDay === null ? t('projetos.detail.noDue') : formatDetailDay(project.dueDay)}
          </dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('projetos.detail.areaTitle')}</dt>
          <dd className="grid gap-1">
            <Select
              aria-label={t('projetos.detail.areaLabel')}
              value={project.lifeAreaId ?? ''}
              disabled={setArea.isPending}
              onChange={(event) => {
                changeArea(event.target.value);
              }}
            >
              <option value="">{t('projetos.detail.noArea')}</option>
              {areas.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </Select>
            <span className="inline-flex min-w-0 items-center gap-1 text-sm text-ink-3">
              <MapPin aria-hidden="true" className="size-3.5 shrink-0" />
              {area === undefined ? t('projetos.detail.areaHint') : <bdi>{area.name}</bdi>}
            </span>
          </dd>
        </div>
      </dl>

      {role === 'viewer' ? (
        <p className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">
          {t('projetos.detail.readOnly')}
        </p>
      ) : null}

      {role === 'owner' ? (
        <div className="flex justify-end">
          <Button
            variant="ghost"
            className="text-danger-ink max-sm:min-h-11"
            iconStart={<Trash2 aria-hidden="true" />}
            onClick={() => {
              setDeleting(true);
            }}
          >
            {t('projetosAjustes.delete')}
          </Button>
        </div>
      ) : null}

      <ProjectDeleteDialog
        open={deleting}
        projectId={project.id}
        projectName={project.name}
        onOpenChange={setDeleting}
        onDeleted={() => {
          void navigate('/projetos');
        }}
      />

      <DetailManualProgress project={project} canEdit={canEdit} />
    </header>
  );
}
