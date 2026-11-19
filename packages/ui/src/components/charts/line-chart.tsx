import {
  CHART_TONES,
  ChartShell,
  axisColumnWidth,
  type ChartTableColumn,
  type ChartTableRow,
  type ChartTone,
} from './chart-support.tsx';

/*
 * Gráfico de linhas: uma ou mais séries de pontos e, opcionalmente, uma série
 * tracejada (a reta ideal). Os eixos são simples, com marcas formatadas por
 * funções recebidas do chamador — o componente não sabe o que está medindo.
 *
 * A coluna do eixo Y é calculada pelo rótulo mais largo: "600 páginas" não cabe
 * nos 48 px de um eixo de números e era cortada pelo `viewBox` (QA-4-04).
 */

export interface LinePoint {
  x: number;
  y: number;
}

export interface LineSeries {
  id: string;
  /** Nome da série: aparece na legenda e no cabeçalho da tabela. */
  label: string;
  points: readonly LinePoint[];
  /** Reta ideal: desenha tracejada e sem marcadores. */
  dashed?: boolean;
  /** Tom por token; o padrão é o da área, ou `ink` na série tracejada. */
  tone?: ChartTone;
  /** Marcadores nos pontos (útil com poucos pontos). */
  markers?: boolean;
}

export interface LineChartProps {
  series: readonly LineSeries[];
  /** Formata um valor do eixo horizontal. */
  formatX: (value: number) => string;
  /** Formata um valor do eixo vertical. */
  formatY: (value: number) => string;
  /** Domínio horizontal; calculado dos dados quando omitido. */
  xMin?: number;
  xMax?: number;
  /** Domínio vertical; calculado dos dados quando omitido. */
  yMin?: number;
  yMax?: number;
  /** Quantidade de marcas em cada eixo. */
  xTicks?: number;
  yTicks?: number;
  /** Marcas do eixo vertical em números inteiros (contagens, não medidas fracionárias). */
  integerY?: boolean;
  /** Cabeçalho da primeira coluna da tabela equivalente. */
  xHeader: string;
  summary: string;
  tableLabel: string;
  chartLabel: string;
  tableCaption: string;
  emptyLabel: string;
  className?: string;
}

const WIDTH = 640;
const HEIGHT = 240;
/** Coluna mínima do eixo Y (números curtos) e teto para não engolir a área do gráfico. */
const AXIS_MIN = 48;
const AXIS_MAX = 200;
const RIGHT = 16;
const TOP = 16;
const BOTTOM = 30;
const FONT = 10;
const PLOT_HEIGHT = HEIGHT - TOP - BOTTOM;

/** Marcas distribuídas do mínimo ao máximo. */
function ticks(min: number, max: number, count: number): number[] {
  if (count < 2) return [min];
  return Array.from({ length: count }, (_, index) => min + ((max - min) * index) / (count - 1));
}

/** Marcas inteiras de uma contagem: sem frações e sem repetir o topo. */
function integerTicks(min: number, max: number, count: number): number[] {
  const low = Math.floor(min);
  const high = Math.ceil(max);
  const span = high - low;
  if (span <= 0) return [low, low + 1];
  const step = Math.max(1, Math.ceil(span / Math.max(1, count - 1)));
  const values: number[] = [];
  for (let value = low; value <= high; value += step) values.push(value);
  if (values.at(-1) !== high) values.push(high);
  return values;
}

/** Domínio com pelo menos 1 de amplitude: dado constante não some do eixo. */
function domain(
  min: number | undefined,
  max: number | undefined,
  values: readonly number[],
): { min: number; max: number } {
  const low = min ?? Math.min(...values);
  const high = max ?? Math.max(...values);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return { min: 0, max: 1 };
  if (high > low) return { min: low, max: high };
  return { min: low, max: low + 1 };
}

function toneOf(series: LineSeries): ChartTone {
  if (series.tone !== undefined) return series.tone;
  return series.dashed === true ? 'ink' : 'area';
}

