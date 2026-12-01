import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  IconButton,
  Input,
  PageHeader,
  Select,
  useToast,
} from '@cupula/ui';
import {
  BookHeart,
  CalendarCheck,
  CalendarDays,
  FileText,
  FolderKanban,
  Landmark,
  ListChecks,
  MapPin,
  Repeat,
  Search,
  Sparkles,
  SquareCheck,
  Target,
  UsersRound,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState, useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { SearchHit } from '@cupula/contracts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import {
  useClearSearchRecents,
  useDeleteSearchRecent,
  useSearchAll,
  useSearchRecents,
  useSaveSearchRecent,
} from '../../api/search-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

interface SearchGroup {
  readonly id: string;
  readonly label: MessageKey;
  readonly types: readonly string[];
}

const GROUPS: readonly SearchGroup[] = [
  { id: 'pages', label: 'search.groups.pages', types: ['page'] },
  { id: 'tasks', label: 'search.groups.tasks', types: ['task'] },
  { id: 'events', label: 'search.groups.events', types: ['event'] },
  { id: 'projects', label: 'search.groups.projects', types: ['project'] },
  { id: 'goals', label: 'search.groups.goals', types: ['goal'] },
  { id: 'habits', label: 'search.groups.habits', types: ['habit'] },
  { id: 'people', label: 'search.groups.people', types: ['person'] },
  { id: 'trips', label: 'search.groups.trips', types: ['travel_trip'] },
  { id: 'dreams', label: 'search.groups.dreams', types: ['dream', 'dream_board'] },
  {
    id: 'finance',
    label: 'search.groups.finance',
    types: ['finance_account', 'finance_transaction', 'finance_recurrence'],
  },
];

const GROUP_SIZE = 5;

function destination(hit: SearchHit): string {
  const id = encodeURIComponent(hit.entityId);
  switch (hit.entityType) {
    case 'page':
      return `/anotacoes/${id}`;
    case 'event':
      return hit.day === null
        ? `/calendario?evento=${id}`
        : `/calendario?evento=${id}&data=${hit.day}`;
    case 'task':
      return `/projetos/tarefas?tarefa=${id}`;
    case 'project':
      return `/projetos/${id}`;
    case 'goal':
      return `/metas/metas/${id}`;
    case 'habit':
      return `/metas/habitos/${id}`;
    case 'person':
      return `/pessoas/${id}`;
    case 'travel_trip':
      return `/viagens/${id}`;
    case 'dream':
      return `/sonhos/sonho/${id}`;
    case 'dream_board':
      return `/sonhos/quadros/${id}`;
    case 'finance_account':
      return `/financas/contas/${id}`;
    case 'finance_transaction':
      return `/financas/lancamentos?lancamento=${id}`;
    case 'finance_recurrence':
      return '/financas/recorrencias';
    default:
      return `/busca?q=${encodeURIComponent(hit.title)}`;
  }
}

function HitIcon({ hit }: { hit: SearchHit }) {
  const t = useT();
  if (hit.special === 'journal') {
    return (
      <>
        <BookHeart aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
        <span className="sr-only">{t('search.special.journal')}</span>
      </>
    );
  }
  if (hit.special === 'review') {
    return (
      <>
        <CalendarCheck aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
        <span className="sr-only">{t('search.special.review')}</span>
      </>
    );
  }
  switch (hit.entityType) {
    case 'event':
      return <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'task':
      return <SquareCheck aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'project':
      return <FolderKanban aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'goal':
      return <Target aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'habit':
      return <Repeat aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'person':
      return <UsersRound aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'travel_trip':
      return <MapPin aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'dream':
    case 'dream_board':
      return <Sparkles aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'finance_account':
      return <Landmark aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    case 'finance_transaction':
    case 'finance_recurrence':
      return <ListChecks aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
    default:
      return <FileText aria-hidden="true" className="size-4 shrink-0 text-ink-3" />;
  }
}

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(
    () =>
      typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 639px)').matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(max-width: 639px)');
    const update = () => {
      setNarrow(query.matches);
    };
    update();
    query.addEventListener('change', update);
    return () => {
      query.removeEventListener('change', update);
    };
  }, []);
  return narrow;
}

