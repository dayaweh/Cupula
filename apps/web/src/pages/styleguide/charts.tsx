import { formatNumber, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  BarChart,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Heatmap,
  LineChart,
  RadarChart,
  type HeatmapCell,
  type HeatmapMonthLabel,
  type LineSeries,
} from '@cupula/ui';
import { Section } from './kit.tsx';

/*
 * Seção "Gráficos" do guia de estilo: os quatro componentes com dados
 * fictícios, nos tons da área de Metas. Tudo o que é texto vem de i18n;
 * os componentes só recebem rótulos já traduzidos.
 */

const DAY_KEYS = [
  'styleguide.charts.days.sun',
  'styleguide.charts.days.mon',
  'styleguide.charts.days.tue',
  'styleguide.charts.days.wed',
  'styleguide.charts.days.thu',
  'styleguide.charts.days.fri',
  'styleguide.charts.days.sat',
] as const satisfies readonly MessageKey[];

const MONTH_KEYS = [
  'styleguide.charts.months.jan',
  'styleguide.charts.months.feb',
  'styleguide.charts.months.mar',
  'styleguide.charts.months.apr',
  'styleguide.charts.months.may',
  'styleguide.charts.months.jun',
  'styleguide.charts.months.jul',
  'styleguide.charts.months.aug',
  'styleguide.charts.months.sep',
  'styleguide.charts.months.oct',
  'styleguide.charts.months.nov',
  'styleguide.charts.months.dec',
] as const satisfies readonly MessageKey[];

const AREA_KEYS = [
  'styleguide.charts.areas.health',
  'styleguide.charts.areas.finance',
  'styleguide.charts.areas.career',
  'styleguide.charts.areas.study',
  'styleguide.charts.areas.relationships',
  'styleguide.charts.areas.leisure',
] as const satisfies readonly MessageKey[];

const WEEKS = 53;
const MONTH_COLUMNS = [0, 4, 9, 13, 17, 22, 26, 31, 35, 39, 43, 48];
const GOAL_PAGES = 600;

/** Nível determinístico de 0 a 4: o guia é sempre o mesmo, sem sorteio. */
function levelOf(week: number, day: number): number {
  const seed = (week * 7 + day * 13 + 3) % 17;
  if (seed < 5) return 0;
  return Math.min(4, 1 + Math.floor((seed - 5) / 3));
}

const PAGES_READ = [40, 95, 125, 195, 260, 340, 415, 475, 565, 650, 745, 815];
const SLEEP_HOURS = [7.2, 6.8, 7.5, 8.1, 7.9, 6.5, 7.4, 8.3, 7.8, 7.1, 6.9, 7.6];
const RADAR_NOW = [8, 6, 7, 9, 5, 7];
const RADAR_BEFORE = [6, 7, 6, 7, 6, 8];

