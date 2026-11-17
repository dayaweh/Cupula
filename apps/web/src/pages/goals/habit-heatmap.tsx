import type { HabitDetail, HabitHeatDay } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Heatmap, type HeatmapCell, type HeatmapMonthLabel } from '@cupula/ui';
import { useMemo } from 'react';
import { addDays, formatDayLong, monthOf, startOfWeek, weekdayOf } from './habit-date.ts';

/*
 * Calendário de calor de 12 meses do hábito (contrato da fase 4, seções 4.1 e 7.2/7.5).
 *
 * O `Heatmap` do design system é só desenho: recebe uma coluna por semana e devolve a
 * navegação por setas (roving tabindex), com o `aria-label` de cada célula anunciando o dia e
 * o valor. Aqui ficam o agrupamento semana × dia e os textos em pt-BR.
 */

const DAY_LABEL_KEYS = [
  'calendar.routines.days.sun',
  'calendar.routines.days.mon',
  'calendar.routines.days.tue',
  'calendar.routines.days.wed',
  'calendar.routines.days.thu',
  'calendar.routines.days.fri',
  'calendar.routines.days.sat',
] as const;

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

export interface HabitHeatmapProps {
  readonly habit: HabitDetail;
  readonly days: readonly HabitHeatDay[];
  readonly weekStartsOn: number;
  readonly timeZone: string;
  readonly className?: string | undefined;
}

export function HabitHeatmap({
  habit,
  days,
  weekStartsOn,
  timeZone,
  className,
}: HabitHeatmapProps) {
  const t = useT();

  const { weeks, monthLabels } = useMemo(() => {
    const byDay = new Map(days.map((day) => [day.day, day]));
    const last = days[days.length - 1]?.day;
    if (last === undefined) {
      return { weeks: [] as (HeatmapCell | null)[][], monthLabels: [] as HeatmapMonthLabel[] };
    }

    /*
     * 53 semanas (12 meses) terminando em hoje. A primeira coluna começa no início da semana
     * de `hoje − 364` — assim a célula ativa inicial do `Heatmap` (semana 0, primeiro dia da
     * semana) é sempre um dia real, e as setas nunca caem num buraco. As células depois de
     * hoje ficam nulas (o futuro não tem registro).
     */
    const alignedStart = startOfWeek(addDays(last, -364), weekStartsOn);
    const columns = 53;

    const label = (day: HabitHeatDay): string => {
      const date = formatDayLong(day.day, timeZone);
      if (habit.kind === 'check') {
        return t('goals.habits.detail.heatCheck', {
          date,
          state:
            day.value >= 1 ? t('goals.habits.detail.heatDone') : t('goals.habits.detail.heatOpen'),
        });
      }
      const value = formatNumber(day.value, { maximumFractionDigits: 3 });
      const target = formatNumber(habit.target ?? 0, { maximumFractionDigits: 3 });
      return habit.unit === null
        ? t('goals.habits.detail.heatQuantity', { date, value, target })
        : t('goals.habits.detail.heatQuantityUnit', {
            date,
            value,
            target,
            unit: habit.unit,
          });
    };

    const built: (HeatmapCell | null)[][] = [];
    const months: HeatmapMonthLabel[] = [];
    let previousMonth: number | null = null;
    for (let column = 0; column < columns; column += 1) {
      const week: (HeatmapCell | null)[] = Array.from({ length: 7 }, () => null);
      for (let row = 0; row < 7; row += 1) {
        const day = addDays(alignedStart, column * 7 + row);
        const entry = byDay.get(day);
        const weekday = weekdayOf(day);
        week[weekday] =
          entry === undefined ? null : { id: day, level: entry.level, label: label(entry) };
        if (row === 0) {
          const month = monthOf(day);
          if (month !== previousMonth) {
            months.push({ column, label: t(monthKey(month)) });
            previousMonth = month;
          }
        }
      }
      built.push(week);
    }
    return { weeks: built, monthLabels: months };
  }, [days, habit.kind, habit.target, habit.unit, t, timeZone, weekStartsOn]);

  const dayLabels = DAY_LABEL_KEYS.map((key) => t(key));
  const summary = t('goals.habits.detail.heatSummary', { title: habit.title });

  return (
    <Heatmap
      weeks={weeks}
      dayLabels={dayLabels}
      monthLabels={monthLabels}
      weekStartsOn={weekStartsOn}
      summary={summary}
      tableLabel={t('goals.habits.detail.seeTable')}
      chartLabel={t('goals.habits.detail.seeChart')}
      tableCaption={t('goals.habits.detail.heatTableCaption', { title: habit.title })}
      weekHeader={t('goals.habits.detail.weekColumn')}
      levelHeader={t('goals.habits.detail.levelColumn')}
      emptyLabel={t('goals.habits.detail.heatEmpty')}
      {...(className === undefined ? {} : { className })}
    />
  );
}
