import {
  TRAVEL_CURRENCIES,
  convertToBrlCents,
  travelCurrencyInfo,
  travelReservationCreateInputSchema,
  travelReservationUpdateInputSchema,
  TRAVEL_RESERVATION_STATUSES,
  TRAVEL_RESERVATION_TYPES,
  type TravelCurrencyCode,
  type TravelReservation,
  type TravelReservationStatus,
  type TravelReservationType,
  type TravelTripDetail,
} from '@cupula/contracts';
import { formatCurrency, TIME_ZONE } from '@cupula/i18n';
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
  Textarea,
  useToast,
} from '@cupula/ui';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreateTravelReservation,
  useTravelRate,
  useUpdateTravelReservation,
} from '../../api/travel-hooks.ts';
import {
  parseZonedDateTimeInput,
  TimezoneSelect,
  zonedDateTimeInputValue,
} from '../calendar/timezone-select.tsx';
import { ReservationAttachment } from './reservation-attachment.tsx';
import {
  formatDayShort,
  formatRate,
  formatZonedDay,
  reservationTypeLabel,
} from './travel-format.ts';

type FormErrors = Readonly<Record<string, string>>;

const STATUS_KEY = {
  pending: 'travel.reservation.statusPending',
  confirmed: 'travel.reservation.statusConfirmed',
  cancelled: 'travel.reservation.statusCancelled',
} as const satisfies Record<TravelReservationStatus, string>;

function issuesToErrors(issues: readonly { path: PropertyKey[]; message: string }[]): FormErrors {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    if (errors[key] === undefined) errors[key] = issue.message;
  }
  return errors;
}

function amountText(amountMinor: number | null, currency: string): string {
  if (amountMinor === null) return '';
  const info = travelCurrencyInfo(currency);
  const minorUnits = info?.minorUnits ?? 2;
  return (amountMinor / 10 ** minorUnits).toFixed(minorUnits).replace('.', ',');
}

function parseAmount(text: string, currency: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const normalized = trimmed.includes(',') ? trimmed.replace(/\./g, '').replace(',', '.') : trimmed;
  const value = Number(normalized);
  if (!Number.isFinite(value) || value <= 0) return null;
  const info = travelCurrencyInfo(currency);
  const minorUnits = info?.minorUnits ?? 2;
  return Math.round(value * 10 ** minorUnits);
}

function initialStartAt(trip: TravelTripDetail, reservation?: TravelReservation): number {
  if (reservation !== undefined) return reservation.startAt;
  const fallback = `${trip.startDay ?? formatZonedDay(Date.now(), trip.timeZone)}T09:00`;
  return parseZonedDateTimeInput(fallback, trip.timeZone) ?? Date.now();
}

export interface ReservationDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly trip: TravelTripDetail;
  readonly reservation?: TravelReservation;
}

