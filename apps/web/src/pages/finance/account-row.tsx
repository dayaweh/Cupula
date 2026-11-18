import type { FinanceAccount } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Card, IconButton } from '@cupula/ui';
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  Pencil,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { accountKindLabel } from './finance-labels.ts';

/**
 * Linha de conta na lista (contrato da fase 5, seções 2.2 e 7.3).
 *
 * O saldo vem calculado do servidor e é mostrado com `formatCurrency`. No cartão, a linha
 * troca o saldo pela **dívida** (positiva para quem lê), pelo **disponível** e pelo limite;
 * sem limite, o disponível não é inventado. Nome sempre em `<bdi>`, como na fase 4 (SEG-4-04).
 *
 * Reordenar, editar, ajustar, arquivar e apagar são botões com nome acessível, no celular com
 * 44 px — o teclado reordena sem arrastar.
 */

export interface AccountRowProps {
  readonly account: FinanceAccount;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly pending: boolean;
  readonly onMove: (offset: -1 | 1) => void;
  readonly onEdit: () => void;
  readonly onAdjust: () => void;
  readonly onArchive: () => void;
  readonly onUnarchive: () => void;
  readonly onDelete: () => void;
}

export function AccountRow({
  account,
  canMoveUp,
  canMoveDown,
  pending,
  onMove,
  onEdit,
  onAdjust,
  onArchive,
  onUnarchive,
  onDelete,
}: AccountRowProps) {
  const t = useT();
  const card = account.kind === 'credit_card';
  const archived = account.archivedAt !== null;

  return (
    <Card padding="md" className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="grid min-w-0 gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="min-w-0 text-lg font-medium break-words text-ink">
              <bdi>{account.name}</bdi>
            </p>
            {archived ? <Badge tone="outline">{t('finance.accounts.row.archived')}</Badge> : null}
          </div>
          <p className="text-sm text-ink-3">
            {accountKindLabel(account.kind, t)}
            {' · '}
            {t('finance.accounts.row.opening', {
              value: formatCurrency(account.openingBalanceCents),
            })}
          </p>
        </div>

        {card ? (
          <dl className="grid min-w-0 gap-0.5 text-right text-sm">
            <div>
              <dt className="text-ink-3">{t('finance.accounts.row.debt')}</dt>
              <dd className="text-lg font-medium text-ink tabular-nums">
                {formatCurrency(account.debtCents ?? 0)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-3">{t('finance.accounts.row.available')}</dt>
              <dd className="text-ink tabular-nums">
                {account.availableCents === null
                  ? t('finance.accounts.row.noLimit')
                  : formatCurrency(account.availableCents)}
              </dd>
            </div>
            <div>
              <dt className="text-ink-3">{t('finance.accounts.row.limit')}</dt>
              <dd className="text-ink tabular-nums">
                {account.creditLimitCents === null
                  ? t('finance.accounts.row.noLimit')
                  : formatCurrency(account.creditLimitCents)}
              </dd>
            </div>
            <div className="text-xs text-ink-3">
              {t('finance.accounts.row.statementDays', {
                closing: account.closingDay ?? 0,
                due: account.dueDay ?? 0,
              })}
            </div>
          </dl>
        ) : (
          <p
            className="text-xl font-medium text-ink tabular-nums"
            aria-label={t('finance.accounts.row.balanceLabel', { name: account.name })}
          >
            {formatCurrency(account.balanceCents)}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-end gap-1">
        <IconButton
          label={t('finance.accounts.row.moveUp', { name: account.name })}
          className="max-sm:min-h-11 max-sm:min-w-11"
          disabled={pending || !canMoveUp}
          onClick={() => {
            onMove(-1);
          }}
        >
          <ArrowUp aria-hidden="true" />
        </IconButton>
        <IconButton
          label={t('finance.accounts.row.moveDown', { name: account.name })}
          className="max-sm:min-h-11 max-sm:min-w-11"
          disabled={pending || !canMoveDown}
          onClick={() => {
            onMove(1);
          }}
        >
          <ArrowDown aria-hidden="true" />
        </IconButton>
        <IconButton
          label={t('finance.accounts.row.edit', { name: account.name })}
          className="max-sm:min-h-11 max-sm:min-w-11"
          disabled={pending}
          onClick={onEdit}
        >
          <Pencil aria-hidden="true" />
        </IconButton>
        <IconButton
          label={t('finance.accounts.row.adjust', { name: account.name })}
          className="max-sm:min-h-11 max-sm:min-w-11"
          disabled={pending}
          onClick={onAdjust}
        >
          <RefreshCw aria-hidden="true" />
        </IconButton>
        {archived ? (
          <IconButton
            label={t('finance.accounts.row.unarchive', { name: account.name })}
            className="max-sm:min-h-11 max-sm:min-w-11"
            disabled={pending}
            onClick={onUnarchive}
          >
            <ArchiveRestore aria-hidden="true" />
          </IconButton>
        ) : (
          <IconButton
            label={t('finance.accounts.row.archive', { name: account.name })}
            className="max-sm:min-h-11 max-sm:min-w-11"
            disabled={pending}
            onClick={onArchive}
          >
            <Archive aria-hidden="true" />
          </IconButton>
        )}
        <IconButton
          label={t('finance.accounts.row.delete', { name: account.name })}
          className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
          disabled={pending}
          onClick={onDelete}
        >
          <Trash2 aria-hidden="true" />
        </IconButton>
      </div>
    </Card>
  );
}
