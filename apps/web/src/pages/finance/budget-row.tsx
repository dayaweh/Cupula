import type { FinanceBudgetMonthItem } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Progress } from '@cupula/ui';
import { Pencil } from 'lucide-react';
import {
  budgetProgressTone,
  budgetStatus,
  budgetStatusLabel,
  budgetStatusTone,
  percentLabel,
} from './overview-shared.tsx';

/*
 * Uma linha do orçamento (contrato da fase 5, seções 2.6 e 7.3): orçado, gasto, barra e a
 * situação por **texto e cor**. O limiar vem pronto do servidor (`thresholdReached`), então
 * a tela não recalcula o progresso; só formata.
 *
 * Sem orçamento definido (categoria ainda sem valor), não há razão para desenhar barra: o
 * gasto aparece e o convite é definir o valor.
 */

export interface BudgetRowProps {
  item: FinanceBudgetMonthItem;
  onEdit: () => void;
}

export function BudgetRow({ item, onEdit }: BudgetRowProps) {
  const t = useT();
  const status = budgetStatus(item);
  const defined = status !== 'not_set';

  return (
    <li
      className="grid min-w-0 gap-3 rounded-lg border border-line bg-surface p-4"
      data-area="finance"
    >
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <h3 className="min-w-0 text-md font-medium text-ink">
          <bdi>{item.categoryName}</bdi>
        </h3>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={budgetStatusTone(status)} size="sm">
            {budgetStatusLabel(status, t)}
          </Badge>
          <Button
            variant="ghost"
            size="sm"
            className="max-sm:min-h-11"
            aria-label={t('finance.budget.edit', { category: item.categoryName })}
            onClick={onEdit}
          >
            <Pencil aria-hidden="true" />
            {t('finance.budget.editShort')}
          </Button>
        </div>
      </div>

      <dl className="grid min-w-0 gap-2 text-sm sm:grid-cols-2">
        <div className="grid gap-0.5">
          <dt className="text-ink-3">{t('finance.budget.columns.budget')}</dt>
          <dd className="text-ink tabular-nums">
            {defined ? formatCurrency(item.budgetCents) : t('finance.budget.noBudget')}
          </dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-ink-3">{t('finance.budget.columns.spent')}</dt>
          <dd className="text-ink tabular-nums">{formatCurrency(item.spentCents)}</dd>
        </div>
      </dl>

      {item.monthCents === null ? null : (
        <p className="text-xs text-ink-3">
          {t('finance.budget.monthAdjustment', { amount: formatCurrency(item.monthCents) })}
        </p>
      )}

      {defined ? (
        <div className="grid min-w-0 gap-1.5">
          <Progress
            value={Math.min(100, item.percent)}
            tone={budgetProgressTone(status)}
            label={t('finance.budget.progressLabel', {
              category: item.categoryName,
              percent: percentLabel(item.percent),
            })}
          />
          <p className="text-xs text-ink-3">
            {t('finance.budget.percentOf', { percent: percentLabel(item.percent) })}
          </p>
        </div>
      ) : null}
    </li>
  );
}
