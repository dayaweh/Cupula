import type { TravelPlaceSearchItem } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Input } from '@cupula/ui';
import { useState } from 'react';
import { useGeocodeTravelPlace } from '../../../api/travel-place-hooks.ts';

export interface PlaceSearchProps {
  readonly onPick: (item: TravelPlaceSearchItem) => void;
  readonly onSearch?: (term: string) => void;
}

export function PlaceSearch({ onPick, onSearch }: PlaceSearchProps) {
  const t = useT();
  const geocode = useGeocodeTravelPlace();
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<readonly TravelPlaceSearchItem[] | null>(null);
  const [failed, setFailed] = useState(false);

  const submit = async () => {
    const query = term.trim();
    if (query.length === 0 || geocode.isPending) return;
    setFailed(false);
    onSearch?.(query);
    try {
      const found = await geocode.mutateAsync(query);
      setResults(found.items);
    } catch {
      setResults([]);
      setFailed(true);
    }
  };

  return (
    <div className="grid gap-2">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <div className="grid min-w-0 flex-1 gap-1">
          <label htmlFor="globe-place-search" className="text-sm font-medium text-ink">
            {t('travel.globe.search.label')}
          </label>
          <Input
            id="globe-place-search"
            value={term}
            maxLength={120}
            placeholder={t('travel.globe.search.placeholder')}
            autoComplete="off"
            onChange={(event) => {
              setTerm(event.target.value);
            }}
          />
        </div>
        <Button type="submit" className="max-sm:min-h-11" loading={geocode.isPending}>
          {t('travel.globe.search.submit')}
        </Button>
      </form>

      <p className="text-sm text-ink-3">{t('travel.globe.search.hint')}</p>

      {failed ? (
        <p role="alert" className="text-sm text-danger-ink">
          {t('travel.globe.search.error')}
        </p>
      ) : null}

      {results === null ? null : results.length === 0 ? (
        <p className="text-sm text-ink-2">{t('travel.globe.search.empty')}</p>
      ) : (
        <ul aria-label={t('travel.globe.search.results')} className="grid gap-1">
          {results.map((item, index) => (
            <li key={`${item.displayName}-${String(index)}`}>
              <button
                type="button"
                aria-label={t('travel.globe.search.result', { name: item.name })}
                className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-left text-sm text-ink hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-action"
                onClick={() => {
                  onPick(item);
                }}
              >
                <bdi>{item.displayName}</bdi>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
