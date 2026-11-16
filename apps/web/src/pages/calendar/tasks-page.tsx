import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import type { TaskCreateInput, TaskDetail, TaskSummary, TaskUpdateInput } from '@cupula/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Field,
  PageHeader,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@cupula/ui';
import { Plus, SquareCheck } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import {
  agendaKeys,
  selectTaskItems,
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
import { useErrorToast } from '../../api/feedback.ts';
import { useTags } from '../../api/hooks.ts';
import { isTaskConflict, getTask } from '../../api/tasks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { NotePickerDialog, type NoteTarget } from './note-picker.tsx';
import { QuickAdd, type QuickAddInput } from './quick-add.tsx';
import { TaskDialog, type TaskConflictState, type TaskFormValues } from './task-dialog.tsx';
import { TaskList } from './task-list.tsx';
import { taskDueLabel, todayKey } from './task-item.tsx';

/**
 * Tela de Tarefas (contrato da fase 2, seções 2.4, 2.8, 2.13, 7.1, 7.2, 7.5 e 7.6).
 *
 * Quatro listas — Hoje, Próximos, Atrasadas e Sem data — cada uma lendo uma view da
 * `GET /tasks` por cursor. A tela é dona das escritas: criar, editar, concluir, reabrir,
 * mover, excluir e mexer nas subtarefas passam pelos hooks de `apps/web/src/api`, então
 * cada mutação invalida só as views de tarefa e a agenda do dia (5.7).
 *
 * Acessibilidade: o anúncio de concluir/reabrir/mover sai num `aria-live` polido, o
 * `409` de revisão aparece como barra dentro do diálogo (2.8) e todo comando tem caminho
 * de teclado — o menu do item cobre mover, editar e excluir, sem depender de arrastar.
 * Em 360 px a barra quebra em duas linhas e os alvos crescem para 44 px (7.7).
 *
 * Exportada como `default` para o encaixe `lazy` da casca (`calendar-shell`/`router`).
 */

const TASK_LIST_IDS = ['today', 'upcoming', 'overdue', 'no_date', 'done'] as const;
type TaskListId = (typeof TASK_LIST_IDS)[number];

/**
 * View da API por aba. "Concluídas" é uma lista nossa: o contrato não tem `view=done`, então a
 * tela lê `all` e filtra o que está `done` (QA-2-06). O caminho de volta é o `reopen`.
 */
const LIST_VIEW: Readonly<
  Record<TaskListId, 'today' | 'upcoming' | 'overdue' | 'no_date' | 'all'>
> = {
  today: 'today',
  upcoming: 'upcoming',
  overdue: 'overdue',
  no_date: 'no_date',
  done: 'all',
};

interface ListText {
  readonly title: MessageKey;
  readonly emptyTitle: MessageKey;
  readonly emptyDescription: MessageKey;
}

const LIST_TEXT = {
  today: {
    title: 'calendar.tasks.tabs.today',
    emptyTitle: 'calendar.tasks.lists.today.emptyTitle',
    emptyDescription: 'calendar.tasks.lists.today.emptyDescription',
  },
  upcoming: {
    title: 'calendar.tasks.tabs.upcoming',
    emptyTitle: 'calendar.tasks.lists.upcoming.emptyTitle',
    emptyDescription: 'calendar.tasks.lists.upcoming.emptyDescription',
  },
  overdue: {
    title: 'calendar.tasks.tabs.overdue',
    emptyTitle: 'calendar.tasks.lists.overdue.emptyTitle',
    emptyDescription: 'calendar.tasks.lists.overdue.emptyDescription',
  },
  no_date: {
    title: 'calendar.tasks.tabs.no_date',
    emptyTitle: 'calendar.tasks.lists.no_date.emptyTitle',
    emptyDescription: 'calendar.tasks.lists.no_date.emptyDescription',
  },
  done: {
    title: 'calendar.tasks.tabs.done',
    emptyTitle: 'calendar.tasks.lists.done.emptyTitle',
    emptyDescription: 'calendar.tasks.lists.done.emptyDescription',
  },
} as const satisfies Record<TaskListId, ListText>;

/** Valores iniciais do diálogo de edição, a partir do detalhe da tarefa. */
function editValues(detail: TaskDetail): TaskFormValues {
  return {
    title: detail.title,
    notes: detail.notes,
    dueAt: detail.dueAt,
    dueDate: detail.dueDate,
    priority: detail.priority,
    rrule: detail.rrule,
    estimateMinutes: detail.estimateMinutes,
    reminderOffsetMinutes: detail.reminderOffsetMinutes,
    tagIds: detail.tagIds,
  };
}

function createValues(dueDate: string | null): TaskFormValues {
  return {
    title: '',
    notes: null,
    dueAt: null,
    dueDate,
    priority: 'none',
    rrule: null,
    estimateMinutes: null,
    reminderOffsetMinutes: null,
    tagIds: [],
  };
}

/** O corpo do `PATCH` com a revisão conferida (2.8). */
function updateInput(values: TaskFormValues, baseRevision: number): TaskUpdateInput {
  return {
    baseRevision,
    title: values.title,
    notes: values.notes,
    dueAt: values.dueAt,
    dueDate: values.dueDate,
    priority: values.priority,
    rrule: values.rrule,
    estimateMinutes: values.estimateMinutes,
    reminderOffsetMinutes: values.reminderOffsetMinutes,
    tagIds: [...values.tagIds],
  };
}

/** Corpo do `POST /tasks`. */
function createInput(values: TaskFormValues): TaskCreateInput {
  return {
    title: values.title,
    notes: values.notes,
    dueAt: values.dueAt,
    dueDate: values.dueDate,
    priority: values.priority,
    rrule: values.rrule,
    estimateMinutes: values.estimateMinutes,
    reminderOffsetMinutes: values.reminderOffsetMinutes,
    tagIds: [...values.tagIds],
  };
}

type EditingState =
  { readonly mode: 'create' } | { readonly mode: 'edit'; readonly task: TaskSummary };

interface TaskListViewProps {
  readonly id: TaskListId;
  readonly today: string;
  readonly now: number;
  readonly tagNames: ReadonlyMap<string, string>;
  readonly tagId: string | null;
  readonly pageId: string | null;
  readonly busyId: string | null;
  readonly onCreate: () => void;
  readonly onToggle: (task: TaskSummary) => void;
  readonly onEdit: (task: TaskSummary) => void;
  readonly onDelete: (task: TaskSummary) => void;
  readonly onMove: (task: TaskSummary, beforeId: string | null) => void;
}

/** Uma lista com a sua consulta: o tab inativo não busca nada (Radix só monta o ativo). */
function TaskListView({
  id,
  today,
  now,
  tagNames,
  tagId,
  pageId,
  busyId,
  onCreate,
  onToggle,
  onEdit,
  onDelete,
  onMove,
}: TaskListViewProps) {
  const t = useT();
  const query = useTasks({
    view: LIST_VIEW[id],
    date: today,
    ...(tagId === null ? {} : { tagId }),
    ...(pageId === null ? {} : { pageId }),
  });
  const text = LIST_TEXT[id];
  const page = selectTaskItems(query.data);
  // "Concluídas" filtra o `view=all` do servidor; as demais listas já vêm como são (2.4).
  const tasks =
    id === 'done'
      ? page
          .filter((task) => task.status === 'done')
          .sort((left, right) => (right.completedAt ?? 0) - (left.completedAt ?? 0))
      : page;

  return (
    <TaskList
      title={t(text.title)}
      tasks={tasks}
      loading={query.isPending}
      error={query.error ?? undefined}
      onRetry={() => {
        void query.refetch();
      }}
      emptyTitle={t(text.emptyTitle)}
      emptyDescription={t(text.emptyDescription)}
      onCreate={onCreate}
      hasMore={query.hasNextPage}
      loadingMore={query.isFetchingNextPage}
      onLoadMore={() => {
        void query.fetchNextPage();
      }}
      tagNames={tagNames}
      now={now}
      busyId={busyId}
      onToggle={onToggle}
      onEdit={onEdit}
      onDelete={onDelete}
      onMove={onMove}
    />
  );
}

export function TasksPage() {
  const t = useT();
  useDocumentTitle(t('calendar.tasks.title'));
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();

  const [tab, setTab] = useState<TaskListId>('today');
  const [tagId, setTagId] = useState<string | null>(null);
  const [pageFilter, setPageFilter] = useState<NoteTarget | null>(null);
  const [pagePickerOpen, setPagePickerOpen] = useState(false);
  const filterLabelId = useId();
  const [manualEditing, setManualEditing] = useState<EditingState | null>(null);
  const [deleting, setDeleting] = useState<TaskSummary | null>(null);
  const [conflict, setConflict] = useState<TaskConflictState | null>(null);
  const [conflictValues, setConflictValues] = useState<TaskFormValues | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [serverDetail, setServerDetail] = useState<TaskDetail | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // O relógio é lido uma vez, na montagem: a lista não pisca a cada render, e "atrasada"
  // continua valendo enquanto a tela estiver aberta.
  const [now] = useState(() => Date.now());
  const today = todayKey(now);

  const tagsQuery = useTags();
  const tags = tagsQuery.data?.items ?? [];
  const tagNames = useMemo(
    () => new Map((tagsQuery.data?.items ?? []).map((tag) => [tag.id, tag.name])),
    [tagsQuery.data],
  );
  // A tag filtrada pode ter sido apagada: o seletor mantém o valor para o filtro não sumir.
  const tagFallback = tagId !== null && !tags.some((tag) => tag.id === tagId);
  const filtersActive = tagId !== null || pageFilter !== null;

  const linkedTaskId = params.get('tarefa');
  const linkedTask = useTask(linkedTaskId ?? '');
  /*
   * `?tarefa=<id>` (2.14): a busca global e a notificação abrem a tarefa no diálogo, mesmo
   * que ela não esteja na lista do dia. O pedido é derivado do endereço e da consulta — sem
   * efeito; o diálogo manual (clique/atalho) manda mais que o link.
   */
  const linkedEditing = useMemo<EditingState | null>(
    () =>
      linkedTaskId === null || linkedTask.data === undefined
        ? null
        : { mode: 'edit', task: linkedTask.data },
    [linkedTask.data, linkedTaskId],
  );
  const editing = manualEditing ?? linkedEditing;

  const editingId = editing?.mode === 'edit' ? editing.task.id : '';
  const detailQuery = useTask(editingId);
  /** Depois de "usar a do servidor", este é o detalhe que vale para o formulário. */
  const detailForForm =
    serverDetail !== null && serverDetail.id === editingId ? serverDetail : detailQuery.data;

  const create = useCreateTask();
  const update = useUpdateTask();
  const complete = useCompleteTask();
  const reopen = useReopenTask();
  const move = useMoveTask();
  const remove = useDeleteTask();
  const linkPage = useLinkTaskPage();

  const busyId = complete.isPending
    ? complete.variables.id
    : reopen.isPending
      ? reopen.variables.id
      : null;

  const closeDialog = () => {
    setManualEditing(null);
    setConflict(null);
    setConflictValues(null);
    setServerDetail(null);
    // `?tarefa=` é de uma chegada só (2.14): fechado o diálogo, o link não reabre.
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

  const openEdit = (task: TaskSummary) => {
    setConflict(null);
    setConflictValues(null);
    setServerDetail(null);
    setManualEditing({ mode: 'edit', task });
  };

  const announce = (message: string) => {
    setAnnouncement(message);
  };

  const invalidateDetail = (id: string) =>
    client.invalidateQueries({ queryKey: agendaKeys.task(id) });

  const persist = (task: TaskSummary, values: TaskFormValues, baseRevision: number) => {
    update.mutate(
      { id: task.id, input: updateInput(values, baseRevision) },
      {
        onSuccess: (saved) => {
          closeDialog();
          announce(t('calendar.tasks.announce.saved', { title: saved.title }));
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

  /** "Usar a do servidor": descarta o texto local e relê a tarefa (2.8). */
  const useServer = () => {
    setConflict(null);
    setConflictValues(null);
    if (editing === null || editing.mode !== 'edit') return;
    const id = editing.task.id;
    void (async () => {
      try {
        const fresh = await getTask(id);
        client.setQueryData(agendaKeys.task(id), fresh);
        setServerDetail(fresh);
        setReloadKey((key) => key + 1);
        await client.invalidateQueries({ queryKey: agendaKeys.tasksAll });
      } catch (error) {
        notifyError(error, t('calendar.tasks.errors.update'));
      }
    })();
  };

  /** `409` fora do diálogo (concluir, mover): descarta o gesto e recarrega (2.8). */
  const handleInlineError = (error: unknown, title: string) => {
    if (isTaskConflict(error)) {
      toast({
        tone: 'warning',
        title: t('calendar.tasks.conflict.title'),
        description: t('calendar.tasks.conflict.stale'),
      });
      void client.invalidateQueries({ queryKey: agendaKeys.tasksAll });
      if (editing !== null && editing.mode === 'edit') void invalidateDetail(editing.task.id);
      return;
    }
    notifyError(error, title);
  };

  const toggle = (task: TaskSummary) => {
    if (task.status === 'done') {
      reopen.mutate(
        { id: task.id, input: { baseRevision: task.revision } },
        {
          onSuccess: (saved) => {
            announce(t('calendar.tasks.announce.reopened', { title: saved.title }));
          },
          onError: (error) => {
            handleInlineError(error, t('calendar.tasks.errors.reopen'));
          },
        },
      );
      return;
    }
    complete.mutate(
      { id: task.id, input: { baseRevision: task.revision } },
      {
        onSuccess: (result) => {
          if (result.next === null) {
            announce(t('calendar.tasks.announce.completed', { title: result.task.title }));
            return;
          }
          announce(
            t('calendar.tasks.announce.completedNext', {
              title: result.task.title,
              when: taskDueLabel(result.next, t) ?? '',
            }),
          );
        },
        onError: (error) => {
          handleInlineError(error, t('calendar.tasks.errors.complete'));
        },
      },
    );
  };

  const moveTo = (task: TaskSummary, beforeId: string | null) => {
    move.mutate(
      { id: task.id, input: { beforeId, baseRevision: task.revision } },
      {
        onSuccess: () => {
          announce(t('calendar.tasks.announce.moved', { title: task.title }));
        },
        onError: (error) => {
          handleInlineError(error, t('calendar.tasks.errors.move'));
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
      },
      onError: (error) => {
        notifyError(error, t('calendar.tasks.errors.remove'));
      },
    });
  };

  const quickCreate = async (input: QuickAddInput) => {
    try {
      await create.mutateAsync({
        input: { title: input.title, dueDate: input.dueDate },
      });
      announce(t('calendar.tasks.announce.created', { title: input.title }));
    } catch (error) {
      notifyError(error, t('calendar.tasks.errors.create'));
      throw error;
    }
  };

  const addSubtask = async (title: string) => {
    if (editing === null || editing.mode !== 'edit') return;
    const parentId = editing.task.id;
    try {
      await create.mutateAsync({ input: { title, parentId } });
      await invalidateDetail(parentId);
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
            announce(t('calendar.tasks.announce.reopened', { title: subtask.title }));
          },
          onError: (error) => {
            handleInlineError(error, t('calendar.tasks.errors.reopen'));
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
          announce(t('calendar.tasks.announce.completed', { title: subtask.title }));
        },
        onError: (error) => {
          handleInlineError(error, t('calendar.tasks.errors.complete'));
        },
      },
    );
  };

  const deleteSubtask = (subtask: TaskSummary) => {
    const parentId = editing?.mode === 'edit' ? editing.task.id : null;
    remove.mutate(subtask.id, {
      onSuccess: () => {
        if (parentId !== null) void invalidateDetail(parentId);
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
        ? createValues(tab === 'no_date' ? null : today)
        : detailForForm !== undefined && detailForForm.id === editing.task.id
          ? editValues(detailForForm)
          : null;

  return (
    <div className="grid min-w-0 gap-5">
      <PageHeader
        title={t('calendar.tasks.title')}
        description={t('calendar.tasks.description')}
        icon={<SquareCheck aria-hidden="true" />}
        actions={
          <Button
            onClick={openCreate}
            className="max-lg:min-h-12"
            iconStart={<Plus aria-hidden="true" />}
          >
            {t('calendar.tasks.newTask')}
          </Button>
        }
      />

      {/* Depois de concluir, reabrir, mover ou excluir, o leitor de tela ouve o resultado. */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      <QuickAdd today={today} pending={create.isPending} onCreate={quickCreate} />

      {/* Filtros por tag e por nota (contrato 5.3, QA-2-10): valem para todas as listas. */}
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
        <Field label={t('calendar.tasks.filters.tag')} className="w-full max-w-56">
          <Select
            value={tagId ?? ''}
            onChange={(event) => {
              setTagId(event.target.value === '' ? null : event.target.value);
            }}
          >
            <option value="">{t('calendar.tasks.filters.allTags')}</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.name}
              </option>
            ))}
            {tagFallback ? (
              <option value={tagId}>{t('calendar.tasks.filters.tagFallback')}</option>
            ) : null}
          </Select>
        </Field>

        <div className="grid gap-1.5">
          <span id={filterLabelId} className="text-md font-medium text-ink">
            {t('calendar.tasks.filters.page')}
          </span>
          <div
            role="group"
            aria-labelledby={filterLabelId}
            className="flex flex-wrap items-center gap-2"
          >
            <Button
              variant="secondary"
              size="sm"
              className="max-w-56 justify-start"
              onClick={() => {
                setPagePickerOpen(true);
              }}
            >
              <span className="truncate">
                {pageFilter === null ? t('calendar.tasks.filters.allPages') : pageFilter.title}
              </span>
            </Button>
            {filtersActive ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setTagId(null);
                  setPageFilter(null);
                }}
              >
                {t('calendar.tasks.filters.clear')}
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <Tabs
        value={tab}
        onValueChange={(value) => {
          const next = TASK_LIST_IDS.find((id) => id === value);
          if (next !== undefined) setTab(next);
        }}
      >
        <TabsList aria-label={t('calendar.tasks.tabsLabel')}>
          {TASK_LIST_IDS.map((id) => (
            <TabsTrigger key={id} value={id}>
              {t(LIST_TEXT[id].title)}
            </TabsTrigger>
          ))}
        </TabsList>

        {TASK_LIST_IDS.map((id) => (
          <TabsContent key={id} value={id}>
            <TaskListView
              id={id}
              today={today}
              now={now}
              tagNames={tagNames}
              tagId={tagId}
              pageId={pageFilter === null ? null : pageFilter.id}
              busyId={busyId}
              onCreate={openCreate}
              onToggle={toggle}
              onEdit={openEdit}
              onDelete={setDeleting}
              onMove={moveTo}
            />
          </TabsContent>
        ))}
      </Tabs>

      {pagePickerOpen ? (
        <NotePickerDialog
          onOpenChange={setPagePickerOpen}
          onSelect={(page) => {
            setPageFilter(page);
            setPagePickerOpen(false);
          }}
        />
      ) : null}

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

export default TasksPage;
