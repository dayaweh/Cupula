import type { FinanceAccount } from '@cupula/contracts';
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
import { useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useAdjustFinanceAccount } from '../../api/finance-hooks.ts';
import { isFinanceDay, useTodayKey } from './finance-format.ts';
import { formatBrlInput, parseBrl } from './money-input.ts';

/**
 * "Atualizar saldo" de uma conta (contrato da fase 5, seção 2.2).
 *
 * Não é edição do saldo inicial: o servidor grava um lançamento de `adjustment` com a
 * diferença, que muda o saldo e o patrimônio mas não conta como receita nem despesa nos
 * painéis. O valor é digitado em reais e convertido pelo `parseBrl` único (2.1).
 */

export interface AccountAdjustProps {
  readonly open: boolean;
  readonly account: FinanceAccount | null;
  readonly onOpenChange: (open: boolean) => void;
}

export function AccountAdjust({ open, account, onOpenChange }: AccountAdjustProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="sm"
        className="max-sm:mt-auto max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        {account === null ? null : (
          <AccountAdjustBody key={account.id} account={account} onOpenChange={onOpenChange} />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface AccountAdjustBodyProps {
  readonly account: FinanceAccount;
  readonly onOpenChange: (open: boolean) => void;
}

function AccountAdjustBody({ account, onOpenChange }: AccountAdjustBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const adjust = useAdjustFinanceAccount();
  const today = useTodayKey();

  const [targetText, setTargetText] = useState(() => formatBrlInput(account.balanceCents));
  const [day, setDay] = useState(() => today);
  const [error, setError] = useState<string | null>(null);

  const target = parseBrl(targetText, { allowZero: true, allowNegative: true });

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (adjust.isPending) return;

    if (target === null) {
      setError(t('finance.accounts.adjust.targetInvalid'));
      return;
    }
    if (!isFinanceDay(day)) {
      setError(t('finance.accounts.adjust.dayRequired'));
      return;
    }
    if (target === account.balanceCents) {
      setError(t('finance.accounts.adjust.sameValue'));
      return;
    }
    setError(null);
    adjust.mutate(
      { id: account.id, input: { day, targetBalanceCents: target } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('finance.accounts.adjust.saved') });
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('finance.accounts.adjust.failed'));
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t('finance.accounts.adjust.title')}</DialogTitle>
        <DialogDescription>{t('finance.accounts.adjust.description')}</DialogDescription>
      </DialogHeader>

      <dl className="grid gap-1 rounded-lg border border-line bg-surface-2 p-3">
        <dt className="text-sm text-ink-3">{t('finance.accounts.adjust.current')}</dt>
        <dd className="text-xl font-medium text-ink tabular-nums">
          {formatCurrency(account.balanceCents)}
        </dd>
      </dl>

      <Field
        label={t('finance.accounts.adjust.target')}
        help={t('finance.accounts.adjust.targetHint')}
        error={error ?? undefined}
        required
      >
        <Input
          autoFocus
          inputMode="decimal"
          value={targetText}
          disabled={adjust.isPending}
          onChange={(event) => {
            setTargetText(event.target.value);
            setError(null);
          }}
        />
      </Field>

      <Field label={t('finance.accounts.adjust.day')} required>
        <Input
          type="date"
          value={day}
          disabled={adjust.isPending}
          onChange={(event) => {
            setDay(event.target.value);
            setError(null);
          }}
        />
      </Field>

      <DialogFooter>
        <Button
          variant="secondary"
          disabled={adjust.isPending}
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={adjust.isPending}>
          {t('finance.accounts.adjust.confirm')}
        </Button>
      </DialogFooter>
    </form>
  );
}
