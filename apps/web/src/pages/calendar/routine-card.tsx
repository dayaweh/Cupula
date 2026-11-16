import type { RoutineDayStatus, RoutineDetail } from '@cupula/contracts';
import type { Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, Checkbox, IconButton, Label, Progress, cn } from '@cupula/ui';
import { Clock, ListChecks, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useCheckRoutineStep } from '../../api/agenda-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';

/**
 * Cartões de rotina (contrato da fase 2, seções 2.5, 7.2 e 7.5–7.7, pista E4).
 *
 * Rotina é ritual do dia: um bloco com horário e passos que se marcam **no dia**. Aqui
 * moram duas peças:
 *
 * - `RoutineCard`, a rotina de hoje com os passos marcáveis: a marcação passa por
 *   `useCheckRoutineStep` e o resultado é anunciado em uma região `aria-live="polite"`
 *   (7.6), com a contagem do dia sempre visível;
 * - `RoutineListRow`, a linha de "Todas as rotinas", com horário, dias, lembrete e as
 *   ações de editar e excluir.
 *
 * Não há histórico de execução nesta fase: o cartão mostra só hoje. A cor nunca é o
 * único indicador — o ícone e o texto acompanham.
 */

const MINUTES_IN_DAY = 24 * 60;

/** Nomes curtos dos dias da semana, na ordem de `days_of_week` (0 = domingo). */
const WEEKDAY_KEYS = [
  'calendar.routines.days.sun',
  'calendar.routines.days.mon',
  'calendar.routines.days.tue',
  'calendar.routines.days.wed',
  'calendar.routines.days.thu',
  'calendar.routines.days.fri',
  'calendar.routines.days.sat',
] as const;

