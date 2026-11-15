import { LIMITS, type RoutineDetail } from '@cupula/contracts';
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
  IconButton,
  Input,
  Label,
  Select,
  Switch,
  useToast,
} from '@cupula/ui';
import { ChevronDown, ChevronUp, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { useId, useRef, useState, type SyntheticEvent } from 'react';
import {
  useCreateRoutine,
  useReplaceRoutineSteps,
  useUpdateRoutine,
} from '../../api/agenda-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { getRoutine, isRoutineConflict } from '../../api/routines.ts';
import { reminderLabel } from './routine-card.tsx';

/**
 * Editor de rotina (contrato da fase 2, seções 2.5, 2.8, 7.2, 7.5–7.7 e 9.5/E4).
 *
 * Rotina não é evento: não tem recorrência com exceções, não tem local, não vai ao
 * Google. O formulário edita o bloco do dia — nome, ícone, horário, duração, dias da
 * semana, lembrete, ativa/pausada e a lista ordenada de passos (2.5).
 *
 * Duas escritas, na ordem: `PATCH /routines/:id` (metadados) e `PUT /routines/:id/steps`
 * (a lista completa, na ordem final). Na criação com passos, o `POST` vem primeiro e os
 * passos usam a revisão devolvida por ele. O `409` de revisão vira a barra de duas
 * saídas de 2.8, dentro do diálogo — nunca `ErrorState`.
 *
 * Celular (7.7): a folha encosta embaixo, os alvos têm 44 px e a rolagem fica dentro do
 * diálogo; nada empurra a página para o lado em 360 px.
 */

export interface RoutineEditorProps {
  readonly open: boolean;
  /** Rotina em edição; `null` cria uma nova. */
  readonly routine: RoutineDetail | null;
  readonly onOpenChange: (open: boolean) => void;
  /** Chamado depois de uma gravação bem-sucedida, com a rotina do servidor. */
  readonly onSaved?: ((routine: RoutineDetail) => void) | undefined;
}

interface ConflictState {
  readonly currentRevision: number;
  readonly updatedAt: number;
}

type ConflictAction = 'keep' | 'server';

/** Passo em edição: `id` nulo é passo novo; `key` só existe para a lista do React. */
interface DraftStep {
  readonly key: string;
  readonly id: string | null;
  readonly title: string;
  readonly durationMinutes: number | null;
}

interface Draft {
  readonly title: string;
  readonly icon: string;
  readonly startTime: string;
  readonly durationInput: string;
  readonly days: readonly number[];
  readonly reminderOffset: number | null;
  readonly isActive: boolean;
  readonly steps: readonly DraftStep[];
}

interface DraftErrors {
  title?: string;
  startTime?: string;
  duration?: string;
  days?: string;
  steps: Record<string, string>;
}

/** Ordem de exibição dos dias no editor: domingo primeiro, como a semana do app (3.6). */
const WEEK_DAYS: readonly {
  readonly day: number;
  readonly label:
    | 'calendar.routines.days.sun'
    | 'calendar.routines.days.mon'
    | 'calendar.routines.days.tue'
    | 'calendar.routines.days.wed'
    | 'calendar.routines.days.thu'
    | 'calendar.routines.days.fri'
    | 'calendar.routines.days.sat';
}[] = [
  { day: 0, label: 'calendar.routines.days.sun' },
  { day: 1, label: 'calendar.routines.days.mon' },
  { day: 2, label: 'calendar.routines.days.tue' },
  { day: 3, label: 'calendar.routines.days.wed' },
  { day: 4, label: 'calendar.routines.days.thu' },
  { day: 5, label: 'calendar.routines.days.fri' },
  { day: 6, label: 'calendar.routines.days.sat' },
];

/** Lembretes oferecidos no seletor, em minutos antes do bloco; `null` = sem lembrete. */
const REMINDER_OPTIONS: readonly (number | null)[] = [null, 0, 5, 10, 15, 30, 60, 120];

const NO_STEPS: readonly DraftStep[] = [];

function draftFrom(routine: RoutineDetail | null): Draft {
  if (routine === null) {
    return {
      title: '',
      icon: '',
      startTime: '07:00',
      durationInput: String(60),
      days: [1, 2, 3, 4, 5],
      reminderOffset: null,
      isActive: true,
      steps: NO_STEPS,
    };
  }
  return {
    title: routine.title,
    icon: routine.icon ?? '',
    startTime: routine.startTime,
    durationInput: String(routine.durationMinutes),
    days: routine.daysOfWeek,
    reminderOffset: routine.reminderOffsetMinutes,
    isActive: routine.isActive,
    steps: routine.steps.map((step) => ({
      key: step.id,
      id: step.id,
      title: step.title,
      durationMinutes: step.durationMinutes,
    })),
  };
}

/** Assinatura da lista de passos: o `PUT` só acontece quando ela muda de verdade. */
function stepsSignature(steps: readonly DraftStep[]): string {
  return steps.map((step) => `${step.id ?? `novo:${step.key}`}:${step.title.trim()}`).join('|');
}

function routineSignature(routine: RoutineDetail | null): string {
  if (routine === null) return '';
  return stepsSignature(
    routine.steps.map((step) => ({
      key: step.id,
      id: step.id,
      title: step.title,
      durationMinutes: step.durationMinutes,
    })),
  );
}

function durationOf(text: string): number | null {
  if (!/^\d{1,3}$/.test(text.trim())) return null;
  const minutes = Number(text.trim());
  if (minutes < LIMITS.routineDurationMinutesMin || minutes > LIMITS.routineDurationMinutesMax) {
    return null;
  }
  return minutes;
}

/** Diálogo controlado: quem abre decide o que fazer com a rotina salva. */
export function RoutineEditor({ open, routine, onOpenChange, onSaved }: RoutineEditorProps) {
  const t = useT();
  /*
   * "Usar a do servidor" recarrega o retrato e remonta o formulário: o rascunho local dá
   * lugar ao que está no servidor sem fechar o diálogo (2.8).
   */
  const [snapshot, setSnapshot] = useState<RoutineDetail | null>(routine);
  const [version, setVersion] = useState(0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <RoutineForm
          key={`${routine === null ? 'nova' : routine.id}:${version}`}
          routine={snapshot}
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

interface RoutineFormProps {
  readonly routine: RoutineDetail | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: ((routine: RoutineDetail) => void) | undefined;
  readonly onReloaded: (routine: RoutineDetail) => void;
}

function RoutineForm({ routine, onOpenChange, onSaved, onReloaded }: RoutineFormProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateRoutine();
  const update = useUpdateRoutine();
  const replaceSteps = useReplaceRoutineSteps();

  const baseId = useId();
  const nextStepKey = useRef(0);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(routine));
  const [errors, setErrors] = useState<DraftErrors>({ steps: {} });
  const [submitting, setSubmitting] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [conflictBusy, setConflictBusy] = useState<ConflictAction | null>(null);

  const busy = submitting || conflictBusy !== null;

  /*
   * Um valor de lembrete que não está na lista curta (dado de outra tela ou de versão
   * anterior) continua escolhível em vez de sumir silenciosamente do seletor.
   */
  const reminderChoices: (number | null)[] = [...REMINDER_OPTIONS];
  if (draft.reminderOffset !== null && !REMINDER_OPTIONS.includes(draft.reminderOffset)) {
    reminderChoices.push(draft.reminderOffset);
    reminderChoices.sort((left, right) => {
      if (left === null) return -1;
      if (right === null) return 1;
      return left - right;
    });
  }

  const patch = (next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const toggleDay = (day: number, checked: boolean) => {
    const days = checked
      ? [...draft.days.filter((item) => item !== day), day]
      : draft.days.filter((item) => item !== day);
    patch({ days: days.sort((left, right) => left - right) });
  };

  const addStep = () => {
    if (draft.steps.length >= LIMITS.routineSteps) return;
    nextStepKey.current += 1;
    patch({
      steps: [
        ...draft.steps,
        {
          key: `novo-${nextStepKey.current}`,
          id: null,
          title: '',
          durationMinutes: null,
        },
      ],
    });
  };

  const patchStep = (key: string, title: string) => {
    patch({
      steps: draft.steps.map((step) => (step.key === key ? { ...step, title } : step)),
    });
  };

  const removeStep = (key: string) => {
    patch({ steps: draft.steps.filter((step) => step.key !== key) });
  };

  const moveStep = (index: number, offset: number) => {
    const target = index + offset;
    if (target < 0 || target >= draft.steps.length) return;
    const steps = [...draft.steps];
    const moved = steps[index];
    const swapped = steps[target];
    if (moved === undefined || swapped === undefined) return;
    steps[index] = swapped;
    steps[target] = moved;
    patch({ steps });
  };

  const validate = (): { found: DraftErrors; duration: number | null } => {
    const found: DraftErrors = { steps: {} };
    if (draft.title.trim().length === 0) found.title = t('calendar.routines.editor.titleRequired');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.startTime)) {
      found.startTime = t('calendar.routines.editor.startTimeRequired');
    }
    const duration = durationOf(draft.durationInput);
    if (duration === null) found.duration = t('calendar.routines.editor.durationRange');
    if (draft.days.length === 0) found.days = t('calendar.routines.editor.daysRequired');
    for (const step of draft.steps) {
      if (step.title.trim().length === 0) {
        found.steps[step.key] = t('calendar.routines.editor.stepRequired');
      }
    }
    return { found, duration };
  };

  const hasErrors = (found: DraftErrors): boolean =>
    found.title !== undefined ||
    found.startTime !== undefined ||
    found.duration !== undefined ||
    found.days !== undefined ||
    Object.keys(found.steps).length > 0;

  const persist = async (revisionOverride?: number): Promise<void> => {
    if (busy) return;
    const { found, duration } = validate();
    setErrors(found);
    if (hasErrors(found) || duration === null) return;

    const meta = {
      title: draft.title.trim(),
      icon: draft.icon.trim().length === 0 ? null : draft.icon.trim(),
      startTime: draft.startTime,
      durationMinutes: duration,
      daysOfWeek: [...draft.days].sort((left, right) => left - right),
      reminderOffsetMinutes: draft.reminderOffset,
      isActive: draft.isActive,
    };
    const steps = draft.steps.map((step) => ({
      title: step.title.trim(),
      durationMinutes: step.durationMinutes,
      ...(step.id === null ? {} : { id: step.id }),
    }));
    const stepsDirty = stepsSignature(draft.steps) !== routineSignature(routine);

    setSubmitting(true);
    try {
      if (routine === null) {
        let saved = await create.mutateAsync({ input: meta });
        if (steps.length > 0) {
          try {
            saved = await replaceSteps.mutateAsync({
              id: saved.id,
              input: { baseRevision: saved.revision, steps },
            });
          } catch (error) {
            // A rotina existe; o que faltou foram os passos, e isso é dito sem mentir.
            onSaved?.(saved);
            onOpenChange(false);
            notifyError(error, t('calendar.routines.editor.stepsFailed'));
            return;
          }
        }
        setConflict(null);
        toast({ tone: 'success', title: t('calendar.routines.editor.created') });
        onSaved?.(saved);
        onOpenChange(false);
        return;
      }

      let saved = await update.mutateAsync({
        id: routine.id,
        input: { baseRevision: revisionOverride ?? routine.revision, ...meta },
      });
      if (stepsDirty) {
        saved = await replaceSteps.mutateAsync({
          id: routine.id,
          input: { baseRevision: saved.revision, steps },
        });
      }
      setConflict(null);
      toast({ tone: 'success', title: t('calendar.routines.editor.saved') });
      onSaved?.(saved);
      onOpenChange(false);
    } catch (error) {
      if (isRoutineConflict(error)) {
        setConflict({ currentRevision: error.currentRevision, updatedAt: error.updatedAt });
      } else {
        notifyError(error, t('calendar.routines.editor.saveFailed'));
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
    if (routine === null) return;
    setConflictBusy('server');
    void getRoutine(routine.id)
      .then((fresh) => {
        onReloaded(fresh);
      })
      .catch((error: unknown) => {
        notifyError(error, t('calendar.routines.editor.saveFailed'));
      })
      .finally(() => {
        setConflictBusy(null);
      });
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {routine === null
            ? t('calendar.routines.editor.createTitle')
            : t('calendar.routines.editor.editTitle')}
        </DialogTitle>
        <DialogDescription>{t('calendar.routines.editor.description')}</DialogDescription>
      </DialogHeader>

      {conflict === null ? null : (
        <section
          role="alert"
          aria-label={t('calendar.routines.editor.conflictTitle')}
          data-current-revision={conflict.currentRevision}
          className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink max-lg:[&_button]:min-h-11 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
          <div className="grid min-w-0 gap-2">
            <div className="grid gap-0.5">
              <p className="text-md font-semibold">{t('calendar.routines.editor.conflictTitle')}</p>
              <p className="text-sm text-ink-2">
                {t('calendar.routines.editor.conflictDescription', {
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
                {t('calendar.routines.editor.keepMine')}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={useServer}
                loading={conflictBusy === 'server'}
                disabled={busy && conflictBusy !== 'server'}
              >
                {t('calendar.routines.editor.useServer')}
              </Button>
            </div>
          </div>
        </section>
      )}

      <div className="grid max-h-[68vh] gap-4 overflow-y-auto pr-1">
        <Field label={t('calendar.routines.editor.title')} error={errors.title} required>
          <Input
            autoFocus
            value={draft.title}
            maxLength={LIMITS.routineTitle}
            dir="auto"
            placeholder={t('calendar.routines.editor.titlePlaceholder')}
            disabled={busy}
            onChange={(event) => {
              patch({ title: event.target.value });
            }}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('calendar.routines.editor.startTime')} error={errors.startTime} required>
            <Input
              type="time"
              value={draft.startTime}
              disabled={busy}
              onChange={(event) => {
                patch({ startTime: event.target.value });
              }}
            />
          </Field>
          <Field
            label={t('calendar.routines.editor.duration')}
            hint={t('calendar.routines.editor.durationHint')}
            error={errors.duration}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={LIMITS.routineDurationMinutesMin}
              max={LIMITS.routineDurationMinutesMax}
              value={draft.durationInput}
              disabled={busy}
              onChange={(event) => {
                patch({ durationInput: event.target.value });
              }}
            />
          </Field>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t('calendar.routines.editor.icon')}
            hint={t('calendar.routines.editor.iconHint')}
          >
            <Input
              value={draft.icon}
              maxLength={64}
              dir="auto"
              placeholder={t('calendar.routines.editor.iconPlaceholder')}
              disabled={busy}
              onChange={(event) => {
                patch({ icon: event.target.value });
              }}
            />
          </Field>
          <Field label={t('calendar.routines.editor.reminder')}>
            <Select
              value={draft.reminderOffset === null ? 'none' : String(draft.reminderOffset)}
              disabled={busy}
              onChange={(event) => {
                const value = event.target.value;
                patch({ reminderOffset: value === 'none' ? null : Number(value) });
              }}
            >
              {reminderChoices.map((option) => (
                <option key={option ?? 'none'} value={option === null ? 'none' : String(option)}>
                  {option === null
                    ? t('calendar.routines.editor.reminderNone')
                    : reminderLabel(option, t)}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-md font-medium text-ink">
            {t('calendar.routines.editor.days')}
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {WEEK_DAYS.map(({ day, label }) => {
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
                    {t(label)}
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

        <div className="flex items-center gap-3">
          <Switch
            id={`${baseId}-ativa`}
            checked={draft.isActive}
            disabled={busy}
            onCheckedChange={(checked) => {
              patch({ isActive: checked });
            }}
          />
          <div className="grid min-w-0 gap-0.5">
            <Label htmlFor={`${baseId}-ativa`} className="font-normal">
              {t('calendar.routines.editor.active')}
            </Label>
            <p className="text-sm text-ink-3">{t('calendar.routines.editor.activeHint')}</p>
          </div>
        </div>

        <fieldset className="grid gap-2">
          <legend className="mb-1 text-md font-medium text-ink">
            {t('calendar.routines.editor.steps')}
          </legend>
          <p className="text-xs text-ink-3">
            {t('calendar.routines.editor.stepsHint', {
              count: draft.steps.length,
              max: LIMITS.routineSteps,
            })}
          </p>

          {draft.steps.length === 0 ? (
            <p className="text-sm text-ink-3">{t('calendar.routines.editor.stepEmpty')}</p>
          ) : (
            <ol className="grid gap-2">
              {draft.steps.map((step, index) => {
                const label = step.title.trim();
                const name =
                  label.length === 0
                    ? t('calendar.routines.editor.stepLabel', { number: index + 1 })
                    : label;
                return (
                  <li
                    key={step.key}
                    className="grid gap-2 rounded-lg border border-line bg-surface-2 p-3"
                  >
                    <Field
                      label={t('calendar.routines.editor.stepLabel', { number: index + 1 })}
                      error={errors.steps[step.key]}
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Input
                          className="min-w-0 flex-1 basis-40"
                          value={step.title}
                          maxLength={LIMITS.routineStepTitle}
                          dir="auto"
                          placeholder={t('calendar.routines.editor.stepPlaceholder')}
                          disabled={busy}
                          onChange={(event) => {
                            patchStep(step.key, event.target.value);
                          }}
                        />
                        <div className="flex items-center gap-1">
                          <IconButton
                            label={t('calendar.routines.editor.moveUp', { title: name })}
                            className="max-sm:min-w-11"
                            disabled={busy || index === 0}
                            onClick={() => {
                              moveStep(index, -1);
                            }}
                          >
                            <ChevronUp aria-hidden="true" />
                          </IconButton>
                          <IconButton
                            label={t('calendar.routines.editor.moveDown', { title: name })}
                            className="max-sm:min-w-11"
                            disabled={busy || index === draft.steps.length - 1}
                            onClick={() => {
                              moveStep(index, 1);
                            }}
                          >
                            <ChevronDown aria-hidden="true" />
                          </IconButton>
                          <IconButton
                            label={t('calendar.routines.editor.removeStep', { title: name })}
                            className="text-danger-ink max-sm:min-w-11"
                            disabled={busy}
                            onClick={() => {
                              removeStep(step.key);
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                          </IconButton>
                        </div>
                      </div>
                    </Field>
                  </li>
                );
              })}
            </ol>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              iconStart={<Plus aria-hidden="true" />}
              disabled={busy || draft.steps.length >= LIMITS.routineSteps}
              onClick={addStep}
            >
              {t('calendar.routines.editor.addStep')}
            </Button>
            {draft.steps.length >= LIMITS.routineSteps ? (
              <p className="text-sm text-ink-3">
                {t('calendar.routines.editor.stepsLimit', { count: LIMITS.routineSteps })}
              </p>
            ) : null}
          </div>
        </fieldset>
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
    </form>
  );
}
