import type { TravelPlace, TravelTripDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { EmptyState } from '@cupula/ui';
import { ExternalLink, MapPin } from 'lucide-react';
import { Link } from 'react-router';
import { travelMapOpenUrl } from '../../api/map.ts';
import { useTravelMap } from '../../api/travel-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { formatDayShort } from './travel-format.ts';

export interface TripPlacesProps {
  readonly trip: TravelTripDetail;
}

export function TripPlaces({ trip }: TripPlacesProps) {
  const t = useT();
  const map = useTravelMap(trip.id);

  if (map.isPending) {
    return <LoadingRows label={t('travel.globe.place.loading')} rows={3} />;
  }

  if (map.isError) {
    return (
      <LoadError
        title={t('travel.globe.place.errorTitle')}
        error={map.error}
        onRetry={() => {
          void map.refetch();
        }}
      />
    );
  }

  const places: readonly TravelPlace[] = map.data.places.filter(
    (place) => place.tripId === trip.id,
  );

  return (
    <section aria-label={t('travel.globe.place.title')} className="grid min-w-0 gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-xl leading-snug font-medium text-ink">
          {t('travel.globe.place.title')}
        </h2>
        <Link
          to="/viagens/por-onde-andei"
          className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
        >
          {t('travel.globe.list.showOnGlobe')}
        </Link>
      </div>

      {places.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('travel.globe.place.emptyTitle')}
          description={t('travel.globe.place.emptyDescription')}
        />
      ) : (
        <ul className="grid gap-2">
          {places.map((place) => {
            const located = place.lat !== null && place.lon !== null;
            return (
              <li
                key={place.id}
                className="grid gap-1 rounded-xl border border-line bg-surface p-3"
              >
                <h3 className="flex items-center gap-1.5 text-md font-medium text-ink">
                  <MapPin aria-hidden="true" className="size-4 shrink-0 text-area-deep" />
                  <bdi>{place.name}</bdi>
                </h3>
                <p className="text-sm text-ink-2">
                  <bdi>{`${place.city}, ${place.country}`}</bdi>
                </p>
                {place.visitedDay === null ? null : (
                  <p className="text-sm text-ink-3">
                    {t('travel.globe.list.visitDay', { day: formatDayShort(place.visitedDay) })}
                  </p>
                )}
                {located ? (
                  <a
                    href={travelMapOpenUrl(place.lat as number, place.lon as number)}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex w-fit items-center gap-1.5 text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                  >
                    <ExternalLink aria-hidden="true" className="size-4" />
                    {t('travel.globe.list.openMap')}
                  </a>
                ) : (
                  <p className="text-sm text-ink-3">{t('travel.globe.list.noLocation')}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
