import type { FinanceTransaction } from '@cupula/contracts';
import { formatCurrency, formatDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, IconButton } from '@cupula/ui';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  Check,
  FileText,
  Paperclip,
  Pencil,
  Plane,
  Scale,
  Trash2,
} from 'lucide-react';
import { Link } from 'react-router';
import { dayInstant, monthShortLabel } from './finance-format.ts';
import { paymentMethodLabel, signedAmountCents, transactionKindLabel } from './finance-labels.ts';
import { formatRate, formatTravelAmount } from '../travel/travel-format.ts';

export interface TransactionRowProps {
  readonly transaction: FinanceTransaction;
  readonly accountName: string | null;
  readonly transferAccountName: string | null;
  readonly categoryName: string | null;
  readonly tagNames: readonly string[];
  readonly clearing: boolean;
  readonly onClear: () => void;
  readonly onEdit: () => void;
  readonly onDelete: () => void;
}

export function TransactionRow({
  transaction,
  accountName,
  transferAccountName,
  categoryName,
  tagNames,
  clearing,
  onClear,
  onEdit,
  onDelete,
}: TransactionRowProps) {
  const t = useT();
  const signed = signedAmountCents(transaction.kind, transaction.amountCents);
  const negative = signed < 0;
  const KindIcon =
    transaction.kind === 'income'
      ? ArrowUpRight
      : transaction.kind === 'transfer'
        ? ArrowLeftRight
        : transaction.kind === 'adjustment'
          ? Scale
          : ArrowDownRight;
  const kindText = transactionKindLabel(transaction.kind, t);

  return (
    <Card padding="md" className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="grid min-w-0 gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="min-w-0 text-md font-medium break-words text-ink">
              <bdi>{transaction.description}</bdi>
            </p>
            {transaction.status === 'planned' ? (
              <Badge tone="warning">{t('finance.transactions.list.plannedBadge')}</Badge>
            ) : null}
            {transaction.installmentIndex !== null && transaction.installmentCount !== null ? (
              <Badge
                tone="neutral"
                aria-label={t('finance.transactions.list.installmentLabel', {
                  index: transaction.installmentIndex,
                  count: transaction.installmentCount,
                })}
              >
                {transaction.installmentIndex}/{transaction.installmentCount}
              </Badge>
            ) : null}
            {transaction.statementMonth === null ? null : (
              <Badge tone="info">
                {t('finance.transactions.list.statementBadge', {
                  month: monthShortLabel(transaction.statementMonth),
                })}
              </Badge>
            )}
            {transaction.pageId === null ? null : (
              <Badge tone="outline">
                <FileText aria-hidden="true" />
                {t('finance.transactions.list.noteBadge')}
              </Badge>
            )}
            {transaction.travel === undefined || transaction.travel === null ? null : (
              <Link
                to={`/viagens/${transaction.travel.tripId}?aba=orcamento&gasto=${transaction.travel.expenseId}`}
                aria-label={t('finance.transactions.list.travelBadge', {
                  trip: transaction.travel.tripName,
                })}
              >
                <Badge tone="area" size="sm">
                  <Plane aria-hidden="true" />
                  {t('finance.transactions.list.travelBadge', {
                    trip: transaction.travel.tripName,
                  })}
                </Badge>
              </Link>
            )}
            {transaction.attachmentCount === 0 ? null : (
              <Badge
                tone="outline"
                aria-label={t('finance.transactions.list.attachmentLabel', {
                  description: transaction.description,
                })}
              >
                <Paperclip aria-hidden="true" />
                {t('finance.transactions.list.attachments', {
                  count: transaction.attachmentCount,
                })}
              </Badge>
            )}
          </div>

          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
            <span>{formatDate(dayInstant(transaction.day))}</span>
            <span aria-hidden="true">·</span>
            <span>{kindText}</span>
            {categoryName === null ? null : (
              <>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 break-words">
                  <bdi>{categoryName}</bdi>
                </span>
              </>
            )}
            {accountName === null ? null : (
              <>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 break-words">
                  <bdi>{accountName}</bdi>
                  {transferAccountName === null
                    ? null
                    : ` ${t('finance.transactions.list.transferTo', {
                        account: transferAccountName,
                      })}`}
                </span>
              </>
            )}
            {transaction.paymentMethod === null ? null : (
              <>
                <span aria-hidden="true">·</span>
                <span>{paymentMethodLabel(transaction.paymentMethod, t)}</span>
              </>
            )}
          </p>

          {transaction.travel === undefined || transaction.travel === null ? null : (
            <p className="text-sm text-ink-3 tabular-nums">
              <bdi>
                {formatTravelAmount(transaction.travel.amountMinor, transaction.travel.currency)} a
                R$ {formatRate(transaction.travel.rateScaled)}
              </bdi>
            </p>
          )}

          {tagNames.length === 0 ? null : (
            <p
              className="flex min-w-0 flex-wrap items-center gap-1"
              aria-label={t('finance.transactions.list.tagsLabel', {
                description: transaction.description,
              })}
            >
              {tagNames.map((name) => (
                <Badge key={name} tone="area" size="sm">
                  <bdi>{name}</bdi>
                </Badge>
              ))}
            </p>
          )}
        </div>

        <p
          className={
            negative
              ? 'flex items-center gap-1.5 text-lg font-medium text-danger-ink tabular-nums'
              : 'flex items-center gap-1.5 text-lg font-medium text-success-ink tabular-nums'
          }
          aria-label={t('finance.transactions.list.amountLabel', {
            kind: kindText,
            value: formatCurrency(Math.abs(signed)),
            description: transaction.description,
          })}
        >
          <KindIcon aria-hidden="true" className="size-4 shrink-0" />
          <span aria-hidden="true">{negative ? '−' : '+'}</span>
          {formatCurrency(Math.abs(signed))}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-1">
        {transaction.status === 'planned' ? (
          <Button
            size="sm"
            variant="secondary"
            iconStart={<Check aria-hidden="true" />}
            loading={clearing}
            disabled={clearing}
            aria-label={t('finance.transactions.list.confirmLabel', {
              description: transaction.description,
            })}
            onClick={onClear}
          >
            {t('finance.transactions.list.confirm')}
          </Button>
        ) : null}
        <IconButton
          label={t('finance.transactions.list.editLabel', { description: transaction.description })}
          className="max-sm:min-h-11 max-sm:min-w-11"
          onClick={onEdit}
        >
          <Pencil aria-hidden="true" />
        </IconButton>
        {transaction.travel === undefined || transaction.travel === null ? (
          <IconButton
            label={t('finance.transactions.list.deleteLabel', {
              description: transaction.description,
            })}
            className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
            onClick={onDelete}
          >
            <Trash2 aria-hidden="true" />
          </IconButton>
        ) : null}
      </div>
    </Card>
  );
}
