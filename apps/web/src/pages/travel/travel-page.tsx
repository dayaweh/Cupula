import { TRAVEL_STATUSES, type TravelStatus, type TravelTripSort } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState, PageHeader } from '@cupula/ui';
import { Plane, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, useNavigate, useSearchParams } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { useTravelTrips } from '../../api/travel-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { TravelFilters } from './travel-filters.tsx';
import { NEW_TRIP_SHORTCUT, useNewTripShortcut } from './travel-form.tsx';
import { TravelList } from './travel-list.tsx';

const TABS = [
  { key: 'trips', to: '/viagens', labelKey: 'travel.nav.trips', end: true },
  { key: 'wishlist', to: '/viagens/quero-conhecer', labelKey: 'travel.nav.wishlist', end: false },
  { key: 'visited', to: '/viagens/por-onde-andei', labelKey: 'travel.nav.visited', end: false },
  { key: 'templates', to: '/viagens/modelos', labelKey: 'travel.nav.templates', end: false },
] as const;

const tabClass =
  '-mb-px inline-flex h-10 items-center border-b-2 border-transparent text-md font-medium whitespace-nowrap text-ink-3 ' +
  'transition-[color,border-color] duration-(--dur-1) ease-soft hover:text-ink ' +
  'aria-[current=page]:border-action aria-[current=page]:text-ink max-sm:h-11';

export interface TravelNavProps {
  readonly active: 'trips' | 'wishlist' | 'visited' | 'templates';
}

