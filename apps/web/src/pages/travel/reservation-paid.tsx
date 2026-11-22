import type { TravelReservation, TravelTripDetail } from '@cupula/contracts';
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
  Select,
  useToast,
} from '@cupula/ui';
import { useState } from 'react';
import { useFinanceAccounts } from '../../api/finance-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useSetTravelReservationPaid } from '../../api/travel-hooks.ts';
import { formatTravelAmount } from './travel-format.ts';

export interface ReservationPaidDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly trip: TravelTripDetail;
  readonly reservation: TravelReservation;
}

export function ReservationPaidDialog({
  open,
  onOpenChange,
  trip,
  reservation,
}: ReservationPaidDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const accounts = useFinanceAccounts();
  const setPaid = useSetTravelReservationPaid();
  const accountItems = (accounts.data?.items ?? []).filter((item) => item.archivedAt === null);
  const [chosenAccountId, setChosenAccountId] = useState(() => trip.defaultAccountId ?? '');
  const accountId = accountItems.some((item) => item.id === chosenAccountId)
    ? chosenAccountId
    : (accountItems[0]?.id ?? '');
  const account = accountItems.find((item) => item.id === accountId);
  const hasAmount = reservation.amountMinor !== null && reservation.currency !== null;

  const confirm = () => {
    if (!hasAmount || setPaid.isPending) return;
    setPaid.mutate(
      {
        tripId: trip.id,
        reservationId: reservation.id,
        input: {
          paid: true,
          baseRevision: reservation.revision,
          ...(accountId === '' ? {} : { accountId }),
        },
      },
      {
        onSuccess: (updated) => {
          onOpenChange(false);
          toast({
            tone: 'success',
            title: t('travel.reservation.paidDone'),
            description: updated.title,
            action: {
              label: t('travel.reservation.paidUndo'),
              altText: t('travel.reservation.paidUndo'),
              onClick: () => {
                setPaid.mutate(
                  {
                    tripId: trip.id,
                    reservationId: reservation.id,
                    input: { paid: false, baseRevision: updated.revision },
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
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.reservation.paidFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="md">
        <DialogHeader>
          <DialogTitle>{t('travel.reservation.paidTitle')}</DialogTitle>
          <DialogDescription>
            <bdi>
              {t('travel.reservation.paidDescription', {
                account: account?.name ?? t('travel.form.noAccount'),
              })}
            </bdi>
          </DialogDescription>
        </DialogHeader>

        <dl className="grid gap-2 text-md">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="text-sm text-ink-3">{t('travel.reservation.amount')}</dt>
            <dd className="text-ink tabular-nums">
              {reservation.amountMinor === null || reservation.currency === null
                ? t('travel.reservation.invalidAmount')
                : formatTravelAmount(reservation.amountMinor, reservation.currency)}
            </dd>
          </div>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <dt className="text-sm text-ink-3">{t('travel.reservation.convertedLabel')}</dt>
            <dd className="font-medium text-ink tabular-nums">
              {reservation.amountBrlCents === null
                ? '—'
                : formatCurrency(reservation.amountBrlCents)}
            </dd>
          </div>
        </dl>

        {hasAmount ? null : (
          <p
            role="status"
            className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-ink"
          >
            {t('travel.reservation.invalidAmount')}
          </p>
        )}

        <Field
          label={t('travel.reservation.paidAccount')}
          help={t('travel.reservation.paidAccountHelp')}
          required
        >
          <Select
            value={accountId}
            disabled={setPaid.isPending || accounts.isPending || accountItems.length === 0}
            onChange={(event) => {
              setChosenAccountId(event.target.value);
            }}
          >
            {accountItems.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>

        {accountId === '' ? (
          <p
            role="status"
            className="rounded-md bg-warning-soft px-3 py-2 text-sm text-warning-ink"
          >
            {t('travel.reservation.paidNoAccount')}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            className="max-sm:min-h-11"
            loading={setPaid.isPending}
            disabled={!hasAmount || accountId === ''}
            onClick={confirm}
          >
            {t('travel.reservation.paidConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
