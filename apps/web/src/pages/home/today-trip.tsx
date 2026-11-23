import type { TravelOverviewReservation, TravelOverviewTrip, TravelPlace } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, useToast } from '@cupula/ui';
import { Plane } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useCreateTripFromTravelPlace } from '../../api/travel-place-hooks.ts';
import { useTravelOverview } from '../../api/travel-hooks.ts';
import {
  TRAVEL_STATUS_LABEL_KEY,
  formatTripRange,
  formatZonedClock,
  formatZonedDay,
} from '../travel/travel-format.ts';
import { tripCoverSrc } from '../travel/trip-cover.tsx';

const RING_RADIUS = 24;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function digitsOf(value: number): readonly string[] {
  return String(Math.max(0, Math.round(value))).match(/\d/g) ?? [];
}

function SplitFlap({ value }: { readonly value: number }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setReady(true);
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, []);

  return (
    <span className="inline-flex gap-1" aria-hidden="true">
      {digitsOf(value).map((digit, index) => (
        <span
          key={`${index}-${digit}`}
          className="relative grid h-12 w-[2.2rem] place-items-center overflow-hidden rounded-[7px] bg-[light-dark(var(--area-deep),var(--code))] text-[1.8rem] leading-none font-bold text-[light-dark(var(--area-soft),var(--ink))] tabular-nums shadow-1 perspective-[260px] @max-[380px]:h-12 @max-[380px]:w-[2rem] @max-[380px]:text-[1.5rem]"
        >
          <span className="absolute inset-0 grid place-items-center [clip-path:inset(50%_0_0_0)]">
            {digit}
          </span>
          <span
            className={
              'absolute inset-0 grid place-items-center [clip-path:inset(0_0_50%_0)] [backface-visibility:hidden] [transform-origin:50%_100%] motion-safe:transition-transform motion-safe:duration-[620ms] motion-safe:ease-[cubic-bezier(0.5,0.05,0.6,1)] ' +
              (index === 1 ? 'motion-safe:[transition-delay:100ms] ' : '') +
              (ready ? 'rotate-x-0' : '-rotate-x-[91deg]')
            }
          >
            {digit}
          </span>
          <span aria-hidden="true" className="absolute inset-x-0.5 top-1/2 h-px bg-ink-3/30" />
        </span>
      ))}
    </span>
  );
}

function ChecklistRing({
  name,
  checkedCount,
  itemCount,
}: {
  readonly name: string;
  readonly checkedCount: number;
  readonly itemCount: number;
}) {
  const t = useT();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      setReady(true);
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, []);
  const ratio = itemCount === 0 ? 0 : Math.min(1, checkedCount / itemCount);
  const offset = RING_LENGTH * (1 - ratio);

  return (
    <div className="flex shrink-0 items-center gap-2.5">
      <svg
        viewBox="0 0 56 56"
        role="img"
        aria-label={t('home.trip.checklistLabel', {
          name,
          checked: checkedCount,
          total: itemCount,
        })}
        className="size-12 -rotate-90 fill-none"
      >
        <circle cx="28" cy="28" r={RING_RADIUS} className="stroke-area-soft" strokeWidth="4.5" />
        <circle
          cx="28"
          cy="28"
          r={RING_RADIUS}
          strokeWidth="4.5"
          strokeLinecap="round"
          strokeDasharray={RING_LENGTH}
          strokeDashoffset={ready ? offset : RING_LENGTH}
          className="stroke-area-mid motion-safe:transition-[stroke-dashoffset] motion-safe:duration-[900ms] motion-safe:ease-soft"
        />
      </svg>
      <p aria-hidden="true" className="grid">
        <span className="text-2xs font-semibold tracking-[0.09em] text-ink-3 uppercase">
          {name}
        </span>
        <span className="text-sm font-medium whitespace-nowrap text-ink tabular-nums">
          {t('home.trip.checklistCount', { checked: checkedCount, total: itemCount })}
        </span>
      </p>
    </div>
  );
}

function Perforation() {
  return (
    <div aria-hidden="true" className="relative my-3.5 border-t-2 border-dashed border-line-strong">
      <span className="absolute -top-3 -left-3 size-6 rounded-full bg-paper" />
      <span className="absolute -top-3 -right-3 size-6 rounded-full bg-paper" />
    </div>
  );
}

