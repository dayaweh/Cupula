import { LIMITS, type Goal, type GoalCheckin } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Card, Field, IconButton, Input, useToast } from '@cupula/ui';
import { Trash2 } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useAddGoalCheckin, useRemoveGoalCheckin } from '../../api/goals-hooks.ts';
import { useUserTimeZone } from './habit-time-zone.ts';
import { dayText, isGoalDay, parseGoalNumber, todayDay, valueText } from './goal-status.tsx';

/**
 * Registros de progresso da meta manual (contrato da fase 4, seções 2.6, 4.3 e 7.1).
 *
 * Cada registro tem dia, valor e nota opcional; o **último** vale como valor atual (2.6).
 * A ordem da lista é a da leitura: dia mais recente primeiro. Meta de hábito não chega
 * aqui: o valor vem do hábito ligado e a tela diz isso em vez de oferecer o formulário.
 *
 * O dia padrão e o máximo do campo são **do fuso do usuário** (2.2 e REV-4-20): perto da
 * meia-noite, o "hoje" da tela é o mesmo que o servidor aceita.
 */

export interface GoalCheckinsProps {
  readonly goal: Goal;
  readonly checkins: readonly GoalCheckin[];
}

interface DraftErrors {
  day?: string;
  value?: string;
}

export function GoalCheckins({ goal, checkins }: GoalCheckinsProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const add = useAddGoalCheckin();
  const remove = useRemoveGoalCheckin();
  const timeZone = useUserTimeZone();

  const today = todayDay(timeZone);
  // O campo nasce sem valor: enquanto as configurações carregam, "hoje" acompanha o fuso.
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const day = pickedDay ?? today;
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<DraftErrors>({});

  const limitReached = checkins.length >= LIMITS.goalCheckins;
  const sorted = [...checkins].sort(
    (left, right) => right.day.localeCompare(left.day) || right.createdAt - left.createdAt,
  );

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found: DraftErrors = {};
    if (!isGoalDay(day)) found.day = t('goals.goals.checkins.dayRequired');
    else if (day > today) found.day = t('goals.goals.checkins.dayFuture');
    const parsed = parseGoalNumber(value);
    if (value.trim().length === 0) found.value = t('goals.goals.checkins.valueRequired');
    else if (parsed === null) found.value = t('goals.goals.checkins.valueInvalid');
    setErrors(found);
    if (found.day !== undefined || found.value !== undefined || parsed === null) return;

    add.mutate(
      {
        id: goal.id,
        input: {
          day,
          value: parsed,
          note: note.trim().length === 0 ? null : note.trim(),
        },
      },
      {
        onSuccess: () => {
          setValue('');
          setNote('');
          toast({ tone: 'success', title: t('goals.goals.checkins.added') });
        },
        onError: (error) => {
          notifyError(error, t('goals.goals.checkins.addFailed'));
        },
      },
    );
  };

  const removeCheckin = (checkin: GoalCheckin) => {
    remove.mutate(
      { id: goal.id, checkinId: checkin.id },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('goals.goals.checkins.removed') });
        },
        onError: (error) => {
          notifyError(error, t('goals.goals.checkins.removeFailed'));
        },
      },
    );
  };

  return (
    <Card padding="md" className="grid gap-4">
      <div className="grid gap-0.5">
        <h2 className="font-display text-xl leading-snug font-medium text-ink">
          {t('goals.goals.checkins.title')}
        </h2>
        <p className="text-sm text-ink-3">{t('goals.goals.checkins.description')}</p>
      </div>

      <form noValidate onSubmit={submit} className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,11rem)_minmax(0,8rem)_minmax(0,1fr)]">
          <Field label={t('goals.goals.checkins.day')} error={errors.day} required>
            <Input
              type="date"
              value={day}
              max={today}
              disabled={add.isPending || limitReached}
              onChange={(event) => {
                setPickedDay(event.target.value);
              }}
            />
          </Field>
          <Field label={t('goals.goals.checkins.value')} error={errors.value} required>
            <Input
              inputMode="decimal"
              value={value}
              placeholder={goal.unit ?? undefined}
              disabled={add.isPending || limitReached}
              onChange={(event) => {
                setValue(event.target.value);
              }}
            />
          </Field>
          <Field
            label={t('goals.goals.checkins.note')}
            hint={t('goals.goals.form.optional')}
            help={t('goals.goals.checkins.noteHint', { max: LIMITS.note })}
          >
            <Input
              value={note}
              maxLength={LIMITS.note}
              dir="auto"
              disabled={add.isPending || limitReached}
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button type="submit" loading={add.isPending} disabled={add.isPending || limitReached}>
            {t('goals.goals.checkins.add')}
          </Button>
          {limitReached ? (
            <p className="text-sm text-ink-3">
              {t('goals.goals.checkins.limit', { count: LIMITS.goalCheckins })}
            </p>
          ) : null}
        </div>
      </form>

      {sorted.length === 0 ? (
        <p className="text-md text-ink-2">{t('goals.goals.checkins.empty')}</p>
      ) : (
        <div className="grid min-w-0 gap-2">
          <h3 className="text-md font-medium text-ink">{t('goals.goals.checkins.history')}</h3>
          <ul className="grid min-w-0 gap-2">
            {sorted.map((checkin) => (
              <li
                key={checkin.id}
                className="flex min-w-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 rounded-lg border border-line bg-surface-2 px-3 py-2"
              >
                <div className="grid min-w-0 gap-0.5">
                  <p className="text-md text-ink tabular-nums">
                    <span className="font-medium">{dayText(checkin.day)}</span>
                    {' · '}
                    {valueText(checkin.value, goal.unit)}
                  </p>
                  {checkin.note === null ? null : (
                    <p className="text-sm break-words text-ink-2">
                      <bdi>{checkin.note}</bdi>
                    </p>
                  )}
                </div>
                <IconButton
                  label={t('goals.goals.checkins.remove', { day: dayText(checkin.day) })}
                  className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
                  disabled={remove.isPending}
                  onClick={() => {
                    removeCheckin(checkin);
                  }}
                >
                  <Trash2 aria-hidden="true" />
                </IconButton>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
