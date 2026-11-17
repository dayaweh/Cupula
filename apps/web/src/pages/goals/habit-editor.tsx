import { LIMITS, type HabitDetail } from '@cupula/contracts';
import { formatDateTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Label,
  Select,
  useToast,
} from '@cupula/ui';
import { TriangleAlert } from 'lucide-react';
import { useId, useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { getHabit, isHabitConflict } from '../../api/habits.ts';
import { useCreateHabit, useUpdateHabit } from '../../api/habits-hooks.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { usePage } from '../../api/notes-hooks.ts';
import { NotePickerDialog, type NoteTarget } from '../calendar/note-picker.tsx';
import { isDayKey, todayInZone } from './habit-date.ts';
import { useUserTimeZone } from './habit-time-zone.ts';

/*
 * Formulário de hábito (contrato da fase 4, seções 2.3, 2.4, 3.1, 6.1 e 7.3).
 *
 * Todos os campos do hábito, com as regras cruzadas do contrato: caixa não tem meta, unidade
 * nem incremento; quantidade exige meta > 0 e incremento de até dez vezes a meta; dias da
 * semana só em `weekdays` e vezes por semana só em `weekly`; lembrete é `HH:MM` opcional.
 *
 * **R5**: mudar a meta diária recalcula sequência e calor do histórico inteiro (a regra é
 * única e usa a meta atual, 2.3). O formulário avisa antes de salvar, sem impedir: corrigir a
 * meta é legítimo, o número é que fica honesto.
 *
 * A escrita leva `baseRevision`; `409` vira a barra de duas saídas ("manter a minha" ou "usar
 * a do servidor"), como no editor de rotina.
 */

export interface HabitEditorProps {
  readonly open: boolean;
  /** Hábito em edição; `null` cria um novo. */
  readonly habit: HabitDetail | null;
  readonly onOpenChange: (open: boolean) => void;
  /** Chamado depois de uma gravação bem-sucedida, com o hábito do servidor. */
  readonly onSaved?: ((habit: HabitDetail) => void) | undefined;
}

interface ConflictState {
  readonly currentRevision: number;
  readonly updatedAt: number;
}

type ConflictAction = 'keep' | 'server';

interface Draft {
  readonly title: string;
  readonly icon: string;
  readonly lifeAreaId: string;
  readonly kind: HabitDetail['kind'];
  readonly targetInput: string;
  readonly unit: string;
  readonly stepInput: string;
  readonly frequency: HabitDetail['frequency'];
  readonly days: readonly number[];
  readonly timesPerWeekInput: string;
  readonly reminderTime: string;
  readonly startDay: string;
  readonly pageId: string;
}

interface DraftErrors {
  title?: string;
  target?: string;
  step?: string;
  days?: string;
  timesPerWeek?: string;
  startDay?: string;
}

/** Ordem de exibição dos dias (domingo primeiro, como a semana do app). */
const WEEK_DAYS = [0, 1, 2, 3, 4, 5, 6] as const;

const DAY_LABEL = [
  'calendar.routines.days.sun',
  'calendar.routines.days.mon',
  'calendar.routines.days.tue',
  'calendar.routines.days.wed',
  'calendar.routines.days.thu',
  'calendar.routines.days.fri',
  'calendar.routines.days.sat',
] as const;

const DECIMAL = /^\d+(\.\d{1,3})?$/;

/** Número positivo com até três casas; `null` quando o texto não serve (6.1). */
function positiveNumber(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (!DECIMAL.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function draftFrom(habit: HabitDetail | null, today: string): Draft {
  if (habit === null) {
    return {
      title: '',
      icon: '',
      lifeAreaId: '',
      kind: 'check',
      targetInput: '',
      unit: '',
      stepInput: '',
      frequency: 'daily',
      days: [0, 1, 2, 3, 4, 5, 6],
      timesPerWeekInput: '3',
      reminderTime: '',
      startDay: today,
      pageId: '',
    };
  }
  return {
    title: habit.title,
    icon: habit.icon ?? '',
    lifeAreaId: habit.lifeAreaId ?? '',
    kind: habit.kind,
    targetInput: habit.target === null ? '' : String(habit.target),
    unit: habit.unit ?? '',
    stepInput: habit.step === null ? '' : String(habit.step),
    frequency: habit.frequency,
    days: habit.daysOfWeek ?? [0, 1, 2, 3, 4, 5, 6],
    timesPerWeekInput: habit.timesPerWeek === null ? '3' : String(habit.timesPerWeek),
    reminderTime: habit.reminderTime ?? '',
    startDay: habit.startDay,
    pageId: habit.pageId ?? '',
  };
}

/** Diálogo controlado: quem abre decide o que fazer com o hábito salvo. */
export function HabitEditor({ open, habit, onOpenChange, onSaved }: HabitEditorProps) {
  const t = useT();
  /*
   * "Usar a do servidor" recarrega o retrato e remonta o formulário: o rascunho local dá lugar
   * ao que está no servidor sem fechar o diálogo (mesma saída do editor de rotina).
   */
  const [snapshot, setSnapshot] = useState<HabitDetail | null>(habit);
  const [version, setVersion] = useState(0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <HabitForm
          key={`${habit === null ? 'novo' : habit.id}:${version}`}
          habit={snapshot}
          onOpenChange={onOpenChange}
          onSaved={onSaved}
          onReloaded={(next) => {
            setSnapshot(next);
            setVersion((current) => current + 1);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

interface HabitFormProps {
  readonly habit: HabitDetail | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: ((habit: HabitDetail) => void) | undefined;
  readonly onReloaded: (habit: HabitDetail) => void;
}

function HabitForm({ habit, onOpenChange, onSaved, onReloaded }: HabitFormProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateHabit();
  const update = useUpdateHabit();
  const lifeAreas = useLifeAreas();
  const timeZone = useUserTimeZone();
  const baseId = useId();
  const [draft, setDraft] = useState<Draft>(() => draftFrom(habit, todayInZone(timeZone)));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [conflictBusy, setConflictBusy] = useState<ConflictAction | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedTitle, setPickedTitle] = useState<string | null>(null);

  // A nota ligada: o título vem da página, para a pessoa saber o que está ligado (I5).
  const page = usePage(draft.pageId);
  const pageTitle = pickedTitle ?? page.data?.title ?? null;

  const busy = submitting || conflictBusy !== null;

  const patch = (next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const toggleDay = (day: number, checked: boolean) => {
    const days = checked
      ? [...draft.days.filter((item) => item !== day), day]
      : draft.days.filter((item) => item !== day);
    patch({ days: [...days].sort((left, right) => left - right) });
  };

  const target = positiveNumber(draft.targetInput);
  const step = draft.stepInput.trim().length === 0 ? null : positiveNumber(draft.stepInput);
  const timesPerWeek = /^[1-7]$/.test(draft.timesPerWeekInput.trim())
    ? Number(draft.timesPerWeekInput.trim())
    : null;

  // R5: a meta mudou num hábito de quantidade já existente — o passado será recalculado.
  const targetChanged =
    habit !== null &&
    habit.kind === 'quantity' &&
    draft.kind === 'quantity' &&
    target !== null &&
    target !== habit.target;

  const validate = (): DraftErrors => {
    const found: DraftErrors = {};
    if (draft.title.trim().length === 0) found.title = t('goals.habits.editor.titleRequired');
    if (draft.kind === 'quantity') {
      if (target === null || target > LIMITS.habitValue) {
        found.target = t('goals.habits.editor.targetRange');
      }
      if (draft.stepInput.trim().length > 0) {
        if (step === null) {
          found.step = t('goals.habits.editor.stepRange');
        } else if (target !== null && step > target * 10) {
          found.step = t('goals.habits.editor.stepTooBig');
        }
      }
    }
    if (draft.frequency === 'weekdays' && draft.days.length === 0) {
      found.days = t('goals.habits.editor.daysRequired');
    }
    if (draft.frequency === 'weekly' && timesPerWeek === null) {
      found.timesPerWeek = t('goals.habits.editor.timesPerWeekRequired');
    }
    if (!isDayKey(draft.startDay)) found.startDay = t('goals.habits.editor.startDayInvalid');
    return found;
  };

  const persist = async (revisionOverride?: number): Promise<void> => {
    if (busy) return;
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const meta = {
      title: draft.title.trim(),
      icon: draft.icon.trim().length === 0 ? null : draft.icon.trim(),
      lifeAreaId: draft.lifeAreaId.length === 0 ? null : draft.lifeAreaId,
      kind: draft.kind,
      target: draft.kind === 'quantity' ? target : null,
      unit: draft.kind === 'quantity' && draft.unit.trim().length > 0 ? draft.unit.trim() : null,
      step: draft.kind === 'quantity' ? step : null,
      frequency: draft.frequency,
      daysOfWeek:
        draft.frequency === 'weekdays' ? [...draft.days].sort((left, right) => left - right) : null,
      timesPerWeek: draft.frequency === 'weekly' ? timesPerWeek : null,
      reminderTime: draft.reminderTime.length === 0 ? null : draft.reminderTime,
      startDay: draft.startDay,
      pageId: draft.pageId.length === 0 ? null : draft.pageId,
    };

    setSubmitting(true);
    try {
      if (habit === null) {
        const saved = await create.mutateAsync(meta);
        setConflict(null);
        toast({ tone: 'success', title: t('goals.habits.editor.created') });
        onSaved?.(saved);
        onOpenChange(false);
        return;
      }
      const saved = await update.mutateAsync({
        id: habit.id,
        input: { baseRevision: revisionOverride ?? habit.revision, ...meta },
      });
      setConflict(null);
      toast({ tone: 'success', title: t('goals.habits.editor.saved') });
      onSaved?.(saved);
      onOpenChange(false);
    } catch (error) {
      if (isHabitConflict(error)) {
        setConflict({ currentRevision: error.currentRevision, updatedAt: error.updatedAt });
      } else {
        notifyError(error, t('goals.habits.editor.saveFailed'));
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
    if (habit === null) return;
    setConflictBusy('server');
    void getHabit(habit.id)
      .then((fresh) => {
        setPickedTitle(null);
        onReloaded(fresh);
      })
      .catch((error: unknown) => {
        notifyError(error, t('goals.habits.editor.saveFailed'));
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

  const areas = lifeAreas.data?.items ?? [];

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {habit === null
            ? t('goals.habits.editor.createTitle')
            : t('goals.habits.editor.editTitle')}
        </DialogTitle>
        <DialogDescription>{t('goals.habits.editor.description')}</DialogDescription>
      </DialogHeader>

      {conflict === null ? null : (
        <section
          role="alert"
          aria-label={t('goals.habits.editor.conflictTitle')}
          data-current-revision={conflict.currentRevision}
          className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink max-lg:[&_button]:min-h-11 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
          <div className="grid min-w-0 gap-2">
            <div className="grid gap-0.5">
              <p className="text-md font-semibold">{t('goals.habits.editor.conflictTitle')}</p>
              <p className="text-sm text-ink-2">
                {t('goals.habits.editor.conflictDescription', {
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
                {t('goals.habits.editor.keepMine')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={useServer}
                loading={conflictBusy === 'server'}
                disabled={busy && conflictBusy !== 'server'}
              >
                {t('goals.habits.editor.useServer')}
              </Button>
            </div>
          </div>
        </section>
      )}

      {targetChanged ? (
        <p
          role="status"
          className="rounded-lg border border-warning-mid bg-warning-soft p-3 text-sm text-warning-ink"
        >
          {t('goals.habits.editor.targetChangedWarning')}
        </p>
      ) : null}

      <div className="grid max-h-[68vh] gap-4 overflow-y-auto pr-1">
        <Field label={t('goals.habits.editor.title')} error={errors.title} required>
          <Input
            autoFocus
            value={draft.title}
            maxLength={LIMITS.habitTitle}
            dir="auto"
            placeholder={t('goals.habits.editor.titlePlaceholder')}
            disabled={busy}
            onChange={(event) => {
              patch({ title: event.target.value });
            }}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('goals.habits.editor.kind')}>
            <Select
              value={draft.kind}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.value;
                if (next === 'check' || next === 'quantity') {
                  patch({ kind: next });
                  setErrors({});
                }
              }}
            >
              <option value="check">{t('goals.habits.editor.kindCheck')}</option>
              <option value="quantity">{t('goals.habits.editor.kindQuantity')}</option>
            </Select>
          </Field>
          <Field label={t('goals.habits.editor.area')}>
            <Select
              value={draft.lifeAreaId}
              disabled={busy}
              onChange={(event) => {
                patch({ lifeAreaId: event.target.value });
              }}
            >
              <option value="">{t('goals.habits.editor.noArea')}</option>
              {areas.map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {draft.kind === 'quantity' ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label={t('goals.habits.editor.target')} error={errors.target} required>
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={draft.targetInput}
                placeholder="3"
                disabled={busy}
                onChange={(event) => {
                  patch({ targetInput: event.target.value });
                }}
              />
            </Field>
            <Field label={t('goals.habits.editor.unit')}>
              <Input
                value={draft.unit}
                maxLength={LIMITS.unit}
                dir="auto"
                placeholder={t('goals.habits.editor.unitPlaceholder')}
                disabled={busy}
                onChange={(event) => {
                  patch({ unit: event.target.value });
                }}
              />
            </Field>
            <Field
              label={t('goals.habits.editor.step')}
              hint={t('goals.habits.editor.stepHint')}
              error={errors.step}
            >
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={draft.stepInput}
                placeholder={t('goals.habits.editor.stepPlaceholder')}
                disabled={busy}
                onChange={(event) => {
                  patch({ stepInput: event.target.value });
                }}
              />
            </Field>
          </div>
        ) : (
          <p className="text-sm text-ink-3">{t('goals.habits.editor.checkHint')}</p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('goals.habits.editor.frequency')}>
            <Select
              value={draft.frequency}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.value;
                if (next === 'daily' || next === 'weekdays' || next === 'weekly') {
                  patch({ frequency: next });
                  setErrors({});
                }
              }}
            >
              <option value="daily">{t('goals.habits.editor.frequencyDaily')}</option>
              <option value="weekdays">{t('goals.habits.editor.frequencyWeekdays')}</option>
              <option value="weekly">{t('goals.habits.editor.frequencyWeekly')}</option>
            </Select>
          </Field>
          {draft.frequency === 'weekly' ? (
            <Field
              label={t('goals.habits.editor.timesPerWeek')}
              error={errors.timesPerWeek}
              required
            >
              <Input
                type="number"
                inputMode="numeric"
                min={1}
                max={7}
                value={draft.timesPerWeekInput}
                disabled={busy}
                onChange={(event) => {
                  patch({ timesPerWeekInput: event.target.value });
                }}
              />
            </Field>
          ) : (
            <Field label={t('goals.habits.editor.reminder')}>
              <Input
                type="time"
                value={draft.reminderTime}
                disabled={busy}
                onChange={(event) => {
                  patch({ reminderTime: event.target.value });
                }}
              />
            </Field>
          )}
        </div>

        {draft.frequency === 'weekdays' ? (
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-md font-medium text-ink">
              {t('goals.habits.editor.days')}
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {WEEK_DAYS.map((day) => {
                const id = `${baseId}-dia-${day}`;
                return (
                  <div key={day} className="flex items-center gap-2">
                    <Checkbox
                      id={id}
                      checked={draft.days.includes(day)}
                      disabled={busy}
                      onCheckedChange={(next) => {
                        toggleDay(day, next === true);
                      }}
                    />
                    <Label htmlFor={id} className="font-normal">
                      {t(DAY_LABEL[day])}
                    </Label>
                  </div>
                );
              })}
            </div>
            {errors.days === undefined ? null : (
              <p role="alert" className="text-sm font-medium text-danger-ink">
                {errors.days}
              </p>
            )}
          </fieldset>
        ) : null}

        {draft.frequency === 'weekly' ? (
          <Field label={t('goals.habits.editor.reminder')}>
            <Input
              type="time"
              value={draft.reminderTime}
              disabled={busy}
              onChange={(event) => {
                patch({ reminderTime: event.target.value });
              }}
            />
          </Field>
        ) : null}

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('goals.habits.editor.icon')} hint={t('goals.habits.editor.iconHint')}>
            <Input
              value={draft.icon}
              maxLength={LIMITS.iconName}
              dir="auto"
              placeholder={t('goals.habits.editor.iconPlaceholder')}
              disabled={busy}
              onChange={(event) => {
                patch({ icon: event.target.value });
              }}
            />
          </Field>
          <Field label={t('goals.habits.editor.startDay')} error={errors.startDay}>
            <Input
              type="date"
              value={draft.startDay}
              disabled={busy}
              onChange={(event) => {
                patch({ startDay: event.target.value });
              }}
            />
          </Field>
        </div>

        <div className="grid gap-2 rounded-lg border border-line bg-surface-2 p-3">
          <p className="text-md font-medium text-ink">{t('goals.habits.editor.note')}</p>
          {draft.pageId.length === 0 ? (
            <p className="text-sm text-ink-3">{t('goals.habits.editor.noteHint')}</p>
          ) : (
            <p className="min-w-0 text-sm text-ink-2">
              <bdi>{pageTitle ?? t('goals.habits.editor.noteLinked')}</bdi>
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
                ? t('goals.habits.editor.notePick')
                : t('goals.habits.editor.noteChange')}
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
                {t('goals.habits.editor.noteRemove')}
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
