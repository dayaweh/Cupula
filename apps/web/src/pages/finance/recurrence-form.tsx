import {
  FINANCE_PAYMENT_METHODS,
  type FinanceAccount,
  type FinanceCategory,
  type FinancePaymentMethod,
  type FinanceRecurrence,
  type FinanceRecurrenceCreateInput,
  type FinanceTransactionKind,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Label,
  Select,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { isFinanceConflict } from '../../api/finance.ts';
import { useCreateFinanceRecurrence, useUpdateFinanceRecurrence } from '../../api/finance-hooks.ts';
import { isFinanceDay, useTodayKey } from './finance-format.ts';
import { LinkedNoteField } from './linked-note-field.tsx';
import { formatBrlInput, parseBrl } from './money-input.ts';
import {
  FINANCE_RULE_INTERVAL_MAX,
  RecurrenceRuleFields,
  financeRrule,
  parseFinanceRule,
  type FinanceRuleFrequency,
} from './recurrence-rule.tsx';

/**
 * Formulário de recorrência (contrato da fase 5, seções 2.5 e 7.1).
 *
 * O modelo do lançamento é o da fase 5 sem a data (tipo, valor, conta, categoria, descrição e
 * forma de pagamento) e a regra é a da fase 2 restrita a semanal, mensal e anual com intervalo,
 * início e fim. "Efetivar automaticamente" grava `autoClear`; o aviso N dias antes usa o
 * horizonte de lembretes (padrão 2, até 30); "é assinatura" só existe em despesa, como o
 * contrato pede — trocar o tipo para receita ou transferência desmarca a caixa.
 *
 * Nenhum valor calculado entra: o servidor materializa as ocorrências e devolve a recorrência
 * pronta. `baseRevision` só vai na edição, e o `409` vira aviso de conflito sem perder a tela.
 */

type RecurrenceKind = Extract<FinanceTransactionKind, 'expense' | 'income' | 'transfer'>;

const RECURRENCE_KINDS: readonly RecurrenceKind[] = ['expense', 'income', 'transfer'];

const KIND_KEY = {
  expense: 'finance.recurrences.form.kinds.expense',
  income: 'finance.recurrences.form.kinds.income',
  transfer: 'finance.recurrences.form.kinds.transfer',
} as const;

const PAYMENT_KEY = {
  pix: 'finance.recurrences.form.payment.pix',
  debit: 'finance.recurrences.form.payment.debit',
  credit: 'finance.recurrences.form.payment.credit',
  cash: 'finance.recurrences.form.payment.cash',
  boleto: 'finance.recurrences.form.payment.boleto',
  transfer: 'finance.recurrences.form.payment.transfer',
  other: 'finance.recurrences.form.payment.otherMethod',
} as const;

function isRecurrenceKind(value: string): value is RecurrenceKind {
  return value === 'expense' || value === 'income' || value === 'transfer';
}

interface FormState {
  readonly kind: RecurrenceKind;
  readonly description: string;
  readonly amount: string;
  readonly accountId: string;
  readonly transferAccountId: string;
  readonly categoryId: string;
  readonly paymentMethod: FinancePaymentMethod | '';
  readonly frequency: FinanceRuleFrequency;
  readonly interval: string;
  readonly startDay: string;
  readonly endDay: string;
  readonly remindDaysBefore: string;
  readonly autoClear: boolean;
  readonly isSubscription: boolean;
  readonly pageId: string;
}

const REMIND_MAX = 30;

function initialState(
  recurrence: FinanceRecurrence | null,
  accounts: readonly FinanceAccount[],
  categories: readonly FinanceCategory[],
  today: string,
): FormState {
  if (recurrence !== null) {
    const rule = parseFinanceRule(recurrence.rrule);
    const kind: RecurrenceKind =
      recurrence.kind === 'income'
        ? 'income'
        : recurrence.kind === 'transfer'
          ? 'transfer'
          : 'expense';
    return {
      kind,
      description: recurrence.description,
      amount: formatBrlInput(recurrence.amountCents),
      accountId: recurrence.accountId,
      transferAccountId: recurrence.transferAccountId ?? '',
      categoryId: recurrence.categoryId ?? '',
      paymentMethod: recurrence.paymentMethod ?? '',
      frequency: rule.frequency,
      interval: String(rule.interval),
      startDay: recurrence.startDay,
      endDay: recurrence.endDay ?? '',
      remindDaysBefore: String(recurrence.remindDaysBefore),
      autoClear: recurrence.autoClear,
      isSubscription: recurrence.isSubscription,
      pageId: recurrence.pageId ?? '',
    };
  }

  const accountId = accounts[0]?.id ?? '';
  return {
    kind: 'expense',
    description: '',
    amount: '',
    accountId,
    transferAccountId: accounts.find((account) => account.id !== accountId)?.id ?? '',
    categoryId: categories.find((category) => category.kind === 'expense')?.id ?? '',
    paymentMethod: '',
    frequency: 'MONTHLY',
    interval: '1',
    startDay: today,
    endDay: '',
    remindDaysBefore: '2',
    autoClear: false,
    isSubscription: false,
    pageId: '',
  };
}

export interface RecurrenceFormProps {
  readonly open: boolean;
  /** `null` cria; preenchida edita com `baseRevision`. */
  readonly recurrence: FinanceRecurrence | null;
  readonly accounts: readonly FinanceAccount[];
  readonly categories: readonly FinanceCategory[];
  readonly onOpenChange: (open: boolean) => void;
}

export function RecurrenceForm({
  open,
  recurrence,
  accounts,
  categories,
  onOpenChange,
}: RecurrenceFormProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        className="max-lg:[&_button]:min-h-11"
        size="lg"
      >
        {accounts.length === 0 ? (
          <>
            <DialogHeader>
              <DialogTitle>{t('finance.recurrences.form.createTitle')}</DialogTitle>
              <DialogDescription>{t('finance.recurrences.form.noAccount')}</DialogDescription>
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
        ) : (
          <RecurrenceFormBody
            key={recurrence?.id ?? 'new'}
            recurrence={recurrence}
            accounts={accounts}
            categories={categories}
            onOpenChange={onOpenChange}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface RecurrenceFormBodyProps {
  readonly recurrence: FinanceRecurrence | null;
  readonly accounts: readonly FinanceAccount[];
  readonly categories: readonly FinanceCategory[];
  readonly onOpenChange: (open: boolean) => void;
}

function RecurrenceFormBody({
  recurrence,
  accounts,
  categories,
  onOpenChange,
}: RecurrenceFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const create = useCreateFinanceRecurrence();
  const update = useUpdateFinanceRecurrence();
  const ids = useId();
  const today = useTodayKey();

  const [form, setForm] = useState<FormState>(() =>
    initialState(recurrence, accounts, categories, today),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const patch = (values: Partial<FormState>) => {
    setForm((current) => ({ ...current, ...values }));
    setErrors({});
  };

  const categoryOptions = categories.filter((category) => category.kind === form.kind);
  const categoryGroups = categoryOptions
    .filter((category) => category.parentId === null)
    .map((category) => ({ parent: category, children: category.children }));
  const pending = create.isPending || update.isPending;

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;

    const next: Record<string, string> = {};
    const amountCents = parseBrl(form.amount);
    if (amountCents === null || amountCents < 1) {
      next['amount'] = t('finance.recurrences.form.amountInvalid');
    }
    if (form.description.trim().length === 0) {
      next['description'] = t('finance.recurrences.form.descriptionRequired');
    }
    if (form.accountId.length === 0) {
      next['account'] = t('finance.recurrences.form.accountRequired');
    }
    if (form.kind === 'transfer') {
      if (form.transferAccountId.length === 0 || form.transferAccountId === form.accountId) {
        next['transferAccount'] = t('finance.recurrences.form.transferAccountInvalid');
      }
    } else if (form.categoryId.length === 0) {
      next['category'] = t('finance.recurrences.form.categoryRequired');
    }
    if (!isFinanceDay(form.startDay)) {
      next['startDay'] = t('finance.recurrences.form.startInvalid');
    }
    if (form.endDay.length > 0) {
      if (!isFinanceDay(form.endDay) || form.endDay < form.startDay) {
        next['endDay'] = t('finance.recurrences.form.endInvalid');
      }
    }
    const interval = /^\d+$/.test(form.interval) ? Number(form.interval) : 0;
    if (interval < 1 || interval > FINANCE_RULE_INTERVAL_MAX) {
      next['interval'] = t('finance.recurrences.form.intervalInvalid');
    }
    const remind = /^\d+$/.test(form.remindDaysBefore) ? Number(form.remindDaysBefore) : -1;
    if (remind < 0 || remind > REMIND_MAX) {
      next['remindDaysBefore'] = t('finance.recurrences.form.remindInvalid');
    }

    if (Object.keys(next).length > 0) {
      setErrors(next);
      return;
    }

    const isSubscription = form.kind === 'expense' && form.isSubscription;
    const input: FinanceRecurrenceCreateInput = {
      kind: form.kind,
      amountCents: amountCents ?? 1,
      accountId: form.accountId,
      transferAccountId: form.kind === 'transfer' ? form.transferAccountId : null,
      categoryId: form.kind === 'transfer' ? null : form.categoryId,
      description: form.description.trim(),
      paymentMethod: form.paymentMethod === '' ? null : form.paymentMethod,
      rrule: financeRrule(form.frequency, interval, form.startDay),
      startDay: form.startDay,
      endDay: form.endDay.length === 0 ? null : form.endDay,
      remindDaysBefore: remind,
      autoClear: form.autoClear,
      isSubscription,
      pageId: form.pageId.length === 0 ? null : form.pageId,
    };

    const onSuccess = () => {
      toast({
        tone: 'success',
        title:
          recurrence === null
            ? t('finance.recurrences.toast.created')
            : t('finance.recurrences.toast.updated'),
      });
      onOpenChange(false);
    };
    const onError = (error: unknown) => {
      if (isFinanceConflict(error)) {
        toast({ tone: 'warning', title: t('finance.recurrences.form.conflictTitle') });
        void client.invalidateQueries();
        onOpenChange(false);
        return;
      }
      notifyError(
        error,
        recurrence === null
          ? t('finance.recurrences.toast.createFailed')
          : t('finance.recurrences.toast.saveFailed'),
      );
    };

    if (recurrence === null) {
      create.mutate(input, { onSuccess, onError });
      return;
    }
    update.mutate(
      { id: recurrence.id, input: { baseRevision: recurrence.revision, ...input } },
      { onSuccess, onError },
    );
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {recurrence === null
            ? t('finance.recurrences.form.createTitle')
            : t('finance.recurrences.form.editTitle')}
        </DialogTitle>
        <DialogDescription>{t('finance.recurrences.form.description')}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4">
        <Field label={t('finance.recurrences.form.kind')} required>
          <Select
            value={form.kind}
            disabled={pending}
            onChange={(event) => {
              if (!isRecurrenceKind(event.target.value)) return;
              const kind = event.target.value;
              patch({
                kind,
                categoryId: '',
                isSubscription: kind === 'expense' ? form.isSubscription : false,
              });
            }}
          >
            {RECURRENCE_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {t(KIND_KEY[kind])}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label={t('finance.recurrences.form.descriptionLabel')}
          error={errors['description']}
          required
        >
          <Input
            autoFocus
            maxLength={200}
            value={form.description}
            disabled={pending}
            placeholder={t('finance.recurrences.form.descriptionPlaceholder')}
            onChange={(event) => {
              patch({ description: event.target.value });
            }}
          />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('finance.recurrences.form.amount')}
            help={t('finance.recurrences.form.amountHint')}
            error={errors['amount']}
            required
          >
            <Input
              inputMode="decimal"
              value={form.amount}
              disabled={pending}
              onChange={(event) => {
                patch({ amount: event.target.value });
              }}
            />
          </Field>

          <Field
            label={t('finance.recurrences.form.paymentMethod')}
            hint={t('finance.recurrences.form.optional')}
          >
            <Select
              value={form.paymentMethod}
              disabled={pending}
              onChange={(event) => {
                const value = event.target.value;
                if (value === '') {
                  patch({ paymentMethod: '' });
                  return;
                }
                const found = FINANCE_PAYMENT_METHODS.find((item) => item === value);
                if (found !== undefined) patch({ paymentMethod: found });
              }}
            >
              <option value="">{t('finance.recurrences.form.paymentNone')}</option>
              {FINANCE_PAYMENT_METHODS.map((method) => (
                <option key={method} value={method}>
                  {t(PAYMENT_KEY[method])}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t('finance.recurrences.form.account')} error={errors['account']} required>
            <Select
              value={form.accountId}
              disabled={pending}
              onChange={(event) => {
                patch({ accountId: event.target.value });
              }}
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>

          {form.kind === 'transfer' ? (
            <Field
              label={t('finance.recurrences.form.transferAccount')}
              error={errors['transferAccount']}
              required
            >
              <Select
                value={form.transferAccountId}
                disabled={pending}
                onChange={(event) => {
                  patch({ transferAccountId: event.target.value });
                }}
              >
                <option value="">{t('finance.recurrences.form.accountPlaceholder')}</option>
                {accounts
                  .filter((account) => account.id !== form.accountId)
                  .map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
              </Select>
            </Field>
          ) : (
            <Field
              label={t('finance.recurrences.form.category')}
              error={errors['category']}
              required
            >
              <Select
                value={form.categoryId}
                disabled={pending}
                onChange={(event) => {
                  patch({ categoryId: event.target.value });
                }}
              >
                <option value="">{t('finance.recurrences.form.categoryPlaceholder')}</option>
                {categoryGroups.map((group) => (
                  <optgroup key={group.parent.id} label={group.parent.name}>
                    <option value={group.parent.id}>{group.parent.name}</option>
                    {group.children.map((child) => (
                      <option key={child.id} value={child.id}>
                        {child.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
          )}
        </div>

        <Field label={t('finance.recurrences.form.startDay')} error={errors['startDay']} required>
          <Input
            type="date"
            className="w-48"
            value={form.startDay}
            disabled={pending}
            onChange={(event) => {
              patch({ startDay: event.target.value });
            }}
          />
        </Field>

        <RecurrenceRuleFields
          frequency={form.frequency}
          interval={form.interval}
          startDay={form.startDay}
          disabled={pending}
          error={errors['interval']}
          onFrequencyChange={(frequency) => {
            patch({ frequency });
          }}
          onIntervalChange={(interval) => {
            patch({ interval });
          }}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label={t('finance.recurrences.form.endDay')}
            help={t('finance.recurrences.form.endDayHint')}
            error={errors['endDay']}
          >
            <Input
              type="date"
              min={form.startDay}
              className="w-48"
              value={form.endDay}
              disabled={pending}
              onChange={(event) => {
                patch({ endDay: event.target.value });
              }}
            />
          </Field>

          <Field
            label={t('finance.recurrences.form.remindDays')}
            help={t('finance.recurrences.form.remindHint')}
            error={errors['remindDaysBefore']}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={REMIND_MAX}
              className="w-24"
              value={form.remindDaysBefore}
              disabled={pending}
              onChange={(event) => {
                patch({ remindDaysBefore: event.target.value });
              }}
            />
          </Field>
        </div>

        <div className="grid gap-3">
          <div className="flex items-start gap-2">
            <Checkbox
              id={`${ids}-auto`}
              checked={form.autoClear}
              disabled={pending}
              onCheckedChange={(checked) => {
                patch({ autoClear: checked === true });
              }}
            />
            <div className="grid gap-0.5">
              <Label htmlFor={`${ids}-auto`} className="font-normal text-ink-2">
                {t('finance.recurrences.form.autoClear')}
              </Label>
              <p className="text-sm text-ink-3">{t('finance.recurrences.form.autoClearHint')}</p>
            </div>
          </div>

          {form.kind === 'expense' ? (
            <div className="flex items-start gap-2">
              <Checkbox
                id={`${ids}-subscription`}
                checked={form.isSubscription}
                disabled={pending}
                onCheckedChange={(checked) => {
                  patch({ isSubscription: checked === true });
                }}
              />
              <div className="grid gap-0.5">
                <Label htmlFor={`${ids}-subscription`} className="font-normal text-ink-2">
                  {t('finance.recurrences.form.isSubscription')}
                </Label>
                <p className="text-sm text-ink-3">
                  {t('finance.recurrences.form.isSubscriptionHint')}
                </p>
              </div>
            </div>
          ) : null}
        </div>

        <LinkedNoteField
          pageId={form.pageId}
          disabled={pending}
          onChange={(pageId) => {
            patch({ pageId });
          }}
        />
      </div>

      <DialogFooter>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={pending}>
          {recurrence === null
            ? t('finance.recurrences.form.create')
            : t('finance.recurrences.form.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
