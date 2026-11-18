import {
  LIMITS,
  type FinanceAccount,
  type FinanceAccountCreateInput,
  type FinanceAccountKind,
  type FinanceAccountUpdateInput,
} from '@cupula/contracts';
import { formatDateTime } from '@cupula/i18n';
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
import { TriangleAlert } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { getFinanceAccount, isFinanceConflict } from '../../api/finance.ts';
import { useCreateFinanceAccount, useUpdateFinanceAccount } from '../../api/finance-hooks.ts';
import { isFinanceDay, useTodayKey } from './finance-format.ts';
import { ACCOUNT_KINDS, accountKindLabel } from './finance-labels.ts';
import { LinkedNoteField } from './linked-note-field.tsx';
import { formatBrlInput, parseBrl } from './money-input.ts';

/**
 * Formulário de conta em diálogo (contrato da fase 5, seções 2.2, 2.4 e 7.1).
 *
 * O tipo é escolhido na criação e a edição também o envia, porque a coerência é do serviço
 * (2.2): fechamento, vencimento e limite só aparecem no cartão, e o saldo inicial do cartão
 * não pode ser positivo. Saldo inicial é digitado em reais e vira centavos pelo `parseBrl`
 * único do front (2.1), nunca por `parseFloat`.
 *
 * O `409` de revisão vira a barra de duas saídas: recarregar a conta do servidor ou tentar de
 * novo depois, sem perder o que estava digitado.
 */

const QUICK_DAYS = Array.from({ length: 28 }, (_, index) => index + 1);

export interface AccountFormProps {
  readonly open: boolean;
  /** Conta em edição; `null` cria uma nova. */
  readonly account: FinanceAccount | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: ((account: FinanceAccount) => void) | undefined;
}

interface ConflictState {
  readonly currentRevision: number;
  readonly updatedAt: number;
}

interface Draft {
  readonly name: string;
  readonly kind: FinanceAccountKind;
  readonly openingBalanceText: string;
  readonly openingDay: string;
  readonly closingDay: string;
  readonly dueDay: string;
  readonly creditLimitText: string;
  readonly pageId: string;
}

interface DraftErrors {
  name?: string;
  openingBalance?: string;
  openingDay?: string;
  closingDay?: string;
  dueDay?: string;
  creditLimit?: string;
}

function draftOf(account: FinanceAccount | null, today: string): Draft {
  if (account === null) {
    return {
      name: '',
      kind: 'checking',
      openingBalanceText: '0,00',
      openingDay: today,
      closingDay: '3',
      dueDay: '10',
      creditLimitText: '',
      pageId: '',
    };
  }
  return {
    name: account.name,
    kind: account.kind,
    openingBalanceText: formatBrlInput(account.openingBalanceCents),
    openingDay: account.openingDay,
    closingDay: String(account.closingDay ?? 3),
    dueDay: String(account.dueDay ?? 10),
    creditLimitText:
      account.creditLimitCents === null ? '' : formatBrlInput(account.creditLimitCents),
    pageId: account.pageId ?? '',
  };
}

