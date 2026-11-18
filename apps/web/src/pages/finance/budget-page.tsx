import type { FinanceBudgetMonthItem, FinanceCategory } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Card, EmptyState, PageHeader } from '@cupula/ui';
import { ChevronLeft, ChevronRight, PiggyBank } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useFinanceBudget, useFinanceCategories } from '../../api/finance-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { BudgetEditor } from './budget-editor.tsx';
import { BudgetRow } from './budget-row.tsx';
import { monthLabel, shiftMonth, useCurrentMonth } from './finance-format.ts';

/*
 * Orçamento mensal (contrato da fase 5, seções 2.6 e 7.1).
 *
 * Uma linha por categoria de despesa: orçado, gasto, barra e situação. O mês é navegável
 * (anterior/próximo) e o editor grava duas coisas diferentes — o padrão, que vale do mês
 * aberto em diante, e o ajuste só deste mês. O total fecha o mês com os valores que o
 * servidor somou (`totalBudgetCents` e `totalSpentCents`), sem soma na tela.
 *
 * O progresso e o limiar vêm do servidor (2.6): a tela não recalcula o percentual.
 */

const ACCOUNTS_PATH = '/financas/contas';

/** Categorias de despesa com o orçamento do mês; sem orçamento, tudo zerado. */
function mergeRows(
  categories: readonly FinanceCategory[],
  items: readonly FinanceBudgetMonthItem[],
): FinanceBudgetMonthItem[] {
  const byCategory = new Map(items.map((item) => [item.categoryId, item]));
  return categories.map(
    (category) =>
      byCategory.get(category.id) ?? {
        categoryId: category.id,
        categoryName: category.name,
        budgetCents: 0,
        defaultCents: null,
        monthCents: null,
        spentCents: 0,
        percent: 0,
        thresholdReached: null,
      },
  );
}

export function FinanceBudgetPage() {
  const t = useT();
  useDocumentTitle(t('finance.budget.title'));
  const thisMonth = useCurrentMonth();
  const [chosen, setChosen] = useState<string | null>(null);
  const month = chosen ?? thisMonth;
  const [editing, setEditing] = useState<FinanceCategory | null>(null);

  const categoriesQuery = useFinanceCategories();
  const budgetQuery = useFinanceBudget(month);

  const expenseCategories = (categoriesQuery.data?.items ?? []).filter(
    (category) => category.kind === 'expense',
  );
  const rows = mergeRows(expenseCategories, budgetQuery.data?.items ?? []);
  const editingItem =
    editing === null ? null : (rows.find((item) => item.categoryId === editing.id) ?? null);

  return (
    <div data-area="finance" className="grid min-w-0 gap-6">
      <PageHeader
        title={t('finance.budget.title')}
        description={t('finance.budget.description')}
        icon={<PiggyBank aria-hidden="true" />}
      />

      <Card className="flex min-w-0 flex-wrap items-end gap-4" data-area="finance">
        <Button
          variant="secondary"
          className="max-sm:min-h-11"
          iconStart={<ChevronLeft aria-hidden="true" />}
          onClick={() => {
            setEditing(null);
            setChosen(shiftMonth(month, -1));
          }}
        >
          {t('finance.budget.month.previous')}
        </Button>

        <div className="grid min-w-0 gap-1">
          <span className="text-sm text-ink-3">{t('finance.budget.month.label')}</span>
          <span aria-live="polite" className="font-display text-xl font-medium text-ink">
            {monthLabel(month, t)}
          </span>
        </div>

        <Button
          variant="secondary"
          className="max-sm:min-h-11"
          iconEnd={<ChevronRight aria-hidden="true" />}
          onClick={() => {
            setEditing(null);
            setChosen(shiftMonth(month, 1));
          }}
        >
          {t('finance.budget.month.next')}
        </Button>
      </Card>

      {categoriesQuery.isPending ? (
        <Card data-area="finance">
          <LoadingRows label={t('finance.budget.loading')} rows={5} />
        </Card>
      ) : categoriesQuery.isError ? (
        <Card data-area="finance">
          <LoadError
            title={t('finance.budget.loadFailed')}
            error={categoriesQuery.error}
            onRetry={() => {
              void categoriesQuery.refetch();
            }}
          />
        </Card>
      ) : expenseCategories.length === 0 ? (
        <Card data-area="finance">
          <EmptyState
            title={t('finance.budget.empty.title')}
            description={t('finance.budget.empty.description')}
            action={
              <Button asChild>
                <Link to={ACCOUNTS_PATH}>{t('finance.budget.empty.action')}</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="grid min-w-0 content-start gap-3">
            <h2 className="sr-only">{t('finance.budget.listTitle')}</h2>
            {budgetQuery.isPending ? (
              <Card data-area="finance">
                <LoadingRows label={t('finance.budget.loading')} rows={4} />
              </Card>
            ) : budgetQuery.isError ? (
              <Card data-area="finance">
                <LoadError
                  title={t('finance.budget.loadFailed')}
                  error={budgetQuery.error}
                  size="sm"
                  onRetry={() => {
                    void budgetQuery.refetch();
                  }}
                />
              </Card>
            ) : (
              <ul className="grid min-w-0 gap-3" aria-label={t('finance.budget.columns.category')}>
                {rows.map((item) => (
                  <BudgetRow
                    key={item.categoryId}
                    item={item}
                    onEdit={() => {
                      const category = expenseCategories.find(
                        (candidate) => candidate.id === item.categoryId,
                      );
                      if (category !== undefined) setEditing(category);
                    }}
                  />
                ))}
              </ul>
            )}
          </div>

          <Card
            role="region"
            aria-labelledby="finance-budget-total"
            className="grid min-w-0 content-start gap-4"
            data-area="finance"
          >
            <h2 id="finance-budget-total" className="font-display text-xl font-medium text-ink">
              {t('finance.budget.total.title')}
            </h2>

            {budgetQuery.data === undefined ? (
              <p className="text-sm text-ink-3">{t('finance.budget.loading')}</p>
            ) : (
              <dl className="grid min-w-0 gap-3">
                <div className="grid gap-0.5">
                  <dt className="text-sm text-ink-3">{t('finance.budget.columns.budget')}</dt>
                  <dd className="text-xl font-semibold text-ink tabular-nums">
                    {formatCurrency(budgetQuery.data.totalBudgetCents)}
                  </dd>
                </div>
                <div className="grid gap-0.5">
                  <dt className="text-sm text-ink-3">{t('finance.budget.columns.spent')}</dt>
                  <dd className="text-xl font-semibold text-ink tabular-nums">
                    {formatCurrency(budgetQuery.data.totalSpentCents)}
                  </dd>
                </div>
              </dl>
            )}

            <p className="text-xs text-ink-3">
              {t('finance.budget.categoryCount', { count: rows.length })}
            </p>

            <div>
              <Button asChild variant="secondary" size="sm">
                <Link to={ACCOUNTS_PATH}>{t('finance.budget.viewAccounts')}</Link>
              </Button>
            </div>
          </Card>
        </div>
      )}

      {editing === null || editingItem === null ? null : (
        <BudgetEditor
          key={`${editing.id}-${month}`}
          category={editing}
          month={month}
          item={editingItem}
          onClose={() => {
            setEditing(null);
          }}
        />
      )}
    </div>
  );
}