function reservationWhen(reservation: TravelOverviewReservation): string {
  const day = formatZonedDay(reservation.startAt, reservation.timeZone);
  const [, month, date] = day.split('-');
  const clock = formatZonedClock(reservation.startAt, reservation.timeZone);
  return `${date ?? '--'}/${month ?? '--'} · ${clock}`;
}

function Route({ trip }: { readonly trip: TravelOverviewTrip }) {
  return (
    <div
      className={
        'grid items-end gap-x-2.5 ' +
        (trip.originCode === null
          ? trip.destinationCode === null
            ? 'grid-cols-[minmax(1.75rem,1fr)_auto]'
            : 'grid-cols-[minmax(1.75rem,1fr)_minmax(0,55%)]'
          : 'grid-cols-[auto_minmax(1.75rem,1fr)_minmax(0,50%)]')
      }
    >
      {trip.originCode === null ? null : (
        <span className="text-xl leading-none font-semibold tracking-[0.03em] text-ink-2">
          {trip.originCode}
        </span>
      )}
      <span aria-hidden="true" className="relative mb-0.5 h-13 self-end">
        <span className="absolute top-5 right-0 left-0 h-0.5 bg-[repeating-linear-gradient(90deg,var(--control)_0_5px,transparent_5px_11px)] opacity-85" />
        <span className="absolute top-5 left-1/2 grid size-4 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-surface text-area-deep shadow-[0_0_0_3px_var(--surface)]">
          <Plane aria-hidden="true" className="size-3.5 rotate-[10deg]" />
        </span>
      </span>
      <span className="grid min-w-0 justify-items-end gap-0.5 text-right">
        <span
          className={
            trip.destinationCode === null
              ? 'max-w-full font-display text-[clamp(1.9rem,9cqw,2.6rem)] leading-[1.02] font-semibold tracking-[-0.02em] break-words text-balance text-ink'
              : 'text-[clamp(2.9rem,15cqw,4.2rem)] leading-[0.78] font-semibold tracking-[-0.035em] text-ink'
          }
        >
          {trip.destinationCode ?? trip.name}
        </span>
        {trip.destinationCode === null ? null : (
          <span className="max-w-full truncate font-display text-sm leading-tight text-ink-2">
            {trip.name}
          </span>
        )}
      </span>
    </div>
  );
}

