import type { TravelPlace, TravelPlaceSearchItem } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useSettings } from '../../../api/hooks.ts';
import { useTravelWishlist } from '../../../api/travel-place-hooks.ts';
import { LoadError, LoadingRows } from '../../query-state.tsx';
import { TravelNav } from '../travel-page.tsx';
import type { GlobeAdapterFactory, GlobeFocus } from './globe-adapter.ts';
import { placeMarkers } from './globe-entities.ts';
import { GlobeLazy } from './globe-lazy.tsx';
import { GlobeLegend } from './globe-legend.tsx';
import { GlobePlaceCard, type GlobePlaceDraft } from './globe-place-card.tsx';
import type { GlobePoint } from './globe-style.ts';
import { PlaceList } from './place-list.tsx';
import { PlaceSearch } from './place-search.tsx';

export interface WishlistPageProps {
  readonly adapterFactory?: GlobeAdapterFactory | undefined;
}

export function WishlistPage({ adapterFactory }: WishlistPageProps) {
  const t = useT();
  const settings = useSettings();
  const wishlist = useTravelWishlist();
  const online = settings.data?.online.enabled ?? true;
  const nonce = useRef(0);
  const [focus, setFocus] = useState<GlobeFocus | null>(null);
  const [pin, setPin] = useState<GlobePoint | null>(null);
  const [draft, setDraft] = useState<GlobePlaceDraft | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [params] = useSearchParams();
  const requestedId = params.get('lugar');
  const places = wishlist.data?.items ?? [];
  const requestedPlace = places.find((place) => place.id === requestedId) ?? null;
  const requestedLat = requestedPlace?.lat ?? null;
  const requestedLon = requestedPlace?.lon ?? null;
  const paramFocus = useMemo<GlobeFocus | null>(
    () =>
      requestedLat === null || requestedLon === null
        ? null
        : { point: { lat: requestedLat, lon: requestedLon }, zoom: 6, nonce: 0 },
    [requestedLat, requestedLon],
  );
  const paramPin = useMemo<GlobePoint | null>(
    () =>
      requestedLat === null || requestedLon === null
        ? null
        : { lat: requestedLat, lon: requestedLon },
    [requestedLat, requestedLon],
  );

  const flyTo = (point: GlobePoint, zoom: number) => {
    nonce.current += 1;
    setPin(point);
    setFocus({ point, zoom, nonce: nonce.current });
  };

  const showOnGlobe = (place: TravelPlace) => {
    if (place.lat === null || place.lon === null) return;
    setSelectedId(place.id);
    flyTo({ lat: place.lat, lon: place.lon }, 6);
    setDraft({
      placeId: place.id,
      name: place.name,
      city: place.city,
      country: place.country,
      countryCode: place.countryCode,
      lat: place.lat,
      lon: place.lon,
    });
  };

  const pickSearchResult = (item: TravelPlaceSearchItem) => {
    flyTo({ lat: item.lat, lon: item.lon }, 6);
    setDraft({
      placeId: null,
      name: item.name,
      city: item.city,
      country: item.country,
      countryCode: item.countryCode,
      lat: item.lat,
      lon: item.lon,
    });
  };

  return (
    <div data-area="travel" className="grid gap-5">
      <div className="grid gap-1.5">
        <h1 className="font-display text-3xl font-normal text-ink sm:text-4xl">
          {t('travel.globe.wishlist.title')}
        </h1>
        <p className="text-base text-ink-2">{t('travel.globe.wishlist.description')}</p>
      </div>
      <TravelNav active="wishlist" />

      {wishlist.isPending ? (
        <LoadingRows label={t('travel.globe.wishlist.loading')} rows={3} />
      ) : wishlist.isError ? (
        <LoadError
          title={t('travel.globe.wishlist.errorTitle')}
          error={wishlist.error}
          onRetry={() => {
            void wishlist.refetch();
          }}
        />
      ) : (
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="grid min-w-0 gap-3">
            {online ? <PlaceSearch onPick={pickSearchResult} /> : null}
            <GlobeLazy
              online={online}
              markers={placeMarkers(places, 'wish')}
              visitedCountryCodes={[]}
              pin={pin ?? paramPin}
              focus={focus ?? paramFocus}
              adapterFactory={adapterFactory}
              onPick={(point) => {
                setPin(point);
                setDraft({
                  placeId: null,
                  name: '',
                  city: '',
                  country: '',
                  countryCode: null,
                  lat: point.lat,
                  lon: point.lon,
                });
              }}
            />
            <GlobeLegend />
            {draft === null ? null : (
              <GlobePlaceCard
                place={draft}
                onClose={() => {
                  setDraft(null);
                }}
              />
            )}
          </div>

          <section aria-label={t('travel.globe.wishlist.title')} className="grid min-w-0 gap-2">
            <p className="text-sm text-ink-2">
              {t('travel.globe.wishlist.count', { count: places.length })}
            </p>
            <p className="text-sm text-ink-3">{t('travel.globe.wishlist.hint')}</p>
            <PlaceList
              places={places}
              highlightedId={selectedId ?? requestedPlace?.id ?? null}
              emptyTitle={t('travel.globe.wishlist.emptyTitle')}
              emptyDescription={t('travel.globe.wishlist.emptyDescription')}
              onShowOnGlobe={showOnGlobe}
            />
          </section>
        </div>
      )}
    </div>
  );
}
