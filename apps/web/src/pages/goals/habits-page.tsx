import type { Habit } from '@cupula/contracts';
import type { MessageKey, Translate } from '@cupula/i18n';
import { formatNumber } from '@cupula/i18n';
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
  IconButton,
  useToast,
} from '@cupula/ui';
import {
  Archive,
  ArchiveRestore,
  ChevronDown,
  ChevronUp,
  Pencil,
  Plus,
  Sprout,
  Trash2,
} from 'lucide-react';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useArchiveHabit,
  useDeleteHabit,
  useHabits,
  useReorderHabits,
  useUnarchiveHabit,
} from '../../api/habits-hooks.ts';
import { useUndoActivity } from '../../api/hooks.ts';
import { listActivity } from '../../api/resources.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { HabitEditor } from './habit-editor.tsx';

/*
 * Lista e gerenciamento de hábitos (contrato da fase 4, seções 2.4, 3.1, 5.1, 7.1 e 7.5).
 *
 * Duas listas, uma verdade: **ativos** (na ordem manual, que se muda pelo teclado) e
 * **arquivados** (com "desarquivar"). Editar abre o diálogo com o formulário inteiro; apagar
 * pede confirmação e oferece "Desfazer" por 5 s, que desfaz a exclusão lógica pelo log de
 * atividades (I8) — o histórico do hábito volta junto.
 *
 * O atalho `?novo=1` abre o formulário de criação: é por onde o estado vazio da Início chega.
 */

type EditorState = { readonly mode: 'create' } | { readonly mode: 'edit'; readonly habit: Habit };

function editorKey(editor: EditorState | null): string {
  if (editor === null) return 'fechado';
  if (editor.mode === 'create') return 'novo';
  return `${editor.habit.id}:${editor.habit.revision}`;
}

const FREQUENCY_KEY = {
  daily: 'goals.habits.frequencyDaily',
  weekdays: 'goals.habits.frequencyWeekdays',
  weekly: 'goals.habits.frequencyWeekly',
} as const satisfies Record<Habit['frequency'], MessageKey>;

/** Resumo da frequência: "Todo dia", "Dias da semana" ou "5 vezes por semana". */
export function habitFrequencyText(habit: Habit, t: Translate): string {
  if (habit.frequency === 'weekly') {
    return t('goals.habits.frequencyWeeklyTimes', { count: habit.timesPerWeek ?? 1 });
  }
  return t(FREQUENCY_KEY[habit.frequency]);
}

/** Resumo da meta: "3 L por dia" ou "Caixa". */
export function habitTargetText(habit: Habit, t: Translate): string {
  if (habit.kind === 'check' || habit.target === null) return t('goals.habits.targetCheck');
  const target = formatNumber(habit.target, { maximumFractionDigits: 3 });
  return habit.unit === null
    ? t('goals.habits.targetValue', { target })
    : t('goals.habits.targetValueUnit', { target, unit: habit.unit });
}

