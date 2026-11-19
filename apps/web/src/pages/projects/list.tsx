import type { ProjectCard, ProjectDueFilter, ProjectStatusKind } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Card, EmptyState, Field, Input, Select } from '@cupula/ui';
import { Plus, Search } from 'lucide-react';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useLifeAreas } from '../../api/hooks.ts';
import { useProjectList, useProjectStatuses } from '../../api/projects-hooks.ts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { CupolasLink, ProjectsChrome } from './page-chrome.tsx';
import { ProjectDialog } from './project-dialog.tsx';
import { ProjectRow } from './project-row.tsx';
import { KIND_OPTIONS, LIST_KIND_ORDER, kindPluralLabel } from './project-format.ts';
import { NEW_PROJECT_SHORTCUT, useNewProjectShortcut } from './project-shortcut.ts';

/**
 * Lista de Projetos (contrato da fase 6, seções 2.3, 7.3 e 7.10).
 *
 * Agrupada pelo **tipo** do status na ordem `not_started`, `active`, `paused`, `done` — o
 * cancelado só mora no arquivo. Os filtros são os da 7.3: tipo, área de quem vê, prazo e
 * busca por nome/descrição. Cada linha é um cartão que empilha em 360 px; o menu do card
 * leva o "Mover para…" para o teclado.
 */

type KindFilter = ProjectStatusKind | '';
type DueFilter = ProjectDueFilter | '';

const DUE_OPTIONS = [
  ['overdue', 'projetos.list.dueOverdue'],
  ['week', 'projetos.list.dueWeek'],
  ['month', 'projetos.list.dueMonth'],
  ['none', 'projetos.list.dueNone'],
] as const;

