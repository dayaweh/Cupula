import type {
  TravelReservation,
  TravelReservationStatus,
  TravelTripDetail,
} from '@cupula/contracts';
import { formatCurrency, TIME_ZONE } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  IconButton,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { BadgeCheck, MoreHorizontal, Pencil, Plus, RefreshCw, Trash2, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  travelKeys,
  useRemoveTravelReservation,
  useSetTravelReservationPaid,
  useTravelExpenses,
  useTravelReservations,
  useUpdateTravelExpense,
} from '../../api/travel-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ReservationDialog } from './reservation-dialog.tsx';
import { ReservationPaidDialog } from './reservation-paid.tsx';
import { RESERVATION_TYPE_ICON } from './trip-itinerary.tsx';
import {
  formatDayShort,
  formatTravelAmount,
  formatZonedClock,
  formatZonedDay,
  reservationTypeLabel,
} from './travel-format.ts';

const STATUS_KEY = {
  pending: 'travel.reservation.statusPending',
  confirmed: 'travel.reservation.statusConfirmed',
  cancelled: 'travel.reservation.statusCancelled',
} as const satisfies Record<TravelReservationStatus, string>;

const STATUS_TONE = {
  pending: 'warning',
  confirmed: 'success',
  cancelled: 'neutral',
} as const satisfies Record<TravelReservationStatus, 'warning' | 'success' | 'neutral'>;

