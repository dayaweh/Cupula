import type { DreamHorizon, DreamStatus } from '@cupula/contracts';
import type { MessageKey, Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge } from '@cupula/ui';
import { API_PREFIX } from '../../api/client.ts';

export type DreamStatusTone = 'neutral' | 'area' | 'info' | 'success' | 'warning' | 'danger';

export const DREAM_STATUS_LABEL_KEY = {
  dreaming: 'dreams.status.dreaming',
  on_the_way: 'dreams.status.onTheWay',
  realized: 'dreams.status.realized',
} as const satisfies Record<DreamStatus, MessageKey>;

export const DREAM_STATUS_TONE = {
  dreaming: 'neutral',
  on_the_way: 'area',
  realized: 'success',
} as const satisfies Record<DreamStatus, DreamStatusTone>;

export function dreamStatusLabel(t: Translate, status: DreamStatus): string {
  return t(DREAM_STATUS_LABEL_KEY[status]);
}

export function dreamFileSrc(fileId: string | null): string | undefined {
  if (fileId === null) return undefined;
  return `${API_PREFIX}/files/${encodeURIComponent(fileId)}`;
}

const MONTH_SHORT = new Intl.DateTimeFormat('pt-BR', { month: 'short', timeZone: 'UTC' });
const MONTH_LONG = new Intl.DateTimeFormat('pt-BR', { month: 'long', timeZone: 'UTC' });

interface DayParts {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

function dayParts(day: string): DayParts | null {
  const [year, month, date] = day.split('-').map(Number);
  if (
    year === undefined ||
    month === undefined ||
    date === undefined ||
    Number.isNaN(year) ||
    Number.isNaN(month) ||
    Number.isNaN(date)
  ) {
    return null;
  }
  return { year, month, day: date };
}

function monthShort(month: number): string {
  return MONTH_SHORT.format(new Date(Date.UTC(2026, month - 1, 15))).replace('.', '');
}

function monthLong(month: number): string {
  return MONTH_LONG.format(new Date(Date.UTC(2026, month - 1, 15)));
}

export function formatDreamDay(day: string): string {
  const parts = dayParts(day);
  if (parts === null) return day;
  return `${parts.day} ${monthShort(parts.month)} ${parts.year}`;
}

export function formatDreamDayLong(day: string): string {
  const parts = dayParts(day);
  if (parts === null) return day;
  return `${parts.day} de ${monthLong(parts.month)} de ${parts.year}`;
}

export function horizonLabel(horizon: DreamHorizon, t: Translate): string {
  if (horizon.kind === 'someday') return t('dreams.horizon.someday');
  if (horizon.kind === 'date') return horizon.day === null ? '' : formatDreamDay(horizon.day);
  return horizon.year === null ? '' : String(horizon.year);
}

export function dreamYear(horizon: DreamHorizon): number | null {
  if (horizon.kind === 'year') return horizon.year;
  if (horizon.kind === 'date' && horizon.day !== null) {
    const parts = dayParts(horizon.day);
    return parts === null ? null : parts.year;
  }
  return null;
}

export interface DreamStatusBadgeProps {
  readonly status: DreamStatus;
  readonly className?: string;
}

export function DreamStatusBadge({ status, className }: DreamStatusBadgeProps) {
  const t = useT();
  return (
    <Badge tone={DREAM_STATUS_TONE[status]} shape="pill" className={className}>
      {dreamStatusLabel(t, status)}
    </Badge>
  );
}
