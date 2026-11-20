import { useId, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../button.tsx';
import { ScrollArea } from '../display.tsx';

export type ChartTone = 'area' | 'ink' | 'success' | 'warning' | 'danger';

export const CHART_TONES: Record<ChartTone, { stroke: string; fill: string }> = {
  area: { stroke: 'stroke-area-mid', fill: 'fill-area-mid' },
  ink: { stroke: 'stroke-ink-3', fill: 'fill-ink-3' },
  success: { stroke: 'stroke-success-mid', fill: 'fill-success-mid' },
  warning: { stroke: 'stroke-warning-mid', fill: 'fill-warning-mid' },
  danger: { stroke: 'stroke-danger-mid', fill: 'fill-danger-mid' },
};

export interface ChartTableColumn {
  key: string;
  header: string;
  numeric?: boolean;
}

export interface ChartTableRow {
  key: string;
  cells: readonly (string | number)[];
}

export function approximateTextWidth(text: string, fontSize: number): number {
  return text.length * fontSize * 0.62;
}

export function axisColumnWidth(
  labels: readonly string[],
  fontSize: number,
  min: number,
  max: number,
): number {
  const widest = labels.reduce(
    (width, label) => Math.max(width, approximateTextWidth(label, fontSize)),
    0,
  );
  return Math.min(max, Math.max(min, Math.ceil(widest) + 10));
}

export interface ChartTableProps {
  caption: string;
  note?: string | undefined;
  columns: readonly ChartTableColumn[];
  rows: readonly ChartTableRow[];
}

const cellClass = 'px-2 py-1.5 tabular-nums';

export function ChartTable({ caption, note, columns, rows }: ChartTableProps) {
  const noteId = useId();
  return (
    <>
      {note === undefined ? null : (
        <p id={noteId} className="sr-only">
          {note}
        </p>
      )}
      <table
        aria-describedby={note === undefined ? undefined : noteId}
        className="w-full min-w-[28rem] border-collapse text-left text-sm"
      >
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line-strong">
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(
                  'px-2 py-1.5 font-medium text-ink-2',
                  column.numeric === true && 'text-right',
                )}
              >
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-line last:border-0">
              {row.cells.map((cell, index) => {
                const column = columns[index];
                const key = `${row.key}-${column?.key ?? index}`;
                return index === 0 ? (
                  <th
                    key={key}
                    scope="row"
                    className={cn(
                      cellClass,
                      'font-normal text-ink-2',
                      column?.numeric === true && 'text-right',
                    )}
                  >
                    <bdi>{cell}</bdi>
                  </th>
                ) : (
                  <td
                    key={key}
                    className={cn(cellClass, 'text-ink', column?.numeric === true && 'text-right')}
                  >
                    {cell}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

export interface ChartShellProps {
  summary: string;
  tableLabel: string;
  chartLabel: string;
  tableCaption: string;
  tableNote?: string | undefined;
  columns: readonly ChartTableColumn[];
  rows: readonly ChartTableRow[];
  emptyLabel: string;
  legend?: ReactNode | undefined;
  className?: string | undefined;
  children: ReactNode;
}

export function ChartShell({
  summary,
  tableLabel,
  chartLabel,
  tableCaption,
  tableNote,
  columns,
  rows,
  emptyLabel,
  legend,
  className,
  children,
}: ChartShellProps) {
  const [showTable, setShowTable] = useState(false);
  const empty = rows.length === 0;

  if (empty) {
    return (
      <div className={cn('grid min-w-0 gap-2', className)}>
        <p className="rounded-md border border-dashed border-line-strong px-3 py-6 text-center text-sm text-ink-3">
          {emptyLabel}
        </p>
      </div>
    );
  }

  return (
    <div className={cn('grid min-w-0 gap-2', className)}>
      {legend === undefined ? null : legend}
      <ScrollArea axis="x" label={summary} className="min-w-0">
        {showTable ? (
          <ChartTable caption={tableCaption} note={tableNote} columns={columns} rows={rows} />
        ) : (
          children
        )}
      </ScrollArea>
      <div>
        <Button
          size="sm"
          variant="ghost"
          aria-pressed={showTable}
          onClick={() => {
            setShowTable((current) => !current);
          }}
        >
          {showTable ? chartLabel : tableLabel}
        </Button>
      </div>
    </div>
  );
}
