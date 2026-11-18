import type { Goal, GoalStatus } from '@cupula/contracts';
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
  EmptyState,
  Field,
  IconButton,
  PageHeader,
  Progress,
  ProgressRing,
  Select,
  useToast,
} from '@cupula/ui';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Pencil,
  Plus,
  Target,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useArchiveGoal,
  useDeleteGoal,
  useGoals,
  useReorderGoals,
  useUnarchiveGoal,
} from '../../api/goals-hooks.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { GoalForm } from './goal-form.tsx';
import { undoGoalDeletion } from './goal-undo.ts';
import {
  GoalStatusBadge,
  goalKindText,
  goalSourceText,
  goalStatusText,
  goalValueText,
  percentText,
} from './goal-status.tsx';

/**
 * Lista de metas (contrato da fase 4, seções 2.6, 7.1 e 7.5).
 *
 * Uma lista de ativas com percentual e status, o filtro por status, e as **arquivadas à
 * parte**: arquivar tira da lista ativa sem apagar histórico (2.6). Status é texto + ícone
 * além do tom (7.5), e a ordem tem botões de subir e descer, então o teclado reordena sem
 * arrastar. Criar e editar abrem o mesmo diálogo (`goal-form.tsx`).
 *
 * Apagar usa o histórico de atividades para desfazer, como o resto do app: a meta volta com
 * marcos e registros, porque o desfazer é do servidor, não uma segunda gravação.
 */

type StatusFilter = GoalStatus | 'all';

type EditorState = { readonly mode: 'create' } | { readonly mode: 'edit'; readonly goal: Goal };

const STATUS_FILTERS: readonly StatusFilter[] = [
  'all',
  'on_track',
  'behind',
  'completed',
  'no_due',
];

function isStatusFilter(value: string): value is StatusFilter {
  return (
    value === 'all' ||
    value === 'on_track' ||
    value === 'behind' ||
    value === 'completed' ||
    value === 'no_due'
  );
}

function sortGoals(goals: readonly Goal[]): Goal[] {
  return [...goals].sort(
    (left, right) => left.position - right.position || left.createdAt - right.createdAt,
  );
}

