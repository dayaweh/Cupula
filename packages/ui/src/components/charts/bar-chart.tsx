import {
  CHART_TONES,
  ChartShell,
  approximateTextWidth,
  axisColumnWidth,
  type ChartTableColumn,
  type ChartTableRow,
  type ChartTone,
} from './chart-support.tsx';

/*
 * Gráfico de barras por balde, com linha de meta opcional. A escala começa em
 * zero: barra partida de outro ponto mente sobre a proporção.
 *
 * Duas defesas de leitura: a coluna do eixo Y cresce com o rótulo formatado
 * (QA-4-04) e o eixo X mostra um subconjunto de rótulos, calculado pela largura
 * da barra — 53 semanas não cabem lado a lado (QA-4-05).
 */

export interface BarDatum {
  id: string;
  /** Rótulo do balde (mês, semana, categoria). */
  label: string;
  value: number;
  /** Tom por token; o padrão é o da área. */
  tone?: ChartTone;
}

export interface BarChartProps {
  bars: readonly BarDatum[];
  /** Linha de meta horizontal, na mesma escala das barras. */
  target?: number;
  /** Rótulo da linha de meta: aparece na legenda e na tabela. */
  targetLabel?: string;
  /** Teto do eixo vertical; calculado dos dados quando omitido. */
  max?: number;
  /** Quantidade de marcas do eixo vertical. */
  yTicks?: number;
  /** Formata um valor (eixo, tabela). */
  formatValue: (value: number) => string;
  /** Cabeçalho da coluna dos baldes na tabela. */
  bucketHeader: string;
  /** Cabeçalho da coluna de valores na tabela. */
  valueHeader: string;
  summary: string;
  tableLabel: string;
  chartLabel: string;
  tableCaption: string;
  emptyLabel: string;
  className?: string;
}

const WIDTH = 640;
const HEIGHT = 220;
/** Coluna mínima do eixo Y (números curtos) e teto para não engolir a área do gráfico. */
const AXIS_MIN = 48;
const AXIS_MAX = 200;
const RIGHT = 16;
const TOP = 16;
const BOTTOM = 30;
const FONT = 10;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;
const MAX_LABEL = 8;
/** Folga entre dois rótulos do eixo X: sem ela, as caixas de texto se tocam. */
const LABEL_GAP = 8;

/** Rótulo do eixo: encurta quando há muitas barras para não sobrepor. */
function shortLabel(label: string, many: boolean): string {
  if (!many || label.length <= MAX_LABEL) return label;
  return `${label.slice(0, MAX_LABEL - 1)}…`;
}