export function LineChart({
  series,
  formatX,
  formatY,
  xMin,
  xMax,
  yMin,
  yMax,
  xTicks = 5,
  yTicks = 4,
  integerY = false,
  xHeader,
  summary,
  tableLabel,
  chartLabel,
  tableCaption,
  emptyLabel,
  className,
}: LineChartProps) {
  const valid = series.flatMap((item) =>
    item.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y)),
  );
  const x = domain(
    xMin,
    xMax,
    valid.map((point) => point.x),
  );
  const rawY = domain(
    yMin,
    yMax,
    valid.map((point) => point.y),
  );
  const y = integerY ? { min: Math.floor(rawY.min), max: Math.ceil(rawY.max) } : rawY;
  const yTickValues = integerY
    ? integerTicks(y.min, y.max, Math.max(2, yTicks))
    : ticks(y.min, y.max, Math.max(2, yTicks));
  // A folga do eixo sai do rótulo mais largo já formatado: nada é cortado na esquerda.
  const left = axisColumnWidth(yTickValues.map(formatY), FONT, AXIS_MIN, AXIS_MAX);
  const plotWidth = WIDTH - left - RIGHT;

  const xOf = (value: number): number => left + ((value - x.min) / (x.max - x.min)) * plotWidth;
  const yOf = (value: number): number =>
    TOP + PLOT_HEIGHT - ((value - y.min) / (y.max - y.min)) * PLOT_HEIGHT;

  const seenX = new Set<string>();
  const xTickValues = ticks(x.min, x.max, xTicks).filter((value) => {
    const label = formatX(value);
    if (seenX.has(label)) return false;
    seenX.add(label);
    return true;
  });

  const xs = [...new Set(valid.map((point) => point.x))].sort((a, b) => a - b);
  const tableColumns: ChartTableColumn[] = [
    { key: 'x', header: xHeader },
    ...series.map((item) => ({ key: item.id, header: item.label, numeric: true })),
  ];
  const tableRows: ChartTableRow[] = xs.map((value) => ({
    key: `x-${value}`,
    cells: [
      formatX(value),
      ...series.map((item) => {
        const point = item.points.find(
          (candidate) =>
            candidate.x === value && Number.isFinite(candidate.x) && Number.isFinite(candidate.y),
        );
        return point === undefined ? '—' : formatY(point.y);
      }),
    ],
  }));

  // A reta ideal fica atrás das séries reais.
  const ordered = [...series].sort((a, b) => Number(b.dashed === true) - Number(a.dashed === true));
  const legend = (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
      {series.map((item) => (
        <li key={item.id} className="flex items-center gap-1.5">
          <svg width="16" height="6" viewBox="0 0 16 6" aria-hidden="true" focusable="false">
            <line
              x1="0"
              y1="3"
              x2="16"
              y2="3"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={item.dashed === true ? '4 3' : undefined}
              className={CHART_TONES[toneOf(item)].stroke}
            />
          </svg>
          {item.label}
        </li>
      ))}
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
      legend={legend}
      className={className}
    >
      <svg
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="block h-auto w-full min-w-[36rem]"
      >
        {yTickValues.map((value) => (
          <g key={`y-${value}`}>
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
              {formatY(value)}
            </text>
          </g>
        ))}
        <line
          x1={left}
          y1={TOP + PLOT_HEIGHT}
          x2={left + plotWidth}
          y2={TOP + PLOT_HEIGHT}
          strokeWidth="1"
          className="stroke-line-strong"
        />
        {xTickValues.map((value) => (
          <text
            key={`x-${value}`}
            x={xOf(value)}
            y={TOP + PLOT_HEIGHT + 14}
            fontSize={FONT}
            textAnchor="middle"
            className="fill-ink-3"
          >
            {formatX(value)}
          </text>
        ))}
        {ordered.map((item) => {
          const tone = CHART_TONES[toneOf(item)];
          const points = item.points
            .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
            .slice()
            .sort((a, b) => a.x - b.x);
          if (points.length === 0) return null;
          const polyline = points
            .map((point) => `${xOf(point.x).toFixed(1)},${yOf(point.y).toFixed(1)}`)
            .join(' ');
          const withMarkers = item.markers === true || points.length === 1;
          return (
            <g key={item.id}>
              {points.length > 1 ? (
                <polyline
                  points={polyline}
                  fill="none"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={item.dashed === true ? '6 5' : undefined}
                  className={tone.stroke}
                />
              ) : null}
              {withMarkers
                ? points.map((point) => (
                    <circle
                      key={`${item.id}-${point.x}`}
                      cx={xOf(point.x)}
                      cy={yOf(point.y)}
                      r={2.5}
                      className={tone.fill}
                    />
                  ))
                : null}
            </g>
          );
        })}
      </svg>
    </ChartShell>
  );
}
