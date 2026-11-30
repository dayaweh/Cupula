import type {
  ProjectCard,
  ProjectTaskItem,
  TaskCreateInput,
  TaskDetail,
  TaskSummary,
} from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  EmptyState,
  PageHeader,
  useToast,
} from '@cupula/ui';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, SquareCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  agendaKeys,
  useCompleteTask,
  useCreateTask,
  useDeleteTask,
  useLinkTaskPage,
  useMoveTask,
  useReopenTask,
  useTask,
  useTasks,
  useUpdateTask,
} from '../../api/agenda-hooks.ts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useFocus } from '../../api/focus-hooks.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { projectsKeys, useProjectTaskItemsInfinite } from '../../api/projects-hooks.ts';
import { getProjectList } from '../../api/projects.ts';
import { getTask, isTaskConflict } from '../../api/tasks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import {
  TaskDialog,
  type TaskConflictState,
  type TaskFormValues,
} from '../calendar/task-dialog.tsx';
import {
  createInput,
  createValues,
  editValues,
  updateInput,
} from '../calendar/task-form-values.ts';
import { todayKey } from '../calendar/task-item.tsx';
import { weekStartOf } from '../review/week.ts';
import { TasksFilters, type DueFilter, type StatusKindFilter } from './tasks-filters.tsx';
import { TasksGroups, groupProjectTasks } from './tasks-groups.tsx';
import { beforeIdForMove, siblingsOf, type TaskMoveAction } from './tasks-move.ts';
import { TasksQuickAdd } from './tasks-quick-add.tsx';
import { undoTaskMove } from './tasks-undo.ts';

type EditingState =
  { readonly mode: 'create' } | { readonly mode: 'edit'; readonly task: TaskSummary };

const MOVE_ANNOUNCE = {
  up: 'projetos.tasksPage.movedUp',
  down: 'projetos.tasksPage.movedDown',
  top: 'projetos.tasksPage.movedTop',
  bottom: 'projetos.tasksPage.movedBottom',
} as const satisfies Record<TaskMoveAction, MessageKey>;

