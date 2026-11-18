import { useT } from '@cupula/i18n/react';
import { LineChart, Select, type LineSeries } from '@cupula/ui';
import { useState } from 'react';
import { useIncomeExpenseReport } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ReportPanel } from './report-panel.tsx';
import { monthLabel, monthTick } from './finance-format.ts';
import { chartCurrency } from './overview-shared.tsx';

/*
 * Painel "Receita × despesa" (contrato da fase 5, seção 2.8): os últimos meses, mês a mês,
 * sem transferência nem ajuste. A janela vai até 12 meses, o teto do contrato; o padrão é
 * 12. Duas séries com legenda e a tabela equivalente abaixo do gráfico.
 */

/** Janelas oferecidas; 12 é o teto de `GET /finance/reports/income-expense` (5). */
const WINDOWS = [3, 6, 12] as const;

export function ReportIncomeExpense() {
  const t = useT();
  const [months, setMonths] = useState<number>(12);
  const query = useIncomeExpenseReport(months);

  const items = query.data?.items ?? [];
  const first = items[0]?.month;
  const last = items.at(-1)?.month;
  // Sem lançamento efetivado na janela o servidor devolve meses zerados; desenhar o eixo
  // "R$ 0,00 … R$ 0,01" parecia gráfico quebrado (QA-5-07). Série vazia cai no estado vazio.
  const hasData = items.some((item) => item.incomeCents !== 0 || item.expenseCents !== 0);
  const series: LineSeries[] = [
    {
      id: 'income',
      label: t('finance.reports.incomeExpense.income'),
      tone: 'success',
      markers: true,
      points: hasData ? items.map((item, index) => ({ x: index, y: item.incomeCents })) : [],
    },
    {
      id: 'expense',
      label: t('finance.reports.incomeExpense.expense'),
      tone: 'danger',
      markers: true,
      points: hasData ? items.map((item, index) => ({ x: index, y: item.expenseCents })) : [],
    },
  ];
  const periodLabel = t('finance.reports.incomeExpense.periodLabel');

  return (
    <ReportPanel
      title={t('finance.reports.incomeExpense.title')}
      description={t('finance.reports.incomeExpense.description')}
      controls={
        <label className="grid min-w-0 gap-1 text-sm text-ink-2">
          {periodLabel}
          <Select
            size="sm"
            className="w-48"
            value={String(months)}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (WINDOWS.some((window) => window === next)) setMonths(next);
            }}
          >
            {WINDOWS.map((window) => (
              <option key={window} value={window}>
                {t('finance.reports.incomeExpense.months', { count: window })}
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
          formatX={(value) => monthTick(items[Math.round(value)]?.month ?? first ?? '')}
          formatY={chartCurrency}
          xMin={0}
          xMax={Math.max(1, items.length - 1)}
          yMin={0}
          xTicks={Math.min(6, Math.max(2, items.length))}
          xHeader={t('finance.reports.incomeExpense.xHeader')}
          summary={t('finance.reports.incomeExpense.summary', {
            count: items.length,
            month: last === undefined ? '' : monthLabel(last, t),
          })}
          tableLabel={t('finance.reports.chart.table')}
          chartLabel={t('finance.reports.chart.chart')}
          tableCaption={t('finance.reports.incomeExpense.tableCaption')}
          emptyLabel={t('finance.reports.chart.empty')}
          className="max-sm:[&_button]:min-h-11"
        />
      )}
    </ReportPanel>
  );
}
