import type { TravelCurrencyCode, TravelRate } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Field, Input, Select } from '@cupula/ui';
import { useEffect } from 'react';
import { useTravelRate } from '../../api/travel-hooks.ts';
import { formatDayShort, formatRate, formatTripDay } from './travel-format.ts';

export type RateMode = 'auto' | 'manual';

export function parseRateText(text: string): number | null {
  const body = text.replace(/\u00a0/g, ' ').trim();
  const match = /^(\d+)(?:[.,](\d{1,8}))?$/.exec(body);
  if (match === null) return null;
  const whole = match[1] ?? '';
  const fraction = (match[2] ?? '').padEnd(8, '0');
  const rateScaled = Number(`${whole}${fraction}`);
  return Number.isSafeInteger(rateScaled) && rateScaled >= 1 ? rateScaled : null;
}

export interface RateFieldProps {
  readonly currency: TravelCurrencyCode;
  readonly day: string;
  readonly online: boolean;
  readonly mode: RateMode;
  readonly manualText: string;
  readonly manualError?: string | undefined;
  readonly onModeChange: (mode: RateMode) => void;
  readonly onManualTextChange: (text: string) => void;
  readonly onRateChange: (rate: TravelRate | null) => void;
}

export function RateField({
  currency,
  day,
  online,
  mode,
  manualText,
  manualError,
  onModeChange,
  onManualTextChange,
  onRateChange,
}: RateFieldProps) {
  const t = useT();
  const isBrl = currency === 'BRL';
  const fetchable = !isBrl && online && mode === 'auto' && day.length > 0;
  const rate = useTravelRate({ currency, day }, fetchable);

  useEffect(() => {
    onRateChange(fetchable ? (rate.data ?? null) : null);
  }, [fetchable, onRateChange, rate.data]);

  if (isBrl) {
    return <p className="text-sm text-ink-3">{t('travel.money.rate.brl')}</p>;
  }

  const manual = mode === 'manual';

  return (
    <div className="grid gap-2">
      {online ? (
        <Field label={t('travel.money.rate.label')}>
          <Select
            value={mode}
            onChange={(event) => {
              onModeChange(event.target.value === 'manual' ? 'manual' : 'auto');
            }}
          >
            <option value="auto">{t('travel.money.rate.automatic')}</option>
            <option value="manual">{t('travel.money.rate.manual')}</option>
          </Select>
        </Field>
      ) : (
        <p role="status" className="text-sm font-medium text-warning-ink">
          {t('travel.money.rate.offline')}
        </p>
      )}

      {manual ? (
        <Field
          label={t('travel.money.rate.manualField', { currency })}
          help={t('travel.money.rate.manualHint')}
          error={manualError}
        >
          <div className="flex flex-wrap items-center gap-2">
            <Input
              inputMode="decimal"
              className="max-w-40 tabular-nums"
              value={manualText}
              placeholder="6,12"
              onChange={(event) => {
                onManualTextChange(event.target.value);
              }}
            />
            <Badge tone="warning">{t('travel.money.rate.manual')}</Badge>
          </div>
        </Field>
      ) : (
        <div className="grid gap-1" aria-live="polite">
          {rate.isPending ? (
            <p className="text-sm text-ink-3">{t('travel.money.rate.loading')}</p>
          ) : rate.isError ? (
            <p role="alert" className="text-sm font-medium text-warning-ink">
              {t('travel.money.rate.missing')}
            </p>
          ) : (
            <>
              <p className="text-sm text-ink-2">
                {t('travel.money.rate.autoNote', {
                  rate: formatRate(rate.data.rateScaled),
                  currency,
                })}
              </p>
              {rate.data.day === day ? (
                <p className="text-sm text-ink-3">
                  {t('travel.money.rate.rateDay', { day: formatTripDay(rate.data.day) })}
                </p>
              ) : (
                <p className="flex flex-wrap items-center gap-2 text-sm text-warning-ink">
                  <span>
                    {t('travel.money.rate.staleDay', {
                      day: formatDayShort(rate.data.day),
                    })}
                  </span>
                  <Badge tone="warning">{t('travel.money.rate.staleWarning')}</Badge>
                  {rate.data.stale ? (
                    <Badge tone="warning">{t('travel.money.rate.stale')}</Badge>
                  ) : null}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
