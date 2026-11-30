import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import type { WeatherCondition } from '@cupula/contracts';
import { cn } from '@cupula/ui';
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudRainWind,
  CloudSun,
  Snowflake,
  Sun,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useWeather } from '../../api/weather-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { HomeCardShell } from './home-card-shell.tsx';

const CONDITION_ICONS: Record<WeatherCondition, LucideIcon> = {
  clear: Sun,
  partly_cloudy: CloudSun,
  cloudy: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: Snowflake,
  showers: CloudRainWind,
  thunderstorm: CloudLightning,
};

const CONDITION_LABELS: Record<WeatherCondition, MessageKey> = {
  clear: 'home.weather.conditionClear',
  partly_cloudy: 'home.weather.conditionPartlyCloudy',
  cloudy: 'home.weather.conditionCloudy',
  fog: 'home.weather.conditionFog',
  drizzle: 'home.weather.conditionDrizzle',
  rain: 'home.weather.conditionRain',
  snow: 'home.weather.conditionSnow',
  showers: 'home.weather.conditionShowers',
  thunderstorm: 'home.weather.conditionThunderstorm',
};

const ONE_HOUR = 60 * 60 * 1_000;

function weekdayShort(day: string): string {
  const [year, month, date] = day.split('-').map(Number);
  const instant = Date.UTC(year ?? 0, (month ?? 1) - 1, date ?? 1, 12);
  return new Intl.DateTimeFormat('pt-BR', { weekday: 'short', timeZone: 'UTC' }).format(
    new Date(instant),
  );
}

export interface TodayWeatherProps {
  readonly now?: number;
}

export function TodayWeather({ now }: TodayWeatherProps = {}) {
  const t = useT();
  const weather = useWeather();
  const [clock] = useState(() => now ?? Date.now());

  if (weather.isPending) {
    return (
      <HomeCardShell
        id="clima"
        title={t('home.weather.title')}
        icon={<CloudSun aria-hidden="true" className="size-5" />}
        area="calendar"
      >
        <LoadingRows label={t('home.weather.loading')} rows={2} />
      </HomeCardShell>
    );
  }

  if (weather.isError) {
    return (
      <HomeCardShell
        id="clima"
        title={t('home.weather.title')}
        icon={<CloudSun aria-hidden="true" className="size-5" />}
        area="calendar"
      >
        <LoadError
          size="sm"
          title={t('home.weather.errorTitle')}
          error={weather.error}
          onRetry={() => {
            void weather.refetch();
          }}
        />
      </HomeCardShell>
    );
  }

  if (weather.data === null) return null;

  const data = weather.data;
  const age = Math.max(0, clock - data.fetchedAt);
  const old = data.stale || age > ONE_HOUR;
  const hours = Math.max(1, Math.floor(age / ONE_HOUR));
  const CurrentIcon = CONDITION_ICONS[data.current.condition];

  return (
    <HomeCardShell
      id="clima"
      title={t('home.weather.title')}
      icon={<CurrentIcon aria-hidden="true" className="size-5" />}
      area="calendar"
      meta={<span className="text-sm text-ink-3">{data.city.name}</span>}
      footer={
        old ? (
          <p className="text-xs text-ink-3">{t('home.weather.updated', { count: hours })}</p>
        ) : null
      }
    >
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-12 shrink-0 place-items-center text-area-deep"
        >
          <CurrentIcon className="size-9" />
        </span>
        <div className="grid min-w-0">
          <p className="font-display text-4xl leading-none font-light text-ink tabular-nums">
            {Math.round(data.current.temperatureC)}°
          </p>
          <p className="text-sm text-ink-2">{t(CONDITION_LABELS[data.current.condition])}</p>
        </div>
      </div>
      <ul className="grid gap-1.5">
        {data.days.map((day, index) => {
          const Icon = CONDITION_ICONS[day.condition];
          return (
            <li key={day.day} className="flex min-w-0 items-center gap-2 text-sm">
              <span className="w-10 shrink-0 text-ink-3">
                {index === 0 ? t('home.weather.today') : weekdayShort(day.day)}
              </span>
              <Icon aria-hidden="true" className={cn('size-4 shrink-0 text-area-deep')} />
              <span className="ml-auto text-ink-2 tabular-nums">
                {t('home.weather.minMax', {
                  min: Math.round(day.minC),
                  max: Math.round(day.maxC),
                })}
              </span>
            </li>
          );
        })}
      </ul>
    </HomeCardShell>
  );
}
