import type { Goal, GoalProgress, GoalStatus } from '@cupula/contracts';
import { formatCurrency, formatNumber, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  LineChart,
  Progress,
  ProgressRing,
  useToast,
  type LineSeries,
} from '@cupula/ui';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Link2,
  Pencil,
  Target,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useErrorToast } from '../../api/feedback.ts';
import { isGoalConflict } from '../../api/goals.ts';
import {
  useArchiveGoal,
  useCompleteGoal,
  useDeleteGoal,
  useGoal,
  useGoalProgress,
  useReopenGoal,
  useUnarchiveGoal,
  useUpdateGoal,
} from '../../api/goals-hooks.ts';
import { useHabits } from '../../api/habits-hooks.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { accountKindLabel } from '../finance/finance-labels.ts';
import { GoalCheckins } from './goal-checkins.tsx';
import { useGoalFinanceAccounts } from './goal-finance-accounts.ts';
import { GoalForm } from './goal-form.tsx';
import { GoalMilestones } from './goal-milestones.tsx';
import {
  GoalStatusBadge,
  dayOrdinal,
  dayText,
  goalFinanceMetricText,
  goalKindText,
  goalMetricText,
  goalSourceText,
  goalValueText,
  ordinalDayText,
  percentText,
} from './goal-status.tsx';
import { undoGoalDeletion } from './goal-undo.ts';

/**
 * Detalhe da meta (contrato da fase 4, seções 2.6, 4.1, 4.3, 7.1 e 7.5).
 *
 * A tela mostra o gráfico **real × ritmo ideal** (`LineChart`, reta tracejada), o percentual,
 * a projeção da data de chegada ("sem projeção" quando não há velocidade positiva), o status
 * e o corpo que depende do tipo: registros de progresso (`manual`), marcos (`milestones`) ou
 * concluir/reabrir (`boolean`). Meta de hábito aponta para o hábito e não aceita registro
 * manual; com o hábito removido, oferece "converter para manual" (4.3).
 *
 * Todos os números de progresso vêm prontos do servidor; a tela só formata (2.6).
 */

const STATUS_HINTS = {
  on_track: 'goals.goals.detail.statusHint.on_track',
  behind: 'goals.goals.detail.statusHint.behind',
  completed: 'goals.goals.detail.statusHint.completed',
  no_due: 'goals.goals.detail.statusHint.no_due',
} as const satisfies Record<GoalStatus, MessageKey>;

