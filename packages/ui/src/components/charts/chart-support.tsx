import { useId, useState, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../button.tsx';
import { ScrollArea } from '../display.tsx';

/*
 * Peças comuns aos gráficos: a moldura (resumo acessível, rolagem horizontal
 * própria e alternância com a tabela equivalente) e a própria tabela.
 *
 * Nenhum gráfico conhece hábito, meta ou finanças: os dados chegam por props e
 * todo texto (rótulo, resumo, cabeçalho, estado vazio) vem do chamador, que é
 * quem tem i18n. A cor vem sempre de token: nunca há valor de cor aqui.
 */

/** Tom de uma série, sempre por token (as classes resolvem para `--area-*`). */
export type ChartTone = 'area' | 'ink' | 'success' | 'warning' | 'danger';

export const CHART_TONES: Record<ChartTone, { stroke: string; fill: string }> = {
  area: { stroke: 'stroke-area-mid', fill: 'fill-area-mid' },
  ink: { stroke: 'stroke-ink-3', fill: 'fill-ink-3' },
  success: { stroke: 'stroke-success-mid', fill: 'fill-success-mid' },
  warning: { stroke: 'stroke-warning-mid', fill: 'fill-warning-mid' },
  danger: { stroke: 'stroke-danger-mid', fill: 'fill-danger-mid' },
};

/** Uma coluna da tabela equivalente ao gráfico. */
export interface ChartTableColumn {
  key: string;
  header: string;
  /** Coluna numérica: alinha à direita, como manda a leitura de tabela. */
  numeric?: boolean;
}

/** Uma linha da tabela equivalente; a primeira célula é o cabeçalho da linha. */
export interface ChartTableRow {
  key: string;
  cells: readonly (string | number)[];
}

export interface ChartTableProps {
  /** Legenda da tabela: `caption` acessível, invisível na tela. */
  caption: string;
  /** Explica o significado das células (ex.: a escala do nível). */
  note?: string | undefined;
  columns: readonly ChartTableColumn[];
  rows: readonly ChartTableRow[];
}

const cellClass = 'px-2 py-1.5 tabular-nums';

/** Tabela acessível equivalente a um gráfico: mesmos dados, mesma ordem. */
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
                    {cell}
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
  /** Resumo do desenho: vira o `aria-label` do `role="img"` e o nome da região. */
  summary: string;
  /** Texto do botão que mostra a tabela. */
  tableLabel: string;
  /** Texto do botão que volta ao desenho. */
  chartLabel: string;
  /** Legenda (caption) da tabela equivalente. */
  tableCaption: string;
  /** Explica o significado das células da tabela equivalente. */
  tableNote?: string | undefined;
  columns: readonly ChartTableColumn[];
  rows: readonly ChartTableRow[];
  /** Estado vazio: o gráfico não tem o que desenhar. */
  emptyLabel: string;
  /** Legenda opcional, acima do desenho. */
  legend?: ReactNode | undefined;
  className?: string | undefined;
  children: ReactNode;
}

/**
 * Moldura de todo gráfico: desenho ou tabela equivalente, com rolagem
 * horizontal própria para o celular (360 px nunca estoura a página).
 */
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
