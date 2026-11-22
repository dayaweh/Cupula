import {
  RATE_SCALE,
  TRAVEL_BUDGET_CATEGORIES,
  convertToBrlCents,
  type TravelCurrencyCode,
  type TravelExpense,
  type TravelRate,
  type TravelTripDetail,
} from '@cupula/contracts';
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
import { useId, useState, type SyntheticEvent } from 'react';
import { isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useFinanceAccounts } from '../../api/finance-hooks.ts';
import { useSettings } from '../../api/hooks.ts';
import {
  useCreateTravelExpense,
  useRecreateTravelExpenseTransaction,
  useUpdateTravelExpense,
} from '../../api/travel-hooks.ts';
import { isFinanceDay, useTodayKey } from '../finance/finance-format.ts';
import { budgetCategoryLabel } from './budget-category-row.tsx';
import { RateField, parseRateText, type RateMode } from './rate-field.tsx';
import {
  TRAVEL_CURRENCY_OPTIONS,
  formatRate,
  formatTravelAmount,
  travelAmountMinorFromText,
  travelAmountText,
} from './travel-format.ts';

interface DraftErrors {
  amount?: string;
  day?: string;
  description?: string;
  account?: string;
  rate?: string;
}

export interface ExpenseFormProps {
  readonly open: boolean;
  readonly trip: TravelTripDetail;
  readonly expense: TravelExpense | null;
  readonly onOpenChange: (open: boolean) => void;
}

export function ExpenseForm({ open, trip, expense, onOpenChange }: ExpenseFormProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-h-[92vh] max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <ExpenseFormBody
          key={expense === null ? 'novo' : `${expense.id}:${expense.revision}`}
          trip={trip}
          expense={expense}
          onOpenChange={onOpenChange}
        />
      </DialogContent>
    </Dialog>
  );
}

interface ExpenseFormBodyProps {
  readonly trip: TravelTripDetail;
  readonly expense: TravelExpense | null;
  readonly onOpenChange: (open: boolean) => void;
}

