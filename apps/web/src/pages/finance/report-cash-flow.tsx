import { useT } from '@cupula/i18n/react';
import { LineChart, Select, type LineSeries } from '@cupula/ui';
import { useState } from 'react';
import { useCashFlowReport } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ReportPanel } from './report-panel.tsx';
import { dayText, dayTick, shiftDay, useTodayKey } from './finance-format.ts';
import { Amount, chartCurrency } from './overview-shared.tsx';

/*
 * Painel "Fluxo de caixa futuro" (contrato da fase 5, seção 2.8): o saldo das contas que não
 * são cartão, dia a dia, com previstos, ocorrências de recorrência e vencimentos de fatura.
 * O horizonte padrão é 90 dias; o teto do contrato é 365 (6.4). O gráfico parte do saldo
 * inicial e a tabela equivale ao desenho inteiro.
 */

/** Horizontes oferecidos, até o teto de `LIMITS.financeCashFlowDays` (6.4). */
const HORIZONS = [30, 90, 180, 365] as const;

export function ReportCashFlow() {
  const t = useT();
  const today = useTodayKey();
  const [days, setDays] = useState<number>(90);
  const from = shiftDay(today, 1);
  const to = shiftDay(from, days - 1);
  const query = useCashFlowReport(from, to);

  const report = query.data;
  const items = report?.items ?? [];
  const endBalance = items.at(-1)?.balanceCents ?? report?.initialBalanceCents ?? 0;
  // Sem conta com saldo e sem movimento, a série é uma reta no zero: o cartão mostra o vazio
  // do período em vez do eixo "R$ 0,00 … R$ 0,01" (QA-5-07).
  const hasData =
    report !== undefined &&
    (report.initialBalanceCents !== 0 || items.some((item) => item.balanceCents !== 0));
  const series: LineSeries[] = [
    {
      id: 'balance',
      label: t('finance.reports.cashFlow.series'),
      points: hasData ? items.map((item, index) => ({ x: index, y: item.balanceCents })) : [],
    },
  ];
  const periodLabel = t('finance.reports.cashFlow.periodLabel');

  return (
    <ReportPanel
      title={t('finance.reports.cashFlow.title')}
      description={t('finance.reports.cashFlow.description')}
      controls={
        <label className="grid min-w-0 gap-1 text-sm text-ink-2">
          {periodLabel}
          <Select
            size="sm"
            className="w-40"
            value={String(days)}
            onChange={(event) => {
              const next = Number(event.target.value);
              if (HORIZONS.some((horizon) => horizon === next)) setDays(next);
            }}
          >
            {HORIZONS.map((horizon) => (
              <option key={horizon} value={horizon}>
                {t('finance.reports.cashFlow.days', { count: horizon })}
              </option>
            ))}
          </Select>
        </label>
      }
    >
      {query.isPending ? (
        <LoadingRows label={t('finance.reports.loading')} rows={4} />
      ) : query.isError || report === undefined ? (
        <LoadError
          size="sm"
          title={t('finance.reports.loadFailed')}
          error={query.error}
          onRetry={() => {
            void query.refetch();
          }}
        />
      ) : (
        <>
          <dl className="grid min-w-0 gap-4 sm:grid-cols-2">
            <div className="grid gap-0.5 rounded-lg bg-surface-2 p-3">
              <dt className="text-sm text-ink-3">{t('finance.reports.cashFlow.initial')}</dt>
              <dd className="text-lg font-medium text-ink">
                <Amount cents={report.initialBalanceCents} />
              </dd>
            </div>
            <div className="grid gap-0.5 rounded-lg bg-surface-2 p-3">
              <dt className="text-sm text-ink-3">{t('finance.reports.cashFlow.end')}</dt>
              <dd className="text-lg font-medium text-ink">
                <Amount cents={endBalance} />
              </dd>
            </div>
          </dl>

          <LineChart
            series={series}
            formatX={(value) => dayTick(items[Math.round(value)]?.day ?? from)}
            formatY={chartCurrency}
            xMin={0}
            xMax={Math.max(1, items.length - 1)}
            xTicks={Math.min(6, Math.max(2, items.length))}
            xHeader={t('finance.reports.cashFlow.xHeader')}
            summary={t('finance.reports.cashFlow.summary', {
              from: dayText(report.from),
              to: dayText(report.to),
            })}
            tableLabel={t('finance.reports.chart.table')}
            chartLabel={t('finance.reports.chart.chart')}
            tableCaption={t('finance.reports.cashFlow.tableCaption')}
            emptyLabel={t('finance.reports.chart.empty')}
            className="max-sm:[&_button]:min-h-11"
          />
        </>
      )}
    </ReportPanel>
  );
}
