import {
  FINANCE_PAYMENT_METHODS,
  LIMITS,
  fileMetaSchema,
  type FinancePaymentMethod,
  type FinanceTransaction,
  type FinanceTransactionCreateInput,
  type FinanceTransactionKind,
  type FinanceTransactionUpdateInput,
} from '@cupula/contracts';
import { t as translate } from '@cupula/i18n';
import { formatCurrency, formatDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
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
  Textarea,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Paperclip,
  Plane,
  Plus,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { API_PREFIX, ApiError, REQUEST_HEADER } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import {
  financeKeys,
  useCreateFinanceTransaction,
  useFinanceAccounts,
  useFinanceCategories,
  useUpdateFinanceTransaction,
} from '../../api/finance-hooks.ts';
import { usePage } from '../../api/notes-hooks.ts';
import { NotePickerDialog, type NoteTarget } from '../calendar/note-picker.tsx';
import { categoryLabels, categoryOptions, type CategoryOption } from './finance-categories.ts';
import { isFinanceDay, dayInstant, useTodayKey } from './finance-format.ts';
import {
  QUICK_TRANSACTION_KINDS,
  paymentMethodLabel,
  transactionKindLabel,
} from './finance-labels.ts';
import {
  REMEMBERED_ACCOUNT_KEY,
  readRemembered,
  remember,
  rememberedCategoryKey,
} from './finance-remember.ts';
import { formatBrlInput, parseBrl } from './money-input.ts';
import { formatRate, formatTravelAmount } from '../travel/travel-format.ts';
import { TransactionScopeDialog } from './transaction-scope-dialog.tsx';
import { TransactionTags } from './transaction-tags.tsx';

export interface TransactionFormProps {
  readonly open: boolean;
  readonly transaction: FinanceTransaction | null;
  readonly onOpenChange: (open: boolean) => void;
}

interface Draft {
  readonly kind: FinanceTransactionKind;
  readonly amountText: string;
  readonly day: string;
  readonly accountId: string;
  readonly transferAccountId: string;
  readonly categoryId: string;
  readonly description: string;
  readonly note: string;
  readonly paymentMethod: FinancePaymentMethod | '';
  readonly installmentCount: string;
  readonly pageId: string;
  readonly tagIds: readonly string[];
  readonly files: readonly File[];
}

interface DraftErrors {
  amount?: string;
  day?: string;
  account?: string;
  transfer?: string;
  category?: string;
  installments?: string;
}

async function uploadTransactionAttachment(transactionId: string, file: File): Promise<void> {
  const form = new FormData();
  form.append('file', file, file.name);
  form.append('transactionId', transactionId);

  let response: Response;
  try {
    response = await fetch(`${API_PREFIX}/files`, {
      method: 'POST',
      body: form,
      headers: { Accept: 'application/json', [REQUEST_HEADER]: '1' },
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    throw new ApiError({
      code: 'network_error',
      message: translate('errors.network'),
      status: 0,
    });
  }

  if (!response.ok) {
    throw new ApiError({
      code: 'internal_error',
      message: translate('errors.generic'),
      status: response.status,
    });
  }

  const data: unknown = await response.json().catch(() => undefined);
  if (!fileMetaSchema.safeParse(data).success) {
    throw new ApiError({
      code: 'invalid_response',
      message: translate('errors.invalidResponse'),
      status: response.status,
    });
  }
}

const kindIcon = (kind: FinanceTransactionKind) =>
  kind === 'income' ? (
    <ArrowUpRight aria-hidden="true" />
  ) : kind === 'transfer' ? (
    <ArrowLeftRight aria-hidden="true" />
  ) : (
    <ArrowDownRight aria-hidden="true" />
  );

function draftOf(transaction: FinanceTransaction | null, today: string): Draft {
  if (transaction === null) {
    return {
      kind: 'expense',
      amountText: '',
      day: today,
      accountId: '',
      transferAccountId: '',
      categoryId: '',
      description: '',
      note: '',
      paymentMethod: '',
      installmentCount: '',
      pageId: '',
      tagIds: [],
      files: [],
    };
  }
  return {
    kind: transaction.kind,
    amountText: formatBrlInput(
      transaction.kind === 'adjustment'
        ? transaction.amountCents
        : Math.abs(transaction.amountCents),
    ),
    day: transaction.day,
    accountId: transaction.accountId,
    transferAccountId: transaction.transferAccountId ?? '',
    categoryId: transaction.categoryId ?? '',
    description: transaction.description,
    note: transaction.note ?? '',
    paymentMethod: transaction.paymentMethod ?? '',
    installmentCount: '',
    pageId: transaction.pageId ?? '',
    tagIds: [...transaction.tagIds],
    files: [],
  };
}

export function TransactionForm({ open, transaction, onOpenChange }: TransactionFormProps) {
  const t = useT();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-sm:mt-auto max-sm:max-h-[92vh] max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        {transaction !== null && transaction.travel !== undefined && transaction.travel !== null ? (
          <TravelTransactionBody
            transaction={transaction}
            travel={transaction.travel}
            onOpenChange={onOpenChange}
          />
        ) : (
          <TransactionFormBody
            key={transaction === null ? 'novo' : `${transaction.id}:${transaction.revision}`}
            transaction={transaction}
            onOpenChange={onOpenChange}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface TravelTransactionBodyProps {
  readonly transaction: FinanceTransaction;
  readonly travel: NonNullable<FinanceTransaction['travel']>;
  readonly onOpenChange: (open: boolean) => void;
}

function TravelTransactionBody({ transaction, travel, onOpenChange }: TravelTransactionBodyProps) {
  const t = useT();
  const tripHref = `/viagens/${travel.tripId}?aba=orcamento&gasto=${travel.expenseId}`;
  const badge = t('finance.transactions.list.travelBadge', { trip: travel.tripName });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('finance.transactions.form.travelTitle')}</DialogTitle>
        <DialogDescription>{t('finance.transactions.form.travelDescription')}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4">
        <p>
          <Link to={tripHref} aria-label={badge}>
            <Badge tone="area" shape="pill">
              <Plane aria-hidden="true" />
              {badge}
            </Badge>
          </Link>
        </p>

        <dl className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">
              {t('finance.transactions.form.travelDate')}
            </dt>
            <dd className="text-md text-ink">{formatDate(dayInstant(transaction.day))}</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">
              {t('finance.transactions.form.travelAmount')}
            </dt>
            <dd className="text-md text-ink tabular-nums">
              {formatCurrency(transaction.amountCents)}
            </dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">
              {t('finance.transactions.form.travelDescriptionField')}
            </dt>
            <dd className="text-md text-ink">
              <bdi>{transaction.description}</bdi>
            </dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">
              {t('finance.transactions.form.travelOriginal')}
            </dt>
            <dd className="text-md text-ink tabular-nums">
              <bdi>
                {formatTravelAmount(travel.amountMinor, travel.currency)} a R${' '}
                {formatRate(travel.rateScaled)}
              </bdi>
            </dd>
          </div>
        </dl>

        {transaction.note === null || transaction.note.length === 0 ? null : (
          <div className="grid gap-0.5">
            <p className="text-xs text-ink-3 uppercase">
              {t('finance.transactions.form.travelNote')}
            </p>
            <p className="text-md text-ink-2">
              <bdi>{transaction.note}</bdi>
            </p>
          </div>
        )}
      </div>

      <DialogFooter>
        <Button
          variant="secondary"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button asChild>
          <Link to={tripHref}>{t('finance.transactions.form.travelEdit')}</Link>
        </Button>
      </DialogFooter>
    </>
  );
}

interface TransactionFormBodyProps {
  readonly transaction: FinanceTransaction | null;
  readonly onOpenChange: (open: boolean) => void;
}

function TransactionFormBody({ transaction, onOpenChange }: TransactionFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const accounts = useFinanceAccounts(true);
  const categories = useFinanceCategories();
  const create = useCreateFinanceTransaction();
  const update = useUpdateFinanceTransaction();
  const today = useTodayKey();

  const editing = transaction !== null;
  const [draft, setDraft] = useState<Draft>(() => {
    const base = draftOf(transaction, today);
    if (transaction !== null) return base;
    const remembered = readRemembered(rememberedCategoryKey('expense'));
    return remembered === null ? base : { ...base, categoryId: remembered };
  });
  const [errors, setErrors] = useState<DraftErrors>({});
  const [expanded, setExpanded] = useState(editing);
  const [submitting, setSubmitting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedTitle, setPickedTitle] = useState<string | null>(null);
  const [pendingUpdate, setPendingUpdate] = useState<FinanceTransactionUpdateInput | null>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const amountRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const page = usePage(draft.pageId);

  const accountItems = accounts.data?.items ?? [];
  const categoryItems = categories.data?.items ?? [];
  const labels = categoryLabels(categoryItems);
  const selectableAccounts = accountItems.filter(
    (account) => account.archivedAt === null || account.id === transaction?.accountId,
  );
  const defaultAccountId = useMemo(() => {
    const remembered = readRemembered(REMEMBERED_ACCOUNT_KEY);
    const candidate =
      selectableAccounts.find((account) => account.id === remembered) ??
      selectableAccounts.find((account) => account.kind !== 'credit_card') ??
      selectableAccounts[0];
    return candidate?.id ?? '';
  }, [selectableAccounts]);
  const accountId = draft.accountId.length > 0 ? draft.accountId : defaultAccountId;
  const selectedAccount = accountItems.find((account) => account.id === accountId);
  const adjustment = draft.kind === 'adjustment';
  const needsCategory = draft.kind === 'income' || draft.kind === 'expense';
  const installmentAllowed =
    !editing && draft.kind === 'expense' && selectedAccount?.kind === 'credit_card';
  const pageTitle = pickedTitle ?? page.data?.title ?? null;
  const busy = submitting || create.isPending || update.isPending;

  const patch = (next: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...next }));
  };

  const categoriesFor = (kind: FinanceTransactionKind): CategoryOption[] =>
    kind === 'income' || kind === 'expense' ? categoryOptions(categoryItems, kind) : [];

  const changeKind = (kind: FinanceTransactionKind) => {
    const remembered = readRemembered(
      rememberedCategoryKey(kind === 'income' ? 'income' : 'expense'),
    );
    const available = new Set(categoriesFor(kind).map((option) => option.id));
    const categoryId =
      kind === 'income' || kind === 'expense'
        ? remembered !== null && available.has(remembered)
          ? remembered
          : ''
        : '';
    patch({ kind, categoryId, transferAccountId: '' });
  };

  const addFiles = (files: FileList | null) => {
    if (files === null) return;
    const chosen = Array.from(files);
    const room = LIMITS.financeAttachmentsPerTransaction - draft.files.length;
    const next = [...draft.files, ...chosen].slice(0, LIMITS.financeAttachmentsPerTransaction);
    if (chosen.length > room) {
      toast({ tone: 'warning', title: t('finance.transactions.form.attachmentsLimit') });
    }
    patch({ files: next });
  };

  const removeFile = (index: number) => {
    patch({ files: draft.files.filter((_, position) => position !== index) });
  };

  const amountCents =
    draft.amountText.trim().length === 0
      ? null
      : parseBrl(draft.amountText, { allowNegative: adjustment });

  const validate = (): DraftErrors => {
    const found: DraftErrors = {};
    if (draft.amountText.trim().length === 0) {
      found.amount = t('finance.transactions.form.amountRequired');
    } else if (amountCents === null) {
      found.amount = t('finance.transactions.form.invalidValue');
    }
    if (!isFinanceDay(draft.day)) found.day = t('finance.transactions.form.dayRequired');
    if (accountId.length === 0) found.account = t('finance.transactions.form.accountRequired');
    if (draft.kind === 'transfer') {
      if (draft.transferAccountId.length === 0) {
        found.transfer = t('finance.transactions.form.transferRequired');
      } else if (draft.transferAccountId === accountId) {
        found.transfer = t('finance.transactions.form.transferSame');
      }
    }
    if (needsCategory) {
      const known = new Set(categoriesFor(draft.kind).map((option) => option.id));
      if (draft.categoryId.length === 0 || !known.has(draft.categoryId)) {
        found.category = t('finance.transactions.form.categoryRequired');
      }
    }
    if (installmentAllowed && draft.installmentCount.length > 0) {
      const count = Number(draft.installmentCount);
      if (!Number.isInteger(count) || count < 2 || count > LIMITS.financeInstallments) {
        found.installments = t('finance.transactions.form.installmentsInvalid', {
          max: LIMITS.financeInstallments,
        });
      }
    }
    return found;
  };

  const buildBase = () => {
    const cents = amountCents ?? 0;
    const description =
      draft.description.trim().length === 0
        ? (labels.get(draft.categoryId) ?? transactionKindLabel(draft.kind, t))
        : draft.description.trim();
    const installmentCount =
      installmentAllowed && draft.installmentCount.length > 0
        ? Number(draft.installmentCount)
        : null;
    return {
      kind: draft.kind,
      day: draft.day,
      amountCents: adjustment ? cents : Math.abs(cents),
      accountId,
      transferAccountId: draft.kind === 'transfer' ? draft.transferAccountId : null,
      categoryId: needsCategory ? draft.categoryId : null,
      description,
      note: draft.note.trim().length === 0 ? null : draft.note,
      paymentMethod: draft.paymentMethod === '' ? null : draft.paymentMethod,
      tagIds: [...draft.tagIds],
      pageId: draft.pageId.length === 0 ? null : draft.pageId,
      installmentCount,
    };
  };

  const afterCreate = async (created: FinanceTransaction, files: readonly File[]) => {
    if (files.length > 0) {
      let failed = 0;
      for (const file of files) {
        try {
          await uploadTransactionAttachment(created.id, file);
        } catch {
          failed += 1;
        }
      }
      await client.invalidateQueries({ queryKey: financeKeys.all });
      if (failed > 0) {
        toast({ tone: 'warning', title: t('finance.transactions.form.attachmentsFailed') });
      }
    }
    toast({ tone: 'success', title: t('finance.transactions.form.created') });
    setDraft((current) => ({
      ...current,
      amountText: '',
      description: '',
      note: '',
      paymentMethod: '',
      installmentCount: '',
      pageId: '',
      tagIds: [],
      files: [],
    }));
    setPickedTitle(null);
    setErrors({});
    amountRef.current?.focus();
  };

  const persistCreate = async (): Promise<void> => {
    const base = buildBase();
    const input: FinanceTransactionCreateInput = {
      kind: base.kind,
      day: base.day,
      amountCents: base.amountCents,
      accountId: base.accountId,
      transferAccountId: base.transferAccountId,
      categoryId: base.categoryId,
      description: base.description,
      note: base.note,
      paymentMethod: base.paymentMethod,
      installmentCount: base.installmentCount,
      tagIds: base.tagIds,
      pageId: base.pageId,
    };
    const created = await create.mutateAsync(input);
    remember(REMEMBERED_ACCOUNT_KEY, created.accountId);
    if (created.categoryId !== null) {
      remember(
        rememberedCategoryKey(created.kind === 'income' ? 'income' : 'expense'),
        created.categoryId,
      );
    }
    await afterCreate(created, draft.files);
  };

  const persistUpdate = async (
    input: FinanceTransactionUpdateInput,
    scope: 'one' | 'following',
  ): Promise<void> => {
    if (transaction === null) return;
    const saved = await update.mutateAsync({ id: transaction.id, input, scope });
    toast({ tone: 'success', title: t('finance.transactions.form.saved') });
    remember(REMEMBERED_ACCOUNT_KEY, saved.accountId);
    onOpenChange(false);
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSubmitting(true);
    const run = async (): Promise<void> => {
      try {
        if (transaction === null) {
          await persistCreate();
          return;
        }
        const base = buildBase();
        const input: FinanceTransactionUpdateInput = {
          baseRevision: transaction.revision,
          kind: base.kind,
          day: base.day,
          amountCents: base.amountCents,
          accountId: base.accountId,
          transferAccountId: base.transferAccountId,
          categoryId: base.categoryId,
          description: base.description,
          note: base.note,
          paymentMethod: base.paymentMethod,
          tagIds: base.tagIds,
          pageId: base.pageId,
        };
        if (transaction.installmentGroupId === null) {
          await persistUpdate(input, 'one');
          return;
        }
        setPendingUpdate(input);
        setScopeOpen(true);
      } catch (error) {
        notifyError(error, t('finance.transactions.form.saveFailed'));
      } finally {
        setSubmitting(false);
      }
    };
    void run();
  };

  const chooseScope = (scope: 'one' | 'following') => {
    setScopeOpen(false);
    const input = pendingUpdate;
    setPendingUpdate(null);
    if (input === null) return;
    setSubmitting(true);
    void persistUpdate(input, scope)
      .catch((error: unknown) => {
        notifyError(error, t('finance.transactions.form.saveFailed'));
      })
      .finally(() => {
        setSubmitting(false);
      });
  };

  const choosePage = (target: NoteTarget) => {
    setPickedTitle(target.title);
    patch({ pageId: target.id });
    setPickerOpen(false);
  };

  const installmentsHint = installmentAllowed
    ? t('finance.transactions.form.installmentsHint', { max: LIMITS.financeInstallments })
    : t('finance.transactions.form.installmentsCardOnly');

  return (
    <>
      <form noValidate onSubmit={submit} className="grid gap-4">
        <DialogHeader>
          <DialogTitle>
            {editing
              ? t('finance.transactions.form.editTitle')
              : t('finance.transactions.form.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? t('finance.transactions.form.editDescription')
              : t('finance.transactions.form.createDescription')}
          </DialogDescription>
        </DialogHeader>

        <div className="grid max-h-[64vh] gap-4 overflow-y-auto pr-1">
          <Field
            label={t('finance.transactions.form.amount')}
            help={t('finance.transactions.form.amountHint')}
            error={errors.amount}
            required
          >
            <Input
              ref={amountRef}
              autoFocus
              inputMode="decimal"
              size="lg"
              className="text-xl tabular-nums"
              value={draft.amountText}
              placeholder={t('finance.transactions.form.amountPlaceholder')}
              disabled={busy}
              onChange={(event) => {
                patch({ amountText: event.target.value });
                setErrors((current) => {
                  const next = { ...current };
                  delete next.amount;
                  return next;
                });
              }}
            />
          </Field>

          <fieldset className="grid min-w-0 gap-1.5">
            <legend className="mb-1 text-md font-medium text-ink">
              {t('finance.transactions.form.type')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {QUICK_TRANSACTION_KINDS.map((kind) => (
                <Button
                  key={kind}
                  size="sm"
                  variant={draft.kind === kind ? 'primary' : 'secondary'}
                  aria-pressed={draft.kind === kind}
                  disabled={busy}
                  iconStart={kindIcon(kind)}
                  onClick={() => {
                    changeKind(kind);
                  }}
                >
                  {transactionKindLabel(kind, t)}
                </Button>
              ))}
              {transaction !== null && transaction.kind === 'adjustment' ? (
                <Button
                  size="sm"
                  variant="secondary"
                  aria-pressed
                  disabled
                  iconStart={kindIcon('adjustment')}
                >
                  {transactionKindLabel('adjustment', t)}
                </Button>
              ) : null}
            </div>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('finance.transactions.form.account')} error={errors.account} required>
              <Select
                value={accountId}
                disabled={busy || accounts.isPending}
                onChange={(event) => {
                  patch({ accountId: event.target.value, transferAccountId: '' });
                }}
              >
                <option value="">{t('finance.transactions.form.accountPlaceholder')}</option>
                {selectableAccounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </Field>

            {draft.kind === 'transfer' ? (
              <Field
                label={t('finance.transactions.form.transferAccount')}
                error={errors.transfer}
                required
              >
                <Select
                  value={draft.transferAccountId}
                  disabled={busy || accounts.isPending}
                  onChange={(event) => {
                    patch({ transferAccountId: event.target.value });
                  }}
                >
                  <option value="">{t('finance.transactions.form.transferPlaceholder')}</option>
                  {selectableAccounts
                    .filter((account) => account.id !== accountId)
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name}
                      </option>
                    ))}
                </Select>
              </Field>
            ) : needsCategory ? (
              <Field
                label={t('finance.transactions.form.category')}
                error={errors.category}
                required
              >
                <Select
                  value={draft.categoryId}
                  disabled={busy || categories.isPending}
                  onChange={(event) => {
                    patch({ categoryId: event.target.value });
                  }}
                >
                  <option value="">{t('finance.transactions.form.categoryPlaceholder')}</option>
                  {categoriesFor(draft.kind).map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.parentName === null
                        ? option.name
                        : `${option.parentName} › ${option.name}`}
                    </option>
                  ))}
                </Select>
              </Field>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('finance.transactions.form.day')} error={errors.day} required>
              <Input
                type="date"
                value={draft.day}
                disabled={busy}
                onChange={(event) => {
                  patch({ day: event.target.value });
                }}
              />
            </Field>
            <Field
              label={t('finance.transactions.form.descriptionField')}
              hint={t('finance.transactions.form.optional')}
              help={t('finance.transactions.form.descriptionHint')}
            >
              <Input
                value={draft.description}
                maxLength={LIMITS.financeDescription}
                dir="auto"
                placeholder={t('finance.transactions.form.descriptionPlaceholder')}
                disabled={busy}
                onChange={(event) => {
                  patch({ description: event.target.value });
                }}
              />
            </Field>
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="justify-self-start"
            aria-expanded={expanded}
            iconEnd={
              expanded ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />
            }
            onClick={() => {
              setExpanded((current) => !current);
            }}
          >
            {expanded
              ? t('finance.transactions.form.hideOptions')
              : t('finance.transactions.form.moreOptions')}
          </Button>

          {expanded ? (
            <div className="grid gap-4 rounded-lg border border-line bg-surface-2 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('finance.transactions.form.paymentMethod')}>
                  <Select
                    value={draft.paymentMethod}
                    disabled={busy}
                    onChange={(event) => {
                      const value = event.target.value;
                      const method = FINANCE_PAYMENT_METHODS.find((item) => item === value);
                      patch({ paymentMethod: method ?? '' });
                    }}
                  >
                    <option value="">{t('finance.transactions.form.paymentNone')}</option>
                    {FINANCE_PAYMENT_METHODS.map((method) => (
                      <option key={method} value={method}>
                        {paymentMethodLabel(method, t)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label={t('finance.transactions.form.installments')}
                  help={installmentsHint}
                  error={errors.installments}
                >
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={2}
                    max={LIMITS.financeInstallments}
                    value={draft.installmentCount}
                    placeholder={t('finance.transactions.form.installmentsPlaceholder')}
                    disabled={busy || !installmentAllowed}
                    onChange={(event) => {
                      patch({ installmentCount: event.target.value });
                    }}
                  />
                </Field>
              </div>

              <Field
                label={t('finance.transactions.form.note')}
                hint={t('finance.transactions.form.noteHint', { max: LIMITS.financeNote })}
              >
                <Textarea
                  rows={3}
                  value={draft.note}
                  maxLength={LIMITS.financeNote}
                  dir="auto"
                  placeholder={t('finance.transactions.form.notePlaceholder')}
                  disabled={busy}
                  onChange={(event) => {
                    patch({ note: event.target.value });
                  }}
                />
              </Field>

              <div className="grid gap-2">
                <p className="text-md font-medium text-ink">
                  {t('finance.transactions.form.tags')}
                </p>
                <TransactionTags
                  value={draft.tagIds}
                  disabled={busy}
                  onChange={(next) => {
                    patch({ tagIds: next });
                  }}
                />
              </div>

              <div className="grid gap-2">
                <p className="text-md font-medium text-ink">
                  {t('finance.transactions.form.attachments')}
                </p>
                <p className="text-sm text-ink-3">
                  {t('finance.transactions.form.attachmentsHint', {
                    max: LIMITS.financeAttachmentsPerTransaction,
                  })}
                </p>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  aria-label={t('finance.transactions.form.chooseFiles')}
                  className="sr-only"
                  onChange={(event) => {
                    addFiles(event.target.files);
                    event.target.value = '';
                  }}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    iconStart={<Paperclip aria-hidden="true" />}
                    disabled={busy || draft.files.length >= LIMITS.financeAttachmentsPerTransaction}
                    onClick={() => {
                      fileRef.current?.click();
                    }}
                  >
                    {t('finance.transactions.form.chooseFiles')}
                  </Button>
                  {draft.files.length > 0 ? (
                    <span className="text-sm text-ink-3">
                      {t('finance.transactions.form.attachmentsPending')}
                    </span>
                  ) : null}
                </div>
                {draft.files.length === 0 ? null : (
                  <ul className="grid gap-1">
                    {draft.files.map((file, index) => (
                      <li
                        key={`${file.name}:${String(index)}`}
                        className="flex min-w-0 items-center gap-2 text-sm text-ink-2"
                      >
                        <span className="min-w-0 flex-1 truncate">
                          <bdi>{file.name}</bdi>
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          aria-label={t('finance.transactions.form.removeFile', {
                            name: file.name,
                          })}
                          disabled={busy}
                          onClick={() => {
                            removeFile(index);
                          }}
                        >
                          <X aria-hidden="true" />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="grid gap-2 rounded-lg border border-line bg-surface p-3">
                <p className="text-md font-medium text-ink">
                  {t('finance.transactions.form.linkedNote')}
                </p>
                {draft.pageId.length === 0 ? (
                  <p className="text-sm text-ink-3">
                    {t('finance.transactions.form.linkedNoteHint')}
                  </p>
                ) : (
                  <p className="min-w-0 text-sm text-ink-2">
                    <bdi>{pageTitle ?? t('finance.transactions.form.noteLinked')}</bdi>
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => {
                      setPickerOpen(true);
                    }}
                  >
                    {draft.pageId.length === 0
                      ? t('finance.transactions.form.pickNote')
                      : t('finance.transactions.form.changeNote')}
                  </Button>
                  {draft.pageId.length === 0 ? null : (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => {
                        setPickedTitle(null);
                        patch({ pageId: '' });
                      }}
                    >
                      {t('finance.transactions.form.removeNote')}
                    </Button>
                  )}
                </div>
              </div>
            </div>
          ) : null}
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
          <Button
            type="submit"
            loading={submitting}
            disabled={busy}
            iconStart={editing ? undefined : <Plus aria-hidden="true" />}
          >
            {editing ? t('common.save') : t('finance.transactions.form.save')}
          </Button>
        </DialogFooter>

        {editing ? null : (
          <p className="-mt-1 text-sm text-ink-3">{t('finance.transactions.form.keepOpenHint')}</p>
        )}
      </form>

      {pickerOpen ? <NotePickerDialog onOpenChange={setPickerOpen} onSelect={choosePage} /> : null}

      <TransactionScopeDialog
        open={scopeOpen}
        description={t('finance.transactions.scope.editDescription', {
          description: transaction?.description ?? '',
        })}
        onOpenChange={(open) => {
          setScopeOpen(open);
          if (!open) setPendingUpdate(null);
        }}
        onChoose={chooseScope}
      />
    </>
  );
}