function ExpenseFormBody({ trip, expense, onOpenChange }: ExpenseFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const today = useTodayKey();
  const settings = useSettings();
  const accounts = useFinanceAccounts(true);
  const create = useCreateTravelExpense();
  const update = useUpdateTravelExpense();
  const recreate = useRecreateTravelExpenseTransaction();
  const [missingTransaction, setMissingTransaction] = useState<string | null>(null);
  const formId = useId();
  const online = settings.data?.online.enabled ?? true;
  const editing = expense !== null;
  const busy = create.isPending || update.isPending;

  const [amountText, setAmountText] = useState(() =>
    expense === null ? '' : travelAmountText(expense.amountMinor, expense.currency),
  );
  const [currency, setCurrency] = useState<TravelCurrencyCode>(expense?.currency ?? 'BRL');
  const [day, setDay] = useState(expense?.day ?? today);
  const [category, setCategory] = useState(expense?.category ?? 'other');
  const [description, setDescription] = useState(expense?.description ?? '');
  const [accountId, setAccountId] = useState(expense?.accountId ?? trip.defaultAccountId ?? '');
  const [mode, setMode] = useState<RateMode>(() => {
    if (expense !== null) return expense.rateSource === 'manual' ? 'manual' : 'auto';
    return online ? 'auto' : 'manual';
  });
  const [manualText, setManualText] = useState(() =>
    expense !== null && expense.rateSource === 'manual' ? formatRate(expense.rateScaled) : '',
  );
  const [autoRate, setAutoRate] = useState<TravelRate | null>(null);
  const [errors, setErrors] = useState<DraftErrors>({});

  const activeMode: RateMode = online ? mode : 'manual';
  const amountMinor = travelAmountMinorFromText(amountText, currency);
  const manualRate = parseRateText(manualText);
  const rateScaled =
    currency === 'BRL'
      ? RATE_SCALE
      : activeMode === 'manual'
        ? manualRate
        : (autoRate?.rateScaled ?? null);
  const converted =
    amountMinor === null || rateScaled === null
      ? null
      : convertToBrlCents({ amountMinor, currency, rateScaled });

  const preview =
    amountMinor === null
      ? null
      : currency === 'BRL'
        ? formatTravelAmount(amountMinor, currency)
        : rateScaled === null || converted === null || !converted.ok
          ? null
          : t('travel.money.form.preview', {
              original: `${formatTravelAmount(amountMinor, currency)} a R$ ${formatRate(rateScaled)}`,
              brl: formatCurrency(converted.brlCents),
            });

  const accountItems = (accounts.data?.items ?? []).filter(
    (account) => account.archivedAt === null || account.id === expense?.accountId,
  );

  const validate = (): DraftErrors => {
    const found: DraftErrors = {};
    if (amountMinor === null) found.amount = t('travel.money.form.amountInvalid');
    if (!isFinanceDay(day)) found.day = t('travel.money.form.dayInvalid');
    if (description.trim().length === 0) {
      found.description = t('travel.money.form.descriptionRequired');
    }
    if (accountId.length === 0) found.account = t('travel.money.form.accountRequired');
    if (rateScaled === null) {
      found.rate =
        activeMode === 'manual'
          ? t('travel.money.rate.manualInvalid')
          : t('travel.money.rate.missing');
    }
    return found;
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    const base = {
      category,
      description: description.trim(),
      day,
      amountMinor: amountMinor ?? 0,
      currency,
      accountId,
    };
    const rateFields =
      currency === 'BRL'
        ? {}
        : activeMode === 'manual'
          ? { rateScaled: rateScaled ?? undefined, rateSource: 'manual' as const }
          : {};
    const updateRateFields =
      currency === 'BRL' || activeMode === 'manual' ? rateFields : { rateSource: 'api' as const };

    if (expense === null) {
      create.mutate(
        { tripId: trip.id, input: { ...base, ...rateFields } },
        {
          onSuccess: () => {
            toast({ tone: 'success', title: t('travel.money.form.created') });
            onOpenChange(false);
          },
          onError: (error) => {
            notifyError(error, t('travel.money.form.saveFailed'));
          },
        },
      );
      return;
    }

    update.mutate(
      {
        tripId: trip.id,
        expenseId: expense.id,
        input: { baseRevision: expense.revision, ...base, ...updateRateFields },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.money.form.saved') });
          onOpenChange(false);
        },
        onError: (error) => {
          if (isApiError(error) && error.status === 409 && error.message.includes('lançamento')) {
            setMissingTransaction(error.message);
            return;
          }
          notifyError(error, t('travel.money.form.saveFailed'));
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>
          {editing ? t('travel.money.form.editTitle') : t('travel.money.form.createTitle')}
        </DialogTitle>
        <DialogDescription>
          {editing
            ? t('travel.money.form.editDescription')
            : t('travel.money.form.createDescription')}
        </DialogDescription>
      </DialogHeader>

      {missingTransaction === null || expense === null ? null : (
        <div
          role="status"
          className="grid gap-2 rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-ink"
        >
          <p>
            <bdi>{missingTransaction}</bdi>
          </p>
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="max-sm:min-h-11"
              loading={recreate.isPending}
              onClick={() => {
                recreate.mutate(
                  { tripId: trip.id, expenseId: expense.id },
                  {
                    onSuccess: () => {
                      setMissingTransaction(null);
                      toast({
                        tone: 'success',
                        title: t('travel.money.expenses.recreated'),
                      });
                      onOpenChange(false);
                    },
                    onError: (error) => {
                      notifyError(error, t('travel.money.expenses.recreateFailed'));
                    },
                  },
                );
              }}
            >
              {t('travel.money.expenses.recreate')}
            </Button>
          </div>
        </div>
      )}

      <div className="grid max-h-[64vh] gap-4 overflow-y-auto pr-1">
        <Field
          label={t('travel.money.form.amount')}
          help={t('travel.money.form.amountHint')}
          error={errors.amount}
          required
        >
          <Input
            autoFocus
            inputMode="decimal"
            size="lg"
            className="text-xl tabular-nums"
            value={amountText}
            placeholder="0,00"
            disabled={busy}
            onChange={(event) => {
              setAmountText(event.target.value);
            }}
          />
        </Field>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('travel.money.form.currency')} required>
            <Select
              value={currency}
              disabled={busy}
              onChange={(event) => {
                setCurrency(event.target.value as TravelCurrencyCode);
              }}
            >
              {TRAVEL_CURRENCY_OPTIONS.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('travel.money.form.day')} error={errors.day} required>
            <Input
              type="date"
              max={today}
              value={day}
              disabled={busy}
              onChange={(event) => {
                setDay(event.target.value);
              }}
            />
          </Field>

          <Field label={t('travel.money.form.category')} required>
            <Select
              value={category}
              disabled={busy}
              onChange={(event) => {
                setCategory(event.target.value as TravelExpense['category']);
              }}
            >
              {TRAVEL_BUDGET_CATEGORIES.map((option) => (
                <option key={option} value={option}>
                  {budgetCategoryLabel(t, option)}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('travel.money.form.account')} error={errors.account} required>
            <Select
              value={accountId}
              disabled={busy || accounts.isPending}
              onChange={(event) => {
                setAccountId(event.target.value);
              }}
            >
              <option value="">{t('travel.money.form.accountRequired')}</option>
              {accountItems.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        <Field label={t('travel.money.form.descriptionField')} error={errors.description} required>
          <Input
            value={description}
            maxLength={200}
            dir="auto"
            placeholder={t('travel.money.form.descriptionPlaceholder')}
            disabled={busy}
            onChange={(event) => {
              setDescription(event.target.value);
            }}
          />
        </Field>

        <RateField
          currency={currency}
          day={day}
          online={online}
          mode={activeMode}
          manualText={manualText}
          manualError={errors.rate}
          onModeChange={setMode}
          onManualTextChange={setManualText}
          onRateChange={setAutoRate}
        />

        {preview === null ? null : (
          <p
            id={`${formId}-preview`}
            className="rounded-lg border border-line bg-surface-2 px-3 py-2 text-md text-ink tabular-nums"
          >
            <bdi>{preview}</bdi>
          </p>
        )}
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
        <Button type="submit" loading={busy}>
          {t('travel.money.form.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
