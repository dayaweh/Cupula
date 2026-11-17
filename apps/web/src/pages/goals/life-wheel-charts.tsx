import type { LifeArea, LifeWheelMonth, LifeWheelScore } from '@cupula/contracts';
import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Card,
  EmptyState,
  Field,
  LineChart,
  RadarChart,
  Select,
  Switch,
  type LineSeries,
  type RadarAxis,
  type RadarLayer,
} from '@cupula/ui';
import { useId, useState } from 'react';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { monthIndex, monthLabel, monthTick, shiftMonth } from './life-wheel-months.ts';

/*
 * Gráficos da Roda da Vida (contrato da fase 4, 2.7, 6.5 e 7.2).
 *
 * O radar usa as áreas avaliadas no mês — inclusive a área apagada, com o nome que veio
 * do histórico — e aceita o mês anterior como segunda camada. A evolução mostra uma série
 * por vez, escolhida no seletor de área, nos últimos 12 meses. Os dois gráficos vêm do
 * `@cupula/ui`, com resumo para leitor de tela e tabela equivalente.
 */

const SCORE_MAX = 10;

interface RadarRow {
  readonly id: string;
  readonly label: string;
  readonly score: number;
  readonly previous: number;
}

/** Áreas avaliadas no mês: primeiro as vivas, na ordem do usuário; depois as apagadas do histórico. */
function radarRows(
  areas: readonly LifeArea[],
  current: readonly LifeWheelScore[],
  previous: readonly LifeWheelScore[],
): RadarRow[] {
  const rows: RadarRow[] = [];
  const seen = new Set<string>();
  for (const area of areas) {
    const now = current.find((score) => score.lifeAreaId === area.id);
    if (now === undefined) continue;
    rows.push({
      id: area.id,
      label: area.name,
      score: now.score,
      previous: previous.find((score) => score.lifeAreaId === area.id)?.score ?? 0,
    });
    seen.add(area.id);
  }
  for (const score of current) {
    if (seen.has(score.lifeAreaId)) continue;
    rows.push({
      id: score.lifeAreaId,
      label: score.lifeAreaName,
      score: score.score,
      previous: previous.find((item) => item.lifeAreaId === score.lifeAreaId)?.score ?? 0,
    });
    seen.add(score.lifeAreaId);
  }
  return rows;
}

export interface LifeWheelRadarProps {
  /** Mês do radar, `AAAA-MM`. */
  month: string;
  /** Mês da comparação, `AAAA-MM`. */
  previousMonth: string;
  areas: readonly LifeArea[];
  current: LifeWheelMonth | undefined;
  previous: LifeWheelMonth | undefined;
  previousPending: boolean;
}

export function LifeWheelRadar({
  month,
  previousMonth,
  areas,
  current,
  previous,
  previousPending,
}: LifeWheelRadarProps) {
  const t = useT();
  const headingId = useId();
  const [compare, setCompare] = useState(false);

  const currentScores = current?.scores ?? [];
  const previousScores = previous?.scores ?? [];
  const canCompare = previousScores.length > 0;
  const comparing = compare && canCompare;
  const label = monthLabel(month, t);
  const previousLabel = monthLabel(previousMonth, t);

  if (currentScores.length === 0) {
    return (
      <Card
        role="region"
        aria-labelledby={headingId}
        className="grid min-w-0 content-start gap-4"
        data-area="goals"
      >
        <div className="grid min-w-0 gap-1.5">
          <h2 id={headingId} className="font-display text-xl font-medium text-ink">
            {t('goals.wheel.radar.title')}
          </h2>
          <p className="max-w-[65ch] text-sm text-pretty text-ink-2">
            {t('goals.wheel.radar.description')}
          </p>
        </div>
        <EmptyState
          size="sm"
          title={t('goals.wheel.radar.emptyTitle')}
          description={t('goals.wheel.radar.emptyDescription')}
        />
      </Card>
    );
  }

  const rows = radarRows(areas, currentScores, comparing ? previousScores : []);
  const axes: RadarAxis[] = rows.map((row) => ({ id: row.id, label: row.label }));
  const layers: RadarLayer[] = [{ id: 'current', label, values: rows.map((row) => row.score) }];
  if (comparing) {
    layers.push({ id: 'previous', label: previousLabel, values: rows.map((row) => row.previous) });
  }

  const average =
    currentScores.reduce((total, score) => total + score.score, 0) / currentScores.length;
  const summary =
    t('goals.wheel.radar.summary', {
      month: label,
      count: currentScores.length,
      average: formatNumber(average, { maximumFractionDigits: 1 }),
    }) + (comparing ? ` ${t('goals.wheel.radar.summaryCompare', { month: previousLabel })}` : '');

  return (
    <Card
      role="region"
      aria-labelledby={headingId}
      className="grid min-w-0 content-start gap-4"
      data-area="goals"
    >
      <div className="grid min-w-0 gap-1.5">
        <h2 id={headingId} className="font-display text-xl font-medium text-ink">
          {t('goals.wheel.radar.title')}
        </h2>
        <p className="max-w-[65ch] text-sm text-pretty text-ink-2">
          {t('goals.wheel.radar.description')}
        </p>
      </div>

      <div className="grid gap-1.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Switch
            checked={comparing}
            disabled={!canCompare}
            aria-label={t('goals.wheel.radar.compare', { month: previousLabel })}
            onCheckedChange={(checked) => {
              setCompare(checked);
            }}
          />
          <span className="text-md text-ink">
            {t('goals.wheel.radar.compare', { month: previousLabel })}
          </span>
        </div>
        {canCompare ? null : (
          <p className="text-sm text-ink-3">
            {previousPending ? t('common.loading') : t('goals.wheel.radar.compareUnavailable')}
          </p>
        )}
      </div>

      <RadarChart
        axes={axes}
        layers={layers}
        max={SCORE_MAX}
        levels={5}
        formatValue={(value) => formatNumber(value)}
        axisHeader={t('goals.wheel.radar.axis')}
        summary={summary}
        tableLabel={t('goals.wheel.chart.table')}
        chartLabel={t('goals.wheel.chart.chart')}
        tableCaption={
          comparing
            ? t('goals.wheel.radar.comparisonTableCaption', {
                month: label,
                previous: previousLabel,
              })
            : t('goals.wheel.radar.tableCaption', { month: label })
        }
        emptyLabel={t('goals.wheel.chart.empty')}
      />
    </Card>
  );
}