/** Diálogo controlado: quem abriu decide o que fazer com a conta salva. */
export function AccountForm({ open, account, onOpenChange, onSaved }: AccountFormProps) {
  const t = useT();
  const [snapshot, setSnapshot] = useState<FinanceAccount | null>(account);
  const [version, setVersion] = useState(0);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="md"
        className="max-sm:mt-auto max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <AccountFormBody
          key={`${account === null ? 'nova' : account.id}:${version}`}
          account={snapshot}
          onOpenChange={onOpenChange}
          onSaved={onSaved}
          onReloaded={(fresh) => {
            setSnapshot(fresh);
            setVersion((current) => current + 1);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

interface AccountFormBodyProps {
  readonly account: FinanceAccount | null;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved: ((account: FinanceAccount) => void) | undefined;
  readonly onReloaded: (account: FinanceAccount) => void;
}

function AccountFormBody({ account, onOpenChange, onSaved, onReloaded }: AccountFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateFinanceAccount();
  const update = useUpdateFinanceAccount();
  const today = useTodayKey();

  const [draft, setDraft] = useState<Draft>(() => draftOf(account, today));
  const [errors, setErrors] = useState<DraftErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [reloading, setReloading] = useState(false);

  const card = draft.kind === 'credit_card';
  const busy = submitting || reloading;
  // O serviço só recalcula o `statement_month` de compras novas; mudar fechamento ou
  // vencimento não reorganiza as faturas antigas (2.4). A tela avisa antes de salvar
  // (REV-5-14) em vez de deixar o dono supor que tudo se mexe.
  const statementDaysChanged =
    account !== null &&
    account.kind === 'credit_card' &&
    card &&
    (Number(draft.closingDay) !== account.closingDay || Number(draft.dueDay) !== account.dueDay);

  const patch = (next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const openingBalance = parseBrl(draft.openingBalanceText, {
    allowZero: true,
    allowNegative: true,
  });
  const creditLimit =
    draft.creditLimitText.trim().length === 0
      ? null
      : parseBrl(draft.creditLimitText, { allowZero: true });

  const validate = (): DraftErrors => {
    const found: DraftErrors = {};
    if (draft.name.trim().length === 0) found.name = t('finance.accounts.form.nameRequired');
    if (!isFinanceDay(draft.openingDay)) {
      found.openingDay = t('finance.accounts.form.openingDayRequired');
    }
    if (openingBalance === null) {
      found.openingBalance = t('finance.accounts.form.openingBalanceInvalid');
    } else if (card && openingBalance > 0) {
      found.openingBalance = t('finance.accounts.form.openingBalanceCardPositive');
    }
    if (card) {
      if (draft.closingDay.length === 0) {
        found.closingDay = t('finance.accounts.form.statementDayRequired');
      }
      if (draft.dueDay.length === 0) {
        found.dueDay = t('finance.accounts.form.statementDayRequired');
      }
      if (draft.creditLimitText.trim().length > 0 && creditLimit === null) {
        found.creditLimit = t('finance.accounts.form.creditLimitInvalid');
      }
    }
    return found;
  };

  const buildInput = (): FinanceAccountCreateInput | null => {
    if (openingBalance === null) return null;
    return {
      name: draft.name.trim(),
      kind: draft.kind,
      openingBalanceCents: openingBalance,
      openingDay: draft.openingDay,
      closingDay: card ? Number(draft.closingDay) : null,
      dueDay: card ? Number(draft.dueDay) : null,
      creditLimitCents: card ? creditLimit : null,
      pageId: draft.pageId.length === 0 ? null : draft.pageId,
    };
  };

  const persist = async (): Promise<void> => {
    if (busy) return;
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const input = buildInput();
    if (input === null) return;

    setSubmitting(true);
    try {
      if (account === null) {
        const saved = await create.mutateAsync(input);
        setConflict(null);
        toast({ tone: 'success', title: t('finance.accounts.form.created') });
        onSaved?.(saved);
        onOpenChange(false);
        return;
      }
      const patchInput: FinanceAccountUpdateInput = {
        baseRevision: account.revision,
        ...input,
      };
      const saved = await update.mutateAsync({ id: account.id, input: patchInput });
      setConflict(null);
      toast({ tone: 'success', title: t('finance.accounts.form.saved') });
      onSaved?.(saved);
      onOpenChange(false);
    } catch (error) {
      if (isFinanceConflict(error)) {
        setConflict({ currentRevision: error.currentRevision, updatedAt: error.updatedAt });
      } else {
        notifyError(error, t('finance.accounts.form.saveFailed'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    void persist();
  };

  const reload = () => {
    if (account === null) return;
    setReloading(true);
    void getFinanceAccount(account.id)
      .then((fresh) => {
        setConflict(null);
        onReloaded(fresh);
      })
      .catch((error: unknown) => {
        notifyError(error, t('finance.accounts.form.saveFailed'));
      })
      .finally(() => {
        setReloading(false);
      });
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {account === null
            ? t('finance.accounts.form.createTitle')
            : t('finance.accounts.form.editTitle')}
        </DialogTitle>
        <DialogDescription>{t('finance.accounts.form.description')}</DialogDescription>
      </DialogHeader>

      {conflict === null ? null : (
        <section
          role="alert"
          aria-label={t('finance.accounts.form.conflictTitle')}
          className="grid gap-3 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start"
        >
          <TriangleAlert aria-hidden="true" className="mt-0.5 hidden size-5 shrink-0 sm:block" />
          <div className="grid min-w-0 gap-2">
            <div className="grid gap-0.5">
              <p className="text-md font-semibold">{t('finance.accounts.form.conflictTitle')}</p>
              <p className="text-sm text-ink-2">
                {t('finance.accounts.form.conflictDescription', {
                  time: formatDateTime(conflict.updatedAt),
                })}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={reloading} onClick={reload}>
                {t('finance.accounts.form.reload')}
              </Button>
            </div>
          </div>
        </section>
      )}

      <div className="grid max-h-[66vh] gap-4 overflow-y-auto pr-1">
        <Field label={t('finance.accounts.form.name')} error={errors.name} required>
          <Input
            autoFocus
            value={draft.name}
            maxLength={LIMITS.financeAccountName}
            dir="auto"
            placeholder={t('finance.accounts.form.namePlaceholder')}
            disabled={busy}
            onChange={(event) => {
              patch({ name: event.target.value });
            }}
          />
        </Field>

        <Field label={t('finance.accounts.form.kind')} required>
          <Select
            value={draft.kind}
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value;
              const kind = ACCOUNT_KINDS.find((item) => item === value);
              if (kind !== undefined) patch({ kind });
            }}
          >
            {ACCOUNT_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {accountKindLabel(kind, t)}
              </option>
            ))}
          </Select>
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t('finance.accounts.form.openingBalance')}
            help={t('finance.accounts.form.openingBalanceHint')}
            error={errors.openingBalance}
            required
          >
            <Input
              inputMode="decimal"
              value={draft.openingBalanceText}
              disabled={busy}
              onChange={(event) => {
                patch({ openingBalanceText: event.target.value });
              }}
            />
          </Field>
          <Field label={t('finance.accounts.form.openingDay')} error={errors.openingDay} required>
            <Input
              type="date"
              value={draft.openingDay}
              disabled={busy}
              onChange={(event) => {
                patch({ openingDay: event.target.value });
              }}
            />
          </Field>
        </div>

        {card ? (
          <div className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={t('finance.accounts.form.closingDay')}
                help={t('finance.accounts.form.statementDayHint')}
                error={errors.closingDay}
                required
              >
                <Select
                  value={draft.closingDay}
                  disabled={busy}
                  onChange={(event) => {
                    patch({ closingDay: event.target.value });
                  }}
                >
                  {QUICK_DAYS.map((day) => (
                    <option key={day} value={String(day)}>
                      {day}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={t('finance.accounts.form.dueDay')}
                help={t('finance.accounts.form.statementDayHint')}
                error={errors.dueDay}
                required
              >
                <Select
                  value={draft.dueDay}
                  disabled={busy}
                  onChange={(event) => {
                    patch({ dueDay: event.target.value });
                  }}
                >
                  {QUICK_DAYS.map((day) => (
                    <option key={day} value={String(day)}>
                      {day}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {statementDaysChanged ? (
              <div
                role="note"
                className="flex flex-wrap items-start gap-2 rounded-md border border-warning-mid bg-warning-soft px-3 py-2.5 text-warning-ink"
              >
                <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <p className="min-w-0 flex-1 text-sm text-pretty">
                  {t('finance.accounts.form.statementDayChangeWarning')}
                </p>
              </div>
            ) : null}
            <Field
              label={t('finance.accounts.form.creditLimit')}
              hint={t('finance.accounts.form.optional')}
              help={t('finance.accounts.form.creditLimitHint')}
              error={errors.creditLimit}
            >
              <Input
                inputMode="decimal"
                value={draft.creditLimitText}
                disabled={busy}
                onChange={(event) => {
                  patch({ creditLimitText: event.target.value });
                }}
              />
            </Field>
          </div>
        ) : null}

        <LinkedNoteField
          pageId={draft.pageId}
          disabled={busy}
          onChange={(pageId) => {
            patch({ pageId });
          }}
        />
      </div>

      <DialogFooter>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={submitting} disabled={busy}>
          {t('common.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
