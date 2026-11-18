import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, BarChart } from '@cupula/ui';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { useCategoriesReport } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ReportPanel } from './report-panel.tsx';
import { monthLabel, shiftMonth, useCurrentMonth } from './finance-format.ts';

/*
 * Painel "Gastos por categoria" (contrato da fase 5, seção 2.8).
 *
 * O servidor agrupa as subcategorias na mãe e manda a maior primeiro. O gráfico é de barras
 * horizontais — nome de categoria não cabe no rodapé — e o detalhe por subcategoria fica
 * numa tabela logo abaixo, com o nome inteiro que a barra encurta. O mês é escolhível e o
 * futuro fica desligado: relatório olha para trás.
 */

export function ReportCategories() {
  const t = useT();
  const thisMonth = useCurrentMonth();
  const [chosen, setChosen] = useState<string | null>(null);
  const month = chosen ?? thisMonth;
  const query = useCategoriesReport(month);

  const items = query.data?.items ?? [];
  const totalCents = query.data?.totalCents ?? 0;
  const label = monthLabel(month, t);
  const withChildren = items.filter((item) => item.children.length > 0);

  return (
    <ReportPanel
      title={t('finance.reports.categories.title')}
      description={t('finance.reports.categories.description')}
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
        <>
          <BarChart
            orientation="horizontal"
            bars={items.map((item) => ({
              id: item.categoryId,
              label: item.categoryName,
              value: item.totalCents,
            }))}
            formatValue={(value) => formatCurrency(Math.round(value))}
            bucketHeader={t('finance.reports.categories.bucketHeader')}
            valueHeader={t('finance.reports.categories.valueHeader')}
            summary={t('finance.reports.categories.summary', {
              month: label,
              count: items.length,
              total: formatCurrency(totalCents),
            })}
            tableLabel={t('finance.reports.chart.table')}
            chartLabel={t('finance.reports.chart.chart')}
            tableCaption={t('finance.reports.categories.tableCaption', { month: label })}
            emptyLabel={t('finance.reports.chart.empty')}
            className="max-sm:[&_button]:min-h-11"
          />

          <div className="grid min-w-0 gap-2">
            <h3 className="font-display text-lg font-medium text-ink">
              {t('finance.reports.categories.detailTitle')}
            </h3>
            {withChildren.length === 0 ? (
              <p className="rounded-md border border-dashed border-line-strong px-3 py-4 text-center text-sm text-ink-3">
                {t('finance.reports.categories.detailEmpty')}
              </p>
            ) : (
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">
                  {t('finance.reports.categories.detailCaption', { month: label })}
                </caption>
                <thead>
                  <tr className="border-b border-line-strong">
                    <th scope="col" className="px-2 py-1.5 font-medium text-ink-2">
                      {t('finance.reports.categories.detailCategory')}
                    </th>
                    <th scope="col" className="px-2 py-1.5 font-medium text-ink-2">
                      {t('finance.reports.categories.detailSubcategory')}
                    </th>
                    <th scope="col" className="px-2 py-1.5 text-right font-medium text-ink-2">
                      {t('finance.reports.categories.detailValue')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {withChildren.flatMap((item) =>
                    item.children.map((child) => (
                      <tr key={child.categoryId} className="border-b border-line last:border-0">
                        <th scope="row" className="px-2 py-1.5 font-normal text-ink-2">
                          <bdi>{item.categoryName}</bdi>
                        </th>
                        <td className="px-2 py-1.5 text-ink">
                          <bdi>{child.categoryName}</bdi>
                        </td>
                        <td className="px-2 py-1.5 text-right text-ink tabular-nums">
                          {formatCurrency(child.totalCents)}
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </ReportPanel>
  );
}