export function TravelNav({ active }: TravelNavProps) {
  const t = useT();
  return (
    <nav aria-label={t('travel.nav.label')} className="min-w-0">
      <ul className="scroll-area -mx-4 flex gap-5 overflow-x-auto border-b border-line px-4 sm:-mx-page sm:px-page">
        {TABS.map((tab) => (
          <li key={tab.to}>
            <NavLink
              to={tab.to}
              end={tab.end}
              aria-current={active === tab.key ? 'page' : undefined}
              className={tabClass}
            >
              {t(tab.labelKey)}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function statusParam(value: string | null): TravelStatus | '' {
  if (value === 'sonho') return 'dream';
  return value !== null && (TRAVEL_STATUSES as readonly string[]).includes(value)
    ? (value as TravelStatus)
    : '';
}

function sortParam(value: string | null): TravelTripSort {
  return value === 'name' || value === 'created' ? value : 'date';
}

export function TravelPage() {
  const t = useT();
  const navigate = useNavigate();
  useDocumentTitle(t('travel.list.title'));
  const [params, setParams] = useSearchParams();
  const [searchText, setSearchText] = useState(() => params.get('q') ?? '');
  const [search, setSearch] = useState(() => params.get('q')?.trim() ?? '');
  const [status, setStatus] = useState<TravelStatus | ''>(() => statusParam(params.get('status')));
  const [cupolaId, setCupolaId] = useState(() => params.get('cupula') ?? '');
  const [areaId, setAreaId] = useState(() => params.get('area') ?? '');
  const [tagId, setTagId] = useState(() => params.get('tag') ?? '');
  const [year, setYear] = useState(() => params.get('ano') ?? '');
  const [sort, setSort] = useState<TravelTripSort>(() => sortParam(params.get('ordem')));

  useNewTripShortcut(() => {
    void navigate('/viagens/nova');
  });

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchText.trim());
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [searchText]);

  useEffect(() => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        const put = (key: string, value: string) => {
          if (value === '') next.delete(key);
          else next.set(key, value);
        };
        put('q', search);
        put('status', status === 'dream' ? 'sonho' : status);
        put('cupula', cupolaId);
        put('area', areaId);
        put('tag', tagId);
        put('ano', year);
        put('ordem', sort === 'date' ? '' : sort);
        return next.toString() === current.toString() ? current : next;
      },
      { replace: true },
    );
  }, [search, status, cupolaId, areaId, tagId, year, sort, setParams]);

  const cupolas = useCupolas();
  const areas = useLifeAreas();
  const tags = useTags();
  const list = useTravelTrips({
    ...(status === '' ? {} : { status }),
    ...(cupolaId === '' ? {} : { cupolaId }),
    ...(areaId === '' ? {} : { areaId }),
    ...(tagId === '' ? {} : { tagId }),
    ...(year === '' ? {} : { year: Number(year) }),
    ...(search === '' ? {} : { q: search }),
    sort,
  });

  const items = list.data?.pages.flatMap((page) => page.items) ?? [];
  const dreams = status === '' ? items.filter((trip) => trip.status === 'dream') : [];
  const listed = status === '' ? items.filter((trip) => trip.status !== 'dream') : items;
  const hasFilters =
    search !== '' ||
    status !== '' ||
    cupolaId !== '' ||
    areaId !== '' ||
    tagId !== '' ||
    year !== '';

  const clearFilters = () => {
    setSearchText('');
    setSearch('');
    setStatus('');
    setCupolaId('');
    setAreaId('');
    setTagId('');
    setYear('');
    setSort('date');
  };

  const openCreate = () => {
    void navigate('/viagens/nova');
  };

  return (
    <div data-area="travel" className="grid gap-5">
      <PageHeader
        title={t('travel.list.title')}
        description={t('areas.travel.description')}
        icon={<Plane aria-hidden="true" />}
        actions={
          <Button
            className="max-sm:min-h-11"
            aria-keyshortcuts={NEW_TRIP_SHORTCUT}
            iconStart={<Plus aria-hidden="true" />}
            onClick={openCreate}
          >
            {t('travel.list.create')}
          </Button>
        }
      />

      <TravelNav active="trips" />

      <div role="region" aria-label={t('travel.list.label')} className="grid gap-4">
        <TravelFilters
          searchText={searchText}
          status={status}
          cupolaId={cupolaId}
          areaId={areaId}
          tagId={tagId}
          year={year}
          sort={sort}
          cupolas={cupolas.data?.items ?? []}
          areas={areas.data?.items ?? []}
          tags={tags.data?.items ?? []}
          active={hasFilters}
          onSearchTextChange={setSearchText}
          onStatusChange={setStatus}
          onCupolaChange={setCupolaId}
          onAreaChange={setAreaId}
          onTagChange={setTagId}
          onYearChange={setYear}
          onSortChange={setSort}
          onClear={clearFilters}
        />

        {list.isPending ? (
          <LoadingRows label={t('travel.list.loading')} rows={4} />
        ) : list.isError ? (
          <LoadError
            title={t('travel.list.errorTitle')}
            error={list.error}
            onRetry={() => {
              void list.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={hasFilters ? t('travel.list.filteredEmptyTitle') : t('travel.list.emptyTitle')}
            description={
              hasFilters
                ? t('travel.list.filteredEmptyDescription')
                : t('travel.list.emptyDescription')
            }
            size="sm"
            action={
              <Button
                className="max-sm:min-h-11"
                aria-keyshortcuts={NEW_TRIP_SHORTCUT}
                iconStart={<Plus aria-hidden="true" />}
                onClick={openCreate}
              >
                {t('travel.list.create')}
              </Button>
            }
          />
        ) : (
          <>
            {dreams.length === 0 ? null : (
              <section aria-label={t('travel.list.sonhosTitle')} className="grid gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-xl leading-snug font-medium text-ink">
                    {t('travel.list.sonhosTitle')}
                  </h2>
                  <NavLink
                    to="/viagens/quero-conhecer"
                    className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                  >
                    {t('travel.list.seeOnGlobe')}
                  </NavLink>
                </div>
                <TravelList items={dreams} label={t('travel.list.sonhosTitle')} />
              </section>
            )}

            {listed.length === 0 ? null : (
              <section className="grid gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-xl leading-snug font-medium text-ink">
                    {t('travel.nav.trips')}
                  </h2>
                  <p className="text-sm text-ink-3" aria-live="polite">
                    {t('travel.list.count', { count: listed.length })}
                  </p>
                </div>
                <TravelList items={listed} label={t('travel.list.label')} />
              </section>
            )}

            {list.hasNextPage ? (
              <div className="justify-self-center">
                <Button
                  variant="secondary"
                  className="max-sm:min-h-11"
                  loading={list.isFetchingNextPage}
                  onClick={() => {
                    void list.fetchNextPage();
                  }}
                >
                  {t('travel.list.loadMore')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