export function BarChart({
  bars,
  target,
  targetLabel,
  max,
  yTicks = 4,
  formatValue,
  bucketHeader,
  valueHeader,
  summary,
  tableLabel,
  chartLabel,
  tableCaption,
  emptyLabel,
  className,
}: BarChartProps) {
  const targetValue =
    target !== undefined && Number.isFinite(target) ? Math.max(0, target) : undefined;
  const rawValues = bars.map((bar) => (Number.isFinite(bar.value) ? Math.max(0, bar.value) : 0));
  const rawMax = Math.max(0, ...rawValues, targetValue ?? 0);
  const ceiling =
    max !== undefined && Number.isFinite(max) && max > 0 ? max : rawMax > 0 ? rawMax * 1.08 : 1;
  const values = rawValues.map((value) => Math.min(ceiling, value));
  const tickCount = Math.max(2, yTicks);
  const tickValues = Array.from(
    { length: tickCount },
    (_, index) => (ceiling * index) / (tickCount - 1),
  );
  // A coluna do eixo cabe "1.000.000 páginas"; a área das barras começa depois dela.
  const left = axisColumnWidth(tickValues.map(formatValue), FONT, AXIS_MIN, AXIS_MAX);
  const plotWidth = WIDTH - left - RIGHT;
  const slot = bars.length > 0 ? plotWidth / bars.length : plotWidth;
  const barWidth = Math.min(32, Math.max(2, slot * 0.62));

  /*
   * Um rótulo a cada `labelStep` barras, ancorado no fim da série (o período atual), para
   * o rodapé não virar uma faixa preta. `slot` é a largura de uma barra na tela.
   */
  const widestLabel = bars.reduce(
    (width, bar) =>
      Math.max(width, approximateTextWidth(shortLabel(bar.label, bars.length > 8), FONT)),
    0,
  );
  const labelStep = Math.max(1, Math.ceil((widestLabel + LABEL_GAP) / slot));
  const showLabel = (index: number): boolean => (bars.length - 1 - index) % labelStep === 0;

  const yOf = (value: number): number => TOP + PLOT_HEIGHT - (value / ceiling) * PLOT_HEIGHT;

  const tableColumns: ChartTableColumn[] = [
    { key: 'bucket', header: bucketHeader },
    { key: 'value', header: valueHeader, numeric: true },
  ];
  const tableRows: ChartTableRow[] = bars.map((bar, index) => ({
    key: bar.id,
    cells: [bar.label, formatValue(values[index] ?? 0)],
  }));
  if (targetValue !== undefined && targetLabel !== undefined) {
    tableRows.push({
      key: 'target',
      cells: [targetLabel, formatValue(Math.min(ceiling, targetValue))],
    });
  }

  const legend =
    targetValue === undefined || targetLabel === undefined ? undefined : (
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        <li className="flex items-center gap-1.5">
          <svg width="16" height="6" viewBox="0 0 16 6" aria-hidden="true" focusable="false">
            <line
              x1="0"
              y1="3"
              x2="16"
              y2="3"
              strokeWidth="2"
              strokeDasharray="4 3"
              className="stroke-area-deep"
            />
          </svg>
          {targetLabel}
        </li>
      </ul>
    );

  return (
    <ChartShell
      summary={summary}
      tableLabel={tableLabel}
      chartLabel={chartLabel}
      tableCaption={tableCaption}
      columns={tableColumns}
      rows={tableRows}
      emptyLabel={emptyLabel}
      {...(legend === undefined ? {} : { legend })}
      className={className}
    >
      <svg
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="block h-auto w-full min-w-[36rem]"
      >
        {tickValues.map((value, index) => (
          <g key={`tick-${index}`}>
            <line
              x1={left}
              y1={yOf(value)}
              x2={left + plotWidth}
              y2={yOf(value)}
              strokeWidth="1"
              className="stroke-line"
            />
            <text
              x={left - 6}
              y={yOf(value) + 3.5}
              fontSize={FONT}
              textAnchor="end"
              className="fill-ink-3"
            >
              {formatValue(value)}
            </text>
          </g>
        ))}
        {bars.map((bar, index) => {
          const value = values[index] ?? 0;
          const height = Math.max(0, TOP + PLOT_HEIGHT - yOf(value));
          const x = left + slot * index + (slot - barWidth) / 2;
          const tone = CHART_TONES[bar.tone ?? 'area'];
          return (
            <g key={bar.id}>
              {height > 0 ? (
                <rect
                  x={x}
                  y={yOf(value)}
                  width={barWidth}
                  height={height}
                  rx={3}
                  className={tone.fill}
                />
              ) : null}
              {showLabel(index) ? (
                <text
                  x={x + barWidth / 2}
                  y={TOP + PLOT_HEIGHT + 14}
                  fontSize={FONT}
                  textAnchor="middle"
                  className="fill-ink-3"
                >
                  {shortLabel(bar.label, bars.length > 8)}
                </text>
              ) : null}
            </g>
          );
        })}
        {targetValue === undefined ? null : (
          <g>
            <line
              x1={left}
              y1={yOf(Math.min(ceiling, targetValue))}
              x2={left + plotWidth}
              y2={yOf(Math.min(ceiling, targetValue))}
              strokeWidth="1.5"
              strokeDasharray="5 4"
              className="stroke-area-deep"
            />
            {targetLabel === undefined ? null : (
              <text
                x={left + plotWidth}
                y={yOf(Math.min(ceiling, targetValue)) - 5}
                fontSize={FONT}
                textAnchor="end"
                className="fill-area-deep"
              >
                {targetLabel}
              </text>
            )}
          </g>
        )}
      </svg>
    </ChartShell>
  );
}