function BoardingPass({ trip }: { readonly trip: TravelOverviewTrip }) {
  const t = useT();
  const title = trip.dayNumber === null ? t('home.trip.labelNext') : t('home.trip.labelOngoing');

  return (
    <article
      role="region"
      aria-labelledby="inicio-viagem-titulo"
      data-area="travel"
      className="paper-grain @container relative isolate max-w-[460px] overflow-hidden rounded-[20px] border border-line bg-surface text-ink shadow-raised"
    >
      <div className="relative aspect-[480/170] min-h-28 overflow-hidden bg-surface">
        {trip.coverFileId === null ? null : (
          <img
            src={tripCoverSrc(trip.coverFileId)}
            alt={t('home.trip.coverAlt', { name: trip.name })}
            className="absolute inset-0 size-full object-cover [mask-image:linear-gradient(to_bottom,black_0_56%,transparent_100%)]"
          />
        )}
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-area-soft opacity-[0.68] [mask-image:linear-gradient(to_bottom,black_0_34%,transparent_97%)]"
        />
        <div className="absolute inset-x-5.5 top-4 @max-[380px]:inset-x-4 @max-[380px]:top-3.5 z-10 flex items-center justify-between gap-3">
          <h2
            id="inicio-viagem-titulo"
            className="inline-flex items-center gap-1.5 text-2xs font-bold tracking-[0.09em] text-area-deep uppercase"
          >
            <Plane aria-hidden="true" className="size-4" />
            {title}
          </h2>
          <span className="inline-flex items-center gap-1.5 text-2xs font-medium tracking-[0.06em] whitespace-nowrap text-area-deep uppercase">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {t(TRAVEL_STATUS_LABEL_KEY[trip.status])}
          </span>
        </div>
      </div>

      <div className="relative px-5.5 @max-[380px]:px-4 pt-3.5 pb-3">
        <Route trip={trip} />
        <p
          role="img"
          aria-label={
            trip.dayNumber === null
              ? t('home.trip.daysLeftLabel', {
                  count: trip.daysUntil ?? 0,
                  destination: trip.name,
                })
              : t('home.trip.dayLabel', { day: trip.dayNumber, total: trip.totalDays })
          }
          className="mt-3 flex items-center gap-2.5"
        >
          <span aria-hidden="true" className="font-display text-lg leading-none text-ink-2 italic">
            {trip.dayNumber === null
              ? t('home.trip.daysLead', { count: trip.daysUntil ?? 0 })
              : t('home.trip.dayLead')}
          </span>
          <SplitFlap value={trip.dayNumber ?? trip.daysUntil ?? 0} />
          <span aria-hidden="true" className="text-sm text-ink-3">
            {trip.dayNumber === null
              ? t('home.trip.daysUnit', { count: trip.daysUntil ?? 0 })
              : t('home.trip.dayOf', { total: trip.totalDays })}
          </span>
        </p>
      </div>

      <Perforation />

      <div className="flex items-center justify-between gap-3.5 px-5.5 @max-[380px]:px-4 pb-4">
        {trip.dayNumber === null ? (
          trip.nextReservation === null ? (
            <p className="text-sm text-ink-3">{t('home.trip.noReservation')}</p>
          ) : (
            <div className="grid min-w-0 gap-px">
              <span className="text-2xs font-bold tracking-[0.09em] text-ink-3 uppercase">
                {t('home.trip.nextReservation')}
              </span>
              <strong className="truncate font-display text-base font-semibold text-ink">
                <bdi>{trip.nextReservation.title}</bdi>
              </strong>
              <span className="text-sm text-ink-2 tabular-nums">
                {reservationWhen(trip.nextReservation)}
              </span>
            </div>
          )
        ) : (
          <div className="grid min-w-0 gap-px">
            <span className="text-2xs font-bold tracking-[0.09em] text-ink-3 uppercase">
              {t('home.trip.todayItinerary')}
            </span>
            {trip.todayItems.length === 0 ? (
              <p className="text-sm text-ink-3">{t('home.trip.noTodayItems')}</p>
            ) : (
              <ol aria-label={t('home.trip.todayItinerary')} className="grid gap-0.5">
                {trip.todayItems.map((item, index) => (
                  <li
                    key={`${index}-${item.title}`}
                    className="grid grid-cols-[2.9rem_minmax(0,1fr)] gap-2 text-sm text-ink-2"
                  >
                    <span className="text-ink-3 tabular-nums">{item.time ?? ''}</span>
                    <bdi className="truncate">{item.title}</bdi>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
        {trip.checklist === null ? null : (
          <ChecklistRing
            name={trip.checklist.name}
            checkedCount={trip.checklist.checkedCount}
            itemCount={trip.checklist.itemCount}
          />
        )}
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-line px-5.5 @max-[380px]:px-4 py-2.5">
        <p className="grid min-w-0 gap-px">
          <span className="truncate font-display text-sm text-ink">
            <bdi>{trip.name}</bdi>
          </span>
          {formatTripRange(trip.startDay, trip.endDay) === null ? null : (
            <span className="text-xs text-ink-3 tabular-nums">
              {formatTripRange(trip.startDay, trip.endDay)}
            </span>
          )}
        </p>
        <Link
          to={`/viagens/${encodeURIComponent(trip.tripId)}`}
          className="inline-flex items-center gap-1 rounded-sm px-0.5 py-1 text-xs font-medium whitespace-nowrap text-action-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          {t('home.trip.open')}
        </Link>
      </div>
    </article>
  );
}

function WishPass({ place }: { readonly place: TravelPlace }) {
  const t = useT();
  const navigate = useNavigate();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const plan = useCreateTripFromTravelPlace();
  const where = [place.city, place.country].filter((part) => part.trim().length > 0).join(', ');

  return (
    <article
      role="region"
      aria-labelledby="inicio-viagem-titulo"
      data-area="travel"
      className="paper-grain @container relative isolate max-w-[460px] overflow-hidden rounded-[20px] border border-line bg-surface text-ink shadow-raised"
    >
      <div className="relative aspect-[480/170] min-h-28 overflow-hidden bg-area-soft">
        <span
          aria-hidden="true"
          className="absolute inset-0 bg-area-soft opacity-[0.68] [mask-image:linear-gradient(to_bottom,black_0_34%,transparent_97%)]"
        />
        <div className="absolute inset-x-5.5 top-4 @max-[380px]:inset-x-4 @max-[380px]:top-3.5 z-10 flex items-center justify-between gap-3">
          <h2
            id="inicio-viagem-titulo"
            className="inline-flex items-center gap-1.5 text-2xs font-bold tracking-[0.09em] text-area-deep uppercase"
          >
            <Plane aria-hidden="true" className="size-4" />
            {t('home.trip.labelWish')}
          </h2>
          <span className="inline-flex items-center gap-1.5 text-2xs font-medium tracking-[0.06em] whitespace-nowrap text-area-deep uppercase">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {t('home.trip.wishState')}
          </span>
        </div>
      </div>

      <div className="relative px-5.5 @max-[380px]:px-4 pt-3.5 pb-3">
        <p className="grid gap-px">
          <span className="font-display text-lg leading-tight text-ink-2 italic">
            {t('home.trip.wishLead')}
          </span>
          <span className="max-w-full font-display text-[clamp(2.35rem,11cqw,3.05rem)] leading-[0.98] font-semibold tracking-[-0.02em] break-words text-balance text-ink">
            <bdi>{place.name}?</bdi>
          </span>
        </p>
        <p className="mt-1.5 text-sm text-ink-3">
          {where.length === 0 ? null : (
            <>
              <bdi>{where}</bdi>
              <span aria-hidden="true"> Â· </span>
            </>
          )}
          {t('home.trip.wishMeta')}
        </p>
        <span aria-hidden="true" className="relative mt-3 block h-7">
          <span className="absolute top-1/2 right-0 left-0 h-0.5 bg-[repeating-linear-gradient(90deg,var(--control)_0_5px,transparent_5px_11px)] opacity-85" />
          <span className="absolute top-1/2 left-[38%] grid size-4 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-surface text-area-deep shadow-[0_0_0_3px_var(--surface)]">
            <Plane aria-hidden="true" className="size-3.5 rotate-[10deg]" />
          </span>
          <span className="absolute top-1/2 right-0 size-2.5 -translate-y-1/2 rounded-full border-2 border-area-deep bg-surface" />
        </span>
      </div>

      <Perforation />

      <div className="flex flex-wrap items-center justify-between gap-3 px-5.5 @max-[380px]:px-4 pb-4">
        <div className="grid min-w-0 gap-px">
          <span className="text-2xs font-bold tracking-[0.09em] text-ink-3 uppercase">
            {t('home.trip.wishNoDate')}
          </span>
          <strong className="font-display text-base font-semibold text-ink">
            {t('home.trip.wishWhen')}
          </strong>
        </div>
        <Button
          size="sm"
          loading={plan.isPending}
          iconStart={<Plane aria-hidden="true" />}
          onClick={() => {
            plan.mutate(
              { id: place.id, input: {} },
              {
                onSuccess: (trip) => {
                  toast({ tone: 'success', title: t('home.trip.planned') });
                  void navigate(`/viagens/${encodeURIComponent(trip.id)}`);
                },
                onError: (error) => {
                  notifyError(error, t('home.trip.planFailed'));
                },
              },
            );
          }}
        >
          {t('home.trip.planTrip')}
        </Button>
      </div>

      <div className="flex items-center justify-between gap-3 border-t border-line px-5.5 @max-[380px]:px-4 py-2.5">
        <p className="grid min-w-0 gap-px">
          <span className="truncate font-display text-sm text-ink">
            <bdi>{where.length === 0 ? place.name : where}</bdi>
          </span>
          <span className="text-xs text-ink-3">{t('home.trip.wishFooter')}</span>
        </p>
      </div>
    </article>
  );
}

export function TodayTrip() {
  const overview = useTravelOverview();
  const data = overview.data;
  if (data === undefined) return null;
  const trip = data.current ?? data.next;
  if (trip !== null) return <BoardingPass trip={trip} />;
  if (data.wish !== null) return <WishPass place={data.wish} />;
  return null;
}
