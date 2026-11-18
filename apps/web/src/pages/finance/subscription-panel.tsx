import { formatCurrency, formatDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Card, EmptyState } from '@cupula/ui';
import { Repeat } from 'lucide-react';
import { useFinanceSubscriptions } from '../../api/finance-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { dayInstant } from './finance-format.ts';

/**
 * Aba Assinaturas (contrato da fase 5, seção 2.5).
 *
 * O painel vem pronto de `GET /finance/subscriptions`: próxima cobrança, valor, custo mensal
 * equivalente, custo anual e o total anual das assinaturas ativas. A tela **não recalcula**
 * nada — semanal × 52, mensal × 12 ÷ intervalo e anual × 1 ÷ intervalo são regra do domínio.
 */

export function SubscriptionPanel() {
  const t = useT();
  const query = useFinanceSubscriptions();

  if (query.isPending) {
    return <LoadingRows label={t('finance.recurrences.subscriptions.loading')} rows={4} />;
  }

  if (query.isError) {
    return (
      <LoadError
        title={t('finance.recurrences.subscriptions.loadFailed')}
        error={query.error}
        onRetry={() => {
          void query.refetch();
        }}
      />
    );
  }

  const subscriptions = query.data;

  if (subscriptions.items.length === 0) {
    return (
      <EmptyState
        size="sm"
        title={t('finance.recurrences.subscriptions.empty.title')}
        description={t('finance.recurrences.subscriptions.empty.description')}
      />
    );
  }

  return (
    <div className="grid min-w-0 gap-4">
      <Card padding="md" className="grid min-w-0 gap-1">
        <p className="text-sm font-medium text-ink-2">
          {t('finance.recurrences.subscriptions.total')}
        </p>
        <p className="text-2xl font-semibold text-ink tabular-nums">
          {formatCurrency(subscriptions.totalAnnualCents)}
        </p>
        <p className="text-xs text-ink-3">
          {t('finance.recurrences.subscriptions.count', { count: subscriptions.items.length })}
        </p>
      </Card>

      <ul aria-label={t('finance.recurrences.subscriptions.title')} className="grid min-w-0 gap-2">
        {subscriptions.items.map((item) => (
          <li key={item.recurrenceId} className="min-w-0">
            <Card padding="md" className="grid min-w-0 gap-3">
              <div className="flex min-w-0 flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="grid min-w-0 gap-1">
                  <p className="flex items-center gap-1.5 text-md font-medium text-ink">
                    <Repeat aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                    <bdi className="truncate">{item.description}</bdi>
                  </p>
                  <p className="text-xs text-ink-3">
                    {t('finance.recurrences.subscriptions.nextCharge', {
                      date: formatDate(dayInstant(item.nextChargeDay)),
                    })}
                  </p>
                </div>
                <p className="text-md font-medium text-ink tabular-nums">
                  {formatCurrency(item.amountCents)}
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md bg-surface-2 p-3">
                <div className="grid gap-0.5">
                  <dt className="text-xs text-ink-3">
                    {t('finance.recurrences.subscriptions.monthly')}
                  </dt>
                  <dd className="text-md text-ink tabular-nums">
                    {formatCurrency(item.monthlyCents)}
                  </dd>
                </div>
                <div className="grid gap-0.5">
                  <dt className="text-xs text-ink-3">
                    {t('finance.recurrences.subscriptions.annual')}
                  </dt>
                  <dd className="text-md text-ink tabular-nums">
                    {formatCurrency(item.annualCents)}
                  </dd>
                </div>
              </dl>
            </Card>
          </li>
        ))}
      </ul>

      <Badge tone="outline" size="sm" className="justify-self-start">
        {t('finance.recurrences.subscriptions.source')}
      </Badge>
    </div>
  );
}
