import type { DreamTransformInput, GoalKind } from '@cupula/contracts';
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
  Select,
  useToast,
} from '@cupula/ui';
import { useState } from 'react';
import { useDream, useTransformDream } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';

type Target = DreamTransformInput['target'];

const TARGETS: readonly Target[] = ['goal', 'project', 'travel_trip', 'travel_place'];

const GOAL_KINDS: readonly GoalKind[] = ['numeric', 'boolean', 'milestones'];

const TARGET_LABEL = {
  goal: 'dreamLink.transform.targetGoal',
  project: 'dreamLink.transform.targetProject',
  travel_trip: 'dreamLink.transform.targetTrip',
  travel_place: 'dreamLink.transform.targetPlace',
} as const;

const GOAL_KIND_LABEL = {
  numeric: 'dreamLink.transform.goalKindNumeric',
  boolean: 'dreamLink.transform.goalKindBoolean',
  milestones: 'dreamLink.transform.goalKindMilestones',
} as const;

export interface TransformDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly dreamId: string;
}

function numberOrNull(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim().length > 0 && Number.isFinite(value) ? value : null;
}

export function TransformDialog({ open, onOpenChange, dreamId }: TransformDialogProps) {
  const t = useT();
  const dream = useDream(dreamId, open);
  const transform = useTransformDream();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [target, setTarget] = useState<Target>('goal');
  const [goalKind, setGoalKind] = useState<GoalKind>('numeric');
  const [unit, setUnit] = useState('');
  const [startValue, setStartValue] = useState('');
  const [targetValue, setTargetValue] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [startDay, setStartDay] = useState('');
  const [endDay, setEndDay] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [error, setError] = useState<string | null>(null);
  const cupola = dream.data?.cupolaId !== null && dream.data?.cupolaId !== undefined;

  const buildInput = (): DreamTransformInput | null => {
    if (target === 'goal') {
      const start = numberOrNull(startValue);
      const value = numberOrNull(targetValue);
      if (
        (startValue.trim() !== '' && start === null) ||
        (targetValue.trim() !== '' && value === null)
      ) {
        setError(t('dreamLink.transform.invalidValue'));
        return null;
      }
      return {
        target: 'goal',
        fields: {
          kind: goalKind,
          ...(unit.trim() === '' ? {} : { unit: unit.trim() }),
          ...(start === null ? {} : { startValue: start }),
          ...(value === null ? {} : { targetValue: value }),
          ...(dueDay === '' ? {} : { dueDay }),
        },
      };
    }
    if (target === 'project') return { target: 'project', fields: {} };
    if (target === 'travel_trip') {
      return {
        target: 'travel_trip',
        fields: {
          ...(startDay === '' ? {} : { startDay }),
          ...(endDay === '' ? {} : { endDay }),
        },
      };
    }
    if (city.trim() === '' || country.trim() === '') {
      setError(t('dreamLink.transform.requiredPlace'));
      return null;
    }
    return { target: 'travel_place', fields: { city: city.trim(), country: country.trim() } };
  };

  const submit = () => {
    const input = buildInput();
    if (input === null) return;
    setError(null);
    transform.mutate(
      { id: dreamId, input },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('dreamLink.transform.done') });
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('dreamLink.transform.failed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} data-area="dreams">
        <DialogHeader>
          <DialogTitle>{t('dreamLink.transform.title')}</DialogTitle>
          <DialogDescription>{t('dreamLink.transform.description')}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-3">
          <Field label={t('dreamLink.transform.target')}>
            <Select
              value={target}
              onChange={(event) => {
                setTarget(event.target.value as Target);
                setError(null);
              }}
            >
              {TARGETS.map((item) => (
                <option key={item} value={item}>
                  {t(TARGET_LABEL[item])}
                </option>
              ))}
            </Select>
          </Field>

          {target === 'goal' ? (
            <>
              <Field label={t('dreamLink.transform.goalKind')}>
                <Select
                  value={goalKind}
                  onChange={(event) => {
                    setGoalKind(event.target.value as GoalKind);
                  }}
                >
                  {GOAL_KINDS.map((kind) => (
                    <option key={kind} value={kind}>
                      {t(GOAL_KIND_LABEL[kind])}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('dreamLink.transform.unit')}>
                  <Input
                    value={unit}
                    placeholder={t('dreamLink.transform.unitPlaceholder')}
                    onChange={(event) => {
                      setUnit(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('dreamLink.transform.dueDay')}>
                  <Input
                    type="date"
                    value={dueDay}
                    onChange={(event) => {
                      setDueDay(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('dreamLink.transform.startValue')}>
                  <Input
                    inputMode="decimal"
                    value={startValue}
                    onChange={(event) => {
                      setStartValue(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('dreamLink.transform.targetValue')}>
                  <Input
                    inputMode="decimal"
                    value={targetValue}
                    onChange={(event) => {
                      setTargetValue(event.target.value);
                    }}
                  />
                </Field>
              </div>
            </>
          ) : null}

          {target === 'project' ? (
            <p className="text-sm text-ink-3">{t('dreamLink.transform.projectHint')}</p>
          ) : null}

          {target === 'travel_trip' ? (
            <>
              <p className="text-sm text-ink-3">{t('dreamLink.transform.tripHint')}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('dreamLink.transform.tripStart')}>
                  <Input
                    type="date"
                    value={startDay}
                    onChange={(event) => {
                      setStartDay(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('dreamLink.transform.tripEnd')}>
                  <Input
                    type="date"
                    value={endDay}
                    onChange={(event) => {
                      setEndDay(event.target.value);
                    }}
                  />
                </Field>
              </div>
            </>
          ) : null}

          {target === 'travel_place' ? (
            <>
              <p className="text-sm text-ink-3">{t('dreamLink.transform.placeHint')}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('dreamLink.transform.placeCity')}>
                  <Input
                    value={city}
                    onChange={(event) => {
                      setCity(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('dreamLink.transform.placeCountry')}>
                  <Input
                    value={country}
                    onChange={(event) => {
                      setCountry(event.target.value);
                    }}
                  />
                </Field>
              </div>
            </>
          ) : null}

          {cupola && (target === 'goal' || target === 'travel_place') ? (
            <p className="rounded-md border border-area-soft bg-area-soft/60 p-3 text-sm text-ink">
              {t('dreamLink.transform.personalGoalAndPlace')}
            </p>
          ) : null}

          {error === null ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {error}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button loading={transform.isPending} onClick={submit}>
            {t('dreamLink.transform.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
