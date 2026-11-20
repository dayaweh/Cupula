import type { TaskSummary } from '@cupula/contracts';
import { formatDayLabel, formatTime, zonedParts, type Translate } from '@cupula/i18n';

export const PRIORITY_LABEL_KEY = {
  none: 'calendar.tasks.priority.none',
  low: 'calendar.tasks.priority.low',
  medium: 'calendar.tasks.priority.medium',
  high: 'calendar.tasks.priority.high',
} as const;

export const PRIORITY_TONE = {
  none: 'neutral',
  low: 'info',
  medium: 'warning',
  high: 'danger',
} as const;

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

function dayNoon(day: string): number {
  const match = DAY_KEY.exec(day);
  if (match === null) return Date.now();
  const [, year, month, date] = match;
  return Date.UTC(Number(year), Number(month) - 1, Number(date), 12);
}

export function todayKey(now: number): string {
  const { year, month, day } = zonedParts(now);
  const yearText = String(year).padStart(4, '0');
  const monthText = String(month).padStart(2, '0');
  const dayText = String(day).padStart(2, '0');
  return `${yearText}-${monthText}-${dayText}`;
}

export function taskDueLabel(task: TaskSummary, t: Translate): string | null {
  if (task.dueAt !== null) {
    return t('calendar.tasks.item.dueAt', {
      day: formatDayLabel(task.dueAt),
      time: formatTime(task.dueAt),
    });
  }
  if (task.dueDate !== null) return formatDayLabel(dayNoon(task.dueDate));
  return null;
}
