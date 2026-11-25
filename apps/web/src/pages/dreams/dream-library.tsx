import type { Dream, DreamHorizonKind, DreamSort, DreamStatus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
} from '@cupula/ui';
import { MoreVertical, Plus, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useDreamBoards } from '../../api/dream-board-hooks.ts';
import { useDreams } from '../../api/dream-hooks.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { DreamCard } from './dream-card.tsx';
import { DeleteDreamDialog } from './delete-dialog.tsx';
import { CopyDreamDialog, PutOnBoardDialog } from './dream-detail.tsx';
import { DreamForm, NEW_DREAM_SHORTCUT, useNewDreamShortcut } from './dream-form.tsx';
import { DreamsNav } from './dreams-nav.tsx';
import { RealizeDreamDialog } from './realize-dialog.tsx';
import { TransformDialog } from './transform-dialog.tsx';

const STATUSES = ['dreaming', 'on_the_way'] as const;
const HORIZONS: readonly DreamHorizonKind[] = ['year', 'someday', 'date'];
const SORTS: readonly DreamSort[] = ['position', 'name', 'horizon', 'created'];

function statusParam(value: string | null): DreamStatus | '' {
  return value !== null && (STATUSES as readonly string[]).includes(value)
    ? (value as DreamStatus)
    : '';
}

function horizonParam(value: string | null): DreamHorizonKind | '' {
  return value !== null && (HORIZONS as readonly string[]).includes(value)
    ? (value as DreamHorizonKind)
    : '';
}

function sortParam(value: string | null): DreamSort {
  return value !== null && (SORTS as readonly string[]).includes(value)
    ? (value as DreamSort)
    : 'position';
}

