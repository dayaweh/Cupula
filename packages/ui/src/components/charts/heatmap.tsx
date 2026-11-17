import { useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '../../lib/cn.ts';
import { ChartShell, type ChartTableColumn, type ChartTableRow } from './chart-support.tsx';

/*
 * Calendário de calor: uma grade semana × dia (até 53 colunas = 12 meses).
 *
 * Desenhado em SVG pelo React, sem biblioteca. O nível (0–4) escolhe só classes
 * de token: quanto mais cheio, mais escuro o tom da área. As células são
 * navegáveis com as setas (roving tabindex) e cada uma anuncia o próprio
 * rótulo, que chega pronto do chamador (textos são de i18n, fora do pacote).
 *
 * Na tabela equivalente, cada linha é uma **semana**: o cabeçalho de linha traz o
 * mês agrupador e a data do primeiro dia da semana, tirada do `id` da célula
 * (`AAAA-MM-DD`, a chave do dia no app). Antes a linha só repetia o mês e todas
 * as semanas de novembro ficavam indistinguíveis (REV-4-14).
 */

/** Uma célula do calendário. `null` é um dia fora da janela (buraco na grade). */
export interface HeatmapCell {
  /** Identificador estável da célula; no app é a chave do dia (`AAAA-MM-DD`). */
  id: string;
  /** Nível 0–4; fora da faixa é limitado. */
  level: number;
  /** Nome acessível da célula, já traduzido pelo chamador. */
  label: string;
}

export interface HeatmapMonthLabel {
  /** Coluna (semana) em que o mês começa. */
  column: number;
  label: string;
}

export interface HeatmapProps {
  /**
   * Uma coluna por semana, em ordem cronológica (até 53). Cada coluna traz 7
   * posições em ordem canônica: 0 = domingo … 6 = sábado.
   */
  weeks: readonly (readonly (HeatmapCell | null)[])[];
  /** Rótulos dos dias em ordem canônica 0–6. */
  dayLabels: readonly string[];
  /** Rótulo de mês na coluna em que ele começa. */
  monthLabels?: readonly HeatmapMonthLabel[];
  /** Primeiro dia da semana (0 = domingo): muda a ordem das linhas e das setas. */
  weekStartsOn?: number;
  summary: string;
  tableLabel: string;
  chartLabel: string;
  tableCaption: string;
  /** Cabeçalho da coluna que nomeia cada semana na tabela. */
  weekHeader: string;
  /** Cabeçalho da coluna de níveis na tabela. */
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

/** Cinco degraus de tom da área: nenhum valor de cor, só classes de token. */
const LEVEL_CLASS: Record<number, string> = {
  0: 'fill-surface-2',
  1: 'fill-area-mid/25',
  2: 'fill-area-mid/50',
  3: 'fill-area-mid/75',
  4: 'fill-area-deep',
};

/** Nível válido: inteiro de 0 a 4; `NaN`/infinito viram 0. */
function levelOf(level: number): number {
  if (!Number.isFinite(level)) return 0;
  return Math.min(4, Math.max(0, Math.round(level)));
}

/** Ordem das linhas: começa em `weekStartsOn` e dá a volta. */
function dayOrder(weekStartsOn: number): number[] {
  const start = Number.isFinite(weekStartsOn) ? Math.round(weekStartsOn) % 7 : 0;
  return Array.from({ length: 7 }, (_, index) => (start + index) % 7);
}

/** Mês vigente em cada coluna: o rótulo vale até o próximo começar. */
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

/** `AAAA-MM-DD` como `dd/mm`: identificação curta da semana na tabela. */
function shortDay(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/**
 * Data do primeiro dia da semana, quando os `id` das células são chaves de dia. Sem
 * nenhuma célula datada (chamador que usa outro id), a semana fica só com o mês.
 */
function weekStartOf(week: readonly (HeatmapCell | null)[]): string | null {
  let first: string | null = null;
  for (const cell of week) {
    if (cell === null || !DAY_KEY.test(cell.id)) continue;
    if (first === null || cell.id < first) first = cell.id;
  }
  return first;
}

/** Cabeçalho de linha: `nov · 16/11` — o mês agrupa e a data identifica a semana. */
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
        role="img"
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
