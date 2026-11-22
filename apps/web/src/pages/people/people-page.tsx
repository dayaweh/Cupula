import { useT } from '@cupula/i18n/react';
import { PEOPLE_CADENCE_FILTERS, PEOPLE_SORTS } from '@cupula/contracts';
import type { PersonCadenceFilter, PersonSort } from '@cupula/contracts';
import { Button, EmptyState, Field, Input, PageHeader } from '@cupula/ui';
import { Plus, UsersRound } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { NavLink, useSearchParams } from 'react-router';
import { useCircles } from '../../api/circles-hooks.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { usePeopleList } from '../../api/people-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { CircleDialog } from './circle-dialog.tsx';
import { PersonForm } from './person-form.tsx';
import { PeopleTransferMenu } from './people-transfer.tsx';
import { NEW_PERSON_SHORTCUT, QuickCreatePerson, useNewPersonShortcut } from './quick-create.tsx';
import { PeopleFilters } from './people-filters.tsx';
import { PeopleList } from './people-list.tsx';

type PeopleSection = 'all' | 'toContact' | 'birthdays';

const TABS = [
  { section: 'all', to: '/pessoas', labelKey: 'people.area.all', end: true },
  {
    section: 'toContact',
    to: '/pessoas/a-contatar',
    labelKey: 'people.area.toContact',
    end: false,
  },
  {
    section: 'birthdays',
    to: '/pessoas/aniversarios',
    labelKey: 'people.area.birthdays',
    end: false,
  },
] as const;

const tabClass =
  '-mb-px inline-flex h-10 items-center border-b-2 border-transparent text-md font-medium whitespace-nowrap text-ink-3 ' +
  'transition-[color,border-color] duration-(--dur-1) ease-soft hover:text-ink ' +
  'aria-[current=page]:border-action aria-[current=page]:text-ink max-sm:h-11';

export interface PeopleChromeProps {
  readonly active: PeopleSection;
  readonly children: ReactNode;
}

export function PeopleChrome({ active, children }: PeopleChromeProps) {
  const t = useT();
  const [createOpen, setCreateOpen] = useState(false);
  const [circlesOpen, setCirclesOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const circles = useCircles();
  useDocumentTitle(t('people.pages.title'));
  const openCreate = useCallback(() => {
    setCreateOpen(true);
  }, []);
  useNewPersonShortcut(openCreate, !createOpen && !formOpen && !circlesOpen);

  return (
    <div data-area="people" className="grid gap-5">
      <PageHeader
        title={t('people.pages.title')}
        description={t('areas.people.description')}
        icon={<UsersRound aria-hidden="true" />}
        actions={
          <>
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                setCirclesOpen(true);
              }}
            >
              {t('people.circles.title')}
            </Button>
            <PeopleTransferMenu />
            <Button
              className="max-sm:min-h-11"
              aria-keyshortcuts={NEW_PERSON_SHORTCUT}
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('people.pages.newPerson')}
            </Button>
          </>
        }
      />

      <nav aria-label={t('people.area.tabsLabel')} className="border-b border-line">
        <ul className="scroll-area -mx-4 flex gap-5 overflow-x-auto px-4 sm:-mx-page sm:px-page">
          {TABS.map((tab) => (
            <li key={tab.section}>
              <NavLink
                to={tab.to}
                end={tab.end}
                aria-current={active === tab.section ? 'page' : undefined}
                className={tabClass}
              >
                {t(tab.labelKey)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      {children}

      <QuickCreatePerson
        open={createOpen}
        onOpenChange={setCreateOpen}
        circles={circles.data?.items ?? []}
        onMore={() => {
          setFormOpen(true);
        }}
      />
      <PersonForm open={formOpen} onOpenChange={setFormOpen} />
      <CircleDialog open={circlesOpen} onOpenChange={setCirclesOpen} />
    </div>
  );
}

export function PeoplePage() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const [searchText, setSearchText] = useState(() => params.get('q') ?? '');
  const [search, setSearch] = useState(() => params.get('q')?.trim() ?? '');
  const [circleId, setCircleId] = useState(() => params.get('circulo') ?? '');
  const [tagId, setTagId] = useState(() => params.get('tag') ?? '');
  const [areaId, setAreaId] = useState(() => params.get('area') ?? '');
  const [cadence, setCadence] = useState<PersonCadenceFilter | ''>(() => {
    const value = params.get('cadencia');
    return value !== null && (PEOPLE_CADENCE_FILTERS as readonly string[]).includes(value)
      ? (value as PersonCadenceFilter)
      : '';
  });
  const [sort, setSort] = useState<PersonSort>(() => {
    const value = params.get('ordem');
    return value !== null && (PEOPLE_SORTS as readonly string[]).includes(value)
      ? (value as PersonSort)
      : 'name';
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
        put('q', search.trim());
        put('circulo', circleId);
        put('tag', tagId);
        put('area', areaId);
        put('cadencia', cadence);
        put('ordem', sort === 'name' ? '' : sort);
        return next.toString() === current.toString() ? current : next;
      },
      { replace: true },
    );
  }, [search, circleId, tagId, areaId, cadence, sort, setParams]);

  const circles = useCircles();
  const tags = useTags();
  const areas = useLifeAreas();
  const list = usePeopleList({
    ...(search === '' ? {} : { q: search }),
    ...(circleId === '' ? {} : { circleId }),
    ...(tagId === '' ? {} : { tagId }),
    ...(areaId === '' ? {} : { areaId }),
    ...(cadence === '' ? {} : { cadence }),
    sort,
  });
  const items = list.data?.items ?? [];
  const hasFilters =
    search !== '' || circleId !== '' || tagId !== '' || areaId !== '' || cadence !== '';

  const clearFilters = () => {
    setSearchText('');
    setSearch('');
    setCircleId('');
    setTagId('');
    setAreaId('');
    setCadence('');
    setSort('name');
  };

  return (
    <PeopleChrome active="all">
      <div role="region" aria-label={t('people.list.label')} className="grid gap-4">
        <Field label={t('people.list.search')}>
          <Input
            type="search"
            value={searchText}
            placeholder={t('people.list.searchPlaceholder')}
            onChange={(event) => {
              setSearchText(event.target.value);
            }}
          />
        </Field>

        <PeopleFilters
          circleId={circleId}
          tagId={tagId}
          areaId={areaId}
          cadence={cadence}
          sort={sort}
          circles={circles.data?.items ?? []}
          tags={tags.data?.items ?? []}
          areas={areas.data?.items ?? []}
          active={hasFilters}
          onCircleChange={setCircleId}
          onTagChange={setTagId}
          onAreaChange={setAreaId}
          onCadenceChange={setCadence}
          onSortChange={setSort}
          onClear={clearFilters}
        />

        {list.isPending ? (
          <LoadingRows label={t('people.list.loading')} rows={4} />
        ) : list.isError ? (
          <LoadError
            title={t('people.list.errorTitle')}
            error={list.error}
            onRetry={() => {
              void list.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={hasFilters ? t('people.list.filteredEmptyTitle') : t('people.list.emptyTitle')}
            description={
              hasFilters
                ? t('people.list.filteredEmptyDescription')
                : t('people.list.emptyDescription')
            }
            size="sm"
          />
        ) : (
          <>
            <p className="text-sm text-ink-3" aria-live="polite">
              {t('people.list.count', { count: items.length })}
            </p>
            <PeopleList items={items} label={t('people.list.label')} />
          </>
        )}
      </div>
    </PeopleChrome>
  );
}
