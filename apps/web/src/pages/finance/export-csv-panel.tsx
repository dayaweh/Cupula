import type { FinanceAccount, FinanceCategory } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Card, Field, Input, Select } from '@cupula/ui';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { financeTransactionsExportUrl, type FinanceTransactionFilters } from '../../api/finance.ts';
import {
  firstDayOfMonth,
  isFinanceDay,
  lastDayOfMonth,
  monthOf,
  useTodayKey,
} from './finance-format.ts';

/**
 * Exportação CSV (contrato da fase 5, seções 2.9, 6.5 e 7.1).
 *
 * O arquivo é gerado **no servidor** e baixa pelo próprio endereço do cliente
 * (`GET /finance/transactions/export.csv`), num `<a download>`: nada de `blob:` montado no
 * navegador, o que a CSP da fase 1 não precisa autorizar. Os filtros são os da lista —
 * período, conta e categoria —, com o mês corrente como começo.
 */

export interface ExportCsvPanelProps {
  accounts: readonly FinanceAccount[];
  categories: readonly FinanceCategory[];
}

/** Categorias para o filtro, sem separar por tipo: a exportação aceita as duas. */
function categoryFilterOptions(
  categories: readonly FinanceCategory[],
): readonly { readonly id: string; readonly label: string }[] {
  const options: { id: string; label: string }[] = [];
  for (const parent of categories) {
    if (parent.parentId !== null) continue;
    options.push({ id: parent.id, label: parent.name });
    for (const child of categories) {
      if (child.parentId !== parent.id) continue;
      options.push({ id: child.id, label: `${parent.name} › ${child.name}` });
    }
  }
  return options;
}

export function ExportCsvPanel({ accounts, categories }: ExportCsvPanelProps) {
  const t = useT();
  const today = useTodayKey();
  const month = monthOf(today);
  const [from, setFrom] = useState(firstDayOfMonth(month));
  const [to, setTo] = useState(lastDayOfMonth(month));
  const [accountId, setAccountId] = useState('');
  const [categoryId, setCategoryId] = useState('');

  const dayFrom = isFinanceDay(from);
  const dayTo = isFinanceDay(to);
  const range = dayFrom && dayTo && from <= to;

  const filters: FinanceTransactionFilters = {
    from,
    to,
    ...(accountId === '' ? {} : { accountId }),
    ...(categoryId === '' ? {} : { categoryId }),
  };

  const fromError = dayFrom ? undefined : t('finance.import.export.invalidDay');
  const toError = !dayTo
    ? t('finance.import.export.invalidDay')
    : dayFrom && from > to
      ? t('finance.import.export.invalidRange')
      : undefined;
  const options = categoryFilterOptions(categories);

  return (
    <section aria-labelledby="import-export-title" className="grid min-w-0 gap-4">
      <div className="grid gap-1">
        <h2 id="import-export-title" className="font-display text-xl font-medium text-ink">
          {t('finance.import.export.title')}
        </h2>
        <p className="text-md text-pretty text-ink-2">{t('finance.import.export.description')}</p>
      </div>

      <Card>
        <div className="grid gap-5">
          <div
            role="group"
            aria-label={t('finance.import.export.filtersLabel')}
            className="grid gap-5 sm:grid-cols-2"
          >
            <Field label={t('finance.import.export.from')} error={fromError}>
              <Input
                type="date"
                value={from}
                onChange={(event) => {
                  setFrom(event.target.value);
                }}
              />
            </Field>
            <Field label={t('finance.import.export.to')} error={toError}>
              <Input
                type="date"
                value={to}
                onChange={(event) => {
                  setTo(event.target.value);
                }}
              />
            </Field>
            <Field label={t('finance.import.export.account')}>
              <Select
                value={accountId}
                onChange={(event) => {
                  setAccountId(event.target.value);
                }}
              >
                <option value="">{t('finance.import.export.allAccounts')}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('finance.import.export.category')}>
              <Select
                value={categoryId}
                onChange={(event) => {
                  setCategoryId(event.target.value);
                }}
              >
                <option value="">{t('finance.import.export.allCategories')}</option>
                {options.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {range ? (
              <Button asChild>
                <a href={financeTransactionsExportUrl(filters)} download>
                  <Download aria-hidden="true" />
                  {t('finance.import.export.submit')}
                </a>
              </Button>
            ) : (
              <Button iconStart={<Download aria-hidden="true" />} disabled>
                {t('finance.import.export.submit')}
              </Button>
            )}
            <p className="max-w-prose text-sm text-ink-3">{t('finance.import.export.hint')}</p>
          </div>
        </div>
      </Card>
    </section>
  );
}
