import { useT } from '@cupula/i18n/react';
import { PageHeader } from '@cupula/ui';
import { ChartColumn } from 'lucide-react';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { ReportCashFlow } from './report-cash-flow.tsx';
import { ReportCategories } from './report-categories.tsx';
import { ReportIncomeExpense } from './report-income-expense.tsx';
import { ReportNetWorth } from './report-net-worth.tsx';
import { ReportProjection } from './report-projection.tsx';
import { ReportTopExpenses } from './report-top-expenses.tsx';

export function FinanceReportsPage() {
  const t = useT();
  useDocumentTitle(t('finance.reports.title'));

  return (
    <div data-area="finance" className="grid min-w-0 gap-6">
      <PageHeader
        title={t('finance.reports.title')}
        description={t('finance.reports.description')}
        icon={<ChartColumn aria-hidden="true" />}
      />

      <div className="grid min-w-0 gap-6">
        <ReportCategories />
        <ReportIncomeExpense />
        <ReportNetWorth />
        <ReportProjection />
        <ReportTopExpenses />
        <ReportCashFlow />
      </div>
    </div>
  );
}
