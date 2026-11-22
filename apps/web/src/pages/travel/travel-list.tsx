import type { TravelTrip } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Card } from '@cupula/ui';
import { useId, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { TRAVEL_STATUS_TONE, formatTripRange, travelStatusLabel } from './travel-format.ts';
import { TripCover } from './trip-cover.tsx';

function TripCard({ trip }: { readonly trip: TravelTrip }) {
  const t = useT();
  const titleId = useId();
  const range = formatTripRange(trip.startDay, trip.endDay);

  return (
    <Card role="article" aria-labelledby={titleId} padding="none" className="flex h-full flex-col">
      <TripCover name={trip.name} coverFileId={trip.coverFileId} size="card" />
      <div className="grid min-w-0 gap-1.5 p-card">
        <div className="flex min-w-0 items-start justify-between gap-2">
          <h3 className="min-w-0 font-display text-lg leading-snug font-medium text-ink">
            <Link
              id={titleId}
              to={`/viagens/${trip.id}`}
              data-trip-link="true"
              className="underline-offset-4 hover:underline"
            >
              <bdi>{trip.name}</bdi>
            </Link>
          </h3>
          <Badge tone={TRAVEL_STATUS_TONE[trip.status]} shape="pill">
            {travelStatusLabel(t, trip.status)}
          </Badge>
        </div>

        {range === null ? null : (
          <p className="text-sm text-ink-2">
            <bdi>{range}</bdi>
          </p>
        )}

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
