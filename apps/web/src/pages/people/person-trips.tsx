import type { TravelTripRef } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Button } from '@cupula/ui';
import { Link } from 'react-router';
import { useTravelPersonTrips } from '../../api/travel-hooks.ts';
import { LoadingRows } from '../query-state.tsx';
import { TRAVEL_STATUS_TONE, formatTripRange, travelStatusLabel } from '../travel/travel-format.ts';

function PersonTripRow({ trip }: { readonly trip: TravelTripRef }) {
  const t = useT();
  const range = formatTripRange(trip.startDay, trip.endDay);
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-2 last:border-0">
      <span className="min-w-0">
        <Link
          to={`/viagens/${trip.id}`}
          className="font-medium text-ink underline-offset-4 hover:underline"
        >
          <bdi>{trip.name}</bdi>
        </Link>
        <span className="block text-sm text-ink-3">
          {range === null ? t('travel.list.dreamHint') : <bdi>{range}</bdi>}
        </span>
      </span>
      <Badge tone={TRAVEL_STATUS_TONE[trip.status]} shape="pill">
        {travelStatusLabel(t, trip.status)}
      </Badge>
    </li>
  );
}

export interface PersonTripsProps {
  readonly personId: string;
}

export function PersonTrips({ personId }: PersonTripsProps) {
  const t = useT();
  const trips = useTravelPersonTrips(personId);
  const items = trips.data?.items ?? [];

  return (
    <section aria-label={t('travel.personTrips.title')} className="mt-6 grid gap-2">
      <h2 className="font-display text-xl leading-snug font-medium text-ink">
        {t('travel.personTrips.title')}
      </h2>

      {trips.isPending ? (
        <LoadingRows label={t('travel.personTrips.loading')} rows={2} />
      ) : trips.isError ? (
        <div role="alert" className="grid justify-items-start gap-2">
          <p className="text-sm font-medium text-danger-ink">{t('travel.personTrips.error')}</p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              void trips.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-ink-3">{t('travel.personTrips.empty')}</p>
      ) : (
        <ul className="grid">
          {items.map((trip) => (
            <PersonTripRow key={trip.id} trip={trip} />
          ))}
        </ul>
      )}
    </section>
  );
}
