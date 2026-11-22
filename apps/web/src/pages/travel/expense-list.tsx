import type { TravelExpense, TravelTripDetail } from '@cupula/contracts';
import { formatCurrency } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Percent, Plane, Plus, Trash2 } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useFinanceAccounts } from '../../api/finance-hooks.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  useRemoveTravelExpense,
  useSetTravelExpenseRate,
  useTravelExpenses,
} from '../../api/travel-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { budgetCategoryLabel } from './budget-category-row.tsx';
import { ExpenseForm } from './expense-form.tsx';
import { parseRateText } from './rate-field.tsx';
import { formatRate, formatTravelAmount, formatTripDay } from './travel-format.ts';

async function undoTravelExpenseDelete(expenseId: string): Promise<boolean> {
  const page = await listActivity(undefined, 30);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_expense_delete' &&
      item.entityId === expenseId &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

interface EditorState {
  readonly expense: TravelExpense | null;
}

export interface ExpenseListProps {
  readonly trip: TravelTripDetail;
}

export function ExpenseList({ trip }: ExpenseListProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const expenses = useTravelExpenses(trip.id);
  const accounts = useFinanceAccounts(true);
  const remove = useRemoveTravelExpense();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [deleting, setDeleting] = useState<TravelExpense | null>(null);
  const [rateTarget, setRateTarget] = useState<TravelExpense | null>(null);

  const accountNames = new Map(
    (accounts.data?.items ?? []).map((account) => [account.id, account.name]),
  );
  const items = (expenses.data?.pages ?? []).flatMap((page) => page.items);
  const canEdit = trip.myRole === null || trip.myRole !== 'viewer';

  const confirmDelete = () => {
    if (deleting === null) return;
    const target = deleting;
    remove.mutate(
      { tripId: trip.id, expenseId: target.id },
      {
        onSuccess: () => {
          setDeleting(null);
          toast({
            tone: 'neutral',
            title: t('travel.money.expenses.remove.removed'),
            action: {
              label: t('travel.money.expenses.remove.undo'),
              altText: t('travel.money.expenses.remove.undoAlt', {
                description: target.description,
              }),
              onClick: () => {
                void (async () => {
                  try {
                    const restored = await undoTravelExpenseDelete(target.id);
                    if (!restored) {
                      toast({
                        tone: 'danger',
                        title: t('travel.money.expenses.remove.undoFailed'),
                      });
                      return;
                    }
                    await client.invalidateQueries();
                    toast({ tone: 'success', title: t('travel.money.expenses.remove.undone') });
                  } catch (error) {
                    notifyError(error, t('travel.money.expenses.remove.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.money.expenses.remove.removeFailed'));
        },
      },
    );
  };

  return (
    <section
      aria-label={t('travel.money.expenses.title')}
      className="grid min-w-0 gap-3 rounded-xl border border-line bg-surface p-card"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-display text-lg font-medium text-ink">
          {t('travel.money.expenses.title')}
        </h3>
        {canEdit ? (
          <Button
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Plus aria-hidden="true" />}
            onClick={() => {
              setEditor({ expense: null });
            }}
          >
            {t('travel.money.expenses.new')}
          </Button>
        ) : null}
      </div>

      {expenses.isPending ? (
        <LoadingRows label={t('travel.money.expenses.loading')} rows={3} />
      ) : expenses.isError ? (
        <LoadError
          title={t('travel.money.expenses.errorTitle')}
          error={expenses.error}
          onRetry={() => {
            void expenses.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('travel.money.expenses.emptyTitle')}
          description={t('travel.money.expenses.emptyDescription')}
        />
      ) : (
        <ul
          className="grid min-w-0 divide-y divide-line"
          aria-label={t('travel.money.expenses.title')}
        >
          {items.map((expense) => (
            <ExpenseRow
              key={expense.id}
              expense={expense}
              tripId={trip.id}
              accountName={accountNames.get(expense.accountId) ?? null}
              canEdit={canEdit}
              onEdit={() => {
                setEditor({ expense });
              }}
              onRate={() => {
                setRateTarget(expense);
              }}
              onDelete={() => {
                setDeleting(expense);
              }}
            />
          ))}
        </ul>
      )}

      {expenses.hasNextPage ? (
        <div className="justify-self-center">
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            loading={expenses.isFetchingNextPage}
            onClick={() => {
              void expenses.fetchNextPage();
            }}
          >
            {t('travel.money.expenses.loadMore')}
          </Button>
        </div>
      ) : null}

      <ExpenseForm
        open={editor !== null}
        trip={trip}
        expense={editor?.expense ?? null}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('travel.money.expenses.remove.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>
              {t('travel.money.expenses.remove.description', {
                description: deleting?.description ?? '',
              })}
            </bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('travel.money.expenses.remove.confirm')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      {rateTarget === null ? null : (
        <RateDialog
          tripId={trip.id}
          expense={rateTarget}
          onOpenChange={(open) => {
            if (!open) setRateTarget(null);
          }}
        />
      )}
    </section>
  );
}

interface ExpenseRowProps {
  readonly expense: TravelExpense;
  readonly tripId: string;
  readonly accountName: string | null;
  readonly canEdit: boolean;
  readonly onEdit: () => void;
  readonly onRate: () => void;
  readonly onDelete: () => void;
}

function ExpenseRow({
  expense,
  tripId,
  accountName,
  canEdit,
  onEdit,
  onRate,
  onDelete,
}: ExpenseRowProps) {
  const t = useT();
  const original = `${formatTravelAmount(expense.amountMinor, expense.currency)} a R$ ${formatRate(expense.rateScaled)}`;
  const payer =
    expense.paidByName === 'Você'
      ? t('travel.money.expenses.paidByYou')
      : t('travel.money.expenses.paidBy', { name: expense.paidByName });

  return (
    <li className="grid min-w-0 gap-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="grid min-w-0 gap-1">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <p className="min-w-0 text-md font-medium break-words text-ink">
              <bdi>{expense.description}</bdi>
            </p>
            {expense.rateSource === 'manual' ? (
              <Badge tone="warning" size="sm">
                {t('travel.money.expenses.rateManual')}
              </Badge>
            ) : null}
            {expense.reservationId === null ? null : (
              <Link
                to={`/viagens/${tripId}?aba=reservas&reserva=${encodeURIComponent(expense.reservationId)}`}
                aria-label={t('travel.money.expenses.openReservation', {
                  description: expense.description,
                })}
              >
                <Badge tone="info" size="sm">
                  <Plane aria-hidden="true" />
                  {t('travel.money.expenses.reservationBadge')}
                </Badge>
              </Link>
            )}
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-3">
            <span className="tabular-nums">{formatTripDay(expense.day)}</span>
            <span aria-hidden="true">·</span>
            <span>{budgetCategoryLabel(t, expense.category)}</span>
            {accountName === null ? null : (
              <>
                <span aria-hidden="true">·</span>
                <span className="min-w-0 break-words">
                  <bdi>{accountName}</bdi>
                </span>
              </>
            )}
          </p>
          <p className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
            <span className="tabular-nums">
              <bdi>{original}</bdi>
            </span>
            <span aria-hidden="true">·</span>
            <span>{payer}</span>
          </p>
        </div>
        <p className="text-lg font-medium text-ink tabular-nums">
          {formatCurrency(expense.brlCents)}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {expense.transactionId === null ? null : (
          <Link
            to={`/financas/lancamentos?lancamento=${encodeURIComponent(expense.transactionId)}`}
            aria-label={t('travel.money.expenses.financeLinkLabel', {
              description: expense.description,
            })}
            className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
          >
            {t('travel.money.expenses.financeLink')}
          </Link>
        )}
        {canEdit ? (
          <>
            <Button size="sm" variant="ghost" className="max-sm:min-h-11" onClick={onEdit}>
              {t('travel.money.expenses.edit', { description: expense.description })}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="max-sm:min-h-11"
              aria-label={t('travel.money.expenses.correctRate', {
                description: expense.description,
              })}
              onClick={onRate}
            >
              <Percent aria-hidden="true" />
              {t('travel.money.expenses.rateFix')}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-danger-ink max-sm:min-h-11"
              aria-label={t('travel.money.expenses.delete', { description: expense.description })}
              onClick={onDelete}
            >
              <Trash2 aria-hidden="true" />
              {t('common.delete')}
            </Button>
          </>
        ) : null}
      </div>
    </li>
  );
}

interface RateDialogProps {
  readonly tripId: string;
  readonly expense: TravelExpense;
  readonly onOpenChange: (open: boolean) => void;
}

function RateDialog({ tripId, expense, onOpenChange }: RateDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const save = useSetTravelExpenseRate();
  const [text, setText] = useState(() => formatRate(expense.rateScaled));
  const [error, setError] = useState<string | null>(null);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const rateScaled = parseRateText(text);
    if (rateScaled === null) {
      setError(t('travel.money.expenses.rateDialog.invalid'));
      return;
    }
    setError(null);
    save.mutate(
      { tripId, expenseId: expense.id, input: { rateScaled, baseRevision: expense.revision } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.money.expenses.rateDialog.saved') });
          onOpenChange(false);
        },
        onError: (cause) => {
          notifyError(cause, t('travel.money.expenses.rateDialog.saveFailed'));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        onOpenChange(open);
      }}
    >
      <DialogContent closeLabel={t('common.close')} className="max-lg:[&_button]:min-h-11">
        <form noValidate onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('travel.money.expenses.rateDialog.title')}</DialogTitle>
            <DialogDescription>
              {t('travel.money.expenses.rateDialog.description')}
            </DialogDescription>
          </DialogHeader>

          <Field
            label={t('travel.money.expenses.rateDialog.field', { currency: expense.currency })}
            error={error ?? undefined}
            required
          >
            <Input
              inputMode="decimal"
              autoFocus
              value={text}
              className="tabular-nums"
              onChange={(event) => {
                setText(event.target.value);
              }}
            />
          </Field>

          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={save.isPending}>
              {t('travel.money.expenses.rateDialog.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
