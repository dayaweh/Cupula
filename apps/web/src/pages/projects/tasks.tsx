import type { ProjectCard, ProjectTaskItem, TaskCreateInput } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState, PageHeader } from '@cupula/ui';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, SquareCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useCompleteTask, useCreateTask, useReopenTask } from '../../api/agenda-hooks.ts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { projectsKeys, useProjectTaskItemsInfinite } from '../../api/projects-hooks.ts';
import { getProjectList } from '../../api/projects.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { TasksFilters, type DueFilter, type StatusKindFilter } from './tasks-filters.tsx';
import { TasksGroups, groupProjectTasks } from './tasks-groups.tsx';
import { TasksQuickAdd } from './tasks-quick-add.tsx';

export function ProjectsTasksPage() {
  const t = useT();
  useDocumentTitle(t('projetos.tasksPage.title'));
  const client = useQueryClient();
  const notifyError = useErrorToast();
  const [params] = useSearchParams();
  const highlightedId = params.get('tarefa');

  const [statusKind, setStatusKind] = useState<StatusKindFilter>('');
  const [areaId, setAreaId] = useState('');
  const [due, setDue] = useState<DueFilter>('');
  const [projectId, setProjectId] = useState('');
  const [announcement, setAnnouncement] = useState('');

  const [now] = useState(() => Date.now());

  const query = {
    ...(statusKind === '' ? {} : { statusKind }),
    ...(areaId === '' ? {} : { areaId }),
    ...(due === '' ? {} : { due }),
    ...(projectId === '' ? {} : { projectId }),
  };
  const items = useProjectTaskItemsInfinite(query);
  const areas = useLifeAreas();
  const cupolas = useCupolas();
  const projectLists = useQueries({
    queries: (cupolas.data?.items ?? []).map((cupola) => ({
      queryKey: projectsKeys.list({ cupolaId: cupola.id }),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        getProjectList({ cupolaId: cupola.id }, signal),
    })),
  });
  const projects = useMemo(() => {
    const byId = new Map<string, ProjectCard>();
    for (const list of projectLists) {
      for (const project of list.data?.items ?? []) {
        byId.set(project.id, project);
      }
    }
    return [...byId.values()];
  }, [projectLists]);

  const create = useCreateTask();
  const complete = useCompleteTask();
  const reopen = useReopenTask();

  const flat = items.data?.pages.flatMap((page) => page.items) ?? [];
  const groups = groupProjectTasks(flat);
  const count = flat.length;
  const hasFilters = statusKind !== '' || areaId !== '' || due !== '' || projectId !== '';
  const busyId = complete.isPending
    ? complete.variables.id
    : reopen.isPending
      ? reopen.variables.id
      : null;

  useEffect(() => {
    if (highlightedId === null) return;
    const element = document.getElementById(`projetos-tarefa-${highlightedId}`);
    element?.scrollIntoView({ block: 'center' });
  }, [highlightedId, items.dataUpdatedAt]);

  const clearFilters = () => {
    setStatusKind('');
    setAreaId('');
    setDue('');
    setProjectId('');
  };

  const toggle = (task: ProjectTaskItem) => {
    const done = task.status === 'done';
    const announce = (title: string) => {
      setAnnouncement(
        t(done ? 'projetos.tasksPage.reopened' : 'projetos.tasksPage.completed', { title }),
      );
    };
    const onSuccess = () => {
      announce(task.title);
      void client.invalidateQueries({ queryKey: projectsKeys.all });
    };
    if (done) {
      reopen.mutate(
        { id: task.id, input: { baseRevision: task.revision } },
        {
          onSuccess: () => {
            announce(task.title);
            void client.invalidateQueries({ queryKey: projectsKeys.all });
          },
          onError: (error) => {
            notifyError(error, t('projetos.tasksPage.reopenFailed'));
          },
        },
      );
      return;
    }
    complete.mutate(
      { id: task.id, input: { baseRevision: task.revision } },
      {
        onSuccess,
        onError: (error) => {
          notifyError(error, t('projetos.tasksPage.completeFailed'));
        },
      },
    );
  };

  const onCreate = async (input: TaskCreateInput) => {
    try {
      const task = await create.mutateAsync({ input });
      setAnnouncement(t('projetos.tasksPage.created', { title: task.title }));
      await client.invalidateQueries({ queryKey: projectsKeys.all });
      return task;
    } catch (error) {
      notifyError(error, t('projetos.tasksPage.createFailed'));
      throw error;
    }
  };

  return (
    <div data-area="projects" className="grid gap-5">
      <PageHeader
        title={t('projetos.tasksPage.title')}
        description={t('projetos.tasksPage.description')}
        icon={<SquareCheck aria-hidden="true" />}
        actions={
          <Button asChild variant="secondary" className="max-sm:min-h-11">
            <Link to="/projetos">
              <ArrowLeft aria-hidden="true" />
              {t('projetos.tasksPage.backToProjects')}
            </Link>
          </Button>
        }
      />

      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      <TasksQuickAdd projects={projects} pending={create.isPending} onCreate={onCreate} />

      <TasksFilters
        statusKind={statusKind}
        areaId={areaId}
        due={due}
        projectId={projectId}
        areas={areas.data?.items ?? []}
        projects={projects}
        count={count}
        onStatusKindChange={setStatusKind}
        onAreaChange={setAreaId}
        onDueChange={setDue}
        onProjectChange={setProjectId}
        onClear={clearFilters}
      />

      {items.isPending ? (
        <LoadingRows label={t('projetos.tasksPage.loading')} rows={4} />
      ) : items.isError ? (
        <LoadError
          title={t('projetos.tasksPage.errorTitle')}
          error={items.error}
          onRetry={() => {
            void items.refetch();
          }}
        />
      ) : count === 0 ? (
        <EmptyState
          title={hasFilters ? t('projetos.tasksPage.emptyFiltered') : t('projetos.tasksPage.empty')}
          description={
            hasFilters
              ? t('projetos.tasksPage.emptyFilteredDescription')
              : t('projetos.tasksPage.emptyDescription')
          }
          size="sm"
        />
      ) : (
        <div
          role="region"
          aria-label={t('projetos.tasksPage.label')}
          aria-busy={items.isFetching || undefined}
          className="grid gap-4"
        >
          <TasksGroups
            groups={groups}
            now={now}
            busyId={busyId}
            highlightedId={highlightedId}
            onToggle={toggle}
          />

          {items.hasNextPage ? (
            <div className="flex justify-center">
              <Button
                variant="secondary"
                className="max-sm:min-h-11"
                loading={items.isFetchingNextPage}
                onClick={() => {
                  void items.fetchNextPage();
                }}
              >
                {items.isFetchingNextPage
                  ? t('projetos.tasksPage.loadingMore')
                  : t('projetos.tasksPage.loadMore')}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
