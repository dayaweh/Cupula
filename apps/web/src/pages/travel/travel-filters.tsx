import type { CupolaSummary, LifeArea, Tag, TravelStatus, TravelTripSort } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Card, Field, Input, Select } from '@cupula/ui';
import { X } from 'lucide-react';
import { TRAVEL_STATUS_LABEL_KEY } from './travel-format.ts';

const OPEN_STATUSES = ['planning', 'booked', 'ongoing', 'done'] as const;

export interface TravelFiltersProps {
  readonly searchText: string;
  readonly status: TravelStatus | '';
  readonly cupolaId: string;
  readonly areaId: string;
  readonly tagId: string;
  readonly year: string;
  readonly sort: TravelTripSort;
  readonly cupolas: readonly CupolaSummary[];
  readonly areas: readonly LifeArea[];
  readonly tags: readonly Tag[];
  readonly active: boolean;
  readonly onSearchTextChange: (value: string) => void;
  readonly onStatusChange: (value: TravelStatus | '') => void;
  readonly onCupolaChange: (value: string) => void;
  readonly onAreaChange: (value: string) => void;
  readonly onTagChange: (value: string) => void;
  readonly onYearChange: (value: string) => void;
  readonly onSortChange: (value: TravelTripSort) => void;
  readonly onClear: () => void;
}

function travelYears(today = new Date()): number[] {
  const current = today.getUTCFullYear();
  return Array.from({ length: 8 }, (_, index) => current + 3 - index);
}

export function TravelFilters({
  searchText,
  status,
  cupolaId,
  areaId,
  tagId,
  year,
  sort,
  cupolas,
  areas,
  tags,
  active,
  onSearchTextChange,
  onStatusChange,
  onCupolaChange,
  onAreaChange,
  onTagChange,
  onYearChange,
  onSortChange,
  onClear,
}: TravelFiltersProps) {
  const t = useT();
  const sharedCupolas = cupolas.filter((cupola) => !cupola.isPersonal);

  return (
    <Card padding="md">
      <form
        aria-label={t('travel.filters.label')}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <Field label={t('travel.filters.search')}>
          <Input
            type="search"
            value={searchText}
            placeholder={t('travel.filters.searchPlaceholder')}
            onChange={(event) => {
              onSearchTextChange(event.target.value);
            }}
          />
        </Field>

        <Field label={t('travel.filters.status')}>
          <Select
            value={status}
            onChange={(event) => {
              onStatusChange(event.target.value as TravelStatus | '');
            }}
          >
            <option value="">{t('travel.filters.allStatuses')}</option>
            <option value="dream">{t(TRAVEL_STATUS_LABEL_KEY.dream)}</option>
            <optgroup label={t('travel.statusGroup.open')}>
              {OPEN_STATUSES.map((value) => (
                <option key={value} value={value}>
                  {t(TRAVEL_STATUS_LABEL_KEY[value])}
                </option>
              ))}
            </optgroup>
            <optgroup label={t('travel.statusGroup.archive')}>
              <option value="cancelled">{t(TRAVEL_STATUS_LABEL_KEY.cancelled)}</option>
            </optgroup>
          </Select>
        </Field>

        <Field label={t('travel.filters.cupola')}>
          <Select
            value={cupolaId}
            onChange={(event) => {
              onCupolaChange(event.target.value);
            }}
          >
            <option value="">{t('travel.filters.allCupolas')}</option>
            {sharedCupolas.map((cupola) => (
              <option key={cupola.id} value={cupola.id}>
                {cupola.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('travel.filters.area')}>
          <Select
            value={areaId}
            onChange={(event) => {
              onAreaChange(event.target.value);
            }}
          >
            <option value="">{t('travel.filters.allAreas')}</option>
            {areas.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('travel.filters.tag')}>
          <Select
            value={tagId}
            onChange={(event) => {
              onTagChange(event.target.value);
            }}
          >
            <option value="">{t('travel.filters.allTags')}</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('travel.filters.year')}>
          <Select
            value={year}
            onChange={(event) => {
              onYearChange(event.target.value);
            }}
          >
            <option value="">{t('travel.filters.allYears')}</option>
            {travelYears().map((value) => (
              <option key={value} value={String(value)}>
                {value}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('travel.filters.sort')}>
          <Select
            value={sort}
            onChange={(event) => {
              onSortChange(event.target.value as TravelTripSort);
            }}
          >
            <option value="date">{t('travel.filters.sortDate')}</option>
            <option value="name">{t('travel.filters.sortName')}</option>
            <option value="created">{t('travel.filters.sortCreated')}</option>
          </Select>
        </Field>

        <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
          <Button
            type="button"
            variant="secondary"
            className="max-sm:min-h-11"
            disabled={!active}
            iconStart={<X aria-hidden="true" />}
            onClick={onClear}
          >
            {t('travel.filters.clear')}
          </Button>
        </div>
      </form>
    </Card>
  );
}