const MINUTES_OF_DAY = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Minutos desde a meia-noite de um `HH:MM`; `null` quando o texto não é uma hora. */
function minutesOfDay(value: string): number | null {
  const match = MINUTES_OF_DAY.exec(value);
  if (match === null) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/** `HH:MM` de minutos desde a meia-noite, dando a volta quando passa de 24 h. */
function timeText(minutes: number): string {
  const wrapped = ((minutes % MINUTES_IN_DAY) + MINUTES_IN_DAY) % MINUTES_IN_DAY;
  const hour = Math.floor(wrapped / 60);
  return `${String(hour).padStart(2, '0')}:${String(wrapped % 60).padStart(2, '0')}`;
}

/** Faixa de horário do bloco: `07:00–08:00`. */
export function routineTimeRange(startTime: string, durationMinutes: number, t: Translate): string {
  const start = minutesOfDay(startTime);
  if (start === null) return startTime;
  return t('calendar.routines.card.timeRange', {
    start: timeText(start),
    end: timeText(start + durationMinutes),
  });
}

/** Dias da semana em texto curto: "Todos os dias", "Dias úteis" ou "seg, qua, sex". */
export function weekdaysText(days: readonly number[], t: Translate): string {
  const unique = [...new Set(days)]
    .filter((day) => day >= 0 && day <= 6)
    .sort((left, right) => left - right);
  if (unique.length === 7) return t('calendar.routines.days.everyday');
  if (unique.length === 5 && unique.every((day, index) => day === index + 1)) {
    return t('calendar.routines.days.weekdays');
  }
  return unique
    .map((day) => {
      const key = WEEKDAY_KEYS[day];
      return key === undefined ? '' : t(key);
    })
    .filter((name) => name.length > 0)
    .join(', ');
}

/** "Na hora", "10 minutos antes", "1 hora antes", "1 dia antes". */
export function reminderLabel(minutes: number, t: Translate): string {
  if (minutes === 0) return t('calendar.routines.editor.reminderOnTime');
  if (minutes % 1_440 === 0) {
    return t('calendar.routines.editor.reminderDays', { count: minutes / 1_440 });
  }
  if (minutes % 60 === 0) {
    return t('calendar.routines.editor.reminderHours', { count: minutes / 60 });
  }
  return t('calendar.routines.editor.reminderMinutes', { count: minutes });
}

/* ------------------------------------------------------------------------------------------------
 * Rotina de hoje, com os passos marcáveis
 * ---------------------------------------------------------------------------------------------- */

export interface RoutineCardProps {
  readonly status: RoutineDayStatus;
  /** Abre o editor; sem ele, o cartão não mostra a ação de editar. */
  readonly onEdit?: (() => void) | undefined;
}

export function RoutineCard({ status, onEdit }: RoutineCardProps) {
  const t = useT();
  const notifyError = useErrorToast();
  const check = useCheckRoutineStep();
  const [announcement, setAnnouncement] = useState('');
  const headingId = `rotina-${status.routineId}`;

  const toggle = (stepId: string, title: string, checked: boolean) => {
    check.mutate(
      { id: status.routineId, input: { stepId, day: status.day, checked } },
      {
        onSuccess: (next) => {
          setAnnouncement(
            t(
              checked
                ? 'calendar.routines.card.checkedAnnounce'
                : 'calendar.routines.card.uncheckedAnnounce',
              { step: title, checked: next.checked, total: next.total },
            ),
          );
        },
        onError: (error) => {
          notifyError(error, t('calendar.routines.card.checkFailed'));
        },
      },
    );
  };

  return (
    <Card padding="lg" role="region" aria-labelledby={headingId} className="grid gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <span
          aria-hidden="true"
          data-area="calendar"
          className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep"
        >
          {status.icon === null ? (
            <ListChecks className="size-5" />
          ) : (
            <span className="text-lg">{status.icon}</span>
          )}
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h3
            id={headingId}
            className="min-w-0 font-display text-lg leading-snug font-medium break-words text-ink"
          >
            <bdi>{status.title}</bdi>
          </h3>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            <span className="tabular-nums">
              {routineTimeRange(status.startTime, status.durationMinutes, t)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{t('calendar.routines.card.minutes', { count: status.durationMinutes })}</span>
            {status.done ? (
              <Badge tone="success" size="sm">
                {t('calendar.routines.card.done')}
              </Badge>
            ) : null}
          </p>
        </div>
        {onEdit === undefined ? null : (
          <Button
            variant="secondary"
            size="sm"
            className="max-sm:min-h-11"
            iconStart={<Pencil aria-hidden="true" />}
            onClick={onEdit}
          >
            {t('calendar.routines.card.edit')}
          </Button>
        )}
      </div>

      {status.total === 0 ? (
        <p className="text-sm text-ink-3">{t('calendar.routines.card.noSteps')}</p>
      ) : (
        <>
          <div className="grid gap-1.5">
            <p className="text-sm text-ink-2">
              {t('calendar.routines.card.stepCount', {
                count: status.total,
                checked: status.checked,
                total: status.total,
              })}
            </p>
            <Progress
              value={status.checked}
              max={status.total}
              size="sm"
              label={t('calendar.routines.card.progressLabel', { title: status.title })}
            />
          </div>

          <fieldset className="grid gap-1">
            <legend className="sr-only">{t('calendar.routines.card.steps')}</legend>
            <ul className="divide-y divide-line">
              {status.steps.map((step) => {
                const id = `passo-${step.stepId}`;
                return (
                  <li key={step.stepId} className="flex min-w-0 items-center gap-3 py-2">
                    <Checkbox
                      id={id}
                      checked={step.checked}
                      disabled={check.isPending}
                      onCheckedChange={(next) => {
                        toggle(step.stepId, step.title, next === true);
                      }}
                    />
                    <Label
                      htmlFor={id}
                      className={cn(
                        'min-w-0 flex-1 font-normal break-words',
                        step.checked && 'text-ink-3 line-through',
                      )}
                    >
                      <bdi>{step.title}</bdi>
                    </Label>
                    {step.durationMinutes === null ? null : (
                      <span className="shrink-0 text-sm text-ink-3 tabular-nums">
                        {t('calendar.routines.card.minutes', { count: step.durationMinutes })}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </fieldset>
        </>
      )}

      {/* Anúncio para leitores de tela (7.6): a contagem pós-marcação, sem roubar o foco. */}
      <p aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </Card>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Linha de "Todas as rotinas"
 * ---------------------------------------------------------------------------------------------- */

export interface RoutineListRowProps {
  readonly routine: RoutineDetail;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}

export function RoutineListRow({ routine, onEdit, onDelete }: RoutineListRowProps) {
  const t = useT();

  return (
    <Card variant="inset" padding="md" className="grid gap-2">
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
        <div className="grid min-w-0 flex-1 gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <h3 className="min-w-0 font-display text-md leading-snug font-medium break-words text-ink">
              <bdi>{routine.title}</bdi>
            </h3>
            {routine.isActive ? null : (
              <Badge tone="neutral" size="sm">
                {t('calendar.routines.card.inactive')}
              </Badge>
            )}
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            <span className="tabular-nums">
              {routineTimeRange(routine.startTime, routine.durationMinutes, t)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{weekdaysText(routine.daysOfWeek, t)}</span>
            <span aria-hidden="true">·</span>
            <span>{t('calendar.routines.row.steps', { count: routine.steps.length })}</span>
            <span aria-hidden="true">·</span>
            <span>
              {routine.reminderOffsetMinutes === null
                ? t('calendar.routines.card.reminderNone')
                : t('calendar.routines.card.reminder', {
                    label: reminderLabel(routine.reminderOffsetMinutes, t),
                  })}
            </span>
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            label={t('calendar.routines.card.editLabel', { title: routine.title })}
            className="max-sm:min-h-11 max-sm:min-w-11"
            onClick={onEdit}
          >
            <Pencil aria-hidden="true" />
          </IconButton>
          <IconButton
            label={t('calendar.routines.row.removeLabel', { title: routine.title })}
            className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
          </IconButton>
        </div>
      </div>
    </Card>
  );
}
