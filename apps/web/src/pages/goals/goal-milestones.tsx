import { LIMITS, type Goal, type GoalMilestone } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Card,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  IconButton,
  Input,
  useToast,
} from '@cupula/ui';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useAddGoalMilestone,
  useRemoveGoalMilestone,
  useReorderGoalMilestones,
  useUpdateGoalMilestone,
} from '../../api/goals-hooks.ts';
import { dayText, isGoalDay } from './goal-status.tsx';

/**
 * Marcos da meta (contrato da fase 4, seções 2.6, 4.3 e 7.1).
 *
 * O progresso de uma meta por marcos é a fração de marcos concluídos; por isso toda
 * escrita aqui refaz o detalhe e a série no cache. A ordem é manual e tem caminho de
 * teclado: os botões de subir e descer nunca dependem de arrastar (7.5).
 */

export interface GoalMilestonesProps {
  readonly goal: Goal;
  readonly milestones: readonly GoalMilestone[];
}

interface MilestoneDraft {
  readonly title: string;
  readonly dueDay: string;
}

interface MilestoneErrors {
  title?: string;
  dueDay?: string;
}

export function GoalMilestones({ goal, milestones }: GoalMilestonesProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const add = useAddGoalMilestone();
  const update = useUpdateGoalMilestone();
  const remove = useRemoveGoalMilestone();
  const reorder = useReorderGoalMilestones();

  const [draft, setDraft] = useState<MilestoneDraft>({ title: '', dueDay: '' });
  const [errors, setErrors] = useState<MilestoneErrors>({});
  const [editing, setEditing] = useState<GoalMilestone | null>(null);

  const ordered = [...milestones].sort(
    (left, right) => left.position - right.position || left.id.localeCompare(right.id),
  );
  const done = ordered.filter((item) => item.doneAt !== null).length;
  const limitReached = ordered.length >= LIMITS.goalMilestones;

  const submitNew = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found: MilestoneErrors = {};
    if (draft.title.trim().length === 0) found.title = t('goals.goals.milestones.titleRequired');
    if (draft.dueDay.length > 0 && !isGoalDay(draft.dueDay)) {
      found.dueDay = t('goals.goals.milestones.dueInvalid');
    }
    setErrors(found);
    if (found.title !== undefined || found.dueDay !== undefined) return;

    add.mutate(
      {
        id: goal.id,
        input: {
          title: draft.title.trim(),
          dueDay: draft.dueDay.length === 0 ? null : draft.dueDay,
        },
      },
      {
        onSuccess: () => {
          setDraft({ title: '', dueDay: '' });
          toast({ tone: 'success', title: t('goals.goals.milestones.created') });
        },
        onError: (error) => {
          notifyError(error, t('goals.goals.milestones.failed'));
        },
      },
    );
  };

  const toggle = (milestone: GoalMilestone) => {
    update.mutate(
      {
        id: goal.id,
        milestoneId: milestone.id,
        input: { done: milestone.doneAt === null },
      },
      {
        onError: (error) => {
          notifyError(error, t('goals.goals.milestones.failed'));
        },
      },
    );
  };

  const removeMilestone = (milestone: GoalMilestone) => {
    remove.mutate(
      { id: goal.id, milestoneId: milestone.id },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('goals.goals.milestones.removed') });
        },
        onError: (error) => {
          notifyError(error, t('goals.goals.milestones.removeFailed'));
        },
      },
    );
  };

  const move = (index: number, offset: -1 | 1) => {
    const target = index + offset;
    if (target < 0 || target >= ordered.length) return;
    const next = [...ordered];
    const moved = next[index];
    const swapped = next[target];
    if (moved === undefined || swapped === undefined) return;
    next[index] = swapped;
    next[target] = moved;
    reorder.mutate(
      { id: goal.id, orderedIds: next.map((item) => item.id) },
      {
        onError: (error) => {
          notifyError(error, t('goals.goals.milestones.reorderFailed'));
        },
      },
    );
  };

  return (
    <Card padding="md" className="grid gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-xl leading-snug font-medium text-ink">
          {t('goals.goals.milestones.title')}
        </h2>
        <p className="text-sm text-ink-3 tabular-nums">
          {t('goals.goals.milestones.progress', { done, total: ordered.length })}
        </p>
      </div>
      <p className="text-sm text-ink-3">{t('goals.goals.milestones.description')}</p>

      <form noValidate onSubmit={submitNew} className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_auto] sm:items-start">
          <Field label={t('goals.goals.milestones.titleField')} error={errors.title} required>
            <Input
              value={draft.title}
              maxLength={LIMITS.goalMilestoneTitle}
              dir="auto"
              placeholder={t('goals.goals.milestones.titlePlaceholder')}
              disabled={add.isPending || limitReached}
              onChange={(event) => {
                setDraft((current) => ({ ...current, title: event.target.value }));
              }}
            />
          </Field>
          <Field
            label={t('goals.goals.milestones.dueField')}
            hint={t('goals.goals.form.optional')}
            error={errors.dueDay}
          >
            <Input
              type="date"
              value={draft.dueDay}
              disabled={add.isPending || limitReached}
              onChange={(event) => {
                setDraft((current) => ({ ...current, dueDay: event.target.value }));
              }}
            />
          </Field>
          <Button
            type="submit"
            className="sm:mt-7"
            iconStart={<Plus aria-hidden="true" />}
            loading={add.isPending}
            disabled={add.isPending || limitReached}
          >
            {t('goals.goals.milestones.add')}
          </Button>
        </div>
        {limitReached ? (
          <p className="text-sm text-ink-3">
            {t('goals.goals.milestones.limit', { count: LIMITS.goalMilestones })}
          </p>
        ) : null}
      </form>

      {ordered.length === 0 ? (
        <p className="text-md text-ink-2">{t('goals.goals.milestones.empty')}</p>
      ) : (
        <ol className="grid min-w-0 gap-2">
          {ordered.map((milestone, index) => {
            const title = milestone.title.trim();
            const isDone = milestone.doneAt !== null;
            return (
              <li
                key={milestone.id}
                className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2 rounded-lg border border-line bg-surface-2 px-3 py-2"
              >
                <Checkbox
                  className="mt-1"
                  checked={isDone}
                  disabled={update.isPending}
                  aria-label={
                    isDone
                      ? t('goals.goals.milestones.reopen', { title })
                      : t('goals.goals.milestones.done', { title })
                  }
                  onCheckedChange={() => {
                    toggle(milestone);
                  }}
                />
                <div className="grid min-w-0 flex-1 gap-0.5">
                  <p
                    className={
                      isDone
                        ? 'text-md break-words text-ink-3 line-through'
                        : 'text-md break-words text-ink'
                    }
                  >
                    <bdi>{title}</bdi>
                  </p>
                  {milestone.dueDay === null ? null : (
                    <p className="text-sm text-ink-3">{dayText(milestone.dueDay)}</p>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <IconButton
                    label={t('goals.goals.milestones.moveUp', { title })}
                    className="max-sm:min-h-11 max-sm:min-w-11"
                    disabled={reorder.isPending || index === 0}
                    onClick={() => {
                      move(index, -1);
                    }}
                  >
                    <ArrowUp aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={t('goals.goals.milestones.moveDown', { title })}
                    className="max-sm:min-h-11 max-sm:min-w-11"
                    disabled={reorder.isPending || index === ordered.length - 1}
                    onClick={() => {
                      move(index, 1);
                    }}
                  >
                    <ArrowDown aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={t('goals.goals.milestones.edit', { title })}
                    className="max-sm:min-h-11 max-sm:min-w-11"
                    onClick={() => {
                      setEditing(milestone);
                    }}
                  >
                    <Pencil aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={t('goals.goals.milestones.remove', { title })}
                    className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
                    disabled={remove.isPending}
                    onClick={() => {
                      removeMilestone(milestone);
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </IconButton>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <MilestoneEditor
        key={editing?.id ?? 'fechado'}
        open={editing !== null}
        milestone={editing}
        goalId={goal.id}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      />
    </Card>
  );
}

interface MilestoneEditorProps {
  readonly open: boolean;
  readonly milestone: GoalMilestone | null;
  readonly goalId: string;
  readonly onOpenChange: (open: boolean) => void;
}

function MilestoneEditor({ open, milestone, goalId, onOpenChange }: MilestoneEditorProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateGoalMilestone();
  const [title, setTitle] = useState(milestone?.title ?? '');
  const [dueDay, setDueDay] = useState(milestone?.dueDay ?? '');
  const [errors, setErrors] = useState<MilestoneErrors>({});

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (milestone === null) return;
    const found: MilestoneErrors = {};
    if (title.trim().length === 0) found.title = t('goals.goals.milestones.titleRequired');
    if (dueDay.length > 0 && !isGoalDay(dueDay)) {
      found.dueDay = t('goals.goals.milestones.dueInvalid');
    }
    setErrors(found);
    if (found.title !== undefined || found.dueDay !== undefined) return;

    update.mutate(
      {
        id: goalId,
        milestoneId: milestone.id,
        input: {
          title: title.trim(),
          dueDay: dueDay.length === 0 ? null : dueDay,
        },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('goals.goals.milestones.saved') });
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('goals.goals.milestones.failed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <form noValidate onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('goals.goals.milestones.editTitle')}</DialogTitle>
            <DialogDescription>{t('goals.goals.milestones.description')}</DialogDescription>
          </DialogHeader>
          <Field label={t('goals.goals.milestones.titleField')} error={errors.title} required>
            <Input
              autoFocus
              value={title}
              maxLength={LIMITS.goalMilestoneTitle}
              dir="auto"
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>
          <Field
            label={t('goals.goals.milestones.dueField')}
            hint={t('goals.goals.form.optional')}
            error={errors.dueDay}
          >
            <Input
              type="date"
              value={dueDay}
              onChange={(event) => {
                setDueDay(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={update.isPending}>
              {t('goals.goals.milestones.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
