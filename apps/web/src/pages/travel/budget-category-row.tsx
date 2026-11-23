import type { TravelBudgetCategory, TravelBudgetCategorySummary } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import type { MessageKey, Translate } from '@cupula/i18n';

export const BUDGET_CATEGORY_LABEL_KEY = {
  transport: 'travel.money.categories.transport',
  stay: 'travel.money.categories.stay',
  food: 'travel.money.categories.food',
  tours: 'travel.money.categories.tours',
  shopping: 'travel.money.categories.shopping',
  other: 'travel.money.categories.otherKind',
} as const satisfies Record<TravelBudgetCategory, MessageKey>;

export function budgetCategoryLabel(t: Translate, category: TravelBudgetCategory): string {
  return t(BUDGET_CATEGORY_LABEL_KEY[category]);
}

export interface BudgetCategoryRowProps {
  readonly summary: TravelBudgetCategorySummary;
  readonly label: string;
}

export function BudgetCategoryRow({ summary, label }: BudgetCategoryRowProps) {
  const remaining = summary.plannedCents - summary.realizedCents;
  return (
    <tr className="border-t border-line">
      <th scope="row" className="px-3 py-2 text-left text-md font-medium text-ink">
        <bdi>{label}</bdi>
      </th>
      <td className="px-3 py-2 text-right text-md whitespace-nowrap text-ink tabular-nums">
        {formatCurrency(summary.plannedCents)}
      </td>
      <td className="px-3 py-2 text-right text-md whitespace-nowrap text-ink-2 tabular-nums">
        {formatCurrency(summary.predictedCents)}
      </td>
      <td className="px-3 py-2 text-right text-md whitespace-nowrap text-ink tabular-nums">
        {formatCurrency(summary.realizedCents)}
      </td>
      <td className="px-3 py-2 text-right text-md whitespace-nowrap text-ink-2 tabular-nums">
        {formatCurrency(remaining)}
      </td>
    </tr>
  );
}
