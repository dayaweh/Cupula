import type { Settings, WeatherPlace } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Field, Input, useToast } from '@cupula/ui';
import { MapPin, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import { useWeatherPlaces } from '../../api/weather-hooks.ts';
import { SettingsCard } from './parts.tsx';

const DEBOUNCE_MS = 250;

export function WeatherSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const [term, setTerm] = useState('');
  const [debounced, setDebounced] = useState('');
  const city = settings.weather.city;
  const online = settings.online.enabled;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebounced(term.trim());
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [term]);

  const places = useWeatherPlaces(debounced, online);

  const choose = (place: WeatherPlace) => {
    patch.mutate(
      { weather: { city: place } },
      {
        onSuccess: () => {
          setTerm('');
          setDebounced('');
          toast({ tone: 'success', title: t('settings.weather.saved') });
        },
        onError: (error) => {
          notifyError(error, t('settings.weather.failed'));
        },
      },
    );
  };

  return (
    <SettingsCard
      title={t('settings.weather.title')}
      description={t('settings.weather.description')}
    >
      <div className="grid gap-4">
        {city === null ? (
          <p className="text-md text-ink-2">{t('settings.weather.empty')}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex min-w-0 items-center gap-2 text-md text-ink">
              <MapPin aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
              <span className="min-w-0 truncate">
                <strong className="font-medium">{city.name}</strong>
                {city.admin === null ? '' : ` · ${city.admin}`} · {city.country}
              </span>
            </p>
            <Button
              variant="ghost"
              size="sm"
              iconStart={<X aria-hidden="true" />}
              loading={patch.isPending}
              onClick={() => {
                patch.mutate(
                  { weather: { city: null } },
                  {
                    onSuccess: () => {
                      toast({ tone: 'neutral', title: t('settings.weather.saved') });
                    },
                    onError: (error) => {
                      notifyError(error, t('settings.weather.failed'));
                    },
                  },
                );
              }}
            >
              {t('settings.weather.clear')}
            </Button>
          </div>
        )}

        {online ? null : (
          <p className="rounded-md border border-line-strong bg-warning-soft px-3 py-2 text-sm text-warning-ink">
            {t('settings.weather.onlineOff')}
          </p>
        )}

        <Field
          label={t('settings.weather.search')}
          hint={t('settings.weather.searchHelp')}
          className="max-w-md"
        >
          <Input
            value={term}
            placeholder={t('settings.weather.placeholder')}
            maxLength={80}
            disabled={!online}
            onChange={(event) => {
              setTerm(event.target.value);
            }}
          />
        </Field>

        {online && debounced.length >= 2 ? (
          places.isPending ? (
            <p className="text-sm text-ink-3">{t('common.loading')}</p>
          ) : (
            <ul aria-label={t('settings.weather.search')} className="grid gap-1">
              {(places.data?.items ?? []).map((place) => (
                <li key={`${place.latitude}-${place.longitude}-${place.name}`}>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full justify-start"
                    onClick={() => {
                      choose(place);
                    }}
                  >
                    {place.name}, {place.country}
                    {place.admin === null ? '' : ` · ${place.admin}`}
                  </Button>
                </li>
              ))}
              {(places.data?.items.length ?? 0) === 0 ? (
                <li className="text-sm text-ink-3">{t('settings.weather.noResults')}</li>
              ) : null}
            </ul>
          )
        ) : null}
      </div>
    </SettingsCard>
  );
}
