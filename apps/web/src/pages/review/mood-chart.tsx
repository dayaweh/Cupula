import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Angry, Frown, Laugh, Meh, Smile, type LucideIcon } from 'lucide-react';
import { weekdayOf } from './week.ts';

const WEEKDAYS: readonly MessageKey[] = [
  'review.weekday.sun',
  'review.weekday.mon',
  'review.weekday.tue',
  'review.weekday.wed',
  'review.weekday.thu',
  'review.weekday.fri',
  'review.weekday.sat',
];

const SHORT_WEEKDAYS: readonly string[] = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

export const REVIEW_MOOD_ICONS: Readonly<Record<number, LucideIcon>> = {
  1: Angry,
  2: Frown,
  3: Meh,
  4: Smile,
  5: Laugh,
};

export function reviewMoodKey(mood: number): MessageKey {
  return `review.moodScale.${mood}` as MessageKey;
}

export function weekdayKey(day: string): MessageKey {
  return WEEKDAYS[weekdayOf(day)] ?? 'review.weekday.mon';
}

export interface MoodChartProps {
  readonly days: readonly string[];
  readonly mood: readonly (number | null)[];
}

export function MoodChart({ days, mood }: MoodChartProps) {
  const t = useT();
  const description = days
    .map((day, index) => {
      const value = mood[index] ?? null;
      const weekday = t(weekdayKey(day));
      return value === null
        ? t('review.step1.moodDayEmpty', { weekday })
        : t('review.step1.moodDayValue', { weekday, mood: t(reviewMoodKey(value)) });
    })
    .join(', ');

  return (
    <svg
      role="img"
      aria-label={t('review.step1.moodChart', { days: description })}
      viewBox="0 0 280 100"
      className="h-24 w-full"
    >
      {days.map((day, index) => {
        const value = mood[index] ?? null;
        const x = 20 + index * 40;
        const y = value === null ? 48 : 76 - (value - 1) * 15;
        return (
          <g
            key={day}
            data-mood-day={day}
            data-empty={value === null ? 'true' : undefined}
            data-mood={value === null ? undefined : String(value)}
          >
            <line
              x1={x}
              y1={8}
              x2={x}
              y2={80}
              className="stroke-line"
              strokeWidth={1}
              strokeDasharray="2 4"
            />
            {value === null ? (
              <circle
                cx={x}
                cy={y}
                r={5}
                className="fill-none stroke-line-strong"
                strokeWidth={1.5}
                strokeDasharray="2 3"
              />
            ) : (
              <circle cx={x} cy={y} r={5} className="fill-action" />
            )}
            <text
              x={x}
              y={94}
              textAnchor="middle"
              className="fill-ink-3 text-2xs"
              aria-hidden="true"
            >
              {SHORT_WEEKDAYS[weekdayOf(day)] ?? day}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
