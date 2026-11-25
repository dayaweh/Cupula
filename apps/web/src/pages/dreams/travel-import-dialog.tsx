import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useToast,
} from '@cupula/ui';
import { useDreamTravelCandidates, useDreamFromTravel } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { formatDreamDay } from './dream-format.tsx';

export interface TravelImportDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly boardId: string;
}

export function TravelImportDialog({ open, onOpenChange, boardId }: TravelImportDialogProps) {
  const t = useT();
  const candidates = useDreamTravelCandidates(boardId, open);
  const fromTravel = useDreamFromTravel();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const trips = candidates.data?.trips ?? [];
  const places = candidates.data?.places ?? [];

  const bring = (input: { tripId: string } | { placeId: string }) => {
    fromTravel.mutate(
      { boardId, input },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('dreamLink.travel.done') });
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('dreamLink.travel.failed'));
        },
      },
    );
  };

  const empty = !candidates.isPending && trips.length === 0 && places.length === 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} data-area="dreams">
        <DialogHeader>
          <DialogTitle>{t('dreamLink.travel.title')}</DialogTitle>
          <DialogDescription>{t('dreamLink.travel.description')}</DialogDescription>
        </DialogHeader>

        {candidates.isPending ? (
          <p className="text-sm text-ink-3">{t('dreamLink.travel.loading')}</p>
        ) : empty ? (
          <p className="text-sm text-ink-3">{t('dreamLink.travel.empty')}</p>
        ) : (
          <div className="grid gap-4">
            {trips.length === 0 ? null : (
              <section aria-label={t('dreamLink.travel.trips')} className="grid gap-2">
                <h3 className="font-display text-lg font-medium text-ink">
                  {t('dreamLink.travel.trips')}
                </h3>
                <ul className="grid gap-1.5">
                  {trips.map((trip) => (
                    <li
                      key={trip.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface p-3"
                    >
                      <div className="grid min-w-0 gap-0.5">
                        <p className="font-medium text-ink">
                          <bdi>{trip.name}</bdi>
                        </p>
                        {trip.startDay === null ? null : (
                          <p className="text-sm text-ink-3">
                            {formatDreamDay(trip.startDay)}
                            {trip.endDay === null ? null : ` – ${formatDreamDay(trip.endDay)}`}
                          </p>
                        )}
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="max-sm:min-h-11"
                        loading={fromTravel.isPending}
                        aria-label={t('dreamLink.travel.bringTrip', { name: trip.name })}
                        onClick={() => {
                          bring({ tripId: trip.id });
                        }}
                      >
                        {t('dreamLink.travel.bring')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {places.length === 0 ? null : (
              <section aria-label={t('dreamLink.travel.places')} className="grid gap-2">
                <h3 className="font-display text-lg font-medium text-ink">
                  {t('dreamLink.travel.places')}
                </h3>
                <ul className="grid gap-1.5">
                  {places.map((place) => (
                    <li
                      key={place.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-surface p-3"
                    >
                      <div className="grid min-w-0 gap-0.5">
                        <p className="font-medium text-ink">
                          <bdi>{place.name}</bdi>
                        </p>
                        <p className="text-sm text-ink-3">
                          <bdi>{`${place.city}, ${place.country}`}</bdi>
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="max-sm:min-h-11"
                        loading={fromTravel.isPending}
                        aria-label={t('dreamLink.travel.bringPlace', { name: place.name })}
                        onClick={() => {
                          bring({ placeId: place.id });
                        }}
                      >
                        {t('dreamLink.travel.bring')}
                      </Button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
