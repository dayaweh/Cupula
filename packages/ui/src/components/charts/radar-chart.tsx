import {
  ChartShell,
  type ChartTableColumn,
  type ChartTableRow,
  type ChartTone,
} from './chart-support.tsx';

/*
 * Gráfico radar (Roda da Vida): N eixos de 3 a 12, uma ou duas camadas.
 * A primeira camada é o retrato atual; a segunda, a comparação, entra
 * tracejada e em tom neutro para não competir com ela.
 */

export interface RadarAxis {
  id: string;
  label: string;
  /** Teto desta dimensão; sem ele vale `max`. */
  max?: number;
}

export interface RadarLayer {
  id: string;
  label: string;
  /** Um valor por eixo, na ordem de `axes`; fora da faixa é limitado. */
  values: readonly number[];
  tone?: ChartTone;
}

export interface RadarChartProps {
  axes: readonly RadarAxis[];
  layers: readonly RadarLayer[];
  /** Teto padrão das dimensões. Cada eixo pode ter o seu. */
  max: number;
  /** Anéis da grade; padrão 4. */
  levels?: number;
  /** Formata um valor (tabela). */
  formatValue: (value: number) => string;
  /** Cabeçalho da primeira coluna da tabela equivalente. */
  axisHeader: string;
  summary: string;
  tableLabel: string;
  chartLabel: string;
  tableCaption: string;
  emptyLabel: string;
  className?: string;
}

const SIZE = 340;
const CENTER = SIZE / 2;
const RADIUS = 112;
const LABEL_GAP = 20;
const MAX_AXES = 12;
const MIN_AXES = 3;

const LAYER_STYLE: Record<ChartTone, { stroke: string; fill: string }> = {
  area: { stroke: 'stroke-area-mid', fill: 'fill-area-mid/25' },
  ink: { stroke: 'stroke-ink-3', fill: 'fill-ink-3/15' },
  success: { stroke: 'stroke-success-mid', fill: 'fill-success-mid/25' },
  warning: { stroke: 'stroke-warning-mid', fill: 'fill-warning-mid/25' },
  danger: { stroke: 'stroke-danger-mid', fill: 'fill-danger-mid/25' },
};

/** Valor válido: de 0 ao teto do eixo, sem `NaN`. */
function valueOf(value: number | undefined, ceiling: number): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.min(ceiling, Math.max(0, value));
}

function ceilingOf(axis: RadarAxis, fallback: number): number {
  const own = axis.max;
  if (own !== undefined && Number.isFinite(own) && own > 0) return own;
  return fallback;
}

/** Ponto no raio do eixo `index`, começando no topo e seguindo horário. */
function pointAt(index: number, count: number, radius: number): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
  return { x: CENTER + Math.cos(angle) * radius, y: CENTER + Math.sin(angle) * radius };
}

function polygonPoints(radii: readonly number[], count: number): string {
  return radii
    .map((radius, index) => {
      const point = pointAt(index, count, radius);
      return `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    })
    .join(' ');
}

export function RadarChart({
  axes,
  layers,
  max,
  levels = 4,
  formatValue,
  axisHeader,
  summary,
  tableLabel,
  chartLabel,
  tableCaption,
  emptyLabel,
  className,
}: RadarChartProps) {
  const list = axes.slice(0, MAX_AXES);
  const shapeLayers = layers.slice(0, 2);
  const base = Number.isFinite(max) && max > 0 ? max : 1;
  const ceilings = list.map((axis) => ceilingOf(axis, base));
  const ringCount = Math.max(1, Math.min(6, Math.round(levels)));

  const tableColumns: ChartTableColumn[] = [
    { key: 'axis', header: axisHeader },
    ...shapeLayers.map((layer) => ({ key: layer.id, header: layer.label, numeric: true })),
  ];
  const tableRows: ChartTableRow[] =
    list.length < MIN_AXES
      ? []
      : list.map((axis, index) => ({
          key: axis.id,
          cells: [
            axis.label,
            ...shapeLayers.map((layer) =>
              formatValue(valueOf(layer.values[index], ceilings[index] ?? base)),
            ),
          ],
        }));

  const legend =
    shapeLayers.length === 0 ? undefined : (
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        {shapeLayers.map((layer, index) => (
          <li key={layer.id} className="flex items-center gap-1.5">
            <svg width="16" height="6" viewBox="0 0 16 6" aria-hidden="true" focusable="false">
              <line
                x1="0"
                y1="3"
                x2="16"
                y2="3"
                strokeWidth="2"
                strokeDasharray={index === 1 ? '4 3' : undefined}
                className={LAYER_STYLE[layer.tone ?? (index === 0 ? 'area' : 'ink')].stroke}
              />
            </svg>
            {layer.label}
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
      {...(legend === undefined ? {} : { legend })}
      className={className}
    >
      <svg
        role="img"
        aria-label={summary}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="mx-auto block h-auto w-full max-w-sm"
      >
        {Array.from({ length: ringCount }, (_, index) => {
          const radius = (RADIUS * (index + 1)) / ringCount;
          return (
            <polygon
              key={`ring-${index}`}
              points={polygonPoints(
                list.map(() => radius),
                list.length,
              )}
              strokeWidth="1"
              className={
                index === ringCount - 1 ? 'fill-none stroke-line-strong' : 'fill-none stroke-line'
              }
            />
          );
        })}
        {list.map((axis, index) => {
          const outer = pointAt(index, list.length, RADIUS);
          const label = pointAt(index, list.length, RADIUS + LABEL_GAP);
          const cosine = Math.cos(-Math.PI / 2 + (index * 2 * Math.PI) / list.length);
          const anchor = cosine > 0.3 ? 'start' : cosine < -0.3 ? 'end' : 'middle';
          return (
            <g key={axis.id}>
              <line
                x1={CENTER}
                y1={CENTER}
                x2={outer.x}
                y2={outer.y}
                strokeWidth="1"
                className="stroke-line"
              />
              <text
                x={label.x}
                y={label.y}
                fontSize={10}
                textAnchor={anchor}
                dominantBaseline="middle"
                className="fill-ink-3 [unicode-bidi:isolate]"
              >
                {axis.label}
              </text>
            </g>
          );
        })}
        {list.length < MIN_AXES
          ? null
          : shapeLayers.map((layer, index) => {
              const tone = LAYER_STYLE[layer.tone ?? (index === 0 ? 'area' : 'ink')];
              const radii = list.map(
                (_, axisIndex) =>
                  (valueOf(layer.values[axisIndex], ceilings[axisIndex] ?? base) /
                    (ceilings[axisIndex] ?? base)) *
                  RADIUS,
              );
              return (
                <polygon
                  key={layer.id}
                  points={polygonPoints(radii, list.length)}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeDasharray={index === 1 ? '5 4' : undefined}
                  className={`${tone.fill} ${tone.stroke}`}
                />
              );
            })}
      </svg>
    </ChartShell>
  );
}