export function ChartsSection() {
  const t = useT();

  const dayLabels = DAY_KEYS.map((key) => t(key));
  const monthShort = MONTH_KEYS.map((key) => t(key));
  const monthLabels: HeatmapMonthLabel[] = MONTH_COLUMNS.map((column, index) => ({
    column,
    label: monthShort[index] ?? '',
  }));

  const weeks: HeatmapCell[][] = Array.from({ length: WEEKS }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => {
      const level = levelOf(week, day);
      return {
        id: `week-${week}-day-${day}`,
        level,
        label: t('styleguide.charts.heatmap.cell', {
          week: week + 1,
          day: dayLabels[day] ?? '',
          level,
        }),
      };
    }),
  );

  // Meses do eixo: a marca cai num ponto fracionário, arredondado para o mês mais próximo.
  const monthAt = (value: number): string => monthShort[Math.round(value) % 12] ?? '';

  const lineSeries: LineSeries[] = [
    {
      id: 'real',
      label: t('styleguide.charts.line.series'),
      points: PAGES_READ.map((value, x) => ({ x, y: value })),
    },
    {
      id: 'ideal',
      label: t('styleguide.charts.line.ideal'),
      dashed: true,
      points: [
        { x: 0, y: 0 },
        { x: 11, y: GOAL_PAGES },
      ],
    },
  ];

  const bars = SLEEP_HOURS.map((value, index) => ({
    id: `month-${index}`,
    label: monthShort[index] ?? '',
    value,
  }));

  const radarAxes = AREA_KEYS.map((key, index) => ({ id: `area-${index}`, label: t(key) }));

  return (
    <Section
      id="graficos"
      title={t('styleguide.sections.charts')}
      intro={t('styleguide.charts.intro')}
    >
      <div className="grid gap-stack">
        <Card data-area="goals" className="grid min-w-0 content-start gap-3">
          <CardHeader className="mb-0">
            <CardTitle>{t('styleguide.charts.heatmap.title')}</CardTitle>
          </CardHeader>
          <CardDescription>{t('styleguide.charts.heatmap.caption')}</CardDescription>
          <Heatmap
            weeks={weeks}
            dayLabels={dayLabels}
            monthLabels={monthLabels}
            weekStartsOn={0}
            summary={t('styleguide.charts.heatmap.summary')}
            tableLabel={t('styleguide.charts.table')}
            chartLabel={t('styleguide.charts.chart')}
            tableCaption={t('styleguide.charts.heatmap.tableCaption')}
            weekHeader={t('styleguide.charts.heatmap.week')}
            levelHeader={t('styleguide.charts.heatmap.level')}
            emptyLabel={t('styleguide.charts.empty')}
          />
        </Card>

        <Card data-area="goals" className="grid min-w-0 content-start gap-3">
          <CardHeader className="mb-0">
            <CardTitle>{t('styleguide.charts.line.title')}</CardTitle>
          </CardHeader>
          <CardDescription>{t('styleguide.charts.line.caption')}</CardDescription>
          <LineChart
            series={lineSeries}
            formatX={monthAt}
            formatY={(value) =>
              t('styleguide.charts.line.value', { value: formatNumber(Math.round(value)) })
            }
            xTicks={6}
            yTicks={4}
            xHeader={t('styleguide.charts.line.month')}
            summary={t('styleguide.charts.line.summary')}
            tableLabel={t('styleguide.charts.table')}
            chartLabel={t('styleguide.charts.chart')}
            tableCaption={t('styleguide.charts.line.tableCaption')}
            emptyLabel={t('styleguide.charts.empty')}
          />
        </Card>

        <Card data-area="goals" className="grid min-w-0 content-start gap-3">
          <CardHeader className="mb-0">
            <CardTitle>{t('styleguide.charts.bar.title')}</CardTitle>
          </CardHeader>
          <CardDescription>{t('styleguide.charts.bar.caption')}</CardDescription>
          <BarChart
            bars={bars}
            target={8}
            targetLabel={t('styleguide.charts.bar.target')}
            max={10}
            formatValue={(value) =>
              t('styleguide.charts.bar.value', {
                value: formatNumber(value, { maximumFractionDigits: 1 }),
              })
            }
            bucketHeader={t('styleguide.charts.bar.month')}
            valueHeader={t('styleguide.charts.bar.hours')}
            summary={t('styleguide.charts.bar.summary')}
            tableLabel={t('styleguide.charts.table')}
            chartLabel={t('styleguide.charts.chart')}
            tableCaption={t('styleguide.charts.bar.tableCaption')}
            emptyLabel={t('styleguide.charts.empty')}
          />
        </Card>

        <Card data-area="goals" className="grid min-w-0 content-start gap-3">
          <CardHeader className="mb-0">
            <CardTitle>{t('styleguide.charts.radar.title')}</CardTitle>
          </CardHeader>
          <CardDescription>{t('styleguide.charts.radar.caption')}</CardDescription>
          <RadarChart
            axes={radarAxes}
            layers={[
              {
                id: 'now',
                label: t('styleguide.charts.radar.now'),
                values: RADAR_NOW,
              },
              {
                id: 'before',
                label: t('styleguide.charts.radar.before'),
                values: RADAR_BEFORE,
              },
            ]}
            max={10}
            formatValue={(value) =>
              t('styleguide.charts.radar.value', { value: formatNumber(value) })
            }
            axisHeader={t('styleguide.charts.radar.axis')}
            summary={t('styleguide.charts.radar.summary')}
            tableLabel={t('styleguide.charts.table')}
            chartLabel={t('styleguide.charts.chart')}
            tableCaption={t('styleguide.charts.radar.tableCaption')}
            emptyLabel={t('styleguide.charts.empty')}
          />
        </Card>
      </div>
    </Section>
  );
}
