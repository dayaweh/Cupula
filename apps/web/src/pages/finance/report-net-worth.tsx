import { useT } from '@cupula/i18n/react';
import { LineChart, Select, type LineSeries } from '@cupula/ui';
import { useState } from 'react';
import { useNetWorthReport } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ReportPanel } from './report-panel.tsx';
import { monthLabel, monthTick, shiftMonth, useCurrentMonth } from './finance-format.ts';
import { chartCurrency } from './overview-shared.tsx';

/*
 * Painel "Evolução do patrimônio" (contrato da fase 5, seção 2.8): patrimônio líquido no fim
 * de cada mês, até 60 meses (o teto de 6.4). A janela termina no mês corrente; o padrão tem
 * 12 meses. O domínio vertical não começa em zero de propósito: patrimônio negativo é um
 * dado legítimo e precisa aparecer no gráfico.
 */

/** Janelas oferecidas, do menor ao teto de `LIMITS.financeReportMonths` (6.4). */
const WINDOWS = [6, 12, 24, 60] as const;

export function ReportNetWorth() {
  const t = useT();
  const thisMonth = useCurrentMonth();
  const [months, setMonths] = useState<number>(12);
  const from = shiftMonth(thisMonth, -(months - 1));
  const to = thisMonth;
  const query = useNetWorthReport(from, to);

  const items = query.data?.items ?? [];
  // Patrimônio todo zerado é cofre sem dado no período (QA-5-07); a série vazia usa o vazio.
  const hasData = items.some((item) => item.balanceCents !== 0);
  const series: LineSeries[] = [
    {
      id: 'net-worth',
      label: t('finance.reports.netWorth.series'),
      markers: items.length <= 24,
      points: hasData ? items.map((item, index) => ({ x: index, y: item.balanceCents })) : [],
    },
  ];
  const periodLabel = t('finance.reports.netWorth.periodLabel');

  return (
    <ReportPanel
      title={t('finance.reports.netWorth.title')}
      description={t('finance.reports.netWorth.description')}
      controls={
        <label className="grid min-w-0 gap-1 text-sm text-ink-2">
          {periodLabel}
          <Select
            size="sm"
            className="w-40"
            value={String(months)}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (WINDOWS.some((window) => window === next)) setMonths(next);
            }}
          >
            {WINDOWS.map((window) => (
              <option key={window} value={window}>
                {t('finance.reports.netWorth.months', { count: window })}
              </option>
            ))}
          </Select>
        </label>
      }
    >
      {query.isPending ? (
        <LoadingRows label={t('finance.reports.loading')} rows={4} />
      ) : query.isError ? (
        <LoadError
          size="sm"
          title={t('finance.reports.loadFailed')}
          error={query.error}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <LineChart
          series={series}
          formatX={(value) => monthTick(items[Math.round(value)]?.month ?? from)}
          formatY={chartCurrency}
          xMin={0}
          xMax={Math.max(1, items.length - 1)}
          xTicks={Math.min(6, Math.max(2, items.length))}
          xHeader={t('finance.reports.netWorth.xHeader')}
          summary={t('finance.reports.netWorth.summary', {
            from: monthLabel(from, t),
            to: monthLabel(to, t),
          })}
          tableLabel={t('finance.reports.chart.table')}
          chartLabel={t('finance.reports.chart.chart')}
          tableCaption={t('finance.reports.netWorth.tableCaption')}
          emptyLabel={t('finance.reports.chart.empty')}
          className="max-sm:[&_button]:min-h-11"
        />
      )}
    </ReportPanel>
  );
}