export function ReservationDialog({
  open,
  onOpenChange,
  trip,
  reservation,
}: ReservationDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateTravelReservation();
  const update = useUpdateTravelReservation();
  const start = initialStartAt(trip, reservation);
  const [type, setType] = useState<TravelReservationType>(reservation?.type ?? 'flight');
  const [title, setTitle] = useState(reservation?.title ?? '');
  const [timeZone, setTimeZone] = useState(reservation?.timeZone ?? trip.timeZone);
  const [startText, setStartText] = useState(
    zonedDateTimeInputValue(start, reservation?.timeZone ?? trip.timeZone),
  );
  const [endText, setEndText] = useState(
    zonedDateTimeInputValue(
      reservation?.endAt ?? start + 2 * 3_600_000,
      reservation?.timeZone ?? trip.timeZone,
    ),
  );
  const [place, setPlace] = useState(reservation?.place ?? '');
  const [confirmationCode, setConfirmationCode] = useState(reservation?.confirmationCode ?? '');
  const [amount, setAmount] = useState(
    amountText(reservation?.amountMinor ?? null, reservation?.currency ?? 'BRL'),
  );
  const [currency, setCurrency] = useState<TravelCurrencyCode>(reservation?.currency ?? 'BRL');
  const [status, setStatus] = useState<TravelReservationStatus>(reservation?.status ?? 'pending');
  const [note, setNote] = useState(reservation?.note ?? '');
  const [airline, setAirline] = useState(reservation?.flight?.airline ?? '');
  const [flightNumber, setFlightNumber] = useState(reservation?.flight?.number ?? '');
  const [origin, setOrigin] = useState(reservation?.flight?.origin ?? '');
  const [destination, setDestination] = useState(reservation?.flight?.destination ?? '');
  const [address, setAddress] = useState(reservation?.stay?.address ?? '');
  const [checkIn, setCheckIn] = useState(reservation?.stay?.checkIn ?? '');
  const [checkOut, setCheckOut] = useState(reservation?.stay?.checkOut ?? '');
  const [errors, setErrors] = useState<FormErrors>({});
  const [fallbackRateDay] = useState(() => formatZonedDay(Date.now(), timeZone));
  const pending = create.isPending || update.isPending;

  const startAt = parseZonedDateTimeInput(startText, timeZone);
  const endAt = parseZonedDateTimeInput(endText, timeZone);
  const rateDay = startAt === null ? fallbackRateDay : formatZonedDay(startAt, timeZone);
  const rate = useTravelRate(
    { currency, day: rateDay },
    currency !== 'BRL' && amount.trim() !== '',
  );
  const amountMinor = parseAmount(amount, currency);
  const converted =
    amountMinor === null || rate.data === undefined
      ? null
      : convertToBrlCents({ amountMinor, currency, rateScaled: rate.data.rateScaled });

  const buildCommon = () => ({
    type,
    title,
    startAt: startAt ?? 0,
    endAt: endAt ?? 0,
    timeZone,
    place: place === '' ? null : place,
    confirmationCode: confirmationCode === '' ? null : confirmationCode,
    amountMinor,
    currency: amountMinor === null ? null : currency,
    status,
    note: note === '' ? null : note,
    ...(type === 'flight'
      ? {
          airline: airline === '' ? null : airline,
          flightNumber: flightNumber === '' ? null : flightNumber,
          origin: origin === '' ? null : origin,
          destination: destination === '' ? null : destination,
        }
      : {}),
    ...(type === 'stay'
      ? {
          address: address === '' ? null : address,
          checkIn: checkIn === '' ? null : checkIn,
          checkOut: checkOut === '' ? null : checkOut,
        }
      : {}),
  });

  const submit = () => {
    if (pending) return;
    if (startAt === null || endAt === null) {
      setErrors({ startAt: t('travel.reservation.invalidTime') });
      return;
    }
    if (amount.trim() !== '' && amountMinor === null) {
      setErrors({ amountMinor: t('travel.reservation.invalidAmount') });
      return;
    }
    if (reservation === undefined) {
      const parsed = travelReservationCreateInputSchema.safeParse(buildCommon());
      if (!parsed.success) {
        setErrors(issuesToErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      create.mutate(
        { tripId: trip.id, input: parsed.data },
        {
          onSuccess: (saved) => {
            toast({
              tone: 'success',
              title: t('travel.reservation.created'),
              description: saved.title,
            });
            onOpenChange(false);
          },
          onError: (error) => {
            notifyError(error, t('travel.reservation.saveFailed'));
          },
        },
      );
      return;
    }
    const parsed = travelReservationUpdateInputSchema.safeParse({
      ...buildCommon(),
      baseRevision: reservation.revision,
    });
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    update.mutate(
      { tripId: trip.id, reservationId: reservation.id, input: parsed.data },
      {
        onSuccess: (saved) => {
          toast({
            tone: 'success',
            title: t('travel.reservation.saved'),
            description: saved.title,
          });
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('travel.reservation.saveFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:h-dvh max-sm:max-h-[100dvh] max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-lg:[&_button]:min-h-11"
      >
        <DialogHeader>
          <DialogTitle>
            {reservation === undefined
              ? t('travel.reservation.createTitle')
              : t('travel.reservation.editTitle')}
          </DialogTitle>
          <DialogDescription>
            {reservation === undefined
              ? t('travel.reservation.createDescription')
              : t('travel.reservation.editDescription')}
          </DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('travel.reservation.type')} required>
              <Select
                value={type}
                onChange={(event) => {
                  setType(event.target.value as TravelReservationType);
                }}
              >
                {TRAVEL_RESERVATION_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {reservationTypeLabel(t, option)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field
              label={t('travel.reservation.status')}
              help={t('travel.reservation.confirmNote')}
            >
              <Select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value as TravelReservationStatus);
                }}
              >
                {TRAVEL_RESERVATION_STATUSES.map((option) => (
                  <option key={option} value={option}>
                    {t(STATUS_KEY[option])}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label={t('travel.reservation.titleField')} error={errors['title']} required>
            <Input
              value={title}
              maxLength={200}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('travel.reservation.start')} error={errors['startAt']} required>
              <Input
                type="datetime-local"
                value={startText}
                onChange={(event) => {
                  setStartText(event.target.value);
                }}
              />
            </Field>
            <Field label={t('travel.reservation.end')} error={errors['endAt']} required>
              <Input
                type="datetime-local"
                value={endText}
                onChange={(event) => {
                  setEndText(event.target.value);
                }}
              />
            </Field>
          </div>

          <TimezoneSelect
            value={timeZone}
            onChange={setTimeZone}
            systemTimeZone={TIME_ZONE}
            label={t('travel.reservation.timeZone')}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('travel.reservation.place')}>
              <Input
                value={place}
                maxLength={200}
                onChange={(event) => {
                  setPlace(event.target.value);
                }}
              />
            </Field>
            <Field label={t('travel.reservation.confirmationCode')}>
              <Input
                value={confirmationCode}
                maxLength={60}
                onChange={(event) => {
                  setConfirmationCode(event.target.value);
                }}
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('travel.reservation.amount')} error={errors['amountMinor']}>
              <Input
                inputMode="decimal"
                value={amount}
                onChange={(event) => {
                  setAmount(event.target.value);
                }}
              />
            </Field>
            <Field label={t('travel.reservation.currency')}>
              <Select
                value={currency}
                onChange={(event) => {
                  setCurrency(event.target.value as TravelCurrencyCode);
                }}
              >
                {TRAVEL_CURRENCIES.map((option) => (
                  <option key={option.code} value={option.code}>
                    {option.code} — {option.symbol}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {currency === 'BRL' || amount.trim() === '' ? null : (
            <div className="grid gap-1 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm">
              <p className="font-medium text-ink">{t('travel.reservation.rate')}</p>
              {rate.isError ? (
                <p className="text-ink-3">{t('travel.reservation.rateMissing')}</p>
              ) : rate.data === undefined ? (
                <p className="text-ink-3">{t('common.loading')}</p>
              ) : (
                <>
                  <p className="text-ink-2 tabular-nums">
                    {t('travel.reservation.rateValue', {
                      currency,
                      rate: formatRate(rate.data.rateScaled),
                    })}
                  </p>
                  {rate.data.stale ? (
                    <p className="text-warning-ink">
                      {t('travel.reservation.rateStale', {
                        day: formatDayShort(rate.data.day),
                      })}
                    </p>
                  ) : null}
                </>
              )}
              {converted !== null && converted.ok ? (
                <p className="font-medium text-ink tabular-nums">
                  {t('travel.reservation.converted', {
                    value: formatCurrency(converted.brlCents),
                  })}
                </p>
              ) : null}
              <p className="text-ink-3">{t('travel.reservation.rateHelp')}</p>
            </div>
          )}

          {type !== 'flight' ? null : (
            <fieldset className="grid gap-3 rounded-lg border border-line bg-surface-2 p-3">
              <legend className="px-1 text-md font-medium text-ink">
                {reservationTypeLabel(t, 'flight')}
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('travel.reservation.airline')}>
                  <Input
                    value={airline}
                    maxLength={120}
                    onChange={(event) => {
                      setAirline(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('travel.reservation.flightNumber')}>
                  <Input
                    value={flightNumber}
                    maxLength={20}
                    onChange={(event) => {
                      setFlightNumber(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('travel.reservation.origin')}>
                  <Input
                    value={origin}
                    maxLength={80}
                    onChange={(event) => {
                      setOrigin(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('travel.reservation.destination')}>
                  <Input
                    value={destination}
                    maxLength={80}
                    onChange={(event) => {
                      setDestination(event.target.value);
                    }}
                  />
                </Field>
              </div>
            </fieldset>
          )}

          {type !== 'stay' ? null : (
            <fieldset className="grid gap-3 rounded-lg border border-line bg-surface-2 p-3">
              <legend className="px-1 text-md font-medium text-ink">
                {reservationTypeLabel(t, 'stay')}
              </legend>
              <Field label={t('travel.reservation.address')}>
                <Input
                  value={address}
                  maxLength={300}
                  onChange={(event) => {
                    setAddress(event.target.value);
                  }}
                />
              </Field>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={t('travel.reservation.checkIn')}>
                  <Input
                    value={checkIn}
                    maxLength={20}
                    onChange={(event) => {
                      setCheckIn(event.target.value);
                    }}
                  />
                </Field>
                <Field label={t('travel.reservation.checkOut')}>
                  <Input
                    value={checkOut}
                    maxLength={20}
                    onChange={(event) => {
                      setCheckOut(event.target.value);
                    }}
                  />
                </Field>
              </div>
            </fieldset>
          )}

          <Field label={t('travel.reservation.note')}>
            <Textarea
              value={note}
              maxLength={1000}
              size="sm"
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </Field>

          {errors['form'] === undefined ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {errors['form']}
            </p>
          )}

          {reservation === undefined ? null : (
            <ReservationAttachment tripId={trip.id} reservation={reservation} canEdit />
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="max-sm:min-h-11" loading={pending}>
              {reservation === undefined
                ? t('travel.reservation.createTitle')
                : t('travel.reservation.editTitle')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
