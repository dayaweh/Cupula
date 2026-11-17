import {
  LIMITS,
  type Goal,
  type GoalCreateInput,
  type GoalHabitMetric,
  type GoalKind,
  type GoalSource,
  type GoalUpdateInput,
} from '@cupula/contracts';
import { formatDateTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  Select,
  Textarea,
  useToast,
} from '@cupula/ui';
import { TriangleAlert } from 'lucide-react';
import { useId, useState, type SyntheticEvent } from 'react';
import { useHabits } from '../../api/habits-hooks.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { getGoal, isGoalConflict } from '../../api/goals.ts';
import { useCreateGoal, useUpdateGoal } from '../../api/goals-hooks.ts';
import { usePage } from '../../api/notes-hooks.ts';
import { NotePickerDialog, type NoteTarget } from '../calendar/note-picker.tsx';
import { useUserTimeZone } from './habit-time-zone.ts';
import {
  KINDS,
  goalKindText,
  goalMetricText,
  isGoalDay,
  parseGoalNumber,
  todayDay,
} from './goal-status.tsx';

/**
 * Formulário de meta em diálogo (contrato da fase 4, seções 2.6, 4.3, 7.2 e 7.5).
 *
 * Tipo, fonte e as regras cruzadas do contrato ficam aqui, com mensagem em cada campo:
 * alvo igual ao inicial, fonte por hábito só em meta numérica, hábito e métrica obrigatórios,
 * prazo nunca antes do início. A edição leva `baseRevision` e o `409` vira a barra de duas
 * saídas — "manter a minha" ou "usar a do servidor" —, como no editor de rotina.
 *
 * A nota ligada (`pageId`, I5) usa o mesmo `NotePickerDialog` do editor de hábito: a meta
 * não tem seletor próprio e o painel da nota já lista metas (REV-4-15).
 *
 * Texto é sempre texto: nada de HTML, e a descrição aceita quebras de linha sem interpretação.
 */

export interface GoalFormProps {
  readonly open: boolean;
  /** Meta em edição; `null` cria uma nova. */
  readonly goal: Goal | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: ((goal: Goal) => void) | undefined;
}

interface ConflictState {
  readonly currentRevision: number;
  readonly updatedAt: number;
}

type ConflictAction = 'keep' | 'server';

interface Draft {
  readonly title: string;
  readonly description: string;
  readonly lifeAreaId: string;
  readonly kind: GoalKind;
  readonly unit: string;
  readonly startValueText: string;
  readonly targetValueText: string;
  readonly source: GoalSource;
  readonly habitId: string;
  readonly habitMetric: GoalHabitMetric;
  readonly startDay: string;
  readonly dueDay: string;
  /** Nota ligada (`page_id`), vazia quando não há vínculo (I5). */
  readonly pageId: string;
}

interface DraftErrors {
  title?: string;
  startValue?: string;
  targetValue?: string;
  source?: string;
  habit?: string;
  metric?: string;
  startDay?: string;
  dueDay?: string;
}

function draftOf(goal: Goal | null, today: string): Draft {
  if (goal === null) {
    return {
      title: '',
      description: '',
      lifeAreaId: '',
      kind: 'numeric',
      unit: '',
      startValueText: '',
      targetValueText: '',
      source: 'manual',
      habitId: '',
      habitMetric: 'sum',
      startDay: today,
      dueDay: '',
      pageId: '',
    };
  }
  return {
    title: goal.title,
    description: goal.description ?? '',
    lifeAreaId: goal.lifeAreaId ?? '',
    kind: goal.kind,
    unit: goal.unit ?? '',
    startValueText: goal.startValue === null ? '' : String(goal.startValue),
    targetValueText: goal.targetValue === null ? '' : String(goal.targetValue),
    source: goal.source,
    habitId: goal.habitId ?? '',
    habitMetric: goal.habitMetric ?? 'sum',
    startDay: goal.startDay,
    dueDay: goal.dueDay ?? '',
    pageId: goal.pageId ?? '',
  };
}

