import { useT } from '@cupula/i18n/react';
import type { MessageKey } from '@cupula/i18n';
import { BarChart, Select } from '@cupula/ui';
import { useState } from 'react';
import { useTopExpensesReport } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ReportPanel } from './report-panel.tsx';
import { dayText, dayTick, shiftMonth, useTodayKey } from './finance-format.ts';
import { chartCurrency } from './overview-shared.tsx';

/*
 * Painel "Maiores gastos" (contrato da fase 5, seção 2.8): as dez maiores despesas
 * efetivadas do período, com o dia no rótulo da barra. O período é escolhido entre mês
 * corrente, 3 e 12 meses — todos dentro do teto de janela do contrato (6.4) e terminando
 * hoje, para não incluir um futuro que ainda não aconteceu.
 */

type TopPeriod = 'month' | 'quarter' | 'year';

const PERIODS = ['month', 'quarter', 'year'] as const satisfies readonly TopPeriod[];

/** Quantos meses para trás o período começa (0 = mês corrente). */
const PERIOD_MONTHS: Record<TopPeriod, number> = { month: 0, quarter: 2, year: 11 };

const PERIOD_LABELS = {
  month: 'finance.reports.topExpenses.periodMonth',
  quarter: 'finance.reports.topExpenses.periodQuarter',
  year: 'finance.reports.topExpenses.periodYear',
} as const satisfies Record<TopPeriod, MessageKey>;

export function ReportTopExpenses() {
  const t = useT();
  const today = useTodayKey();
  const [period, setPeriod] = useState<TopPeriod>('month');
  const from = `${shiftMonth(today.slice(0, 7), -PERIOD_MONTHS[period])}-01`;
  const to = today;
  const query = useTopExpensesReport(from, to);
  const items = query.data?.items ?? [];
  const periodLabel = t('finance.reports.topExpenses.periodLabel');

  return (
    <ReportPanel
      title={t('finance.reports.topExpenses.title')}
      description={t('finance.reports.topExpenses.description')}
      controls={
        <label className="grid min-w-0 gap-1 text-sm text-ink-2">
          {periodLabel}
          <Select
            size="sm"
            className="w-48"
            value={period}
            onChange={(event) => {
              const next = event.target.value;
              if (next === 'month' || next === 'quarter' || next === 'year') setPeriod(next);
            }}
          >
            {PERIODS.map((option) => (
              <option key={option} value={option}>
                {t(PERIOD_LABELS[option])}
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
        <BarChart
          orientation="horizontal"
          bars={items.map((item) => ({
            id: item.transactionId,
            label: `${dayTick(item.day)} · ${item.description}`,
            value: item.amountCents,
          }))}
          formatValue={chartCurrency}
          bucketHeader={t('finance.reports.topExpenses.bucketHeader')}
          valueHeader={t('finance.reports.topExpenses.valueHeader')}
          summary={t('finance.reports.topExpenses.summary', {
            from: dayText(from),
            to: dayText(to),
          })}
          tableLabel={t('finance.reports.chart.table')}
          chartLabel={t('finance.reports.chart.chart')}
          tableCaption={t('finance.reports.topExpenses.tableCaption')}
          emptyLabel={t('finance.reports.chart.empty')}
          className="max-sm:[&_button]:min-h-11"
        />
      )}
    </ReportPanel>
  );
}