export function ProjectsListPage() {
  const t = useT();
  useDocumentTitle(t('projetos.pages.title'));
  const [params, setParams] = useSearchParams();
  const selectedFromUrl = params.get('cupula') ?? undefined;
  const cupolas = useCupolas();
  const personal = cupolas.data?.items.find((item) => item.isPersonal);
  const cupolaId = selectedFromUrl ?? personal?.id;
  const canDelete = cupolas.data?.items.find((item) => item.id === cupolaId)?.role === 'owner';

  const [statusKind, setStatusKind] = useState<KindFilter>('');
  const [areaId, setAreaId] = useState('');
  const [due, setDue] = useState<DueFilter>('');
  const [searchText, setSearchText] = useState('');
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const openCreate = useCallback(() => {
    setCreateOpen(true);
  }, []);
  useNewProjectShortcut(openCreate, !createOpen && editingId === null);

  const areas = useLifeAreas();
  const statuses = useProjectStatuses(cupolaId);
  const query = {
    ...(cupolaId === undefined ? {} : { cupolaId }),
    ...(statusKind === '' ? {} : { statusKind }),
    ...(areaId === '' ? {} : { areaId }),
    ...(due === '' ? {} : { due }),
    ...(search === '' ? {} : { q: search }),
  };
  const list = useProjectList(query);

  const changeCupola = (next: string) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.set('cupula', next);
      return copy;
    });
  };

  const clearFilters = () => {
    setStatusKind('');
    setAreaId('');
    setDue('');
    setSearchText('');
    setSearch('');
  };

  const groups = LIST_KIND_ORDER.map((kind) => ({
    kind,
    items: (list.data?.items ?? []).filter((item) => item.status.kind === kind),
  })).filter((group) => group.items.length > 0);
  const count = list.data?.items.length ?? 0;
  const hasFilters = statusKind !== '' || areaId !== '' || due !== '' || search.length > 0;

  return (
    <div data-area="projects" className="grid gap-6">
      <ProjectsChrome
        active="list"
        cupolaId={cupolaId}
        onCupolaChange={changeCupola}
        actions={
          <>
            <Button
              className="max-sm:min-h-11"
              aria-keyshortcuts={NEW_PROJECT_SHORTCUT}
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('projetos.pages.newProject')}
            </Button>
            <CupolasLink cupolaId={cupolaId} />
          </>
        }
      />

      {list.isPending || cupolas.isPending || areas.isPending ? (
        <LoadingRows label={t('projetos.list.loading')} rows={4} />
      ) : list.isError ? (
        <LoadError
          title={t('projetos.pages.errorTitle')}
          error={list.error}
          onRetry={() => {
            void list.refetch();
          }}
        />
      ) : (
        <div role="region" aria-label={t('projetos.list.label')} className="grid gap-4">
          <Card padding="md">
            <form
              aria-label={t('projetos.list.filters')}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
              onSubmit={(event) => {
                event.preventDefault();
                setSearch(searchText.trim());
              }}
            >
              <Field label={t('projetos.list.status')}>
                <Select
                  value={statusKind}
                  onChange={(event) => {
                    setStatusKind(event.target.value as KindFilter);
                  }}
                >
                  <option value="">{t('projetos.list.allStatuses')}</option>
                  {KIND_OPTIONS.map((kind) => (
                    <option key={kind} value={kind}>
                      {kindPluralLabel(t, kind)}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('projetos.list.area')}>
                <Select
                  value={areaId}
                  onChange={(event) => {
                    setAreaId(event.target.value);
                  }}
                >
                  <option value="">{t('projetos.list.allAreas')}</option>
                  {(areas.data?.items ?? []).map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.name}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('projetos.list.due')}>
                <Select
                  value={due}
                  onChange={(event) => {
                    setDue(event.target.value as DueFilter);
                  }}
                >
                  <option value="">{t('projetos.list.allDue')}</option>
                  {DUE_OPTIONS.map(([value, key]) => (
                    <option key={value} value={value}>
                      {t(key)}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label={t('projetos.list.search')}>
                <Input
                  type="search"
                  value={searchText}
                  placeholder={t('projetos.list.searchPlaceholder')}
                  onChange={(event) => {
                    setSearchText(event.target.value);
                  }}
                />
              </Field>

              <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
                <Button
                  type="submit"
                  className="max-sm:min-h-11"
                  iconStart={<Search aria-hidden="true" />}
                >
                  {t('projetos.list.apply')}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  className="max-sm:min-h-11"
                  onClick={clearFilters}
                >
                  {t('projetos.list.clear')}
                </Button>
                <p className="text-sm text-ink-3" aria-live="polite">
                  {t('projetos.list.count', { count })}
                </p>
              </div>
            </form>
          </Card>

          {count === 0 ? (
            <EmptyState
              title={hasFilters ? t('projetos.list.empty') : t('projetos.pages.emptyTitle')}
              description={
                hasFilters
                  ? t('projetos.list.emptyDescription')
                  : t('projetos.pages.emptyDescription')
              }
              size="sm"
              action={
                <Button
                  className="max-sm:min-h-11"
                  aria-keyshortcuts={NEW_PROJECT_SHORTCUT}
                  iconStart={<Plus aria-hidden="true" />}
                  onClick={openCreate}
                >
                  {t('projetos.pages.firstProject')}
                </Button>
              }
            />
          ) : (
            groups.map((group) => {
              const headingId = `projetos-lista-${group.kind}`;
              return (
                <section key={group.kind} aria-labelledby={headingId} className="grid gap-2">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2
                      id={headingId}
                      className="font-display text-xl leading-snug font-medium text-ink"
                    >
                      {kindPluralLabel(t, group.kind)}
                    </h2>
                    <p className="text-sm text-ink-3">
                      {t('projetos.list.count', { count: group.items.length })}
                    </p>
                  </div>
                  <ul className="grid gap-2">
                    {group.items.map((project: ProjectCard) => (
                      <li key={project.id} className="min-w-0">
                        <article aria-label={project.name} className="min-w-0">
                          <ProjectRow
                            project={project}
                            areas={areas.data?.items ?? []}
                            statuses={statuses.data?.items ?? []}
                            canDelete={canDelete}
                            onEdit={(target) => {
                              setEditingId(target.id);
                            }}
                          />
                        </article>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </div>
      )}

      <ProjectDialog open={createOpen} cupolaId={cupolaId} onOpenChange={setCreateOpen} />

      <ProjectDialog
        open={editingId !== null}
        projectId={editingId}
        cupolaId={cupolaId}
        onOpenChange={(open) => {
          if (!open) setEditingId(null);
        }}
      />
    </div>
  );
}
