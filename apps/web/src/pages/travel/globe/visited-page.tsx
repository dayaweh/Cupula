import type { TravelPlace } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useRef, useState } from 'react';
import { useSettings } from '../../../api/hooks.ts';
import { useTravelTimeline, useTravelVisited } from '../../../api/travel-place-hooks.ts';
import { LoadError, LoadingRows } from '../../query-state.tsx';
import { formatDayShort } from '../travel-format.ts';
import { TravelNav } from '../travel-page.tsx';
import type { GlobeAdapterFactory, GlobeFocus } from './globe-adapter.ts';
import { placeMarkers, visitedCountryCodes } from './globe-entities.ts';
import { GlobeLazy } from './globe-lazy.tsx';
import { GlobeLegend } from './globe-legend.tsx';
import { GlobePlaceCard, type GlobePlaceDraft } from './globe-place-card.tsx';
import type { GlobePoint } from './globe-style.ts';
import { PlaceList } from './place-list.tsx';

export interface VisitedPageProps {
  readonly adapterFactory?: GlobeAdapterFactory | undefined;
}

export function VisitedPage({ adapterFactory }: VisitedPageProps) {
  const t = useT();
  const settings = useSettings();
  const visited = useTravelVisited();
  const timeline = useTravelTimeline();
  const online = settings.data?.online.enabled ?? true;
  const nonce = useRef(0);
  const [focus, setFocus] = useState<GlobeFocus | null>(null);
  const [pin, setPin] = useState<GlobePoint | null>(null);
  const [draft, setDraft] = useState<GlobePlaceDraft | null>(null);
  const places = visited.data?.items ?? [];
  const countryCount = timeline.data?.countryCount ?? 0;
  const cityCount = timeline.data?.cityCount ?? 0;
  const years = timeline.data?.years ?? [];

  const showOnGlobe = (place: TravelPlace) => {
    if (place.lat === null || place.lon === null) return;
    nonce.current += 1;
    const point = { lat: place.lat, lon: place.lon };
    setPin(point);
    setFocus({ point, zoom: 6, nonce: nonce.current });
  };

  return (
    <div data-area="travel" className="grid gap-5">
      <div className="grid gap-1.5">
        <h1 className="font-display text-3xl font-normal text-ink sm:text-4xl">
          {t('travel.globe.visited.title')}
        </h1>
        <p className="text-base text-ink-2">{t('travel.globe.visited.description')}</p>
      </div>
      <TravelNav active="visited" />

      {visited.isPending ? (
        <LoadingRows label={t('travel.globe.visited.loading')} rows={3} />
      ) : visited.isError ? (
        <LoadError
          title={t('travel.globe.visited.errorTitle')}
          error={visited.error}
          onRetry={() => {
            void visited.refetch();
          }}
        />
      ) : (
        <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="grid min-w-0 gap-3">
            <p className="text-base text-ink" aria-live="polite">
              {t('travel.globe.visited.summary', {
                countries: t('travel.globe.visited.countries', { count: countryCount }),
                cities: t('travel.globe.visited.cities', { count: cityCount }),
              })}
            </p>
            <GlobeLazy
              online={online}
              markers={placeMarkers(places, 'visited')}
              visitedCountryCodes={visitedCountryCodes(places)}
              pin={pin}
              focus={focus}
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

          <div className="grid min-w-0 gap-5">
            <section aria-label={t('travel.globe.visited.timeline')} className="grid gap-2">
              <h2 className="font-display text-xl leading-snug font-medium text-ink">
                {t('travel.globe.visited.timeline')}
              </h2>
              {years.length === 0 ? (
                <p className="text-sm text-ink-3">{t('travel.globe.visited.timelineEmpty')}</p>
              ) : (
                <ol className="grid gap-3">
                  {years.map((year) => (
                    <li key={year.year} className="grid gap-1">
                      <h3 className="text-md font-medium text-ink tabular-nums">{year.year}</h3>
                      <ul className="grid gap-1 border-l border-line pl-3">
                        {year.places.map((place) => (
                          <li key={place.id} className="text-sm text-ink-2">
                            <bdi>{place.name}</bdi>
                            {place.visitedDay === null ? null : (
                              <span className="text-ink-3">
                                {' '}
                                · {formatDayShort(place.visitedDay)}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            <section aria-label={t('travel.globe.visited.title')} className="grid gap-2">
              <PlaceList
                places={places}
                showVisitDay
                emptyTitle={t('travel.globe.visited.emptyTitle')}
                emptyDescription={t('travel.globe.visited.emptyDescription')}
                onShowOnGlobe={showOnGlobe}
              />
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