export function GoalDetailPage() {
  const t = useT();
  const params = useParams();
  const goalId = params.goalId ?? '';
  const navigate = useNavigate();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();

  const goalQuery = useGoal(goalId);
  const progressQuery = useGoalProgress(goalId);
  const areas = useLifeAreas();
  const habits = useHabits(true);
  // Contas só quando a meta lê a fonte `finance` (I3); nas outras, nada é buscado.
  const financeAccounts = useGoalFinanceAccounts(goalQuery.data?.source === 'finance');
  const archive = useArchiveGoal();
  const unarchive = useUnarchiveGoal();
  const complete = useCompleteGoal();
  const reopen = useReopenGoal();
  const update = useUpdateGoal();
  const remove = useDeleteGoal();

  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const goal = goalQuery.data ?? null;
  const progress = progressQuery.data ?? null;
  useDocumentTitle(goal?.title ?? t('goals.goals.page.title'));

  const loading = goalQuery.isPending || progressQuery.isPending;
  const failed = goalQuery.isError || progressQuery.isError;

  const retry = () => {
    void goalQuery.refetch();
    void progressQuery.refetch();
  };

  const undoDelete = (id: string) => {
    void (async () => {
      try {
        const restored = await undoGoalDeletion(id);
        if (!restored) {
          toast({ tone: 'danger', title: t('goals.goals.toast.undoFailed') });
          return;
        }
        await client.invalidateQueries();
      } catch (error) {
        notifyError(error, t('goals.goals.toast.undoFailed'));
      }
    })();
  };

  const archiveGoal = (item: Goal) => {
    archive.mutate(item.id, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('goals.goals.toast.archived') });
      },
      onError: (error) => {
        notifyError(error, t('goals.goals.toast.archiveFailed'));
      },
    });
  };

  const unarchiveGoal = (item: Goal) => {
    unarchive.mutate(item.id, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('goals.goals.toast.unarchived') });
      },
      onError: (error) => {
        notifyError(error, t('goals.goals.toast.unarchiveFailed'));
      },
    });
  };

  const toggleComplete = (item: Goal) => {
    const done = item.progress.status === 'completed';
    const mutation = done ? reopen : complete;
    mutation.mutate(item.id, {
      onSuccess: () => {
        toast({
          tone: 'success',
          title: done
            ? t('goals.goals.detail.toggle.reopened')
            : t('goals.goals.detail.toggle.completed'),
        });
      },
      onError: (error) => {
        notifyError(error, t('goals.goals.detail.toggle.failed'));
      },
    });
  };

  /** Converter para manual: o servidor grava o valor atual como primeiro registro (4.3). */
  const convertToManual = (item: Goal) => {
    update.mutate(
      {
        id: item.id,
        input: { baseRevision: item.revision, source: 'manual', habitId: null, habitMetric: null },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('goals.goals.detail.converted') });
        },
        onError: (error) => {
          if (isGoalConflict(error)) {
            toast({ tone: 'warning', title: t('goals.goals.form.conflictTitle') });
            void client.invalidateQueries();
            return;
          }
          notifyError(error, t('goals.goals.detail.convertFailed'));
        },
      },
    );
  };

  const confirmDelete = () => {
    if (goal === null) return;
    const id = goal.id;
    remove.mutate(id, {
      onSuccess: () => {
        setDeleting(false);
        toast({
          tone: 'neutral',
          title: t('goals.goals.toast.deleted'),
          action: {
            label: t('goals.goals.toast.undo'),
            altText: t('goals.goals.toast.undoDescription'),
            onClick: () => {
              undoDelete(id);
            },
          },
        });
        void navigate('/metas/metas');
      },
      onError: (error) => {
        notifyError(error, t('goals.goals.toast.deleteFailed'));
      },
    });
  };

  if (loading) {
    return (
      <div data-area="goals" className="grid gap-8">
        <LoadingRows label={t('goals.goals.detail.loading')} rows={4} />
      </div>
    );
  }

  if (failed || goal === null || progress === null) {
    return (
      <div data-area="goals" className="grid gap-8">
        <LoadError
          title={t('goals.goals.detail.errorTitle')}
          error={goalQuery.error ?? progressQuery.error}
          onRetry={retry}
        />
      </div>
    );
  }

  const areaName =
    goal.lifeAreaId === null
      ? null
      : ((areas.data?.items ?? []).find((area) => area.id === goal.lifeAreaId)?.name ?? null);
  const habit =
    goal.habitId === null
      ? null
      : ((habits.data?.items ?? []).find((item) => item.id === goal.habitId) ?? null);
  /*
   * Contas da meta financeira: a que foi apagada não vem na lista, mas continua no vínculo e
   * aparece como "conta removida" — o aviso explica por que o valor pode ter mudado (2.7).
   */
  const accountItems = financeAccounts.data?.items ?? [];
  const goalAccounts = goal.financeAccountIds.map((id) => ({
    id,
    account: accountItems.find((item) => item.id === id) ?? null,
  }));

  return (
    <div data-area="goals" className="grid min-w-0 gap-8">
      <div>
        <Link
          to="/metas/metas"
          className="inline-flex items-center gap-1.5 text-sm text-ink-2 underline-offset-4 hover:text-ink hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-action focus-visible:outline-none"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          {t('goals.goals.detail.back')}
        </Link>
      </div>

      <header className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
          <span
            data-area="goals"
            aria-hidden="true"
            className="mt-0.5 inline-grid size-12 shrink-0 place-items-center rounded-lg bg-area-soft text-area-deep"
          >
            <Target className="size-6" />
          </span>
          <div className="grid min-w-0 gap-2">
            <h1 className="font-display text-3xl leading-snug font-normal break-words text-ink sm:text-4xl">
              <bdi>{goal.title}</bdi>
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="area">{goalKindText(goal.kind, t)}</Badge>
              <Badge tone="outline">{goalSourceText(goal.source, t)}</Badge>
              {areaName === null ? null : (
                <Badge tone="neutral">
                  <bdi>{areaName}</bdi>
                </Badge>
              )}
              {goal.archivedAt === null ? null : (
                <Badge tone="outline">{t('goals.goals.row.archived')}</Badge>
              )}
              <GoalStatusBadge status={progress.status} />
            </div>
            {goal.description === null ? null : (
              <p className="max-w-[62ch] text-base break-words text-pretty text-ink-2">
                <bdi>{goal.description}</bdi>
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Pencil aria-hidden="true" />}
            onClick={() => {
              setEditing(true);
            }}
          >
            {t('goals.goals.detail.edit')}
          </Button>
          {goal.archivedAt === null ? (
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              iconStart={<Archive aria-hidden="true" />}
              loading={archive.isPending}
              onClick={() => {
                archiveGoal(goal);
              }}
            >
              {t('goals.goals.detail.archive')}
            </Button>
          ) : (
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              iconStart={<ArchiveRestore aria-hidden="true" />}
              loading={unarchive.isPending}
              onClick={() => {
                unarchiveGoal(goal);
              }}
            >
              {t('goals.goals.detail.unarchive')}
            </Button>
          )}
          <Button
            variant="ghost"
            className="text-danger-ink max-sm:min-h-11"
            iconStart={<Trash2 aria-hidden="true" />}
            onClick={() => {
              setDeleting(true);
            }}
          >
            {t('goals.goals.detail.delete')}
          </Button>
        </div>
      </header>

      {goal.habitRemoved ? (
        <section
          role="alert"
          aria-label={t('goals.goals.detail.habitRemoved')}
          className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-4 text-warning-ink sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
          <div className="grid min-w-0 gap-2">
            <p className="text-md font-semibold">{t('goals.goals.detail.habitRemoved')}</p>
            <p className="text-sm break-words text-ink-2">
              {t('goals.goals.detail.habitRemovedDescription')}
            </p>
            <div>
              <Button
                size="sm"
                variant="secondary"
                loading={update.isPending}
                onClick={() => {
                  convertToManual(goal);
                }}
              >
                {t('goals.goals.detail.convert')}
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      {goal.financeAccountWarning ? (
        <section
          role="alert"
          aria-label={t('goals.goals.finance.detail.warning')}
          className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-4 text-warning-ink sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
          <div className="grid min-w-0 gap-2">
            <p className="text-md font-semibold">{t('goals.goals.finance.detail.warning')}</p>
            <p className="text-sm break-words text-ink-2">
              {t('goals.goals.finance.detail.warningDescription')}
            </p>
            <div>
              <Button asChild size="sm" variant="secondary">
                <Link to="/financas/contas">{t('goals.goals.finance.openAccounts')}</Link>
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      <Card padding="md" className="grid min-w-0 gap-5">
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <div className="flex items-center gap-4">
            <ProgressRing
              size="lg"
              tone={progress.status === 'completed' ? 'success' : 'area'}
              value={progress.percent}
              label={t('goals.goals.detail.percentLabel', { title: goal.title })}
            >
              {percentText(progress.percent)}
            </ProgressRing>
            <div className="grid gap-1">
              {goal.kind === 'boolean' ? null : (
                <p className="text-lg text-ink tabular-nums">
                  {goal.kind === 'numeric'
                    ? t('goals.goals.detail.currentOf', {
                        current: goalValueText(progress.currentValue, goal.unit),
                        target: goalValueText(goal.targetValue ?? 0, goal.unit),
                      })
                    : t('goals.goals.milestones.progress', {
                        done: goal.milestones.filter((item) => item.doneAt !== null).length,
                        total: goal.milestones.length,
                      })}
                </p>
              )}
              <GoalStatusBadge status={progress.status} />
            </div>
          </div>

          <dl className="grid min-w-0 flex-1 grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-3">
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3 uppercase">{t('goals.goals.detail.startDay')}</dt>
              <dd className="text-md text-ink tabular-nums">{dayText(goal.startDay)}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs text-ink-3 uppercase">{t('goals.goals.detail.dueDay')}</dt>
              <dd className="text-md text-ink tabular-nums">
                {goal.dueDay === null ? t('goals.goals.detail.noDue') : dayText(goal.dueDay)}
              </dd>
            </div>
            {goal.kind === 'numeric' ? (
              <div className="grid gap-0.5">
                <dt className="text-xs text-ink-3 uppercase">
                  {t('goals.goals.detail.projection')}
                </dt>
                <dd className="text-md text-ink tabular-nums">
                  {progress.projection === null
                    ? t('goals.goals.detail.noProjection')
                    : dayText(progress.projection.day)}
                </dd>
              </div>
            ) : null}
          </dl>
        </div>

        <p className="text-sm text-ink-3">{t(STATUS_HINTS[progress.status])}</p>
        {goal.kind === 'numeric' ? (
          <p className="text-xs text-ink-3">{t('goals.goals.detail.projectionHint')}</p>
        ) : null}

        <Progress
          size="sm"
          tone="area"
          value={progress.percent}
          label={t('goals.goals.detail.percentLabel', { title: goal.title })}
        />

        {goal.kind === 'numeric' ? (
          <div className="min-w-0">
            <ProgressChart goal={goal} progress={progress} />
          </div>
        ) : null}
      </Card>

      {goal.kind === 'boolean' ? (
        <Card padding="md" className="grid gap-3">
          <h2 className="font-display text-xl leading-snug font-medium text-ink">
            {t('goals.goals.detail.booleanTitle')}
          </h2>
          <p className="text-md text-ink-2">
            {progress.status === 'completed'
              ? t('goals.goals.detail.booleanDone')
              : t('goals.goals.detail.booleanPending')}
          </p>
          <div>
            <Button
              variant={progress.status === 'completed' ? 'secondary' : 'primary'}
              loading={complete.isPending || reopen.isPending}
              onClick={() => {
                toggleComplete(goal);
              }}
            >
              {progress.status === 'completed'
                ? t('goals.goals.detail.toggle.reopen')
                : t('goals.goals.detail.toggle.complete')}
            </Button>
          </div>
        </Card>
      ) : null}

      {goal.kind === 'milestones' ? (
        <GoalMilestones goal={goal} milestones={goal.milestones} />
      ) : null}

      {goal.source === 'habit' ? (
        <Card padding="md" className="grid gap-3">
          <h2 className="font-display text-xl leading-snug font-medium text-ink">
            {t('goals.goals.detail.habitTitle')}
          </h2>
          <p className="text-md break-words text-ink-2">
            <bdi>
              {t('goals.goals.detail.sourceHabit', {
                name: habit?.title ?? t('goals.goals.form.habitMissing'),
              })}
            </bdi>
          </p>
          {goal.habitMetric === null ? null : (
            <p className="text-sm text-ink-3">
              {t('goals.goals.detail.metricLine', {
                metric: goalMetricText(goal.habitMetric, t),
              })}
            </p>
          )}
          <p className="text-sm text-ink-3">{t('goals.goals.detail.noManualCheckin')}</p>
          {goal.habitRemoved || goal.habitId === null ? null : (
            <div>
              <Button asChild variant="secondary" size="sm">
                <Link to={`/metas/habitos/${goal.habitId}`}>
                  <Link2 aria-hidden="true" />
                  {t('goals.goals.detail.openHabit')}
                </Link>
              </Button>
            </div>
          )}
        </Card>
      ) : null}

      {goal.source === 'finance' ? (
        <Card padding="md" className="grid gap-3">
          <h2 className="font-display text-xl leading-snug font-medium text-ink">
            {t('goals.goals.finance.detail.title')}
          </h2>
          <p className="text-md break-words text-ink-2">
            {goal.financeMetric === null
              ? t('goals.goals.finance.detail.description')
              : t('goals.goals.finance.detail.descriptionMetric', {
                  metric: goalFinanceMetricText(goal.financeMetric, t),
                })}
          </p>
          {financeAccounts.isPending ? (
            <p role="status" className="text-sm text-ink-3">
              {t('goals.goals.finance.accountsLoading')}
            </p>
          ) : financeAccounts.isError ? (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {t('goals.goals.finance.accountsFailed')}
            </p>
          ) : goalAccounts.length === 0 ? (
            <p className="text-sm text-ink-3">{t('goals.goals.finance.detail.noAccounts')}</p>
          ) : (
            <ul className="grid min-w-0 gap-1.5">
              {goalAccounts.map(({ id, account }) => (
                <li
                  key={id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
                >
                  <span className="min-w-0 break-words text-md text-ink">
                    <bdi>
                      {account === null ? t('goals.goals.finance.accountRemoved') : account.name}
                    </bdi>
                    {account !== null && account.archivedAt !== null ? (
                      <span className="text-sm text-ink-3">
                        {` · ${t('goals.goals.finance.accountArchived')}`}
                      </span>
                    ) : null}
                  </span>
                  <span className="text-sm text-ink-3">
                    {account === null
                      ? '—'
                      : `${accountKindLabel(account.kind, t)} · ${formatCurrency(account.balanceCents)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-sm text-ink-3">{t('goals.goals.finance.detail.noManualCheckin')}</p>
          <div>
            <Button asChild variant="secondary" size="sm">
              <Link to="/financas/contas">
                <Link2 aria-hidden="true" />
                {t('goals.goals.finance.openAccounts')}
              </Link>
            </Button>
          </div>
        </Card>
      ) : null}

      {goal.kind === 'numeric' && goal.source === 'manual' ? (
        <GoalCheckins goal={goal} checkins={goal.checkins} />
      ) : null}

      <GoalForm
        key={`${goal.id}:${goal.revision}`}
        open={editing}
        goal={goal}
        onOpenChange={(open) => {
          setEditing(open);
        }}
      />

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('goals.goals.remove.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('goals.goals.remove.description', { title: goal.title })}</bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
                {t('goals.goals.remove.confirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

interface ProgressChartProps {
  readonly goal: Goal;
  readonly progress: GoalProgress;
}

/** Gráfico real × ritmo ideal com a tabela equivalente do próprio `LineChart` (7.2). */
function ProgressChart({ goal, progress }: ProgressChartProps) {
  const t = useT();
  const unit = goal.unit;
  const formatY = (value: number): string =>
    unit === null ? formatNumber(value, { maximumFractionDigits: 4 }) : goalValueText(value, unit);

  const real: LineSeries = {
    id: 'real',
    label: t('goals.goals.chart.real'),
    tone: 'area',
    markers: progress.real.length > 0 && progress.real.length <= 20,
    points: progress.real.map((point) => ({
      x: dayOrdinal(point.day),
      y: point.value,
    })),
  };
  const ideal: LineSeries = {
    id: 'ideal',
    label: t('goals.goals.chart.ideal'),
    dashed: true,
    points: progress.ideal.map((point) => ({
      x: dayOrdinal(point.day),
      y: point.value,
    })),
  };

  return (
    <LineChart
      series={[real, ideal]}
      formatX={ordinalDayText}
      formatY={formatY}
      integerY={goal.source === 'project'}
      xHeader={t('goals.goals.chart.xHeader')}
      summary={t('goals.goals.chart.summary', { title: goal.title })}
      tableLabel={t('goals.goals.chart.tableLabel')}
      chartLabel={t('goals.goals.chart.chartLabel')}
      tableCaption={t('goals.goals.chart.tableCaption', { title: goal.title })}
      emptyLabel={t('goals.goals.chart.empty')}
    />
  );
}
