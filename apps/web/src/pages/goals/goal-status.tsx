import type {
  GoalFinanceMetric,
  GoalHabitMetric,
  GoalKind,
  GoalSource,
  GoalStatus,
} from '@cupula/contracts';
import { formatCurrency, formatNumber, type MessageKey, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge } from '@cupula/ui';
import { CircleCheck, CircleDashed, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { dayKeyOf } from './habit-date.ts';

const STATUS_LABELS = {
  on_track: 'goals.goals.status.on_track',
  behind: 'goals.goals.status.behind',
  completed: 'goals.goals.status.completed',
  no_due: 'goals.goals.status.no_due',
} as const satisfies Record<GoalStatus, MessageKey>;

const STATUS_ICONS = {
  on_track: TrendingUp,
  behind: TrendingDown,
  completed: CircleCheck,
  no_due: CircleDashed,
} as const satisfies Record<GoalStatus, LucideIcon>;

type BadgeTone = 'neutral' | 'success' | 'warning' | 'info' | 'area' | 'danger';

const STATUS_TONES = {
  on_track: 'success',
  behind: 'warning',
  completed: 'success',
  no_due: 'neutral',
} as const satisfies Record<GoalStatus, BadgeTone>;

export const KINDS: readonly GoalKind[] = ['numeric', 'boolean', 'milestones'];

const KIND_LABELS = {
  numeric: 'goals.goals.kind.numeric',
  boolean: 'goals.goals.kind.boolean',
  milestones: 'goals.goals.kind.milestones',
} as const satisfies Record<GoalKind, MessageKey>;

const SOURCE_LABELS = {
  manual: 'goals.goals.source.manual',
  habit: 'goals.goals.source.habit',
  finance: 'finance.goals.source',
  project: 'projetos.goals.sourceProject',
} as const satisfies Record<GoalSource, MessageKey>;

const METRIC_LABELS = {
  sum: 'goals.goals.metric.sum',
  days: 'goals.goals.metric.days',
} as const satisfies Record<GoalHabitMetric, MessageKey>;

const FINANCE_METRIC_LABELS = {
  balance: 'goals.goals.finance.metric.balance',
  saved: 'goals.goals.finance.metric.saved',
} as const satisfies Record<GoalFinanceMetric, MessageKey>;

export const FINANCE_UNIT = 'R$';

export function goalStatusText(status: GoalStatus, t: Translate): string {
  return t(STATUS_LABELS[status]);
}

export function goalKindText(kind: GoalKind, t: Translate): string {
  return t(KIND_LABELS[kind]);
}

export function goalSourceText(source: GoalSource, t: Translate): string {
  return t(SOURCE_LABELS[source]);
}

export function goalMetricText(metric: GoalHabitMetric, t: Translate): string {
  return t(METRIC_LABELS[metric]);
}

export function goalFinanceMetricText(metric: GoalFinanceMetric, t: Translate): string {
  return t(FINANCE_METRIC_LABELS[metric]);
}

export interface GoalStatusBadgeProps {
  readonly status: GoalStatus;
}

export function GoalStatusBadge({ status }: GoalStatusBadgeProps) {
  const t = useT();
  const Icon = STATUS_ICONS[status];
  return (
    <Badge tone={STATUS_TONES[status]} size="md">
      <Icon aria-hidden="true" />
      {goalStatusText(status, t)}
    </Badge>
  );
}

export function percentText(percent: number): string {
  return `${formatNumber(Math.round(percent))}%`;
}

export function valueText(value: number, unit: string | null): string {
  const number = formatNumber(value, { maximumFractionDigits: 4 });
  return unit === null || unit.trim().length === 0 ? number : `${number} ${unit}`;
}

export function goalCents(value: number): number {
  return Math.round(value * 100);
}

export function goalValueText(value: number, unit: string | null): string {
  return unit === FINANCE_UNIT ? formatCurrency(goalCents(value)) : valueText(value, unit);
}

const DAY_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const SHORT_DAY_FORMAT = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
});

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

export function dayText(day: string): string {
  const match = DAY_PATTERN.exec(day);
  const year = match?.[1];
  const month = match?.[2];
  const date = match?.[3];
  if (year === undefined || month === undefined || date === undefined) return day;
  return DAY_FORMAT.format(new Date(Number(year), Number(month) - 1, Number(date), 12, 0, 0));
}

export function isGoalDay(value: string): boolean {
  const match = DAY_PATTERN.exec(value);
  const year = match?.[1];
  const month = match?.[2];
  const date = match?.[3];
  if (year === undefined || month === undefined || date === undefined) return false;
  const parsed = new Date(Date.UTC(Number(year), Number(month) - 1, Number(date)));
  return (
    parsed.getUTCFullYear() === Number(year) &&
    parsed.getUTCMonth() === Number(month) - 1 &&
    parsed.getUTCDate() === Number(date)
  );
}

export function todayDay(timeZone: string, now: number = Date.now()): string {
  return dayKeyOf(now, timeZone);
}

export function dayOrdinal(day: string): number {
  const match = DAY_PATTERN.exec(day);
  const year = match?.[1];
  const month = match?.[2];
  const date = match?.[3];
  if (year === undefined || month === undefined || date === undefined) return 0;
  return Math.round(Date.UTC(Number(year), Number(month) - 1, Number(date)) / 86_400_000);
}

export function ordinalDayText(ordinal: number): string {
  return SHORT_DAY_FORMAT.format(new Date(Math.round(ordinal) * 86_400_000));
}

export function parseGoalNumber(text: string): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!/^-?\d+(\.\d{1,4})?$/.test(normalized)) return null;
  const value = Number(normalized);
  if (!Number.isFinite(value) || Math.abs(value) > 1_000_000_000) return null;
  return value;
}