export function HabitsPage() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const [params, setParams] = useSearchParams();
  const habits = useHabits(true);
  const archive = useArchiveHabit();
  const unarchive = useUnarchiveHabit();
  const remove = useDeleteHabit();
  const reorder = useReorderHabits();
  const undo = useUndoActivity();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Habit | null>(null);

  const items = habits.data?.items ?? [];
  const active = items.filter((habit) => habit.archivedAt === null);
  const archived = items.filter((habit) => habit.archivedAt !== null);

  /*
   * `?novo=1` (atalho do estado vazio da Início) abre a criação uma vez. Fechar limpa o
   * parâmetro, então recarregar não reabre o diálogo.
   */
  const createRequested = params.get('novo') === '1';
  const editorView: EditorState | null =
    editor ?? (createRequested && habits.isSuccess ? { mode: 'create' } : null);

  const closeEditor = useCallback(() => {
    setEditor(null);
    if (!params.has('novo')) return;
    const next = new URLSearchParams(params);
    next.delete('novo');
    setParams(next, { replace: true });
  }, [params, setParams]);

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    const moved = active[index];
    const other = active[target];
    if (moved === undefined || other === undefined) return;
    const next = [...active];
    next[index] = other;
    next[target] = moved;
    reorder.mutate(
      next.map((habit) => habit.id),
      {
        onError: (error) => {
          notifyError(error, t('goals.habits.moveFailed'));
        },
      },
    );
  };

  const confirmDelete = () => {
    if (deleteTarget === null) return;
    const target = deleteTarget;
    remove.mutate(target.id, {
      onSuccess: () => {
        setDeleteTarget(null);
        // O log de atividades guarda o desfazer; buscar o id depois da escrita mantém a tela
        // sem depender de um campo extra na resposta da exclusão (5.1).
        void listActivity(undefined, 10)
          .then((page) => {
            const entry = page.items.find(
              (item) =>
                item.action === 'delete' &&
                item.entityType === 'habit' &&
                item.entityId === target.id &&
                item.undoneAt === null,
            );
            toast({
              tone: 'success',
              title: t('goals.habits.deleted', { title: target.title }),
              ...(entry === undefined
                ? {}
                : {
                    action: {
                      label: t('goals.habits.undo'),
                      altText: t('goals.habits.undoAlt', { title: target.title }),
                      onClick: () => {
                        undo.mutate(entry.id, {
                          onError: (error) => {
                            notifyError(error, t('goals.habits.undoFailed'));
                          },
                        });
                      },
                    },
                  }),
            });
          })
          .catch(() => {
            toast({ tone: 'success', title: t('goals.habits.deleted', { title: target.title }) });
          });
      },
      onError: (error) => {
        notifyError(error, t('goals.habits.deleteFailed'));
        setDeleteTarget(null);
      },
    });
  };

  const toggleArchive = (habit: Habit) => {
    const mutation = habit.archivedAt === null ? archive : unarchive;
    mutation.mutate(habit.id, {
      onSuccess: () => {
        toast({
          tone: 'success',
          title:
            habit.archivedAt === null
              ? t('goals.habits.archivedToast', { title: habit.title })
              : t('goals.habits.unarchivedToast', { title: habit.title }),
        });
      },
      onError: (error) => {
        notifyError(error, t('goals.habits.archiveFailed'));
      },
    });
  };

  return (
    <div data-area="goals" className="grid gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 className="font-display text-2xl leading-snug font-medium text-ink">
            {t('goals.habits.title')}
          </h2>
          <p className="max-w-[60ch] text-md text-pretty text-ink-2">
            {t('goals.habits.description')}
          </p>
        </div>
        <Button
          className="max-sm:min-h-11"
          iconStart={<Plus aria-hidden="true" />}
          onClick={() => {
            setEditor({ mode: 'create' });
          }}
        >
          {t('goals.habits.newHabit')}
        </Button>
      </div>

      {habits.isPending ? (
        <LoadingRows label={t('goals.habits.loading')} rows={3} />
      ) : habits.isError ? (
        <LoadError
          title={t('goals.habits.errorTitle')}
          error={habits.error}
          onRetry={() => {
            void habits.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={t('goals.habits.emptyTitle')}
          description={t('goals.habits.emptyDescription')}
          action={
            <Button
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={() => {
                setEditor({ mode: 'create' });
              }}
            >
              {t('goals.habits.emptyAction')}
            </Button>
          }
        />
      ) : (
        <>
          <section aria-labelledby="habitos-ativos" className="grid gap-3">
            <h3
              id="habitos-ativos"
              className="flex items-baseline gap-1.5 text-md font-semibold text-ink-2"
            >
              {t('goals.habits.activeTitle')}
              <span className="text-sm font-normal text-ink-3 tabular-nums">({active.length})</span>
            </h3>
            {active.length === 0 ? (
              <Card variant="inset" className="text-md text-ink-2">
                {t('goals.habits.activeEmpty')}
              </Card>
            ) : (
              <ul className="grid gap-2">
                {active.map((habit, index) => (
                  <li key={habit.id} className="min-w-0">
                    <HabitRow
                      habit={habit}
                      archived={false}
                      busy={reorder.isPending || archive.isPending || unarchive.isPending}
                      onEdit={() => {
                        setEditor({ mode: 'edit', habit });
                      }}
                      onToggleArchive={() => {
                        toggleArchive(habit);
                      }}
                      onDelete={() => {
                        setDeleteTarget(habit);
                      }}
                      onMoveUp={
                        index === 0
                          ? undefined
                          : () => {
                              move(index, -1);
                            }
                      }
                      onMoveDown={
                        index === active.length - 1
                          ? undefined
                          : () => {
                              move(index, 1);
                            }
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="habitos-arquivados" className="grid gap-3">
            <h3
              id="habitos-arquivados"
              className="flex items-baseline gap-1.5 text-md font-semibold text-ink-2"
            >
              {t('goals.habits.archivedTitle')}
              <span className="text-sm font-normal text-ink-3 tabular-nums">
                ({archived.length})
              </span>
            </h3>
            {archived.length === 0 ? (
              <p className="text-sm text-ink-3">{t('goals.habits.archivedEmpty')}</p>
            ) : (
              <ul className="grid gap-2">
                {archived.map((habit) => (
                  <li key={habit.id} className="min-w-0">
                    <HabitRow
                      habit={habit}
                      archived
                      busy={unarchive.isPending || archive.isPending}
                      onEdit={() => {
                        setEditor({ mode: 'edit', habit });
                      }}
                      onToggleArchive={() => {
                        toggleArchive(habit);
                      }}
                      onDelete={() => {
                        setDeleteTarget(habit);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      {/* Remonta por destino: reabrir para outro hábito nunca herda o rascunho anterior. */}
      <HabitEditor
        key={editorKey(editorView)}
        open={editorView !== null}
        habit={editorView !== null && editorView.mode === 'edit' ? editorView.habit : null}
        onOpenChange={(open) => {
          if (!open) closeEditor();
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>
            {t('goals.habits.deleteTitle', { title: deleteTarget?.title ?? '' })}
          </AlertDialogTitle>
          <AlertDialogDescription>{t('goals.habits.deleteDescription')}</AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
                {t('goals.habits.deleteConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

interface HabitRowProps {
  readonly habit: Habit;
  readonly archived: boolean;
  readonly busy: boolean;
  readonly onEdit: () => void;
  readonly onToggleArchive: () => void;
  readonly onDelete: () => void;
  readonly onMoveUp?: (() => void) | undefined;
  readonly onMoveDown?: (() => void) | undefined;
}

function HabitRow({
  habit,
  archived,
  busy,
  onEdit,
  onToggleArchive,
  onDelete,
  onMoveUp,
  onMoveDown,
}: HabitRowProps) {
  const t = useT();
  return (
    <Card
      variant="inset"
      padding="md"
      className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2"
    >
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span aria-hidden="true" className="shrink-0 text-ink-3">
            {habit.icon === null ? <Sprout className="size-4" /> : <bdi>{habit.icon}</bdi>}
          </span>
          <h4 className="min-w-0 font-display text-md leading-snug font-medium break-words text-ink">
            <bdi>{habit.title}</bdi>
          </h4>
          {archived ? (
            <Badge tone="neutral" size="sm">
              {t('goals.habits.archivedBadge')}
            </Badge>
          ) : null}
        </div>
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
          <span className="tabular-nums">{habitTargetText(habit, t)}</span>
          <span aria-hidden="true">·</span>
          <span>{habitFrequencyText(habit, t)}</span>
          <span aria-hidden="true">·</span>
          <span>
            {habit.reminderTime === null
              ? t('goals.habits.noReminder')
              : t('goals.habits.reminderAt', { time: habit.reminderTime })}
          </span>
        </p>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-0.5">
        {onMoveUp === undefined ? null : (
          <IconButton
            label={t('goals.habits.moveUp', { title: habit.title })}
            className="max-sm:min-h-11 max-sm:min-w-11"
            disabled={busy}
            onClick={onMoveUp}
          >
            <ChevronUp aria-hidden="true" />
          </IconButton>
        )}
        {onMoveDown === undefined ? null : (
          <IconButton
            label={t('goals.habits.moveDown', { title: habit.title })}
            className="max-sm:min-h-11 max-sm:min-w-11"
            disabled={busy}
            onClick={onMoveDown}
          >
            <ChevronDown aria-hidden="true" />
          </IconButton>
        )}
        <IconButton
          label={t('goals.habits.editLabel', { title: habit.title })}
          className="max-sm:min-h-11 max-sm:min-w-11"
          onClick={onEdit}
        >
          <Pencil aria-hidden="true" />
        </IconButton>
        <IconButton
          label={
            archived
              ? t('goals.habits.unarchiveLabel', { title: habit.title })
              : t('goals.habits.archiveLabel', { title: habit.title })
          }
          className="max-sm:min-h-11 max-sm:min-w-11"
          disabled={busy}
          onClick={onToggleArchive}
        >
          {archived ? <ArchiveRestore aria-hidden="true" /> : <Archive aria-hidden="true" />}
        </IconButton>
        <IconButton
          label={t('goals.habits.deleteLabel', { title: habit.title })}
          className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" />
        </IconButton>
      </div>
    </Card>
  );
}
