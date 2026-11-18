import type { FinanceAccount, FinanceStatement } from '@cupula/contracts';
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
  Select,
  useToast,
} from '@cupula/ui';
import { useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { usePayFinanceStatement } from '../../api/finance-hooks.ts';
import { isFinanceDay, monthShortLabel, useTodayKey } from './finance-format.ts';
import { formatBrlInput, parseBrl } from './money-input.ts';

/**
 * Pagar a fatura (contrato da fase 5, seção 2.4).
 *
 * O pagamento é uma transferência da conta pagadora para o cartão, com o `statement_month` da
 * fatura paga: o servidor grava o lançamento e devolve a fatura com o novo estado. O valor
 * padrão é o **restante** e o pagamento parcial é permitido; a conta pagadora nunca é outro
 * cartão de crédito, e a data padrão é hoje. Nada é recalculado aqui — total, pago e estado
 * vêm do servidor.
 */

export interface StatementPayDialogProps {
  readonly open: boolean;
  readonly card: FinanceAccount;
  readonly statement: FinanceStatement;
  /** Contas vivas da tela; as de cartão ficam de fora da conta pagadora. */
  readonly accounts: readonly FinanceAccount[];
  readonly onOpenChange: (open: boolean) => void;
}

export function StatementPayDialog({
  open,
  card,
  statement,
  accounts,
  onOpenChange,
}: StatementPayDialogProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="sm"
        className="max-sm:mt-auto max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <StatementPayBody
          card={card}
          statement={statement}
          accounts={accounts}
          onOpenChange={onOpenChange}
        />
      </DialogContent>
    </Dialog>
  );
}

interface StatementPayBodyProps {
  readonly card: FinanceAccount;
  readonly statement: FinanceStatement;
  readonly accounts: readonly FinanceAccount[];
  readonly onOpenChange: (open: boolean) => void;
}

function StatementPayBody({ card, statement, accounts, onOpenChange }: StatementPayBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const pay = usePayFinanceStatement();
  const today = useTodayKey();

  const payable = accounts.filter((account) => account.kind !== 'credit_card');
  const remaining = Math.max(0, statement.totalCents - statement.paidCents);
  const [amountText, setAmountText] = useState(() => formatBrlInput(remaining));
  const [accountId, setAccountId] = useState(() => payable[0]?.id ?? '');
  const [day, setDay] = useState(() => today);
  const [error, setError] = useState<string | null>(null);

  const amountCents = parseBrl(amountText);

  if (payable.length === 0) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t('finance.statements.payDialog.title')}</DialogTitle>
          <DialogDescription>
            {t('finance.statements.payDialog.noAccounts', { card: card.name })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.close')}
          </Button>
        </DialogFooter>
      </>
    );
  }

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pay.isPending) return;
    if (amountCents === null || amountCents < 1) {
      setError(t('finance.statements.payDialog.invalidAmount'));
      return;
    }
    if (amountCents > remaining) {
      setError(t('finance.statements.payDialog.overRemaining'));
      return;
    }
    if (!isFinanceDay(day)) {
      setError(t('finance.statements.payDialog.invalidDay'));
      return;
    }
    if (accountId.length === 0) {
      setError(t('finance.statements.payDialog.invalidAccount'));
      return;
    }
    setError(null);
    pay.mutate(
      {
        cardId: card.id,
        month: statement.month,
        input: { fromAccountId: accountId, amountCents, day },
      },
      {
        onSuccess: (result) => {
          toast({
            tone: 'success',
            title:
              result.statement.state === 'paid'
                ? t('finance.statements.payDialog.paid')
                : t('finance.statements.payDialog.partialPaid'),
          });
          // Fecha primeiro (QA-5-02): a fatura exibida é a congelada pelo painel, então a
          // atualização da seleção depois do sucesso nunca reaponta o diálogo para a seguinte.
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('finance.statements.payDialog.failed'));
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t('finance.statements.payDialog.title')}</DialogTitle>
        <DialogDescription>
          {t('finance.statements.payDialog.description', {
            month: monthShortLabel(statement.month),
            card: card.name,
          })}
        </DialogDescription>
      </DialogHeader>

      <dl className="grid gap-1 rounded-lg border border-line bg-surface-2 p-3">
        <div className="flex items-baseline justify-between gap-3">
          <dt className="text-sm text-ink-3">{t('finance.statements.remaining')}</dt>
          <dd className="text-xl font-medium text-ink tabular-nums">{formatCurrency(remaining)}</dd>
        </div>
      </dl>

      <Field
        label={t('finance.statements.payDialog.amount')}
        help={t('finance.statements.payDialog.amountHint')}
        error={error ?? undefined}
        required
      >
        <Input
          autoFocus
          inputMode="decimal"
          value={amountText}
          disabled={pay.isPending}
          onChange={(event) => {
            setAmountText(event.target.value);
            setError(null);
          }}
        />
      </Field>

      <Field label={t('finance.statements.payDialog.account')} required>
        <Select
          value={accountId}
          disabled={pay.isPending}
          onChange={(event) => {
            setAccountId(event.target.value);
            setError(null);
          }}
        >
          {payable.map((account) => (
            <option key={account.id} value={account.id}>
              {account.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field
        label={t('finance.statements.payDialog.day')}
        help={t('finance.statements.payDialog.dayHint')}
        required
      >
        <Input
          type="date"
          value={day}
          disabled={pay.isPending}
          onChange={(event) => {
            setDay(event.target.value);
            setError(null);
          }}
        />
      </Field>

      <DialogFooter>
        <Button
          variant="secondary"
          disabled={pay.isPending}
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={pay.isPending}>
          {t('finance.statements.payDialog.confirm')}
        </Button>
      </DialogFooter>
    </form>
  );
}