export function DreamLibraryPage() {
  const t = useT();
  useDocumentTitle(t('dreams.library.title'));
  const [params, setParams] = useSearchParams();
  const [searchText, setSearchText] = useState(() => params.get('q') ?? '');
  const [search, setSearch] = useState(() => params.get('q')?.trim() ?? '');
  const [status, setStatus] = useState<DreamStatus | ''>(() => statusParam(params.get('status')));
  const [areaId, setAreaId] = useState(() => params.get('area') ?? '');
  const [tagId, setTagId] = useState(() => params.get('tag') ?? '');
  const [horizon, setHorizon] = useState<DreamHorizonKind | ''>(() =>
    horizonParam(params.get('horizonte')),
  );
  const [boardId, setBoardId] = useState(() => params.get('quadro') ?? '');
  const [cupolaId, setCupolaId] = useState(() => params.get('cupula') ?? '');
  const [sort, setSort] = useState<DreamSort>(() => sortParam(params.get('ordem')));
  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [realizeDream, setRealizeDream] = useState<Dream | null>(null);
  const [deleteDream, setDeleteDream] = useState<Dream | null>(null);
  const [putDream, setPutDream] = useState<Dream | null>(null);
  const [copyDream, setCopyDream] = useState<Dream | null>(null);
  const [transformId, setTransformId] = useState<string | null>(null);

  useNewDreamShortcut(() => {
    setFormOpen(true);
  }, !formOpen);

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
        put('status', status);
        put('area', areaId);
        put('tag', tagId);
        put('horizonte', horizon);
        put('quadro', boardId);
        put('cupula', cupolaId);
        put('ordem', sort === 'position' ? '' : sort);
        return next.toString() === current.toString() ? current : next;
      },
      { replace: true },
    );
  }, [search, status, areaId, tagId, horizon, boardId, cupolaId, sort, setParams]);

  const cupolas = useCupolas();
  const areas = useLifeAreas();
  const tags = useTags();
  const boards = useDreamBoards();
  const list = useDreams({
    ...(status === '' ? {} : { status }),
    ...(areaId === '' ? {} : { areaId }),
    ...(tagId === '' ? {} : { tagId }),
    ...(horizon === '' ? {} : { horizon }),
    ...(boardId === '' || boardId === 'none' ? {} : { boardId }),
    ...(cupolaId === '' ? {} : { cupolaId }),
    ...(search === '' ? {} : { q: search }),
    sort,
  });

  const pages = list.data?.pages.flatMap((page) => page.items) ?? [];
  const visible = status === '' ? pages.filter((dream) => dream.status !== 'realized') : pages;
  const items =
    boardId === 'none' ? visible.filter((dream) => dream.boardIds.length === 0) : visible;
  const hasFilters =
    search !== '' ||
    status !== '' ||
    areaId !== '' ||
    tagId !== '' ||
    horizon !== '' ||
    boardId !== '' ||
    cupolaId !== '';

  const clearFilters = () => {
    setSearchText('');
    setSearch('');
    setStatus('');
    setAreaId('');
    setTagId('');
    setHorizon('');
    setBoardId('');
    setCupolaId('');
    setSort('position');
  };

  const sharedCupolas = (cupolas.data?.items ?? []).filter((cupola) => !cupola.isPersonal);

  return (
    <div data-area="dreams" className="grid gap-5">
      <PageHeader
        title={t('dreams.library.title')}
        description={t('dreams.library.description')}
        icon={<Sparkles aria-hidden="true" />}
        actions={
          <>
            <Button variant="secondary" className="max-sm:min-h-11" asChild>
              <Link to="/sonhos/realizados">{t('dreams.library.seesRealized')}</Link>
            </Button>
            <Button
              className="max-sm:min-h-11"
              aria-keyshortcuts={NEW_DREAM_SHORTCUT}
              iconStart={<Plus aria-hidden="true" />}
              onClick={() => {
                setFormOpen(true);
              }}
            >
              {t('dreams.library.newDream')}
            </Button>
          </>
        }
      />

      <DreamsNav active="all" />

      <Card padding="md">
        <form
          aria-label={t('dreams.library.title')}
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          onSubmit={(event) => {
            event.preventDefault();
          }}
        >
          <Field label={t('dreams.library.search')}>
            <Input
              type="search"
              value={searchText}
              placeholder={t('dreams.library.searchPlaceholder')}
              onChange={(event) => {
                setSearchText(event.target.value);
              }}
            />
          </Field>

          <Field label={t('dreams.library.status')}>
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value as DreamStatus | '');
              }}
            >
              <option value="">{t('dreams.library.activeStatuses')}</option>
              <option value="dreaming">{t('dreams.status.dreaming')}</option>
              <option value="on_the_way">{t('dreams.status.onTheWay')}</option>
            </Select>
          </Field>

          <Field label={t('dreams.library.area')}>
            <Select
              value={areaId}
              onChange={(event) => {
                setAreaId(event.target.value);
              }}
            >
              <option value="">{t('dreams.library.allAreas')}</option>
              {(areas.data?.items ?? []).map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('dreams.library.tag')}>
            <Select
              value={tagId}
              onChange={(event) => {
                setTagId(event.target.value);
              }}
            >
              <option value="">{t('dreams.library.allTags')}</option>
              {(tags.data?.items ?? []).map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('dreams.library.horizon')}>
            <Select
              value={horizon}
              onChange={(event) => {
                setHorizon(event.target.value as DreamHorizonKind | '');
              }}
            >
              <option value="">{t('dreams.library.allHorizons')}</option>
              <option value="year">{t('dreams.form.horizonYear')}</option>
              <option value="someday">{t('dreams.form.horizonSomeday')}</option>
              <option value="date">{t('dreams.form.horizonDate')}</option>
            </Select>
          </Field>

          <Field label={t('dreams.library.board')}>
            <Select
              value={boardId}
              onChange={(event) => {
                setBoardId(event.target.value);
              }}
            >
              <option value="">{t('dreams.library.allBoards')}</option>
              <option value="none">{t('dreams.library.noBoard')}</option>
              {(boards.data?.items ?? []).map((board) => (
                <option key={board.id} value={board.id}>
                  {board.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('dreams.library.cupola')}>
            <Select
              value={cupolaId}
              onChange={(event) => {
                setCupolaId(event.target.value);
              }}
            >
              <option value="">{t('dreams.library.allCupolas')}</option>
              {sharedCupolas.map((cupola) => (
                <option key={cupola.id} value={cupola.id}>
                  {cupola.name}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('dreams.library.sort')}>
            <Select
              value={sort}
              onChange={(event) => {
                setSort(event.target.value as DreamSort);
              }}
            >
              <option value="position">{t('dreams.library.sortPosition')}</option>
              <option value="name">{t('dreams.library.sortName')}</option>
              <option value="horizon">{t('dreams.library.sortHorizon')}</option>
              <option value="created">{t('dreams.library.sortCreated')}</option>
            </Select>
          </Field>

          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-4">
            <Button
              type="button"
              variant="secondary"
              className="max-sm:min-h-11"
              disabled={!hasFilters}
              iconStart={<X aria-hidden="true" />}
              onClick={clearFilters}
            >
              {t('dreams.library.clear')}
            </Button>
          </div>
        </form>
      </Card>

      <div role="region" aria-label={t('dreams.library.title')} className="grid gap-4">
        {list.isPending ? (
          <LoadingRows label={t('dreams.library.loading')} rows={4} />
        ) : list.isError ? (
          <LoadError
            title={t('dreams.library.errorTitle')}
            error={list.error}
            onRetry={() => {
              void list.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={
              hasFilters ? t('dreams.library.filteredEmptyTitle') : t('dreams.library.emptyTitle')
            }
            description={
              hasFilters
                ? t('dreams.library.filteredEmptyDescription')
                : t('dreams.library.emptyDescription')
            }
            size="sm"
          />
        ) : (
          <>
            <p className="text-sm text-ink-3" aria-live="polite">
              {t('dreams.library.count', { count: items.length })}
            </p>
            <ul
              aria-label={t('dreams.library.listLabel')}
              className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
            >
              {items.map((dream) => (
                <li key={dream.id} className="min-w-0">
                  <DreamCard
                    dream={dream}
                    areaName={
                      (areas.data?.items ?? []).find((area) => area.id === dream.lifeAreaId)
                        ?.name ?? null
                    }
                    actions={
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <IconButton
                            label={t('dreams.library.actions', { title: dream.title })}
                            size="sm"
                            variant="ghost"
                          >
                            <MoreVertical aria-hidden="true" />
                          </IconButton>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem asChild>
                            <Link to={`/sonhos/sonho/${dream.id}`}>{t('dreams.library.open')}</Link>
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              setEditId(dream.id);
                            }}
                          >
                            {t('dreams.library.edit')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              setPutDream(dream);
                            }}
                          >
                            {t('dreams.library.putOnBoard')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              setTransformId(dream.id);
                            }}
                          >
                            {t('dreams.detail.transform')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              setCopyDream(dream);
                            }}
                          >
                            {t('dreams.detail.copyTo')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() => {
                              setRealizeDream(dream);
                            }}
                          >
                            {t('dreams.detail.realize')}
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            tone="danger"
                            onSelect={() => {
                              setDeleteDream(dream);
                            }}
                          >
                            {t('dreams.library.remove')}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    }
                  />
                </li>
              ))}
            </ul>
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
                  {t('dreams.library.loadMore')}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>

      <DreamForm open={formOpen} onOpenChange={setFormOpen} />
      <DreamForm
        open={editId !== null}
        dreamId={editId}
        onOpenChange={(open) => {
          if (!open) setEditId(null);
        }}
      />
      {realizeDream === null ? null : (
        <RealizeDreamDialog
          open
          dream={realizeDream}
          onOpenChange={(open) => {
            if (!open) setRealizeDream(null);
          }}
        />
      )}
      {putDream === null ? null : (
        <PutOnBoardDialog
          open
          dream={putDream}
          onOpenChange={(open) => {
            if (!open) setPutDream(null);
          }}
        />
      )}
      {copyDream === null ? null : (
        <CopyDreamDialog
          open
          dream={copyDream}
          onOpenChange={(open) => {
            if (!open) setCopyDream(null);
          }}
        />
      )}
      {transformId === null ? null : (
        <TransformDialog
          open
          dreamId={transformId}
          onOpenChange={(open) => {
            if (!open) setTransformId(null);
          }}
        />
      )}
      {deleteDream === null ? null : (
        <DeleteDreamDialog
          open
          dream={deleteDream}
          onOpenChange={(open) => {
            if (!open) setDeleteDream(null);
          }}
        />
      )}
    </div>
  );
}
