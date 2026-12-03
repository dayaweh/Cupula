import type { TravelTrip } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Card } from '@cupula/ui';
import { useId, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import {
  TRAVEL_STATUS_TONE,
  formatDayShort,
  formatTripRange,
  formatZonedDay,
  travelStatusLabel,
} from './travel-format.ts';
import { TripCover } from './trip-cover.tsx';

const RING_RADIUS = 14;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function ChecklistRing({ trip }: { readonly trip: TravelTrip }) {
  const t = useT();
  const checklist = trip.checklist;
  if (checklist === null) return null;
  const label = t('travel.list.checklistProgress', {
    name: checklist.name,
    checked: checklist.checkedCount,
    total: checklist.itemCount,
  });
  const ratio = checklist.itemCount === 0 ? 0 : checklist.checkedCount / checklist.itemCount;
  return (
    <div className="flex items-center gap-2">
      <svg
        viewBox="0 0 36 36"
        className="size-9 shrink-0 text-area"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={checklist.itemCount}
        aria-valuenow={checklist.checkedCount}
        aria-valuetext={t('travel.list.checklistProgress', {
          name: checklist.name,
          checked: checklist.checkedCount,
          total: checklist.itemCount,
        })}
      >
        <circle
          cx="18"
          cy="18"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="3"
          className="stroke-line-strong"
        />
        <circle
          cx="18"
          cy="18"
          r={RING_RADIUS}
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
          strokeDasharray={`${String(RING_CIRCUMFERENCE)} ${String(RING_CIRCUMFERENCE)}`}
          strokeDashoffset={String(RING_CIRCUMFERENCE * (1 - ratio))}
          transform="rotate(-90 18 18)"
          className="stroke-current"
        />
      </svg>
      <span className="text-sm text-ink-2">
        <bdi>{checklist.name}</bdi>
      </span>
      <span className="text-sm text-ink-2 tabular-nums">
        {t('travel.list.checklistCount', {
          checked: checklist.checkedCount,
          total: checklist.itemCount,
        })}
      </span>
    </div>
  );
}

function TripCard({ trip }: { readonly trip: TravelTrip }) {
  const t = useT();
  const titleId = useId();
  const range = formatTripRange(trip.startDay, trip.endDay);
  const next = trip.nextReservation;

  return (
    <Card role="article" aria-labelledby={titleId} padding="none" className="flex h-full flex-col">
      <TripCover name={trip.name} coverFileId={trip.coverFileId} size="card" />
      <div className="grid min-w-0 grid-cols-1 gap-1.5 p-card">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <h3 className="min-w-0 font-display text-lg leading-snug font-medium text-ink">
            <Link
              id={titleId}
              to={`/viagens/${trip.id}`}
              data-trip-link="true"
              className="[overflow-wrap:anywhere] underline-offset-4 hover:underline"
            >
              <bdi>{trip.name}</bdi>
            </Link>
          </h3>
          <Badge tone={TRAVEL_STATUS_TONE[trip.status]} shape="pill">
            {travelStatusLabel(t, trip.status)}
          </Badge>
        </div>

        <p className="text-sm text-ink-2">
          {trip.destination === null ? (
            <span className="text-ink-3">{t('travel.list.noDestination')}</span>
          ) : (
            <>
              <bdi>{trip.destination.city}</bdi>
              {' · '}
              <bdi>{trip.destination.country}</bdi>
            </>
          )}
        </p>

        {range === null ? null : (
          <p className="text-sm text-ink-2">
            <bdi>{range}</bdi>
          </p>
        )}

        {next === null ? null : (
          <p className="text-sm text-ink-2">
            {t('travel.list.nextReservation', { title: next.title })}
            {' · '}
            <bdi>{formatDayShort(formatZonedDay(next.startAt, next.timeZone))}</bdi>
          </p>
        )}

        <ChecklistRing trip={trip} />

        <p className="text-sm text-ink-3">
          {trip.status === 'dream'
            ? t('travel.list.dreamHint')
            : t('travel.list.days', { count: trip.days })}
          {trip.counts.reservations === 0
            ? null
            : ` · ${t('travel.list.resCount', { count: trip.counts.reservations })}`}
          {trip.counts.photos === 0
            ? null
            : ` · ${t('travel.list.photoCount', { count: trip.counts.photos })}`}
        </p>
      </div>
    </Card>
  );
}

export interface TravelListProps {
  readonly items: readonly TravelTrip[];
  readonly label: string;
}

export function TravelList({ items, label }: TravelListProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const links = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[data-trip-link]'));
    const current = links.indexOf(document.activeElement as HTMLElement);
    if (current < 0) return;
    const last = links.length - 1;
    const target =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : event.key === 'ArrowDown'
            ? Math.min(last, current + 1)
            : Math.max(0, current - 1);
    event.preventDefault();
    links[target]?.focus();
  };

  return (
    <ul
      aria-label={label}
      className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
      onKeyDown={onKeyDown}
    >
      {items.map((trip) => (
        <li key={trip.id} className="min-w-0">
          <TripCard trip={trip} />
        </li>
      ))}
    </ul>
  );
}