export function GoalsListPage() {
  const t = useT();
  useDocumentTitle(t('goals.goals.page.title'));
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();

  const goals = useGoals({ includeArchived: true });
  const areas = useLifeAreas();
  const archive = useArchiveGoal();
  const unarchive = useUnarchiveGoal();
  const reorder = useReorderGoals();
  const remove = useDeleteGoal();

  const [filter, setFilter] = useState<StatusFilter>('all');
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Goal | null>(null);

  const areaNames = new Map((areas.data?.items ?? []).map((area) => [area.id, area.name]));
  const all = sortGoals(goals.data?.items ?? []);
  const active = all.filter((goal) => goal.archivedAt === null);
  const archived = all.filter((goal) => goal.archivedAt !== null);
  const visible =
    filter === 'all' ? active : active.filter((goal) => goal.progress.status === filter);

  const editorKey =
    editor === null ? 'fechado' : editor.mode === 'create' ? 'nova' : editor.goal.id;

  const archiveGoal = (goal: Goal) => {
    archive.mutate(goal.id, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('goals.goals.toast.archived') });
      },
      onError: (error) => {
        notifyError(error, t('goals.goals.toast.archiveFailed'));
      },
    });
  };

  const unarchiveGoal = (goal: Goal) => {
    unarchive.mutate(goal.id, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('goals.goals.toast.unarchived') });
      },
      onError: (error) => {
        notifyError(error, t('goals.goals.toast.unarchiveFailed'));
      },
    });
  };

  /** Desfazer a exclusão pelo histórico: a entrada mais recente de exclusão desta meta. */
  const undoDelete = (goalId: string) => {
    void (async () => {
      try {
        const restored = await undoGoalDeletion(goalId);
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

  const confirmDelete = () => {
    if (deleteTarget === null) return;
    const target = deleteTarget;
    remove.mutate(target.id, {
      onSuccess: () => {
        setDeleteTarget(null);
        toast({
          tone: 'neutral',
          title: t('goals.goals.toast.deleted'),
          action: {
            label: t('goals.goals.toast.undo'),
            altText: t('goals.goals.toast.undoDescription'),
            onClick: () => {
              undoDelete(target.id);
            },
          },
        });
      },
      onError: (error) => {
        notifyError(error, t('goals.goals.toast.deleteFailed'));
      },
    });
  };

  /**
   * Move dentro da lista visível trocando a posição das duas metas na lista completa.
   * O `PUT /goals/order` exige todas as metas vivas, inclusive as arquivadas.
   */
  const move = (goal: Goal, offset: -1 | 1, list: readonly Goal[]) => {
    const index = list.findIndex((item) => item.id === goal.id);
    const neighbour = index === -1 ? undefined : list[index + offset];
    if (neighbour === undefined) return;
    const order = all.map((item) => item.id);
    const from = order.indexOf(goal.id);
    const to = order.indexOf(neighbour.id);
    if (from === -1 || to === -1) return;
    const moved = order[from];
    const swapped = order[to];
    if (moved === undefined || swapped === undefined) return;
    order[from] = swapped;
    order[to] = moved;
    reorder.mutate(order, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('goals.goals.toast.moved') });
      },
      onError: (error) => {
        notifyError(error, t('goals.goals.toast.moveFailed'));
      },
    });
  };

  const openCreate = () => {
    setEditor({ mode: 'create' });
  };

  const renderRow = (goal: Goal, index: number, list: readonly Goal[]) => {
    const area = goal.lifeAreaId === null ? null : (areaNames.get(goal.lifeAreaId) ?? null);
    const meta = [
      goalKindText(goal.kind, t),
      goalSourceText(goal.source, t),
      ...(area === null ? [] : [area]),
    ].join(' · ');
    const current =
      goal.kind === 'numeric'
        ? t('goals.goals.row.currentOf', {
            current: goalValueText(goal.progress.currentValue, goal.unit),
            target: goalValueText(goal.targetValue ?? 0, goal.unit),
          })
        : percentText(goal.progress.percent);

    return (
      <li key={goal.id} className="min-w-0">
        <Card padding="md" className="grid min-w-0 gap-3">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
            <div className="grid min-w-0 gap-1">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Link
                  to={`/metas/metas/${goal.id}`}
                  className="text-lg font-medium break-words text-ink underline-offset-4 hover:underline focus-visible:rounded-sm focus-visible:underline"
                >
                  <bdi>{goal.title}</bdi>
                </Link>
                {goal.archivedAt === null ? null : (
                  <Badge tone="outline">{t('goals.goals.row.archived')}</Badge>
                )}
                {goal.habitRemoved ? (
                  <Badge tone="warning">
                    <TriangleAlert aria-hidden="true" />
                    {t('goals.goals.row.habitRemoved')}
                  </Badge>
                ) : null}
                {goal.financeAccountWarning ? (
                  <Badge tone="warning">
                    <TriangleAlert aria-hidden="true" />
                    {t('goals.goals.row.financeAccountWarning')}
                  </Badge>
                ) : null}
              </div>
              <p className="text-sm break-words text-ink-3">
                <bdi>{meta}</bdi>
              </p>
              <p className="text-sm text-ink-2 tabular-nums">{current}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <GoalStatusBadge status={goal.progress.status} />
              <ProgressRing
                size="md"
                tone="area"
                value={goal.progress.percent}
                label={t('goals.goals.row.percentLabel', { title: goal.title })}
              >
                {percentText(goal.progress.percent)}
              </ProgressRing>
            </div>
          </div>

          <Progress
            size="sm"
            tone="area"
            value={goal.progress.percent}
            label={t('goals.goals.row.percentLabel', { title: goal.title })}
          />

          <div className="flex flex-wrap items-center justify-end gap-1">
            <IconButton
              label={t('goals.goals.row.moveUp', { title: goal.title })}
              className="max-sm:min-h-11 max-sm:min-w-11"
              disabled={reorder.isPending || index === 0}
              onClick={() => {
                move(goal, -1, list);
              }}
            >
              <ArrowUp aria-hidden="true" />
            </IconButton>
            <IconButton
              label={t('goals.goals.row.moveDown', { title: goal.title })}
              className="max-sm:min-h-11 max-sm:min-w-11"
              disabled={reorder.isPending || index === list.length - 1}
              onClick={() => {
                move(goal, 1, list);
              }}
            >
              <ArrowDown aria-hidden="true" />
            </IconButton>
            <IconButton
              label={t('goals.goals.row.edit', { title: goal.title })}
              className="max-sm:min-h-11 max-sm:min-w-11"
              onClick={() => {
                setEditor({ mode: 'edit', goal });
              }}
            >
              <Pencil aria-hidden="true" />
            </IconButton>
            {goal.archivedAt === null ? (
              <IconButton
                label={t('goals.goals.row.archive', { title: goal.title })}
                className="max-sm:min-h-11 max-sm:min-w-11"
                disabled={archive.isPending}
                onClick={() => {
                  archiveGoal(goal);
                }}
              >
                <Archive aria-hidden="true" />
              </IconButton>
            ) : (
              <IconButton
                label={t('goals.goals.row.unarchive', { title: goal.title })}
                className="max-sm:min-h-11 max-sm:min-w-11"
                disabled={unarchive.isPending}
                onClick={() => {
                  unarchiveGoal(goal);
                }}
              >
                <ArchiveRestore aria-hidden="true" />
              </IconButton>
            )}
            <IconButton
              label={t('goals.goals.row.delete', { title: goal.title })}
              className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
              onClick={() => {
                setDeleteTarget(goal);
              }}
            >
              <Trash2 aria-hidden="true" />
            </IconButton>
          </div>
        </Card>
      </li>
    );
  };

  return (
    <div data-area="goals" className="grid gap-8">
      <PageHeader
        title={t('goals.goals.page.title')}
        description={t('goals.goals.page.description')}
        icon={<Target aria-hidden="true" />}
        actions={
          <Button
            className="max-sm:min-h-11"
            iconStart={<Plus aria-hidden="true" />}
            onClick={openCreate}
          >
            {t('goals.goals.page.newGoal')}
          </Button>
        }
      />

      {goals.isPending ? (
        <LoadingRows label={t('goals.goals.page.loading')} rows={3} />
      ) : goals.isError ? (
        <LoadError
          title={t('goals.goals.page.errorTitle')}
          error={goals.error}
          onRetry={() => {
            void goals.refetch();
          }}
        />
      ) : all.length === 0 ? (
        <EmptyState
          title={t('goals.goals.page.emptyTitle')}
          description={t('goals.goals.page.emptyDescription')}
          action={
            <Button
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('goals.goals.page.emptyAction')}
            </Button>
          }
        />
      ) : (
        <>
          <section aria-labelledby="metas-ativas" className="grid min-w-0 gap-4">
            <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
              <div className="grid gap-0.5">
                <h2
                  id="metas-ativas"
                  className="font-display text-xl leading-snug font-medium text-ink"
                >
                  {t('goals.goals.page.activeTitle')}
                </h2>
                <p className="text-sm text-ink-3">
                  {t('goals.goals.page.activeSummary', { count: visible.length })}
                </p>
              </div>
              <div className="w-full min-w-0 sm:w-56">
                <Field label={t('goals.goals.page.filterLabel')}>
                  <Select
                    value={filter}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (isStatusFilter(value)) setFilter(value);
                    }}
                  >
                    {STATUS_FILTERS.map((status) => (
                      <option key={status} value={status}>
                        {status === 'all'
                          ? t('goals.goals.page.filterAll')
                          : goalStatusText(status, t)}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>

            {visible.length === 0 ? (
              <Card variant="inset" padding="md" className="grid gap-1">
                <p className="text-md text-ink-2">{t('goals.goals.page.filteredEmptyTitle')}</p>
                <p className="text-sm text-ink-3">
                  {t('goals.goals.page.filteredEmptyDescription')}
                </p>
              </Card>
            ) : (
              <ul className="grid min-w-0 gap-3">
                {visible.map((goal, index) => renderRow(goal, index, visible))}
              </ul>
            )}
          </section>

          {archived.length === 0 ? null : (
            <section aria-labelledby="metas-arquivadas" className="grid min-w-0 gap-4">
              <div className="grid gap-0.5">
                <h2
                  id="metas-arquivadas"
                  className="font-display text-xl leading-snug font-medium text-ink"
                >
                  {t('goals.goals.page.archivedTitle')}
                </h2>
                <p className="text-sm text-ink-3">
                  {t('goals.goals.page.archivedSummary', { count: archived.length })}
                </p>
              </div>
              <ul className="grid min-w-0 gap-3">
                {archived.map((goal, index) => renderRow(goal, index, archived))}
              </ul>
            </section>
          )}
        </>
      )}

      <GoalForm
        key={editorKey}
        open={editor !== null}
        goal={editor !== null && editor.mode === 'edit' ? editor.goal : null}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('goals.goals.remove.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('goals.goals.remove.description', { title: deleteTarget?.title ?? '' })}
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
