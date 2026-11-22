import type { TravelTripDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';

export function GlobeTrip({ trip }: { readonly trip: TravelTripDetail }) {
  const t = useT();
  return (
    <section aria-labelledby="globe-trip-title" className="grid gap-2">
      <h2 id="globe-trip-title" className="font-display text-xl text-ink">
        {t('travel.tabs.map')}
      </h2>
      <p className="text-sm text-ink-2">{t('travel.placeholder.text')}</p>
      <p className="text-sm text-ink-3">
        <bdi>{trip.name}</bdi>
      </p>
    </section>
  );
}