/** Diálogo controlado: quem abre decide o que fazer com a meta salva. */
export function GoalForm({ open, goal, onOpenChange, onSaved }: GoalFormProps) {
  const t = useT();
  const [snapshot, setSnapshot] = useState<Goal | null>(goal);
  const [version, setVersion] = useState(0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <GoalFormBody
          key={`${goal === null ? 'nova' : goal.id}:${version}`}
          goal={snapshot}
          onOpenChange={onOpenChange}
          onSaved={onSaved}
          onReloaded={(fresh) => {
            setSnapshot(fresh);
            setVersion((current) => current + 1);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

interface GoalFormBodyProps {
  readonly goal: Goal | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: ((goal: Goal) => void) | undefined;
  readonly onReloaded: (goal: Goal) => void;
}

function GoalFormBody({ goal, onOpenChange, onSaved, onReloaded }: GoalFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateGoal();
  const update = useUpdateGoal();
  const areas = useLifeAreas();
  const habits = useHabits(true);
  const timeZone = useUserTimeZone();

  const baseId = useId();
  const [draft, setDraft] = useState<Draft>(() => draftOf(goal, todayDay(timeZone)));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [conflictBusy, setConflictBusy] = useState<ConflictAction | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedTitle, setPickedTitle] = useState<string | null>(null);

  // O título da nota ligada: a pessoa precisa saber o que está ligado (I5).
  const page = usePage(draft.pageId);
  const pageTitle = pickedTitle ?? page.data?.title ?? null;

  const busy = submitting || conflictBusy !== null;
  const habitItems = habits.data?.items ?? [];
  const areaItems = areas.data?.items ?? [];
  const numeric = draft.kind === 'numeric';
  const habitSource = draft.source === 'habit';

  /*
   * O hábito de uma meta antiga pode ter sido removido: ele continua escolhível para a
   * edição não trocar a fonte sem querer; o detalhe oferece "converter para manual".
   */
  const habitMissing =
    draft.habitId.length > 0 && !habitItems.some((habit) => habit.id === draft.habitId);
  const habitChoices = habitItems.filter((habit) => habit.id !== draft.habitId);

  const patch = (next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const startValue = parseGoalNumber(draft.startValueText);
  const targetValue = parseGoalNumber(draft.targetValueText);
  const reduction =
    numeric && startValue !== null && targetValue !== null && targetValue < startValue;

  const validate = (): DraftErrors => {
    const found: DraftErrors = {};
    if (draft.title.trim().length === 0) {
      found.title = t('goals.goals.form.titleRequired');
    }
    if (!isGoalDay(draft.startDay)) {
      found.startDay = t('goals.goals.form.startDayRequired');
    }
    if (numeric) {
      if (draft.startValueText.trim().length === 0) {
        found.startValue = t('goals.goals.form.startValueRequired');
      } else if (startValue === null) {
        found.startValue = t('goals.goals.form.valueInvalid');
      }
      if (draft.targetValueText.trim().length === 0) {
        found.targetValue = t('goals.goals.form.targetValueRequired');
      } else if (targetValue === null) {
        found.targetValue = t('goals.goals.form.valueInvalid');
      } else if (startValue !== null && targetValue === startValue) {
        found.targetValue = t('goals.goals.form.sameValue');
      }
    }
    if (habitSource) {
      if (!numeric) found.source = t('goals.goals.form.sourceHabitNumericOnly');
      if (draft.habitId.length === 0) found.habit = t('goals.goals.form.habitRequired');
    }
    if (draft.dueDay.length > 0) {
      if (!isGoalDay(draft.dueDay)) {
        found.dueDay = t('goals.goals.form.dueInvalid');
      } else if (isGoalDay(draft.startDay) && draft.dueDay < draft.startDay) {
        found.dueDay = t('goals.goals.form.dueBeforeStart');
      }
    }
    return found;
  };

  const hasErrors = (found: DraftErrors): boolean => Object.keys(found).length > 0;

  const buildInput = (): GoalCreateInput | null => {
    if (numeric && (startValue === null || targetValue === null)) return null;
    /*
     * Meta cujo hábito foi removido guarda o `habitId` antigo: reenviá-lo faria o serviço
     * conferir um hábito excluído (4.3). Ao editar nesse estado, o vínculo fica como está —
     * a conversão para manual é a ação explícita do detalhe.
     */
    const keepRemovedHabit = goal !== null && habitSource && habitMissing;
    return {
      title: draft.title.trim(),
      description: draft.description.trim().length === 0 ? null : draft.description.trim(),
      lifeAreaId: draft.lifeAreaId.length === 0 ? null : draft.lifeAreaId,
      kind: draft.kind,
      unit: numeric ? (draft.unit.trim().length === 0 ? null : draft.unit.trim()) : null,
      startValue: numeric ? startValue : null,
      targetValue: numeric ? targetValue : null,
      source: draft.source,
      ...(keepRemovedHabit
        ? {}
        : {
            habitId: habitSource ? draft.habitId : null,
            habitMetric: habitSource ? draft.habitMetric : null,
          }),
      startDay: draft.startDay,
      dueDay: draft.dueDay.length === 0 ? null : draft.dueDay,
      pageId: draft.pageId.length === 0 ? null : draft.pageId,
    };
  };

  const persist = async (revisionOverride?: number): Promise<void> => {
    if (busy) return;
    const found = validate();
    setErrors(found);
    if (hasErrors(found)) return;
    const input = buildInput();
    if (input === null) return;

    setSubmitting(true);
    try {
      if (goal === null) {
        const saved = await create.mutateAsync(input);
        setConflict(null);
        toast({ tone: 'success', title: t('goals.goals.form.created') });
        onSaved?.(saved);
        onOpenChange(false);
        return;
      }
      const patchInput: GoalUpdateInput = {
        baseRevision: revisionOverride ?? goal.revision,
        ...input,
      };
      const saved = await update.mutateAsync({ id: goal.id, input: patchInput });
      setConflict(null);
      toast({ tone: 'success', title: t('goals.goals.form.saved') });
      onSaved?.(saved);
      onOpenChange(false);
    } catch (error) {
      if (isGoalConflict(error)) {
        setConflict({ currentRevision: error.currentRevision, updatedAt: error.updatedAt });
      } else {
        notifyError(error, t('goals.goals.form.saveFailed'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    void persist();
  };

  const keepMine = () => {
    if (conflict === null) return;
    setConflictBusy('keep');
    void persist(conflict.currentRevision).finally(() => {
      setConflictBusy(null);
    });
  };

  const useServer = () => {
    if (goal === null) return;
    setConflictBusy('server');
    void getGoal(goal.id)
      .then((fresh) => {
        setPickedTitle(null);
        onReloaded(fresh);
      })
      .catch((error: unknown) => {
        notifyError(error, t('goals.goals.form.saveFailed'));
      })
      .finally(() => {
        setConflictBusy(null);
      });
  };

  const choosePage = (page_: NoteTarget) => {
    setPickedTitle(page_.title);
    patch({ pageId: page_.id });
    setPickerOpen(false);
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {goal === null ? t('goals.goals.form.createTitle') : t('goals.goals.form.editTitle')}
        </DialogTitle>
        <DialogDescription>{t('goals.goals.form.dialogDescription')}</DialogDescription>
      </DialogHeader>

      {conflict === null ? null : (
        <section
          role="alert"
          aria-label={t('goals.goals.form.conflictTitle')}
          className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
          <div className="grid min-w-0 gap-2">
            <div className="grid gap-0.5">
              <p className="text-md font-semibold">{t('goals.goals.form.conflictTitle')}</p>
              <p className="text-sm text-ink-2">
                {t('goals.goals.form.conflictDescription', {
                  time: formatDateTime(conflict.updatedAt),
                })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                onClick={keepMine}
                loading={conflictBusy === 'keep'}
                disabled={busy && conflictBusy !== 'keep'}
              >
                {t('goals.goals.form.keepMine')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={useServer}
                loading={conflictBusy === 'server'}
                disabled={busy && conflictBusy !== 'server'}
              >
                {t('goals.goals.form.useServer')}
              </Button>
            </div>
          </div>
        </section>
      )}

      <div className="grid max-h-[66vh] gap-4 overflow-y-auto pr-1">
        <Field label={t('goals.goals.form.title')} error={errors.title} required>
          <Input
            autoFocus
            value={draft.title}
            maxLength={LIMITS.goalTitle}
            dir="auto"
            placeholder={t('goals.goals.form.titlePlaceholder')}
            disabled={busy}
            onChange={(event) => {
              patch({ title: event.target.value });
            }}
          />
        </Field>

        <Field
          label={t('goals.goals.form.description')}
          hint={t('goals.goals.form.descriptionHint', { max: LIMITS.goalDescription })}
        >
          <Textarea
            value={draft.description}
            maxLength={LIMITS.goalDescription}
            rows={3}
            dir="auto"
            placeholder={t('goals.goals.form.descriptionPlaceholder')}
            disabled={busy}
            onChange={(event) => {
              patch({ description: event.target.value });
            }}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('goals.goals.form.area')}>
            <Select
              value={draft.lifeAreaId}
              disabled={busy || areas.isPending}
              onChange={(event) => {
                patch({ lifeAreaId: event.target.value });
              }}
            >
              <option value="">{t('goals.goals.form.areaNone')}</option>
              {areaItems.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </Select>
          </Field>

          <fieldset className="grid min-w-0 gap-1.5">
            <legend className="mb-1 text-md font-medium text-ink">
              {t('goals.goals.form.kind')}
            </legend>
            <RadioGroup
              orientation="vertical"
              value={draft.kind}
              disabled={busy}
              onValueChange={(value) => {
                if (value === 'numeric' || value === 'boolean' || value === 'milestones') {
                  patch({ kind: value });
                }
              }}
            >
              {KINDS.map((kind) => {
                const id = `${baseId}-tipo-${kind}`;
                return (
                  <div key={kind} className="flex items-center gap-2">
                    <RadioGroupItem id={id} value={kind} />
                    <Label htmlFor={id} className="font-normal">
                      {goalKindText(kind, t)}
                    </Label>
                  </div>
                );
              })}
            </RadioGroup>
            <p className="text-sm text-ink-3">{t('goals.goals.form.kindHint')}</p>
          </fieldset>
        </div>

        {numeric ? (
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label={t('goals.goals.form.unit')} hint={t('goals.goals.form.optional')}>
                <Input
                  value={draft.unit}
                  maxLength={LIMITS.unit}
                  dir="auto"
                  placeholder={t('goals.goals.form.unitPlaceholder')}
                  disabled={busy}
                  onChange={(event) => {
                    patch({ unit: event.target.value });
                  }}
                />
              </Field>
              <Field label={t('goals.goals.form.startValue')} error={errors.startValue} required>
                <Input
                  inputMode="decimal"
                  value={draft.startValueText}
                  placeholder={t('goals.goals.form.startValuePlaceholder')}
                  disabled={busy}
                  onChange={(event) => {
                    patch({ startValueText: event.target.value });
                  }}
                />
              </Field>
              <Field label={t('goals.goals.form.targetValue')} error={errors.targetValue} required>
                <Input
                  inputMode="decimal"
                  value={draft.targetValueText}
                  placeholder={t('goals.goals.form.targetValuePlaceholder')}
                  disabled={busy}
                  onChange={(event) => {
                    patch({ targetValueText: event.target.value });
                  }}
                />
              </Field>
            </div>
            <p className="text-sm text-ink-3">
              {reduction ? t('goals.goals.form.reduction') : t('goals.goals.form.targetHint')}
            </p>
          </div>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t('goals.goals.form.source')}
            help={t('goals.goals.form.sourceHint')}
            error={errors.source}
          >
            <Select
              value={draft.source}
              disabled={busy}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'manual' || value === 'habit') patch({ source: value });
              }}
            >
              <option value="manual">{t('goals.goals.source.manual')}</option>
              <option value="habit">{t('goals.goals.source.habit')}</option>
            </Select>
          </Field>

          {habitSource && numeric ? (
            <Field label={t('goals.goals.form.metric')} error={errors.metric}>
              <Select
                value={draft.habitMetric}
                disabled={busy}
                onChange={(event) => {
                  const value = event.target.value;
                  if (value === 'sum' || value === 'days') patch({ habitMetric: value });
                }}
              >
                <option value="sum">{goalMetricText('sum', t)}</option>
                <option value="days">{goalMetricText('days', t)}</option>
              </Select>
            </Field>
          ) : null}
        </div>

        {habitSource && numeric ? (
          <Field
            label={t('goals.goals.form.habit')}
            help={t('goals.goals.form.habitHint')}
            error={errors.habit}
          >
            <Select
              value={draft.habitId}
              disabled={busy || habits.isPending}
              onChange={(event) => {
                patch({ habitId: event.target.value });
              }}
            >
              <option value="">{t('goals.goals.form.habitPlaceholder')}</option>
              {habitMissing ? (
                <option value={draft.habitId}>{t('goals.goals.form.habitMissing')}</option>
              ) : null}
              {habitChoices.map((habit) => (
                <option key={habit.id} value={habit.id}>
                  {habit.title}
                </option>
              ))}
            </Select>
          </Field>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('goals.goals.form.startDay')} error={errors.startDay} required>
            <Input
              type="date"
              value={draft.startDay}
              disabled={busy}
              onChange={(event) => {
                patch({ startDay: event.target.value });
              }}
            />
          </Field>
          <Field
            label={t('goals.goals.form.dueDay')}
            hint={t('goals.goals.form.optional')}
            help={t('goals.goals.form.dueHint')}
            error={errors.dueDay}
          >
            <Input
              type="date"
              value={draft.dueDay}
              min={draft.startDay}
              disabled={busy}
              onChange={(event) => {
                patch({ dueDay: event.target.value });
              }}
            />
          </Field>
        </div>

        <div className="grid gap-2 rounded-lg border border-line bg-surface-2 p-3">
          <p className="text-md font-medium text-ink">{t('goals.goals.form.note')}</p>
          {draft.pageId.length === 0 ? (
            <p className="text-sm text-ink-3">{t('goals.goals.form.noteHint')}</p>
          ) : (
            <p className="min-w-0 text-sm text-ink-2">
              <bdi>{pageTitle ?? t('goals.goals.form.noteLinked')}</bdi>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={busy}
              onClick={() => {
                setPickerOpen(true);
              }}
            >
              {draft.pageId.length === 0
                ? t('goals.goals.form.notePick')
                : t('goals.goals.form.noteChange')}
            </Button>
            {draft.pageId.length === 0 ? null : (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  setPickedTitle(null);
                  patch({ pageId: '' });
                }}
              >
                {t('goals.goals.form.noteRemove')}
              </Button>
            )}
          </div>
        </div>
      </div>

      <DialogFooter>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={submitting} disabled={busy}>
          {t('common.save')}
        </Button>
      </DialogFooter>

      {pickerOpen ? <NotePickerDialog onOpenChange={setPickerOpen} onSelect={choosePage} /> : null}
    </form>
  );
}