async function undoReservationDelete(reservationId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_reservation_delete' &&
      item.entityId === reservationId &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

interface ReservationRowProps {
  readonly trip: TravelTripDetail;
  readonly reservation: TravelReservation;
  readonly canEdit: boolean;
  readonly onEdit: (id: string) => void;
  readonly onPay: (id: string) => void;
}

function ReservationRow({ trip, reservation, canEdit, onEdit, onPay }: ReservationRowProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const setPaid = useSetTravelReservationPaid();
  const remove = useRemoveTravelReservation();
  const expenses = useTravelExpenses(trip.id);
  const updateExpense = useUpdateTravelExpense();
  const [deleting, setDeleting] = useState(false);
  const Icon = RESERVATION_TYPE_ICON[reservation.type];
  const linkedExpense =
    reservation.paidExpenseId === null
      ? undefined
      : (expenses.data?.pages ?? [])
          .flatMap((page) => page.items)
          .find((item) => item.id === reservation.paidExpenseId);
  const updatable =
    linkedExpense !== undefined &&
    reservation.amountMinor !== null &&
    reservation.currency !== null &&
    (linkedExpense.amountMinor !== reservation.amountMinor ||
      linkedExpense.currency !== reservation.currency);

  const updateFromReservation = () => {
    if (linkedExpense === undefined || reservation.amountMinor === null) return;
    updateExpense.mutate(
      {
        tripId: trip.id,
        expenseId: linkedExpense.id,
        input: {
          baseRevision: linkedExpense.revision,
          amountMinor: reservation.amountMinor,
          currency: reservation.currency ?? linkedExpense.currency,
        },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.reservation.expenseUpdated') });
        },
        onError: (error) => {
          notifyError(error, t('travel.reservation.updateExpenseFailed'));
        },
      },
    );
  };

  const unmark = () => {
    setPaid.mutate(
      {
        tripId: trip.id,
        reservationId: reservation.id,
        input: { paid: false, baseRevision: reservation.revision },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.reservation.paidUndone') });
        },
        onError: (error) => {
          notifyError(error, t('travel.reservation.unmarkFailed'));
        },
      },
    );
  };

  const confirmDelete = () => {
    remove.mutate(
      { tripId: trip.id, reservationId: reservation.id },
      {
        onSuccess: () => {
          setDeleting(false);
          toast({
            tone: 'neutral',
            title: t('travel.reservation.deleted'),
            description: reservation.title,
            action: {
              label: t('travel.reservation.undo'),
              altText: t('travel.reservation.undoAlt', { title: reservation.title }),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoReservationDelete(reservation.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('travel.reservation.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: travelKeys.reservations(trip.id) });
                    await client.invalidateQueries({ queryKey: travelKeys.detail(trip.id) });
                    toast({ tone: 'success', title: t('travel.reservation.undone') });
                  } catch (error) {
                    notifyError(error, t('travel.reservation.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.reservation.deleteFailed'));
        },
      },
    );
  };

  return (
    <li className="min-w-0">
      <article
        aria-label={reservation.title}
        className="grid min-w-0 gap-2 rounded-xl border border-line bg-surface p-card"
      >
        <div className="flex min-w-0 items-start gap-3">
          <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-area-deep" />
          <div className="grid min-w-0 flex-1 gap-0.5">
            <p className="text-md font-medium break-words text-ink">
              <bdi>{reservation.title}</bdi>
            </p>
            <p className="text-sm text-ink-2">
              {reservationTypeLabel(t, reservation.type)}
              {reservation.place === null ? null : (
                <>
                  {' · '}
                  <bdi>{reservation.place}</bdi>
                </>
              )}
            </p>
            <p className="text-sm text-ink-2 tabular-nums">
              <bdi>{formatDayShort(formatZonedDay(reservation.startAt, TIME_ZONE))}</bdi>
              {' · '}
              {t('travel.reservation.userTime', {
                time: formatZonedClock(reservation.startAt, TIME_ZONE),
              })}
            </p>
            <p className="text-sm text-ink-3 tabular-nums">
              {t('travel.reservation.localTime', {
                time: formatZonedClock(reservation.startAt, reservation.timeZone),
              })}
            </p>
          </div>
          {canEdit ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <IconButton
                  label={t('travel.itinerary.itemMenu', { title: reservation.title })}
                  className="max-sm:min-h-11 max-sm:min-w-11"
                >
                  <MoreHorizontal aria-hidden="true" />
                </IconButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => {
                    onEdit(reservation.id);
                  }}
                >
                  <Pencil aria-hidden="true" />
                  {t('travel.reservation.editTitle')}
                </DropdownMenuItem>
                <DropdownMenuItem
                  disabled={setPaid.isPending}
                  onSelect={() => {
                    if (reservation.paid) unmark();
                    else onPay(reservation.id);
                  }}
                >
                  {reservation.paid ? (
                    <Undo2 aria-hidden="true" />
                  ) : (
                    <BadgeCheck aria-hidden="true" />
                  )}
                  {reservation.paid
                    ? t('travel.reservation.unmarkPaid')
                    : t('travel.reservation.markPaid')}
                </DropdownMenuItem>
                {updatable ? (
                  <DropdownMenuItem
                    disabled={updateExpense.isPending}
                    onSelect={updateFromReservation}
                  >
                    <RefreshCw aria-hidden="true" />
                    {t('travel.reservation.updateExpense')}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  tone="danger"
                  onSelect={() => {
                    setDeleting(true);
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  {t('travel.reservation.delete')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[reservation.status]} size="sm">
            {t(STATUS_KEY[reservation.status])}
          </Badge>
          {reservation.paid ? (
            <Badge tone="success" size="sm">
              <BadgeCheck aria-hidden="true" />
              {t('travel.reservation.paid')}
            </Badge>
          ) : (
            <Badge tone="outline" size="sm">
              {t('travel.reservation.unpaid')}
            </Badge>
          )}
          {reservation.amountMinor === null || reservation.currency === null ? null : (
            <span className="text-sm text-ink-2 tabular-nums">
              {formatTravelAmount(reservation.amountMinor, reservation.currency)}
              {reservation.currency === 'BRL' || reservation.amountBrlCents === null
                ? null
                : ` · ${formatCurrency(reservation.amountBrlCents)}`}
            </span>
          )}
          {reservation.paidExpenseId === null ? null : (
            <Link
              to={`/viagens/${encodeURIComponent(trip.id)}?aba=orcamento&gasto=${encodeURIComponent(reservation.paidExpenseId)}`}
              className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
            >
              {t('travel.reservation.expenseLink')}
            </Link>
          )}
          {reservation.confirmationCode === null ? null : (
            <span className="text-sm text-ink-3">
              <bdi>{reservation.confirmationCode}</bdi>
            </span>
          )}
        </div>
      </article>

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('travel.reservation.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('travel.reservation.deleteDescription', { title: reservation.title })}</bdi>
          </AlertDialogDescription>
          {reservation.paid ? (
            <p className="text-sm text-warning-ink">{t('travel.reservation.deletePaidWarning')}</p>
          ) : null}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('travel.reservation.delete')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

export interface TripReservationsProps {
  readonly trip: TravelTripDetail;
}

export function TripReservations({ trip }: TripReservationsProps) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const list = useTravelReservations(trip.id);
  const [creating, setCreating] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(() => params.get('reserva'));
  const [payingId, setPayingId] = useState<string | null>(null);
  const canEdit = trip.myRole === null || trip.myRole !== 'viewer';
  const reservations = list.data?.items ?? [];
  const editing = reservations.find((item) => item.id === editingId);
  const paying = reservations.find((item) => item.id === payingId);

  const closeEditor = () => {
    setEditingId(null);
    setParams(
      (current) => {
        if (!current.has('reserva')) return current;
        const next = new URLSearchParams(current);
        next.delete('reserva');
        return next;
      },
      { replace: true },
    );
  };

  const groups = new Map<string, TravelReservation[]>();
  for (const reservation of reservations) {
    const day = formatZonedDay(reservation.startAt, TIME_ZONE);
    const group = groups.get(day);
    if (group === undefined) groups.set(day, [reservation]);
    else group.push(reservation);
  }

  if (list.isPending) {
    return <LoadingRows label={t('travel.reservation.loading')} rows={4} />;
  }

  if (list.isError) {
    return (
      <LoadError
        title={t('travel.reservation.errorTitle')}
        error={list.error}
        onRetry={() => {
          void list.refetch();
        }}
      />
    );
  }

  return (
    <section aria-label={t('travel.reservation.title')} className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-xl leading-snug font-medium text-ink">
          {t('travel.reservation.title')}
        </h2>
        {canEdit ? (
          <Button
            iconStart={<Plus aria-hidden="true" />}
            className="max-sm:min-h-11"
            onClick={() => {
              setCreating(true);
            }}
          >
            {t('travel.reservation.add')}
          </Button>
        ) : null}
      </div>

      {reservations.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('travel.reservation.empty')}
          description={t('travel.reservation.emptyDescription')}
        />
      ) : (
        <div className="grid gap-5">
          {[...groups.entries()].map(([day, items]) => (
            <section key={day} aria-label={formatDayShort(day)} className="grid gap-2">
              <h3 className="font-display text-lg leading-snug font-medium text-ink">
                <bdi>{formatDayShort(day)}</bdi>
              </h3>
              <ul className="grid gap-2">
                {items.map((reservation) => (
                  <ReservationRow
                    key={reservation.id}
                    trip={trip}
                    reservation={reservation}
                    canEdit={canEdit}
                    onEdit={setEditingId}
                    onPay={setPayingId}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      {creating ? <ReservationDialog open onOpenChange={setCreating} trip={trip} /> : null}
      {editing === undefined ? null : (
        <ReservationDialog
          open
          onOpenChange={(open) => {
            if (!open) closeEditor();
          }}
          trip={trip}
          reservation={editing}
        />
      )}
      {paying === undefined ? null : (
        <ReservationPaidDialog
          open
          onOpenChange={(open) => {
            if (!open) setPayingId(null);
          }}
          trip={trip}
          reservation={paying}
        />
      )}
    </section>
  );
}