export interface LifeWheelEvolutionProps {
  areas: readonly LifeArea[];
  /** Primeiro mês da janela, `AAAA-MM`. */
  from: string;
  /** Último mês da janela, `AAAA-MM`. */
  to: string;
  months: readonly LifeWheelMonth[];
  pending: boolean;
  error: Error | null;
  onRetry: () => void;
}

export function LifeWheelEvolution({
  areas,
  from,
  to,
  months,
  pending,
  error,
  onRetry,
}: LifeWheelEvolutionProps) {
  const t = useT();
  const headingId = useId();
  const [chosen, setChosen] = useState(() => areas[0]?.id ?? '');
  const area = areas.find((item) => item.id === chosen) ?? areas[0];

  const base = monthIndex(from);
  const span = monthIndex(to) - base;
  const label = t('goals.wheel.evolution.title');

  if (area === undefined) {
    return (
      <Card
        role="region"
        aria-labelledby={headingId}
        className="grid min-w-0 gap-4"
        data-area="goals"
      >
        <h2 id={headingId} className="font-display text-xl font-medium text-ink">
          {label}
        </h2>
        <EmptyState size="sm" title={t('goals.wheel.evolution.empty')} />
      </Card>
    );
  }

  const points = months.flatMap((month) => {
    if (month.month < from || month.month > to) return [];
    const score = month.scores.find((item) => item.lifeAreaId === area.id);
    if (score === undefined) return [];
    return [{ x: monthIndex(month.month) - base, y: score.score }];
  });
  const series: LineSeries[] = [
    {
      id: 'area',
      label: area.name,
      points,
      markers: true,
    },
  ];

  return (
    <Card
      role="region"
      aria-labelledby={headingId}
      className="grid min-w-0 content-start gap-4"
      data-area="goals"
    >
      <div className="grid min-w-0 gap-1.5">
        <h2 id={headingId} className="font-display text-xl font-medium text-ink">
          {label}
        </h2>
        <p className="max-w-[65ch] text-sm text-pretty text-ink-2">
          {t('goals.wheel.evolution.description')}
        </p>
      </div>

      <Field label={t('goals.wheel.evolution.area')} className="max-w-xs">
        <Select
          value={area.id}
          onChange={(event) => {
            setChosen(event.target.value);
          }}
        >
          {areas.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </Select>
      </Field>

      {pending ? (
        <LoadingRows label={t('goals.wheel.loading')} rows={3} />
      ) : error !== null ? (
        <LoadError title={t('goals.wheel.loadFailed')} error={error} onRetry={onRetry} size="sm" />
      ) : (
        <LineChart
          series={series}
          formatX={(value) => monthTick(shiftMonth(from, Math.round(value)))}
          formatY={(value) => formatNumber(value)}
          xMin={0}
          xMax={span}
          yMin={0}
          yMax={SCORE_MAX}
          xTicks={6}
          yTicks={6}
          xHeader={t('goals.wheel.evolution.monthHeader')}
          summary={t('goals.wheel.evolution.summary', {
            area: area.name,
            from: monthLabel(from, t),
            to: monthLabel(to, t),
            count: points.length,
          })}
          tableLabel={t('goals.wheel.chart.table')}
          chartLabel={t('goals.wheel.chart.chart')}
          tableCaption={t('goals.wheel.evolution.tableCaption', { area: area.name })}
          emptyLabel={t('goals.wheel.evolution.empty')}
        />
      )}
    </Card>
  );
}
