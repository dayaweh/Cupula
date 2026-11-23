import type { TravelPlace, TravelTripDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState } from '@cupula/ui';
import { ExternalLink } from 'lucide-react';
import { useRef, useState } from 'react';
import { useSettings } from '../../../api/hooks.ts';
import { travelMapOpenUrl } from '../../../api/map.ts';
import { useTravelItinerary, useTravelMap } from '../../../api/travel-hooks.ts';
import { LoadError, LoadingRows } from '../../query-state.tsx';
import {
  formatDayShort,
  formatZonedClock,
  formatZonedDay,
  reservationTypeLabel,
} from '../travel-format.ts';
import { TripCover } from '../trip-cover.tsx';
import type { GlobeAdapterFactory, GlobeFocus } from './globe-adapter.ts';
import { placeMarkers, stopArcs, stopMarkers } from './globe-entities.ts';
import { GlobeLazy } from './globe-lazy.tsx';
import { GlobeLegend } from './globe-legend.tsx';
import type { GlobePoint } from './globe-style.ts';

const DETAIL_ZOOM = 5;

export interface GlobeTripProps {
  readonly trip: TravelTripDetail;
  readonly adapterFactory?: GlobeAdapterFactory | undefined;
}

function localDay(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${String(now.getFullYear())}-${month}-${day}`;
}

export function GlobeTrip({ trip, adapterFactory }: GlobeTripProps) {
  const t = useT();
  const settings = useSettings();
  const map = useTravelMap(trip.id);
  const online = settings.data?.online.enabled ?? true;
  const [zoom, setZoom] = useState<number | null>(null);
  const showDetail = zoom !== null && zoom >= DETAIL_ZOOM;
  const itinerary = useTravelItinerary(trip.id, showDetail);
  const nonce = useRef(0);
  const [focus, setFocus] = useState<GlobeFocus | null>(null);
  const [pin, setPin] = useState<GlobePoint | null>(null);

  const stops = map.data?.stops ?? [];
  const places = map.data?.places ?? [];
  const reservations = map.data?.reservations ?? [];
  const today = localDay();
  const todayItems =
    itinerary.data?.days
      .find((entry) => entry.day === today)
      ?.items.filter((item) => !item.derived) ?? [];

  const flyTo = (point: GlobePoint) => {
    nonce.current += 1;
    setPin(point);
    setFocus({ point, zoom: 6, nonce: nonce.current });
  };

  if (map.isPending) {
    return <LoadingRows label={t('travel.globe.trip.loading')} rows={3} />;
  }

  if (map.isError) {
    return (
      <LoadError
        title={t('travel.globe.trip.errorTitle')}
        error={map.error}
        onRetry={() => {
          void map.refetch();
        }}
      />
    );
  }

  return (
    <section aria-label={t('travel.globe.trip.title')} className="grid min-w-0 gap-4">
      <h2 className="font-display text-xl leading-snug font-medium text-ink">
        {t('travel.globe.trip.title')}
      </h2>

      <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="grid min-w-0 gap-2">
          <GlobeLazy
            online={online}
            markers={[...stopMarkers(stops), ...placeMarkers(places, 'place')]}
            arcs={stopArcs(stops)}
            visitedCountryCodes={[]}
            pin={pin}
            focus={focus}
            adapterFactory={adapterFactory}
            onPick={(point) => {
              setPin(point);
            }}
            onZoomChange={(value) => {
              setZoom(value);
            }}
          />
          <GlobeLegend />
        </div>

        <div className="grid min-w-0 gap-4">
          <section aria-label={t('travel.globe.trip.stops')} className="grid gap-2">
            <h3 className="font-display text-lg leading-snug font-medium text-ink">
              {t('travel.globe.trip.stops')}
            </h3>
            {stops.length === 0 ? (
              <EmptyState
                size="sm"
                title={t('travel.globe.trip.emptyTitle')}
                description={t('travel.globe.trip.emptyDescription')}
              />
            ) : (
              <ol className="grid gap-2">
                {stops.map((stop, index) => {
                  const located = stop.lat !== null && stop.lon !== null;
                  return (
                    <li
                      key={stop.id}
                      className="grid gap-1 rounded-xl border border-line bg-surface p-3"
                    >
                      <TripCover
                        name={trip.name}
                        coverFileId={trip.coverFileId}
                        size="card"
                        className="h-16 rounded-lg"
                      />
                      <p className="text-sm text-ink-3">
                        {t('travel.globe.trip.stop', { index: index + 1 })}
                      </p>
                      <p className="text-md font-medium text-ink">
                        <bdi>{`${stop.city}, ${stop.country}`}</bdi>
                      </p>
                      <p className="text-sm text-ink-2">
                        {`${formatDayShort(stop.startDay)} – ${formatDayShort(stop.endDay)}`}
                      </p>
                      <div className="flex flex-wrap items-center gap-3">
                        {located ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              variant="secondary"
                              className="max-sm:min-h-11"
                              onClick={() => {
                                flyTo({ lat: stop.lat as number, lon: stop.lon as number });
                              }}
                            >
                              {t('travel.globe.trip.showOnGlobe')}
                            </Button>
                            <a
                              href={travelMapOpenUrl(stop.lat as number, stop.lon as number)}
                              target="_blank"
                              rel="noreferrer noopener"
                              className="inline-flex items-center gap-1.5 text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                            >
                              <ExternalLink aria-hidden="true" className="size-4" />
                              {t('travel.globe.list.openMap')}
                            </a>
                          </>
                        ) : (
                          <span className="text-sm text-ink-3">
                            {t('travel.globe.list.noLocation')}
                          </span>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
            {stops.length > 0 && places.length > 0 ? (
              <ul className="grid gap-1">
                {places.map((place: TravelPlace) =>
                  place.lat === null || place.lon === null ? null : (
                    <li key={place.id} className="text-sm text-ink-2">
                      <bdi>{place.name}</bdi>{' '}
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          flyTo({ lat: place.lat as number, lon: place.lon as number });
                        }}
                      >
                        {t('travel.globe.trip.showOnGlobe')}
                      </Button>
                    </li>
                  ),
                )}
              </ul>
            ) : null}
          </section>

          <section aria-label={t('travel.globe.trip.reservations')} className="grid gap-2">
            <h3 className="font-display text-lg leading-snug font-medium text-ink">
              {t('travel.globe.trip.reservations')}
            </h3>
            {showDetail ? (
              <>
                {reservations.length === 0 ? (
                  <p className="text-sm text-ink-3">{t('travel.globe.trip.reservationsEmpty')}</p>
                ) : (
                  <ul className="grid gap-1.5">
                    {reservations.map((reservation) => (
                      <li key={reservation.id} className="text-sm text-ink-2">
                        <span className="font-medium text-ink">
                          {reservationTypeLabel(t, reservation.type)}
                        </span>{' '}
                        · <bdi>{reservation.title}</bdi>
                        <span className="block text-ink-3 tabular-nums">
                          {`${formatDayShort(formatZonedDay(reservation.startAt, reservation.timeZone))} · ${formatZonedClock(reservation.startAt, reservation.timeZone)}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <h4 className="mt-1 text-sm font-medium text-ink">
                  {t('travel.globe.trip.today')}
                </h4>
                {todayItems.length === 0 ? (
                  <p className="text-sm text-ink-3">{formatDayShort(today)}</p>
                ) : (
                  <ul className="grid gap-1">
                    {todayItems.map((item) => (
                      <li key={item.id} className="text-sm text-ink-2">
                        {item.time === null ? null : (
                          <span className="text-ink-3 tabular-nums">{item.time} · </span>
                        )}
                        <bdi>{item.title}</bdi>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="text-sm text-ink-3">{t('travel.globe.trip.zoomHint')}</p>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}
