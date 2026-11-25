import type { TravelPlace } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState } from '@cupula/ui';
import { ExternalLink, MapPin } from 'lucide-react';
import { travelMapOpenUrl } from '../../../api/map.ts';
import { formatDayShort } from '../travel-format.ts';
import { PlaceDream } from './place-dream.tsx';

export interface PlaceListProps {
  readonly places: readonly TravelPlace[];
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly showVisitDay?: boolean;
  readonly highlightedId?: string | null;
  readonly onShowOnGlobe?: (place: TravelPlace) => void;
}

export function PlaceList({
  places,
  emptyTitle,
  emptyDescription,
  showVisitDay = false,
  highlightedId = null,
  onShowOnGlobe,
}: PlaceListProps) {
  const t = useT();

  if (places.length === 0) {
    return <EmptyState size="sm" title={emptyTitle} description={emptyDescription} />;
  }

  return (
    <ul aria-label={t('travel.globe.list.title')} className="grid gap-2">
      {places.map((place) => {
        const located = place.lat !== null && place.lon !== null;
        return (
          <li
            key={place.id}
            aria-current={highlightedId === place.id ? 'true' : undefined}
            className={
              highlightedId === place.id
                ? 'grid gap-1 rounded-xl border border-area-mid bg-area-wash p-3'
                : 'grid gap-1 rounded-xl border border-line bg-surface p-3'
            }
          >
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className="grid min-w-0 gap-0.5">
                <h3 className="flex items-center gap-1.5 text-md font-medium text-ink">
                  <MapPin aria-hidden="true" className="size-4 shrink-0 text-area-deep" />
                  <bdi>{place.name}</bdi>
                </h3>
                <p className="text-sm text-ink-2">
                  <bdi>{`${place.city}, ${place.country}`}</bdi>
                </p>
                {showVisitDay && place.visitedDay !== null ? (
                  <p className="text-sm text-ink-3">
                    {t('travel.globe.list.visitDay', { day: formatDayShort(place.visitedDay) })}
                  </p>
                ) : null}
              </div>
              {located && onShowOnGlobe !== undefined ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  className="max-sm:min-h-11"
                  onClick={() => {
                    onShowOnGlobe(place);
                  }}
                >
                  {t('travel.globe.list.showOnGlobe')}
                </Button>
              ) : null}
            </div>

            <PlaceDream dream={place.dream ?? null} />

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
  );
}