interface FiltersProps {
  readonly tipo: string;
  readonly area: string;
  readonly from: string;
  readonly to: string;
  readonly scope: string;
  readonly areas: readonly { id: string; name: string }[];
  readonly cupolas: readonly { id: string; name: string }[];
  onChange: (patch: Record<string, string>) => void;
  onClear: () => void;
}

function Filters({ tipo, area, from, to, scope, areas, cupolas, onChange, onClear }: FiltersProps) {
  const t = useT();
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('search.type')} gap="sm">
          <Select
            value={tipo}
            onChange={(event) => {
              onChange({ tipo: event.target.value });
            }}
          >
            <option value="">{t('search.typeAll')}</option>
            {GROUPS.map((group) => (
              <option key={group.id} value={group.id}>
                {t(group.label)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('search.area')} gap="sm">
          <Select
            value={area}
            onChange={(event) => {
              onChange({ area: event.target.value });
            }}
          >
            <option value="">{t('search.areaAll')}</option>
            {areas.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('search.from')} gap="sm">
          <Input
            type="date"
            value={from}
            onChange={(event) => {
              onChange({ de: event.target.value });
            }}
          />
        </Field>
        <Field label={t('search.to')} gap="sm">
          <Input
            type="date"
            value={to}
            onChange={(event) => {
              onChange({ ate: event.target.value });
            }}
          />
        </Field>
        <Field label={t('search.scope')} gap="sm">
          <Select
            value={scope}
            onChange={(event) => {
              onChange({ escopo: event.target.value });
            }}
          >
            <option value="all">{t('search.scopeAll')}</option>
            <option value="personal">{t('search.scopePersonal')}</option>
            {cupolas.map((cupola) => (
              <option key={cupola.id} value={cupola.id}>
                {cupola.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Button variant="ghost" size="sm" onClick={onClear}>
        {t('search.clearFilters')}
      </Button>
    </div>
  );
}

export function SearchPage() {
  const t = useT();
  const { toast } = useToast();
  const [params, setParams] = useSearchParams();
  useDocumentTitle(t('search.title'));
  const q = params.get('q') ?? '';
  const tipo = params.get('tipo') ?? '';
  const area = params.get('area') ?? '';
  const from = params.get('de') ?? '';
  const to = params.get('ate') ?? '';
  const scope = params.get('escopo') ?? 'all';
  const [drawer, setDrawer] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const narrow = useNarrow();
  const areasQuery = useLifeAreas();
  const cupolasQuery = useCupolas();
  const recents = useSearchRecents();
  const saveRecent = useSaveSearchRecent();
  const clearRecents = useClearSearchRecents();
  const deleteRecent = useDeleteSearchRecent();

  const group = GROUPS.find((item) => item.id === tipo);
  const request = useMemo(
    () => ({
      q,
      limit: 50,
      ...(group === undefined ? {} : { entityTypes: group.types }),
      ...(area === '' ? {} : { lifeAreaId: area }),
      ...(from === '' ? {} : { from }),
      ...(to === '' ? {} : { to }),
      ...(scope === '' || scope === 'all' ? {} : { scope }),
    }),
    [q, group, area, from, to, scope],
  );
  const results = useSearchAll(request, q.length > 0);

  const update = (patch: Record<string, string>) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        for (const [key, value] of Object.entries(patch)) {
          if (value === '' || value === 'all') next.delete(key);
          else next.set(key, value);
        }
        return next;
      },
      { replace: true },
    );
  };

  const submit = () => {
    const text = (searchInput.current?.value ?? '').trim();
    update({ q: text });
    if (text !== '') {
      saveRecent.mutate({ query: text });
    }
  };

  const clearFilters = () => {
    const next = new URLSearchParams();
    if (q !== '') next.set('q', q);
    setParams(next, { replace: true });
  };

  const items = results.data?.items ?? [];
  const grouped = GROUPS.map((definition) => ({
    definition,
    items: items.filter((hit) => definition.types.includes(hit.entityType)),
  })).filter((entry) => entry.items.length > 0);

  const filters = (
    <Filters
      tipo={tipo}
      area={area}
      from={from}
      to={to}
      scope={scope}
      areas={areasQuery.data?.items ?? []}
      cupolas={cupolasQuery.data?.items ?? []}
      onChange={update}
      onClear={clearFilters}
    />
  );

  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title={t('search.title')}
        description={t('search.description')}
        icon={<Search aria-hidden="true" />}
      />

      <Card className="grid gap-4">
        <form
          className="flex min-w-0 flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="min-w-0 flex-1 basis-64">
            <Field label={t('search.label')} gap="sm">
              <Input
                key={q}
                ref={searchInput}
                defaultValue={q}
                placeholder={t('search.placeholder')}
              />
            </Field>
          </div>
          <Button type="submit" iconStart={<Search aria-hidden="true" />}>
            {t('search.submit')}
          </Button>
          {narrow ? (
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setDrawer(true);
              }}
            >
              {t('search.filters')}
            </Button>
          ) : null}
        </form>
        {narrow ? null : filters}
      </Card>

      {narrow ? (
        <Dialog open={drawer} onOpenChange={setDrawer}>
          <DialogContent closeLabel={t('common.close')}>
            <DialogHeader>
              <DialogTitle>{t('search.filtersTitle')}</DialogTitle>
              <DialogDescription>{t('search.description')}</DialogDescription>
            </DialogHeader>
            {filters}
          </DialogContent>
        </Dialog>
      ) : null}

      {q === '' ? (
        <section aria-label={t('search.recents')} className="grid gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-xl font-medium text-ink">{t('search.recents')}</h2>
            {(recents.data?.items.length ?? 0) > 0 ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  clearRecents.mutate(undefined, {
                    onSuccess: () => {
                      toast({ tone: 'neutral', title: t('search.emptyRecents') });
                    },
                  });
                }}
              >
                {t('search.clearRecents')}
              </Button>
            ) : null}
          </div>
          {recents.isPending ? (
            <LoadingRows label={t('search.loading')} rows={3} />
          ) : (recents.data?.items.length ?? 0) === 0 ? (
            <p className="text-sm text-ink-3">{t('search.emptyRecents')}</p>
          ) : (
            <ul className="grid gap-2">
              {recents.data?.items.map((recent) => (
                <li key={recent.id} className="flex items-center gap-2">
                  <Link
                    to={`/busca?q=${encodeURIComponent(recent.query)}`}
                    className="min-w-0 flex-1 truncate text-ink hover:underline"
                  >
                    {recent.query}
                  </Link>
                  <IconButton
                    size="sm"
                    label={t('search.removeRecent', { query: recent.query })}
                    onClick={() => {
                      deleteRecent.mutate(recent.id);
                    }}
                  >
                    <X aria-hidden="true" />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : results.isPending ? (
        <LoadingRows label={t('search.loading')} rows={4} />
      ) : results.isError ? (
        <LoadError
          title={t('search.errorTitle')}
          error={results.error}
          onRetry={() => {
            void results.refetch();
          }}
        />
      ) : grouped.length === 0 ? (
        <EmptyState title={t('search.emptyTitle')} description={t('search.emptyDescription')} />
      ) : (
        <div className="grid gap-6">
          {grouped.map(({ definition, items: groupItems }) => {
            const limited = group === undefined ? groupItems.slice(0, GROUP_SIZE) : groupItems;
            return (
              <section key={definition.id} aria-label={t(definition.label)} className="grid gap-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="font-display text-xl font-medium text-ink">
                    {t(definition.label)}
                  </h2>
                  <Badge size="sm" tone="neutral">
                    {groupItems.length}
                  </Badge>
                </div>
                <ul className="grid gap-1">
                  {limited.map((hit) => (
                    <li key={`${hit.entityType}-${hit.entityId}`}>
                      <Link
                        to={destination(hit)}
                        className="flex min-h-row items-center gap-3 rounded-md px-2 py-1.5 text-ink-2 hover:bg-surface-3 hover:text-ink"
                      >
                        <HitIcon hit={hit} />
                        <span className="w-0 min-w-0 flex-1 truncate">{hit.title}</span>
                        {hit.snippet === '' ? null : (
                          <span className="max-sm:hidden max-w-64 truncate text-xs text-ink-3">
                            {hit.snippet}
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
                {group === undefined && groupItems.length > GROUP_SIZE ? (
                  <div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        update({ tipo: definition.id });
                      }}
                    >
                      {t('search.more')}
                    </Button>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