export function ProjectsTasksPage() {
  const t = useT();
  useDocumentTitle(t('projetos.tasksPage.title'));
  const client = useQueryClient();
  const navigate = useNavigate();
  const notifyError = useErrorToast();
  const [params, setParams] = useSearchParams();
  const highlightedId = params.get('tarefa');
  const focusOn = params.get('foco') === '1';

  const [statusKind, setStatusKind] = useState<StatusKindFilter>('');
  const [areaId, setAreaId] = useState('');
  const [due, setDue] = useState<DueFilter>('');
  const [projectId, setProjectId] = useState('');
  const [announcement, setAnnouncement] = useState('');

  const [now] = useState(() => Date.now());
  const today = todayKey(now);

  const [manualEditing, setManualEditing] = useState<EditingState | null>(null);
  const [deleting, setDeleting] = useState<TaskSummary | null>(null);
  const [conflict, setConflict] = useState<TaskConflictState | null>(null);
  const [conflictValues, setConflictValues] = useState<TaskFormValues | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [serverDetail, setServerDetail] = useState<TaskDetail | null>(null);

  const query = {
    ...(statusKind === '' ? {} : { statusKind }),
    ...(areaId === '' ? {} : { areaId }),
    ...(due === '' ? {} : { due }),
    ...(projectId === '' ? {} : { projectId }),
  };
  const items = useProjectTaskItemsInfinite(query);
  const focus = useFocus();
  const areas = useLifeAreas();
  const cupolas = useCupolas();
  const tagsQuery = useTags();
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

  const linkedTask = useTask(highlightedId ?? '');
  const linkedEditing = useMemo<EditingState | null>(
    () =>
      highlightedId === null || linkedTask.data === undefined
        ? null
        : { mode: 'edit', task: linkedTask.data },
    [highlightedId, linkedTask.data],
  );
  const editing = manualEditing ?? linkedEditing;
  const editingId = editing?.mode === 'edit' ? editing.task.id : '';
  const detailQuery = useTask(editingId);
  const detailForForm =
    serverDetail !== null && serverDetail.id === editingId ? serverDetail : detailQuery.data;

  const create = useCreateTask();
  const update = useUpdateTask();
  const complete = useCompleteTask();
  const reopen = useReopenTask();
  const move = useMoveTask();
  const remove = useDeleteTask();
  const linkPage = useLinkTaskPage();
  const { toast } = useToast();

  const flat = items.data?.pages.flatMap((page) => page.items) ?? [];
  const focusIds = new Set((focus.data?.items ?? []).map((item) => item.id));
  const serverFocus = useTasks({ view: 'all', focusWeek: weekStartOf(today) }, focusOn);
  const serverFocusIds = new Set(
    serverFocus.data?.pages.flatMap((page) => page.items).map((task) => task.id) ?? [],
  );
  const visible = focusOn ? flat.filter((task) => serverFocusIds.has(task.id)) : flat;
  const groups = groupProjectTasks(visible);
  const count = visible.length;
  const hasFilters =
    statusKind !== '' || areaId !== '' || due !== '' || projectId !== '' || focusOn;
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
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('foco');
        return next;
      },
      { replace: true },
    );
  };

  const setFocusOn = (value: boolean) => {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set('foco', '1');
        else next.delete('foco');
        return next;
      },
      { replace: true },
    );
  };

  const announce = (message: string) => {
    setAnnouncement(message);
  };

  const moveInGroup = (task: ProjectTaskItem, action: TaskMoveAction) => {
    const group = groups.find((item) => item.projectId === task.projectId);
    if (group === undefined) return;
    const siblings = siblingsOf(group.tasks, task);
    const index = siblings.findIndex((item) => item.id === task.id);
    if (index < 0) return;
    if ((action === 'up' || action === 'top') && index === 0) return;
    if ((action === 'down' || action === 'bottom') && index === siblings.length - 1) return;
    move.mutate(
      {
        id: task.id,
        input: {
          beforeId: beforeIdForMove(siblings, index, action),
          baseRevision: task.revision,
        },
      },
      {
        onSuccess: () => {
          announce(t(MOVE_ANNOUNCE[action], { title: task.title }));
          toast({
            tone: 'success',
            title: t('projetos.tasksPage.reordered'),
            description: task.title,
            action: {
              label: t('projetos.tasksPage.undo'),
              altText: t('projetos.tasksPage.undoAlt', { title: task.title }),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoTaskMove(task.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('projetos.tasksPage.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: projectsKeys.all });
                    toast({ tone: 'success', title: t('projetos.tasksPage.undone') });
                  } catch (error) {
                    notifyError(error, t('projetos.tasksPage.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('projetos.tasksPage.moveFailed'));
        },
      },
    );
  };

  const invalidateDetail = (id: string) =>
    client.invalidateQueries({ queryKey: agendaKeys.task(id) });

  const closeDialog = () => {
    setManualEditing(null);
    setConflict(null);
    setConflictValues(null);
    setServerDetail(null);
    if (params.has('tarefa')) {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete('tarefa');
          return next;
        },
        { replace: true },
      );
    }
  };

  const openCreate = () => {
    setConflict(null);
    setConflictValues(null);
    setServerDetail(null);
    setManualEditing({ mode: 'create' });
  };

  const persist = (task: TaskSummary, values: TaskFormValues, baseRevision: number) => {
    update.mutate(
      { id: task.id, input: updateInput(values, baseRevision) },
      {
        onSuccess: (saved) => {
          closeDialog();
          announce(t('calendar.tasks.announce.saved', { title: saved.title }));
          void client.invalidateQueries({ queryKey: projectsKeys.all });
        },
        onError: (error) => {
          if (isTaskConflict(error)) {
            setConflict({ currentRevision: error.currentRevision, updatedAt: error.updatedAt });
            setConflictValues(values);
            return;
          }
          notifyError(error, t('calendar.tasks.errors.update'));
        },
      },
    );
  };

  const submit = (values: TaskFormValues) => {
    if (editing === null) return;
    if (editing.mode === 'create') {
      create.mutate(
        { input: createInput(values) },
        {
          onSuccess: (task) => {
            closeDialog();
            announce(t('calendar.tasks.announce.created', { title: task.title }));
            void client.invalidateQueries({ queryKey: projectsKeys.all });
          },
          onError: (error) => {
            notifyError(error, t('calendar.tasks.errors.create'));
          },
        },
      );
      return;
    }
    persist(editing.task, values, detailForForm?.revision ?? editing.task.revision);
  };

  const keepMine = () => {
    if (editing === null || editing.mode !== 'edit') return;
    if (conflict === null || conflictValues === null) return;
    persist(editing.task, conflictValues, conflict.currentRevision);
  };

  const useServer = () => {
    setConflict(null);
    setConflictValues(null);
    if (editing === null || editing.mode !== 'edit') return;
    const id = editing.task.id;
    void (async () => {
      try {
        const fresh = await getTask(id);
        setServerDetail(fresh);
        setReloadKey((key) => key + 1);
      } catch (error) {
        notifyError(error, t('calendar.tasks.errors.update'));
      }
    })();
  };

  const toggle = (task: ProjectTaskItem) => {
    const done = task.status === 'done';
    const onSuccess = () => {
      announce(
        t(done ? 'projetos.tasksPage.reopened' : 'projetos.tasksPage.completed', {
          title: task.title,
        }),
      );
      void client.invalidateQueries({ queryKey: projectsKeys.all });
    };
    if (done) {
      reopen.mutate(
        { id: task.id, input: { baseRevision: task.revision } },
        {
          onSuccess,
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

  const confirmDelete = () => {
    const task = deleting;
    if (task === null) return;
    remove.mutate(task.id, {
      onSuccess: () => {
        setDeleting(null);
        announce(t('calendar.tasks.announce.removed', { title: task.title }));
        void client.invalidateQueries({ queryKey: projectsKeys.all });
      },
      onError: (error) => {
        notifyError(error, t('calendar.tasks.errors.remove'));
      },
    });
  };

  const onCreate = async (input: TaskCreateInput) => {
    try {
      const task = await create.mutateAsync({ input });
      announce(t('calendar.tasks.announce.created', { title: task.title }));
      await client.invalidateQueries({ queryKey: projectsKeys.all });
      return task;
    } catch (error) {
      notifyError(error, t('projetos.tasksPage.createFailed'));
      throw error;
    }
  };

  const addSubtask = async (title: string) => {
    if (editing === null || editing.mode !== 'edit') return;
    const parentId = editing.task.id;
    try {
      await create.mutateAsync({ input: { title, parentId } });
      await invalidateDetail(parentId);
      await client.invalidateQueries({ queryKey: projectsKeys.all });
      announce(t('calendar.tasks.announce.subtaskAdded', { title }));
    } catch (error) {
      notifyError(error, t('calendar.tasks.errors.subtask'));
      throw error;
    }
  };

  const toggleSubtask = (subtask: TaskSummary) => {
    const parentId = editing?.mode === 'edit' ? editing.task.id : null;
    const done = subtask.status === 'done';
    if (done) {
      reopen.mutate(
        { id: subtask.id, input: { baseRevision: subtask.revision } },
        {
          onSuccess: () => {
            if (parentId !== null) void invalidateDetail(parentId);
            void client.invalidateQueries({ queryKey: projectsKeys.all });
            announce(t('calendar.tasks.announce.reopened', { title: subtask.title }));
          },
          onError: (error) => {
            notifyError(error, t('calendar.tasks.errors.reopen'));
          },
        },
      );
      return;
    }
    complete.mutate(
      { id: subtask.id, input: { baseRevision: subtask.revision } },
      {
        onSuccess: () => {
          if (parentId !== null) void invalidateDetail(parentId);
          void client.invalidateQueries({ queryKey: projectsKeys.all });
          announce(t('calendar.tasks.announce.completed', { title: subtask.title }));
        },
        onError: (error) => {
          notifyError(error, t('calendar.tasks.errors.complete'));
        },
      },
    );
  };

  const deleteSubtask = (subtask: TaskSummary) => {
    const parentId = editing?.mode === 'edit' ? editing.task.id : null;
    remove.mutate(subtask.id, {
      onSuccess: () => {
        if (parentId !== null) void invalidateDetail(parentId);
        void client.invalidateQueries({ queryKey: projectsKeys.all });
        announce(t('calendar.tasks.announce.removed', { title: subtask.title }));
      },
      onError: (error) => {
        notifyError(error, t('calendar.tasks.errors.remove'));
      },
    });
  };

  const openNote = (pageId: string) => {
    closeDialog();
    void navigate(`/anotacoes/${pageId}`);
  };

  const unlinkNote = () => {
    if (editing === null || editing.mode !== 'edit') return;
    linkPage.mutate(
      { id: editing.task.id, pageId: null },
      {
        onError: (error) => {
          notifyError(error, t('calendar.tasks.errors.update'));
        },
      },
    );
  };

  const dialogInitial =
    editing === null
      ? null
      : editing.mode === 'create'
        ? createValues(today)
        : detailForForm !== undefined && detailForForm.id === editing.task.id
          ? editValues(detailForForm)
          : null;

  return (
    <div data-area="projects" className="grid gap-5">
      <PageHeader
        title={t('projetos.tasksPage.title')}
        description={t('projetos.tasksPage.description')}
        icon={<SquareCheck aria-hidden="true" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('calendar.tasks.newTask')}
            </Button>
            <Button asChild variant="secondary" className="max-sm:min-h-11">
              <Link to="/projetos">
                <ArrowLeft aria-hidden="true" />
                {t('projetos.tasksPage.backToProjects')}
              </Link>
            </Button>
          </div>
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
        focus={focusOn}
        areas={areas.data?.items ?? []}
        projects={projects}
        count={count}
        onStatusKindChange={setStatusKind}
        onAreaChange={setAreaId}
        onDueChange={setDue}
        onProjectChange={setProjectId}
        onFocusChange={setFocusOn}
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
            focusIds={focusIds}
            onToggle={toggle}
            onMove={moveInGroup}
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

      {editing === null ? null : (
        <TaskDialog
          key={`${editing.mode}:${editing.mode === 'edit' ? editing.task.id : 'new'}:${reloadKey}`}
          open
          mode={editing.mode}
          initial={dialogInitial}
          pageId={editing.mode === 'edit' ? (detailForForm?.pageId ?? null) : null}
          tags={tagsQuery.data?.items ?? []}
          subtasks={editing.mode === 'edit' ? (detailForForm?.subtasks ?? []) : []}
          today={today}
          pending={editing.mode === 'create' ? create.isPending : update.isPending}
          subtaskPending={
            create.isPending || remove.isPending || complete.isPending || reopen.isPending
          }
          conflict={conflict}
          conflictBusy={update.isPending}
          onOpenChange={(open) => {
            if (!open) closeDialog();
          }}
          onSubmit={submit}
          onDelete={() => {
            if (editing.mode !== 'edit') return;
            setDeleting(editing.task);
            closeDialog();
          }}
          onKeepMine={keepMine}
          onUseServer={useServer}
          onAddSubtask={addSubtask}
          onToggleSubtask={toggleSubtask}
          onDeleteSubtask={deleteSubtask}
          onOpenNote={openNote}
          onUnlinkNote={unlinkNote}
        />
      )}

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-11">
          <AlertDialogTitle>{t('calendar.tasks.dialog.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('calendar.tasks.dialog.deleteDescription')}
          </AlertDialogDescription>
          <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
                {t('common.delete')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
