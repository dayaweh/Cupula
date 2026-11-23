import type { TravelCountryCode } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  useToast,
} from '@cupula/ui';
import { ExternalLink, MapPin, Plane, Plus } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useCupolas } from '../../../api/cupolas-hooks.ts';
import { useErrorToast } from '../../../api/feedback.ts';
import { useLifeAreas, useTags } from '../../../api/hooks.ts';
import { travelMapOpenUrl } from '../../../api/map.ts';
import {
  useCreateTravelPlace,
  useCreateTripFromTravelPlace,
  useVisitTravelPlace,
} from '../../../api/travel-place-hooks.ts';

export interface GlobePlaceDraft {
  readonly placeId?: string | null;
  readonly name: string;
  readonly city: string;
  readonly country: string;
  readonly countryCode: TravelCountryCode | null;
  readonly lat: number | null;
  readonly lon: number | null;
}

export interface GlobePlaceCardProps {
  readonly place: GlobePlaceDraft;
  readonly onClose?: () => void;
}

function todayDay(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${String(now.getFullYear())}-${month}-${day}`;
}

export function GlobePlaceCard({ place, onClose }: GlobePlaceCardProps) {
  const t = useT();
  const navigate = useNavigate();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const createPlace = useCreateTravelPlace();
  const createTrip = useCreateTripFromTravelPlace();
  const visit = useVisitTravelPlace();
  const areas = useLifeAreas();
  const tags = useTags();
  const cupolas = useCupolas();
  const [done, setDone] = useState<'wish' | 'visited' | 'trip' | null>(null);
  const [tripOpen, setTripOpen] = useState(false);
  const [areaId, setAreaId] = useState('');
  const [cupolaId, setCupolaId] = useState('');
  const [tagIds, setTagIds] = useState<readonly string[]>([]);
  const [createdId, setCreatedId] = useState<string | null>(place.placeId ?? null);
  const [form, setForm] = useState({
    name: place.name,
    city: place.city,
    country: place.country,
  });
  const [resetKey, setResetKey] = useState(
    `${place.placeId ?? ''}|${place.name}|${String(place.lat)}|${String(place.lon)}`,
  );
  const [error, setError] = useState<string | null>(null);
  const busy = createPlace.isPending || createTrip.isPending || visit.isPending;
  const { lat, lon } = place;
  const canMap = lat !== null && lon !== null;
  const editable =
    (place.placeId === null || place.placeId === undefined) && place.name.trim() === '';
  const placeKey = `${place.placeId ?? ''}|${place.name}|${String(place.lat)}|${String(place.lon)}`;
  if (resetKey !== placeKey) {
    setResetKey(placeKey);
    setCreatedId(place.placeId ?? null);
    setDone(null);
    setTripOpen(false);
    setError(null);
    setForm({ name: place.name, city: place.city, country: place.country });
  }

  const values = () => {
    const name = form.name.trim();
    const city = form.city.trim();
    const country = form.country.trim();
    if (name.length === 0 || city.length === 0 || country.length === 0) {
      setError(t('travel.globe.card.required'));
      return null;
    }
    setError(null);
    return { name, city, country };
  };

  const addPlace = async (kind: 'wish' | 'visited'): Promise<string | null> => {
    if (createdId !== null) {
      if (kind === 'visited') {
        await visit.mutateAsync({ id: createdId, input: { day: todayDay() } });
      }
      return createdId;
    }
    const filled = values();
    if (filled === null) return null;
    const created = await createPlace.mutateAsync({
      ...filled,
      countryCode: place.countryCode,
      lat: place.lat,
      lon: place.lon,
      kind,
      ...(kind === 'visited' ? { visitedDay: todayDay() } : {}),
    });
    setCreatedId(created.id);
    return created.id;
  };

  const addWish = () => {
    void (async () => {
      try {
        const id = await addPlace('wish');
        if (id === null) return;
        setDone('wish');
        toast({ tone: 'success', title: t('travel.globe.card.added') });
      } catch (failure) {
        notifyError(failure, t('travel.globe.card.failed'));
      }
    })();
  };

  const markVisited = () => {
    void (async () => {
      try {
        const id = await addPlace('visited');
        if (id === null) return;
        setDone('visited');
        toast({ tone: 'success', title: t('travel.globe.card.visited') });
      } catch (failure) {
        notifyError(failure, t('travel.globe.card.failed'));
      }
    })();
  };

  const createTripHere = () => {
    if (values() === null) return;
    setTripOpen(true);
  };

  const confirmTrip = () => {
    void (async () => {
      try {
        const placeId = await addPlace('wish');
        if (placeId === null) return;
        const trip = await createTrip.mutateAsync({
          id: placeId,
          input: {
            ...(areaId === '' ? {} : { lifeAreaId: areaId }),
            ...(cupolaId === '' ? {} : { cupolaId }),
            ...(tagIds.length === 0 ? {} : { tagIds: [...tagIds] }),
          },
        });
        setTripOpen(false);
        setDone('trip');
        toast({ tone: 'success', title: t('travel.globe.card.tripCreated') });
        void navigate(`/viagens/${trip.id}`);
      } catch (failure) {
        notifyError(failure, t('travel.globe.card.failed'));
      }
    })();
  };

  return (
    <section
      aria-label={t('travel.globe.card.title')}
      className="grid gap-3 rounded-xl border border-line bg-surface p-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="grid min-w-0 gap-1">
          <h3 className="flex items-center gap-1.5 font-display text-lg leading-snug font-medium text-ink">
            <MapPin aria-hidden="true" className="size-4 shrink-0 text-area-deep" />
            <bdi>{place.name === '' ? t('travel.globe.card.pinTitle') : place.name}</bdi>
          </h3>
          {editable ? null : (
            <p className="text-sm text-ink-2">
              <bdi>{`${place.city}, ${place.country}`}</bdi>
            </p>
          )}
        </div>
        {onClose === undefined ? null : (
          <Button type="button" size="sm" variant="ghost" onClick={onClose}>
            {t('common.close')}
          </Button>
        )}
      </div>

      {editable ? (
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="grid gap-1">
            <label htmlFor="globe-pin-name" className="text-sm font-medium text-ink">
              {t('travel.globe.card.name')}
            </label>
            <Input
              id="globe-pin-name"
              value={form.name}
              maxLength={120}
              onChange={(event) => {
                setForm((current) => ({ ...current, name: event.target.value }));
              }}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor="globe-pin-city" className="text-sm font-medium text-ink">
              {t('travel.globe.card.city')}
            </label>
            <Input
              id="globe-pin-city"
              value={form.city}
              maxLength={120}
              onChange={(event) => {
                setForm((current) => ({ ...current, city: event.target.value }));
              }}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor="globe-pin-country" className="text-sm font-medium text-ink">
              {t('travel.globe.card.country')}
            </label>
            <Input
              id="globe-pin-country"
              value={form.country}
              maxLength={80}
              onChange={(event) => {
                setForm((current) => ({ ...current, country: event.target.value }));
              }}
            />
          </div>
        </div>
      ) : null}

      {error === null ? null : (
        <p role="alert" className="text-sm text-danger-ink">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="max-sm:min-h-11"
          iconStart={<Plane aria-hidden="true" />}
          loading={busy}
          disabled={done === 'trip'}
          onClick={createTripHere}
        >
          {t('travel.globe.card.createTrip')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="max-sm:min-h-11"
          iconStart={<Plus aria-hidden="true" />}
          loading={busy}
          disabled={done === 'wish'}
          onClick={addWish}
        >
          {t('travel.globe.card.addWish')}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="max-sm:min-h-11"
          loading={busy}
          disabled={done === 'visited'}
          onClick={markVisited}
        >
          {t('travel.globe.card.markVisited')}
        </Button>
      </div>

      {canMap ? (
        <a
          href={travelMapOpenUrl(lat, lon)}
          target="_blank"
          rel="noreferrer noopener"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
        >
          <ExternalLink aria-hidden="true" className="size-4" />
          {t('travel.globe.card.openMap')}
        </a>
      ) : (
        <p className="text-sm text-ink-3">{t('travel.globe.card.noLocation')}</p>
      )}

      <Dialog open={tripOpen} onOpenChange={setTripOpen}>
        <DialogContent closeLabel={t('common.close')} size="sm">
          <DialogHeader>
            <DialogTitle>{t('travel.globe.card.tripTitle')}</DialogTitle>
            <DialogDescription>{t('travel.globe.card.tripDescription')}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3">
            <Field label={t('travel.globe.card.tripArea')}>
              <Select
                value={areaId}
                onChange={(event) => {
                  setAreaId(event.target.value);
                }}
              >
                <option value="">{t('travel.globe.card.tripNoArea')}</option>
                {(areas.data?.items ?? []).map((area) => (
                  <option key={area.id} value={area.id}>
                    {area.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('travel.globe.card.tripCupola')}>
              <Select
                value={cupolaId}
                onChange={(event) => {
                  setCupolaId(event.target.value);
                }}
              >
                <option value="">{t('travel.globe.card.tripPersonal')}</option>
                {(cupolas.data?.items ?? [])
                  .filter((cupola) => !cupola.isPersonal)
                  .map((cupola) => (
                    <option key={cupola.id} value={cupola.id}>
                      {cupola.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <fieldset className="grid gap-2">
              <legend className="text-md font-medium text-ink">
                {t('travel.globe.card.tripTags')}
              </legend>
              {(tags.data?.items ?? []).length === 0 ? (
                <p className="text-sm text-ink-3">{t('travel.globe.card.tripNoTags')}</p>
              ) : (
                <ul className="grid gap-1.5">
                  {(tags.data?.items ?? []).map((tag) => (
                    <li key={tag.id}>
                      <label className="inline-flex items-center gap-2 text-sm text-ink-2">
                        <Checkbox
                          checked={tagIds.includes(tag.id)}
                          onCheckedChange={() => {
                            setTagIds((current) =>
                              current.includes(tag.id)
                                ? current.filter((item) => item !== tag.id)
                                : [...current, tag.id],
                            );
                          }}
                        />
                        <bdi>{tag.name}</bdi>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </fieldset>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setTripOpen(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="button" loading={busy} onClick={confirmTrip}>
              {t('travel.globe.card.tripConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
