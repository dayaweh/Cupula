import type { HabitStatsBucket } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { formatNumber, formatPercent } from '@cupula/i18n';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  BarChart,
  Button,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Field,
  Input,
  Progress,
  Select,
  useToast,
} from '@cupula/ui';
import { ArrowLeft, Sprout } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useGoals } from '../../api/goals-hooks.ts';
import {
  useClearHabitLog,
  useHabit,
  useHabitStats,
  useHabitToday,
  useSetHabitLog,
} from '../../api/habits-hooks.ts';
import { useSettings } from '../../api/hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import {
  addDays,
  dayKeyOf,
  formatDayLong,
  formatDayShort,
  isDayKey,
  monthOf,
  startOfMonth,
  startOfWeek,
  startOfYear,
  todayInZone,
} from './habit-date.ts';
import { GoalStatusBadge } from './habit-goal-status.tsx';
import { HabitHeatmap } from './habit-heatmap.tsx';
import { HabitQuickLog } from './habit-quick-log.tsx';
import { rateOfDailySeries } from './habit-rates.ts';
import { useUserTimeZone } from './habit-time-zone.ts';

/*
 * Detalhe do hábito (contrato da fase 4, seções 4.1, 5.1, 7.1, 7.2 e 7.5).
 *
 * A tela não recalcula estatística: calor, sequência, recorde, taxas e série vêm de
 * `GET /habits/:id/stats` (4.1), que é a única regra (2.5). São **duas** chamadas, não quatro
 * (REV-4-21): a principal traz o calor, a sequência e a série diária do ano (dela saem as taxas
 * de semana, mês e ano, somando `scheduled`/`done` que o servidor já calculou); a do gráfico
 * muda com o balde escolhido e traz a série agrupada e a comparação da janela. Trocar o balde
 * refaz só a segunda.
 *
 * O registro retroativo usa o mesmo serviço do registro rápido, com as regras de 4.2: nunca
 * dia futuro, nunca antes de `start_day`, nada depois do arquivamento. A tela recusa antes de
 * chamar a API e o servidor recusa de novo. O "hoje" é o do fuso do usuário (REV-4-20) e é a
 * chave canônica de `['habits','today',dia]` (REV-4-03).
 */

const BUCKETS: readonly HabitStatsBucket[] = ['day', 'week', 'month'];

const MONTH_KEYS: readonly MessageKey[] = [
  'goals.habits.months.jan',
  'goals.habits.months.feb',
  'goals.habits.months.mar',
  'goals.habits.months.apr',
  'goals.habits.months.may',
  'goals.habits.months.jun',
  'goals.habits.months.jul',
  'goals.habits.months.aug',
  'goals.habits.months.sep',
  'goals.habits.months.oct',
  'goals.habits.months.nov',
  'goals.habits.months.dec',
];

/** Chave do mês curto; índice fora da faixa cai em janeiro (nunca acontece com `monthOf`). */
function monthKey(index: number): MessageKey {
  return MONTH_KEYS[index] ?? 'goals.habits.months.jan';
}

function bucketLabelKey(bucket: HabitStatsBucket): MessageKey {
  switch (bucket) {
    case 'day':
      return 'goals.habits.detail.bucketDay';
    case 'week':
      return 'goals.habits.detail.bucketWeek';
    case 'month':
      return 'goals.habits.detail.bucketMonth';
  }
}

