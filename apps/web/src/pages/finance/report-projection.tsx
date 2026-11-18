import { useT } from '@cupula/i18n/react';
import { BarChart, Button } from '@cupula/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useMonthProjection } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ReportPanel } from './report-panel.tsx';
import { dayText, monthLabel, shiftMonth, useCurrentMonth } from './finance-format.ts';
import { Amount, chartCurrency } from './overview-shared.tsx';

/*
 * Painel "Projeção do mês" (contrato da fase 5, 2.8 e pergunta 8): o que já foi gasto, o que
 * está previsto (recorrências, parcelas e agendados) e a estimativa dos dias que faltam,
 * pela média dos últimos 3 meses. As três partes e o total vêm prontos do servidor; a tela
 * só as apresenta, com o saldo projetado do mês.
 */

export function ReportProjection() {
  const t = useT();
  const thisMonth = useCurrentMonth();
  const [chosen, setChosen] = useState<string | null>(null);
  const month = chosen ?? thisMonth;
  const query = useMonthProjection(month);
  const projection = query.data;
  const label = monthLabel(month, t);
  // Sem despesa (real, prevista ou estimada) não há barra para desenhar: o gráfico usa o
  // vazio do cartão em vez de eixos "R$ 0,00 … R$ 0,01" (QA-5-07).
  const projectionHasData =
    projection !== undefined &&
    (projection.expenseCents !== 0 ||
      projection.plannedExpenseCents !== 0 ||
      projection.variableExpenseCents !== 0);

  return (
    <ReportPanel
      title={t('finance.reports.projection.title')}
      description={t('finance.reports.projection.description')}
      controls={
        <>
          <Button
            variant="secondary"
            size="sm"
            className="max-sm:min-h-11 max-sm:min-w-11"
            iconStart={<ChevronLeft aria-hidden="true" />}
            aria-label={t('finance.reports.month.previous')}
            onClick={() => {
              setChosen(shiftMonth(month, -1));
            }}
          />
          <span aria-live="polite" className="min-w-32 text-center text-sm font-medium text-ink">
            {label}
          </span>
          <Button
            variant="secondary"
            size="sm"
            className="max-sm:min-h-11 max-sm:min-w-11"
            iconStart={<ChevronRight aria-hidden="true" />}
            aria-label={t('finance.reports.month.next')}
            disabled={month >= thisMonth}
            onClick={() => {
              setChosen(shiftMonth(month, 1));
            }}
          />
        </>
      }
    >
      {query.isPending ? (
        <LoadingRows label={t('finance.reports.loading')} rows={4} />
      ) : query.isError || projection === undefined ? (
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
          <dl className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <div className="grid gap-0.5 rounded-lg bg-surface-2 p-3">
              <dt className="text-sm text-ink-3">{t('finance.reports.projection.income')}</dt>
              <dd className="text-lg font-medium text-ink">
                <Amount cents={projection.incomeCents} sign="income" />
              </dd>
            </div>
            <div className="grid gap-0.5 rounded-lg bg-surface-2 p-3">
              <dt className="text-sm text-ink-3">{t('finance.reports.projection.spent')}</dt>
              <dd className="text-lg font-medium text-ink">
                <Amount cents={projection.expenseCents} sign="expense" />
              </dd>
            </div>
            <div className="grid gap-0.5 rounded-lg bg-surface-2 p-3">
              <dt className="text-sm text-ink-3">{t('finance.reports.projection.planned')}</dt>
              <dd className="text-lg font-medium text-ink">
                <Amount cents={projection.plannedExpenseCents} sign="expense" />
              </dd>
            </div>
            <div className="grid gap-0.5 rounded-lg bg-surface-2 p-3">
              <dt className="text-sm text-ink-3">{t('finance.reports.projection.estimated')}</dt>
              <dd className="text-lg font-medium text-ink">
                <Amount cents={projection.variableExpenseCents} sign="expense" />
              </dd>
            </div>
            <div className="grid gap-0.5 rounded-lg bg-surface-2 p-3">
              <dt className="text-sm text-ink-3">{t('finance.reports.projection.total')}</dt>
              <dd className="text-lg font-semibold text-ink">
                <Amount cents={projection.projectedExpenseCents} sign="expense" />
              </dd>
            </div>
            <div className="grid gap-0.5 rounded-lg bg-surface-2 p-3">
              <dt className="text-sm text-ink-3">{t('finance.reports.projection.balance')}</dt>
              <dd className="text-lg font-semibold text-ink">
                <Amount cents={projection.projectedBalanceCents} />
              </dd>
            </div>
          </dl>

          <p className="text-xs text-ink-3">
            {t('finance.reports.projection.today', { date: dayText(projection.today) })}
          </p>

          <BarChart
            bars={
              projectionHasData
                ? [
                    {
                      id: 'spent',
                      label: t('finance.reports.projection.spent'),
                      value: projection.expenseCents,
                      tone: 'danger',
                    },
                    {
                      id: 'planned',
                      label: t('finance.reports.projection.planned'),
                      value: projection.plannedExpenseCents,
                      tone: 'warning',
                    },
                    {
                      id: 'estimated',
                      label: t('finance.reports.projection.estimated'),
                      value: projection.variableExpenseCents,
                      tone: 'ink',
                    },
                  ]
                : []
            }
            formatValue={chartCurrency}
            bucketHeader={t('finance.reports.projection.bucketHeader')}
            valueHeader={t('finance.reports.projection.valueHeader')}
            summary={t('finance.reports.projection.summary', {
              month: label,
              projected: chartCurrency(projection.projectedExpenseCents),
            })}
            tableLabel={t('finance.reports.chart.table')}
            chartLabel={t('finance.reports.chart.chart')}
            tableCaption={t('finance.reports.projection.tableCaption', { month: label })}
            emptyLabel={t('finance.reports.chart.empty')}
            className="max-sm:[&_button]:min-h-11"
          />
        </>
      )}
    </ReportPanel>
  );
}
