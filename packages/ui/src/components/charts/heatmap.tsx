import { useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../../lib/cn.ts';
import { ChartShell, type ChartTableColumn, type ChartTableRow } from './chart-support.tsx';

export interface HeatmapCell {
  id: string;
  level: number;
  label: string;
}

export interface HeatmapMonthLabel {
  column: number;
  label: string;
}

export interface HeatmapProps {
  weeks: readonly (readonly (HeatmapCell | null)[])[];
  dayLabels: readonly string[];
  monthLabels?: readonly HeatmapMonthLabel[];
  weekStartsOn?: number;
  summary: string;
  tableLabel: string;
  chartLabel: string;
  tableCaption: string;
  weekHeader: string;
  levelHeader: string;
  emptyLabel: string;
  className?: string;
}

const CELL = 13;
const GAP = 3;
const PITCH = CELL + GAP;
const LEFT = 32;
const TOP = 18;
const MAX_WEEKS = 53;
const MISSING = '—';

const LEVEL_CLASS: Record<number, string> = {
  0: 'fill-surface-2',
  1: 'fill-area-mid/25',
  2: 'fill-area-mid/50',
  3: 'fill-area-mid/75',
  4: 'fill-area-deep',
};

function levelOf(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.min(4, Math.max(0, Math.round(level)));
}

function dayOrder(weekStartsOn: number): number[] {
  const start = Number.isFinite(weekStartsOn) ? Math.round(weekStartsOn) % 7 : 0;
  return Array.from({ length: 7 }, (_, index) => (start + index) % 7);
}

function monthsByColumn(
  count: number,
  monthLabels: readonly HeatmapMonthLabel[],
): readonly string[] {
  const first = monthLabels[0]?.label ?? '';
  const byColumn = new Map<number, string>();
  for (const month of monthLabels) {
    byColumn.set(month.column, month.label);
  }
  const months: string[] = [];
  let current = first;
  for (let column = 0; column < count; column += 1) {
    current = byColumn.get(column) ?? current;
    months.push(current);
  }
  return months;
}

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

function shortDay(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

function weekStartOf(week: readonly (HeatmapCell | null)[]): string | null {
  let first: string | null = null;
  for (const cell of week) {
    if (cell === null || !DAY_KEY.test(cell.id)) continue;
    if (first === null || cell.id < first) first = cell.id;
  }
  return first;
}

function weekHeading(month: string, week: readonly (HeatmapCell | null)[]): string {
  const start = weekStartOf(week);
  if (start === null) return month;
  const date = shortDay(start);
  return month.length === 0 ? date : `${month} · ${date}`;
}

export function Heatmap({
  weeks,
  dayLabels,
  monthLabels = [],
  weekStartsOn = 0,
  summary,
  tableLabel,
  chartLabel,
  tableCaption,
  weekHeader,
  levelHeader,
  emptyLabel,
  className,
}: HeatmapProps) {
  const gridRef = useRef<SVGSVGElement | null>(null);
  const order = dayOrder(weekStartsOn);
  const columns = weeks.slice(0, MAX_WEEKS);
  const firstDay = order[0] ?? 0;
  const [active, setActive] = useState<{ week: number; day: number }>({
    week: 0,
    day: firstDay,
  });

  const width = LEFT + columns.length * PITCH;
  const height = TOP + 7 * PITCH;
  const months = monthsByColumn(columns.length, monthLabels);

  const tableColumns: ChartTableColumn[] = [
    { key: 'week', header: weekHeader },
    ...order.map((day) => ({ key: `day-${day}`, header: dayLabels[day] ?? '' })),
  ];
  const tableRows: ChartTableRow[] = columns.map((week, index) => ({
    key: `week-${index}`,
    cells: [
      weekHeading(months[index] ?? '', week),
      ...order.map((day) => {
        const cell = week[day];
        return cell === null || cell === undefined ? MISSING : String(levelOf(cell.level));
      }),
    ],
  }));

  function focusCell(week: number, day: number): void {
    setActive({ week, day });
    const node = gridRef.current?.querySelector<SVGElement>(
      `[data-week="${week}"][data-day="${day}"]`,
    );
    node?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<SVGRectElement>, week: number, day: number): void {
    const row = order.indexOf(day);
    let nextWeek = week;
    let nextRow = row < 0 ? 0 : row;
    switch (event.key) {
      case 'ArrowRight':
        nextWeek = Math.min(columns.length - 1, week + 1);
        break;
      case 'ArrowLeft':
        nextWeek = Math.max(0, week - 1);
        break;
      case 'ArrowDown':
        nextRow = Math.min(6, nextRow + 1);
        break;
      case 'ArrowUp':
        nextRow = Math.max(0, nextRow - 1);
        break;
      case 'Home':
        nextWeek = 0;
        nextRow = 0;
        break;
      case 'End':
        nextWeek = Math.max(0, columns.length - 1);
        nextRow = 6;
        break;
      default:
        return;
    }
    event.preventDefault();
    focusCell(nextWeek, order[nextRow] ?? day);
  }

  return (
    <ChartShell
      summary={summary}
      tableLabel={tableLabel}
      chartLabel={chartLabel}
      tableCaption={tableCaption}
      tableNote={levelHeader}
      columns={tableColumns}
      rows={tableRows}
      emptyLabel={emptyLabel}
      className={className}
    >
      <svg
        ref={gridRef}
        role="group"
        aria-label={summary}
        viewBox={`0 0 ${width} ${height}`}
        className="block h-auto w-full min-w-[44rem]"
      >
        {monthLabels.map((month) =>
          month.column < columns.length ? (
            <text
              key={`month-${month.column}`}
              x={LEFT + month.column * PITCH}
              y={10}
              fontSize={10}
              textAnchor="start"
              className="fill-ink-3"
            >
              {month.label}
            </text>
          ) : null,
        )}
        {order.map((day, row) => (
          <text
            key={`day-${day}`}
            x={LEFT - 6}
            y={TOP + row * PITCH + CELL / 2 + 3.5}
            fontSize={10}
            textAnchor="end"
            className="fill-ink-3"
          >
            {dayLabels[day] ?? ''}
          </text>
        ))}
        {columns.map((week, weekIndex) =>
          order.map((day, row) => {
            const cell = week[day];
            const x = LEFT + weekIndex * PITCH;
            const y = TOP + row * PITCH;
            if (cell === null || cell === undefined) {
              return (
                <rect
                  key={`empty-${weekIndex}-${day}`}
                  x={x}
                  y={y}
                  width={CELL}
                  height={CELL}
                  rx={3}
                  aria-hidden="true"
                  className="fill-transparent"
                />
              );
            }
            const level = levelOf(cell.level);
            const isActive = active.week === weekIndex && active.day === day;
            return (
              <rect
                key={cell.id}
                data-week={weekIndex}
                data-day={day}
                data-level={level}
                x={x}
                y={y}
                width={CELL}
                height={CELL}
                rx={3}
                role="img"
                tabIndex={isActive ? 0 : -1}
                aria-label={cell.label}
                onFocus={() => {
                  setActive({ week: weekIndex, day });
                }}
                onKeyDown={(event) => {
                  handleKeyDown(event, weekIndex, day);
                }}
                className={cn(
                  'stroke-line stroke-1 outline-none focus-visible:stroke-ink focus-visible:stroke-2',
                  LEVEL_CLASS[level],
                )}
              />
            );
          }),
        )}
      </svg>
    </ChartShell>
  );
}