export function HabitDetailPage() {
  const t = useT();
  const { habitId = '' } = useParams();
  const habit = useHabit(habitId);
  const timeZone = useUserTimeZone();
  const settings = useSettings();
  const weekStartsOn = settings.data?.calendar.weekStartsOn ?? 0;
  const today = todayInZone(timeZone);
  const todayQuery = useHabitToday(today);
  const [bucket, setBucket] = useState<HabitStatsBucket>('week');

  const weekFrom = startOfWeek(today, weekStartsOn);
  const yearFrom = startOfYear(today);
  // A janela principal começa no ano, mas pode precisar dos dias de dezembro que completam a
  // semana corrente em janeiro. Uma chamada diária serve calor, sequência e as três taxas.
  const mainFrom = weekFrom < yearFrom ? weekFrom : yearFrom;

  // A janela do gráfico muda com o balde; o calor é sempre de 12 meses (4.1).
  const chartFrom = bucket === 'day' ? addDays(today, -29) : addDays(today, -364);
  const enabled = habit.data !== undefined;
  const main = useHabitStats(habitId, { from: mainFrom, to: today, bucket: 'day' }, enabled);
  // A segunda chamada só acompanha o balde: a série agrupada e a comparação da janela.
  const chart = useHabitStats(habitId, { from: chartFrom, to: today, bucket }, enabled);

  const dailySeries = main.data?.series ?? [];
  const weekRate = rateOfDailySeries(dailySeries, weekFrom, today);
  const monthRate = rateOfDailySeries(dailySeries, startOfMonth(today), today);
  const yearRate = rateOfDailySeries(dailySeries, yearFrom, today);

  const goals = useGoals();
  const todayItem = todayQuery.data?.items.find((item) => item.habitId === habitId);
  const linkedGoals = (goals.data?.items ?? []).filter(
    (goal) => goal.source === 'habit' && goal.habitId === habitId,
  );

  if (habit.isPending) {
    return (
      <div data-area="goals" className="grid gap-4">
        <BackLink />
        <LoadingRows label={t('goals.habits.detail.loading')} rows={4} />
      </div>
    );
  }

  if (habit.isError) {
    return (
      <div data-area="goals" className="grid gap-4">
        <BackLink />
        <LoadError
          title={t('goals.habits.detail.errorTitle')}
          error={habit.error}
          onRetry={() => {
            void habit.refetch();
          }}
        />
      </div>
    );
  }

  const record = habit.data;
  const streak = main.data?.streak;
  const unitLabel = record.unit === null ? '' : ` ${record.unit}`;

  const series = chart.data?.series ?? [];
  const bars = series.map((point) => ({
    id: point.key,
    label: bucket === 'month' ? t(monthKey(monthOf(point.from))) : formatDayShort(point.from),
    value: point.value,
  }));

  const chartSummary = t(
    record.kind === 'quantity'
      ? 'goals.habits.detail.chartSummaryQuantity'
      : 'goals.habits.detail.chartSummaryCheck',
    { title: record.title, bucket: t(bucketLabelKey(bucket)) },
  );

  return (
    <div data-area="goals" className="grid min-w-0 gap-6">
      <div>
        <BackLink />
      </div>

      <header className="flex flex-wrap items-start gap-4">
        <span
          aria-hidden="true"
          className="grid size-12 shrink-0 place-items-center rounded-lg bg-area-soft text-area-deep"
        >
          {record.icon === null ? (
            <Sprout className="size-6" />
          ) : (
            <span className="text-2xl">{record.icon}</span>
          )}
        </span>
        <div className="grid min-w-0 flex-1 gap-1">
          <h2 className="min-w-0 font-display text-2xl leading-snug font-medium break-words text-ink">
            <bdi>{record.title}</bdi>
          </h2>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
            <span>
              {t('goals.habits.detail.since', { date: formatDayLong(record.startDay, timeZone) })}
            </span>
            {record.archivedAt === null ? null : (
              <>
                <span aria-hidden="true">·</span>
                <Badge tone="neutral" size="sm">
                  {t('goals.habits.archivedBadge')}
                </Badge>
              </>
            )}
          </p>
        </div>
      </header>

      {todayItem === undefined ? null : (
        <Card data-area="goals" className="grid gap-3">
          <CardHeader className="mb-0">
            <CardTitle>{t('goals.habits.detail.todayTitle')}</CardTitle>
          </CardHeader>
          <HabitQuickLog item={todayItem} variant="card" />
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title={t('goals.habits.detail.currentStreak')}
          value={
            streak === undefined
              ? '—'
              : t(
                  streak.unit === 'week'
                    ? 'goals.habits.detail.streakWeeks'
                    : 'goals.habits.detail.streakDays',
                  { count: streak.current },
                )
          }
        />
        <StatCard
          title={t('goals.habits.detail.bestStreak')}
          value={
            streak === undefined
              ? '—'
              : t(
                  streak.unit === 'week'
                    ? 'goals.habits.detail.streakWeeks'
                    : 'goals.habits.detail.streakDays',
                  { count: streak.best },
                )
          }
        />
        <StatCard
          title={t('goals.habits.detail.periodRate')}
          value={chart.data === undefined ? '—' : formatPercent(chart.data.period.rate)}
        />
      </div>

      <Card data-area="goals" className="grid min-w-0 gap-3">
        <CardHeader className="mb-0">
          <CardTitle>{t('goals.habits.detail.heatTitle')}</CardTitle>
        </CardHeader>
        <CardDescription>{t('goals.habits.detail.heatDescription')}</CardDescription>
        {main.isPending ? (
          <LoadingRows label={t('goals.habits.detail.heatLoading')} rows={3} />
        ) : main.isError ? (
          <LoadError
            size="sm"
            title={t('goals.habits.detail.heatErrorTitle')}
            error={main.error}
            onRetry={() => {
              void main.refetch();
            }}
          />
        ) : (
          <HabitHeatmap
            habit={record}
            days={main.data.heatmap}
            weekStartsOn={weekStartsOn}
            timeZone={timeZone}
          />
        )}
      </Card>

      <Card data-area="goals" className="grid gap-3">
        <CardHeader className="mb-0">
          <CardTitle>{t('goals.habits.detail.ratesTitle')}</CardTitle>
        </CardHeader>
        <CardDescription>{t('goals.habits.detail.ratesDescription')}</CardDescription>
        <dl className="grid gap-3 sm:grid-cols-3">
          <RateItem
            label={t('goals.habits.detail.rateWeek')}
            rate={main.data === undefined ? undefined : weekRate.rate}
            detail={main.data === undefined ? undefined : weekRate}
          />
          <RateItem
            label={t('goals.habits.detail.rateMonth')}
            rate={main.data === undefined ? undefined : monthRate.rate}
            detail={main.data === undefined ? undefined : monthRate}
          />
          <RateItem
            label={t('goals.habits.detail.rateYear')}
            rate={main.data === undefined ? undefined : yearRate.rate}
            detail={main.data === undefined ? undefined : yearRate}
          />
        </dl>
      </Card>

      <Card data-area="goals" className="grid min-w-0 gap-4">
        <CardHeader className="mb-0">
          <CardTitle>
            {t(
              record.kind === 'quantity'
                ? 'goals.habits.detail.chartTitleQuantity'
                : 'goals.habits.detail.chartTitleCheck',
            )}
          </CardTitle>
        </CardHeader>
        <Field label={t('goals.habits.detail.bucket')} className="max-w-56">
          <Select
            value={bucket}
            onChange={(event) => {
              const next = event.target.value;
              if (next === 'day' || next === 'week' || next === 'month') setBucket(next);
            }}
          >
            {BUCKETS.map((option) => (
              <option key={option} value={option}>
                {t(bucketLabelKey(option))}
              </option>
            ))}
          </Select>
        </Field>
        {chart.isPending ? (
          <LoadingRows label={t('goals.habits.detail.chartLoading')} rows={3} />
        ) : chart.isError ? (
          <LoadError
            size="sm"
            title={t('goals.habits.detail.chartErrorTitle')}
            error={chart.error}
            onRetry={() => {
              void chart.refetch();
            }}
          />
        ) : (
          <BarChart
            bars={bars}
            formatValue={(value) =>
              record.kind === 'quantity' && record.unit !== null
                ? `${formatNumber(value, { maximumFractionDigits: 3 })}${unitLabel}`
                : formatNumber(value)
            }
            bucketHeader={t('goals.habits.detail.bucketColumn')}
            valueHeader={t(
              record.kind === 'quantity'
                ? 'goals.habits.detail.valueColumn'
                : 'goals.habits.detail.daysColumn',
            )}
            summary={chartSummary}
            tableLabel={t('goals.habits.detail.seeTable')}
            chartLabel={t('goals.habits.detail.seeChart')}
            tableCaption={t('goals.habits.detail.chartTableCaption', { title: record.title })}
            emptyLabel={t('goals.habits.detail.chartEmpty')}
          />
        )}
      </Card>

      <Card data-area="goals" className="grid gap-3">
        <CardHeader className="mb-0">
          <CardTitle>{t('goals.habits.detail.comparisonTitle')}</CardTitle>
        </CardHeader>
        {chart.data === undefined ? (
          <p className="text-sm text-ink-3">{t('goals.habits.detail.comparisonLoading')}</p>
        ) : chart.data.comparison === null ? (
          <p className="text-sm text-ink-3">{t('goals.habits.detail.comparisonNone')}</p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1">
              <p className="text-sm font-medium text-ink-2">
                {t('goals.habits.detail.comparisonCurrent')}
              </p>
              <p className="text-md text-ink tabular-nums">
                {t('goals.habits.detail.comparisonRate', {
                  rate: formatPercent(chart.data.comparison.current.rate),
                  done: chart.data.comparison.current.done,
                  scheduled: chart.data.comparison.current.scheduled,
                })}
              </p>
            </div>
            <div className="grid gap-1">
              <p className="text-sm font-medium text-ink-2">
                {t('goals.habits.detail.comparisonPrevious')}
              </p>
              <p className="text-md text-ink tabular-nums">
                {t('goals.habits.detail.comparisonRate', {
                  rate: formatPercent(chart.data.comparison.previous.rate),
                  done: chart.data.comparison.previous.done,
                  scheduled: chart.data.comparison.previous.scheduled,
                })}
              </p>
            </div>
            <p className="text-sm text-ink-3 sm:col-span-2 tabular-nums">
              {t('goals.habits.detail.comparisonDelta', {
                rate: formatPercent(Math.abs(chart.data.comparison.rateDelta)),
              })}
            </p>
          </div>
        )}
      </Card>

      <RetroactiveCard
        habitId={habitId}
        kind={record.kind}
        startDay={record.startDay}
        archivedAt={record.archivedAt}
        today={today}
        timeZone={timeZone}
      />

      <Card data-area="goals" className="grid gap-3">
        <CardHeader className="mb-0">
          <CardTitle>{t('goals.habits.detail.goalsTitle')}</CardTitle>
        </CardHeader>
        {goals.isPending ? (
          <LoadingRows label={t('goals.habits.detail.goalsLoading')} rows={2} />
        ) : linkedGoals.length === 0 ? (
          <p className="text-sm text-ink-3">{t('goals.habits.detail.goalsEmpty')}</p>
        ) : (
          <ul className="grid gap-2">
            {linkedGoals.map((goal) => (
              <li key={goal.id} className="min-w-0">
                <Link
                  to={`/metas/metas/${encodeURIComponent(goal.id)}`}
                  className="flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border border-line bg-surface px-3 py-2 hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                >
                  <span className="min-w-0 flex-1 text-md font-medium break-words text-ink">
                    <bdi>{goal.title}</bdi>
                  </span>
                  <span className="text-sm text-ink-2 tabular-nums">
                    {t('goals.habits.detail.goalPercent', {
                      percent: Math.round(goal.progress.percent),
                    })}
                  </span>
                  <GoalStatusBadge status={goal.progress.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link
      to="/metas/habitos"
      className="inline-flex min-h-11 items-center gap-1.5 rounded-sm text-sm font-medium text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
    >
      <ArrowLeft aria-hidden="true" className="size-4" />
      {t('goals.habits.detail.back')}
    </Link>
  );
}

function StatCard({ title, value }: { readonly title: string; readonly value: string }) {
  return (
    <Card variant="inset" className="grid gap-1">
      <p className="text-sm text-ink-3">{title}</p>
      <p className="font-display text-xl font-medium text-ink tabular-nums">{value}</p>
    </Card>
  );
}

function RateItem({
  label,
  rate,
  detail,
}: {
  readonly label: string;
  readonly rate: number | undefined;
  readonly detail: { readonly done: number; readonly scheduled: number } | undefined;
}) {
  const t = useT();
  return (
    <div className="grid gap-1">
      <dt className="text-sm text-ink-3">{label}</dt>
      <dd className="grid gap-1">
        <span className="text-md text-ink tabular-nums">
          {rate === undefined ? '—' : formatPercent(rate)}
        </span>
        {detail === undefined ? null : (
          <span className="text-sm text-ink-3 tabular-nums">
            {t('goals.habits.detail.rateDetail', {
              done: detail.done,
              scheduled: detail.scheduled,
            })}
          </span>
        )}
        <Progress
          value={rate === undefined ? 0 : Math.round(rate * 100)}
          max={100}
          size="sm"
          tone="area"
          label={t('goals.habits.detail.rateProgress', { label })}
        />
      </dd>
    </div>
  );
}

const RETRO_DECIMAL = /^\d+(\.\d{1,3})?$/;

interface RetroactiveCardProps {
  readonly habitId: string;
  readonly kind: 'check' | 'quantity';
  readonly startDay: string;
  readonly archivedAt: number | null;
  readonly today: string;
  readonly timeZone: string;
}

function RetroactiveCard({
  habitId,
  kind,
  startDay,
  archivedAt,
  today,
  timeZone,
}: RetroactiveCardProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const set = useSetHabitLog();
  const clear = useClearHabitLog();
  const [day, setDay] = useState<string | null>(null);
  const [value, setValue] = useState('');
  const [checked, setChecked] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const busy = set.isPending || clear.isPending;
  // O padrão é ontem no dia do servidor; só vira estado quando a pessoa escolhe outro dia.
  const chosenDay = day ?? addDays(today, -1);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    // As regras de 4.2, ditas antes de chamar a API: retroativo, nunca futuro, nunca antes do
    // início e nunca depois do arquivamento.
    if (!isDayKey(chosenDay)) {
      setError(t('goals.habits.detail.retroInvalid'));
      return;
    }
    if (chosenDay > today) {
      setError(t('goals.habits.detail.retroFuture'));
      return;
    }
    if (chosenDay < startDay) {
      setError(t('goals.habits.detail.retroBeforeStart'));
      return;
    }
    // Arquivado: o histórico depois do dia do arquivamento não aceita registro (2.4 e 4.2).
    if (archivedAt !== null && chosenDay > dayKeyOf(archivedAt, timeZone)) {
      setError(t('goals.habits.detail.retroArchived'));
      return;
    }

    const onDone = (message: string) => {
      setAnnouncement(message);
      toast({ tone: 'success', title: message });
    };
    const onError = (failure: unknown) => {
      notifyError(failure, t('goals.habits.detail.retroFailed'));
    };

    if (kind === 'check') {
      if (checked) {
        set.mutate(
          { habitId, day: chosenDay, value: 1 },
          {
            onSuccess: () => {
              onDone(t('goals.habits.detail.retroSaved'));
            },
            onError,
          },
        );
      } else {
        clear.mutate(
          { habitId, day: chosenDay },
          {
            onSuccess: () => {
              onDone(t('goals.habits.detail.retroCleared'));
            },
            onError,
          },
        );
      }
      return;
    }

    const trimmed = value.trim().replace(',', '.');
    if (trimmed.length === 0 || !RETRO_DECIMAL.test(trimmed)) {
      setError(t('goals.habits.detail.retroValueInvalid'));
      return;
    }
    const number = Number(trimmed);
    if (!Number.isFinite(number) || number > LIMITS.habitValue) {
      setError(t('goals.habits.detail.retroValueInvalid'));
      return;
    }
    if (number === 0) {
      clear.mutate(
        { habitId, day: chosenDay },
        {
          onSuccess: () => {
            onDone(t('goals.habits.detail.retroCleared'));
          },
          onError,
        },
      );
      return;
    }
    set.mutate(
      { habitId, day: chosenDay, value: number },
      {
        onSuccess: () => {
          onDone(t('goals.habits.detail.retroSaved'));
        },
        onError,
      },
    );
  };

  return (
    <Card data-area="goals" className="grid gap-3">
      <CardHeader className="mb-0">
        <CardTitle>{t('goals.habits.detail.retroTitle')}</CardTitle>
      </CardHeader>
      <CardDescription>{t('goals.habits.detail.retroDescription')}</CardDescription>
      <form noValidate onSubmit={submit} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('goals.habits.detail.retroDay')} error={error ?? undefined}>
            <Input
              type="date"
              value={chosenDay}
              max={today}
              min={startDay}
              disabled={busy}
              onChange={(event) => {
                setDay(event.target.value);
              }}
            />
          </Field>
          {kind === 'check' ? (
            <div className="flex min-h-11 items-end pb-2">
              <label className="flex items-center gap-2 text-md text-ink">
                <Checkbox
                  checked={checked}
                  disabled={busy}
                  onCheckedChange={(next) => {
                    setChecked(next === true);
                  }}
                />
                {t('goals.habits.detail.retroCheckField')}
              </label>
            </div>
          ) : (
            <Field label={t('goals.habits.detail.retroValue')}>
              <Input
                type="number"
                inputMode="decimal"
                min={0}
                step="any"
                value={value}
                disabled={busy}
                onChange={(event) => {
                  setValue(event.target.value);
                }}
              />
            </Field>
          )}
        </div>
        <div className="flex items-end">
          <Button type="submit" loading={busy} className="max-sm:w-full">
            {t('goals.habits.detail.retroSave')}
          </Button>
        </div>
      </form>
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
    </Card>
  );
}
