import type { FinanceBudgetMonthItem, FinanceCategory } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  useToast,
} from '@cupula/ui';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useSetFinanceBudgetDefault, useSetFinanceBudgetMonth } from '../../api/finance-hooks.ts';
import { centsToInput, parseBrl } from './money-input.ts';
import { monthLabel } from './finance-format.ts';

/*
 * Editor do orçamento de uma categoria (contrato da fase 5, seção 2.6).
 *
 * Duas escritas diferentes, com o mesmo formulário: o **padrão**, que vale do mês aberto em
 * diante (`PUT /finance/budgets/default/:categoryId`), e o **ajuste do mês**, que sobrepõe o
 * padrão só neste mês (`PUT /finance/budgets/:month/:categoryId`). Remover o ajuste manda
 * `null`. O valor é digitado em reais e vira centavos por texto, sem `parseFloat` (2.1).
 *
 * O `GET /finance/budgets/:month` agora publica `defaultCents` (padrão vigente) e
 * `monthCents` (ajuste do mês), então o campo do padrão abre com o **padrão real** — nunca
 * com o efetivo, que pode ser o ajuste — e o campo do ajuste abre com o valor que já está
 * valendo neste mês. A ação de remover o ajuste só aparece quando existe ajuste.
 */

export interface BudgetEditorProps {
  category: FinanceCategory;
  /** Mês aberto na tela, `AAAA-MM`. */
  month: string;
  /** Linha do servidor para a categoria no mês: efetivo, padrão e ajuste (2.6). */
  item: FinanceBudgetMonthItem;
  onClose: () => void;
}

export function BudgetEditor({ category, month, item, onClose }: BudgetEditorProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const setDefault = useSetFinanceBudgetDefault();
  const setMonth = useSetFinanceBudgetMonth();
  const label = monthLabel(month, t);

  const [defaultText, setDefaultText] = useState(() =>
    item.defaultCents === null ? '' : centsToInput(item.defaultCents),
  );
  const [monthText, setMonthText] = useState(() =>
    item.monthCents === null ? '' : centsToInput(item.monthCents),
  );

  const defaultCents = parseBrl(defaultText, { allowZero: true });
  const monthCents = parseBrl(monthText, { allowZero: true });
  const defaultInvalid = defaultText.trim().length > 0 && defaultCents === null;
  const monthInvalid = monthText.trim().length > 0 && monthCents === null;
  const saving = setDefault.isPending || setMonth.isPending;

  const saveDefault = () => {
    if (defaultCents === null) return;
    setDefault.mutate(
      { categoryId: category.id, input: { amountCents: defaultCents, startMonth: month } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('finance.budget.toast.defaultSaved') });
          onClose();
        },
        onError: (error) => {
          notifyError(error, t('finance.budget.toast.saveFailed'));
        },
      },
    );
  };

  const saveMonth = (amountCents: number | null) => {
    setMonth.mutate(
      { month, categoryId: category.id, input: { amountCents } },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: t(
              amountCents === null
                ? 'finance.budget.toast.monthRemoved'
                : 'finance.budget.toast.monthSaved',
            ),
          });
          onClose();
        },
        onError: (error) => {
          notifyError(error, t('finance.budget.toast.saveFailed'));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent closeLabel={t('common.close')} size="md">
        <DialogHeader>
          <DialogTitle>{t('finance.budget.editor.title', { category: category.name })}</DialogTitle>
          <DialogDescription>
            {t('finance.budget.editor.description', { month: label })}
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-4">
          <div className="grid gap-2 rounded-lg border border-line bg-surface-2 p-3">
            <Field
              label={t('finance.budget.editor.defaultLabel', { month: label })}
              help={t('finance.budget.editor.defaultHelp')}
              {...(defaultInvalid ? { error: t('finance.budget.editor.invalidAmount') } : {})}
            >
              <Input
                value={defaultText}
                inputMode="decimal"
                autoComplete="off"
                placeholder="800,00"
                onChange={(event) => {
                  setDefaultText(event.target.value);
                }}
              />
            </Field>
            <div>
              <Button
                loading={setDefault.isPending}
                disabled={defaultCents === null || saving}
                onClick={saveDefault}
              >
                {t('finance.budget.editor.saveDefault')}
              </Button>
            </div>
          </div>

          <div className="grid gap-2 rounded-lg border border-line bg-surface-2 p-3">
            <Field
              label={t('finance.budget.editor.monthLabel', { month: label })}
              help={t('finance.budget.editor.monthHelp', { month: label })}
              {...(monthInvalid ? { error: t('finance.budget.editor.invalidAmount') } : {})}
            >
              <Input
                value={monthText}
                inputMode="decimal"
                autoComplete="off"
                placeholder={item.budgetCents > 0 ? centsToInput(item.budgetCents) : undefined}
                onChange={(event) => {
                  setMonthText(event.target.value);
                }}
              />
            </Field>
            {item.monthCents === null ? (
              <p className="text-sm text-ink-3">{t('finance.budget.editor.monthUsesDefault')}</p>
            ) : (
              <p role="status" className="text-sm text-ink-2">
                {t('finance.budget.editor.monthActive', {
                  amount: formatCurrency(item.monthCents),
                })}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                variant="secondary"
                loading={setMonth.isPending}
                disabled={monthCents === null || saving}
                onClick={() => {
                  if (monthCents !== null) saveMonth(monthCents);
                }}
              >
                {t('finance.budget.editor.saveMonth')}
              </Button>
              {item.monthCents === null ? null : (
                <Button
                  variant="ghost"
                  disabled={saving}
                  onClick={() => {
                    saveMonth(null);
                  }}
                >
                  {t('finance.budget.editor.removeMonth')}
                </Button>
              )}
            </div>
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" disabled={saving} onClick={onClose}>
            {t('finance.budget.editor.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
