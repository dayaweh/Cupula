import type { TravelTripDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';

export function TripPlaces({ trip }: { readonly trip: TravelTripDetail }) {
  const t = useT();
  return (
    <section aria-labelledby="trip-places-title" className="grid gap-2">
      <h2 id="trip-places-title" className="font-display text-xl text-ink">
        {t('travel.tabs.places')}
      </h2>
      <p className="text-sm text-ink-2">{t('travel.placeholder.text')}</p>
      <p className="text-sm text-ink-3">
        <bdi>{trip.name}</bdi>
      </p>
    </section>
  );
}
