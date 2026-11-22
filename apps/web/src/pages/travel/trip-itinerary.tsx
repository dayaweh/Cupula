import type { TravelTripDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';

export function TripItinerary({ trip }: { readonly trip: TravelTripDetail }) {
  const t = useT();
  return (
    <section aria-labelledby="trip-itinerary-title" className="grid gap-2">
      <h2 id="trip-itinerary-title" className="font-display text-xl text-ink">
        {t('travel.tabs.itinerary')}
      </h2>
      <p className="text-sm text-ink-2">{t('travel.placeholder.text')}</p>
      <p className="text-sm text-ink-3">
        <bdi>{trip.name}</bdi>
      </p>
    </section>
  );
}
