import {
  LIMITS,
  type ProjectMilestone,
  type ProjectTaskGroup,
  type TaskPriority,
  type TaskSummary,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import type { Translate } from '@cupula/i18n';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  IconButton,
  Input,
  Select,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  FolderInput,
  GripVertical,
  MoreHorizontal,
  Pencil,
  Plus,
  Repeat2,
  Trash2,
} from 'lucide-react';
import { useState, type DragEvent, type SyntheticEvent } from 'react';
import {
  useCompleteTask,
  useCreateTask,
  useDeleteTask,
  useMoveTask,
  useReopenTask,
  useUpdateTask,
} from '../../api/agenda-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { projectsKeys } from '../../api/projects-hooks.ts';
import { DETAIL_PRIORITY_KEY, DETAIL_PRIORITY_ORDER, formatDetailDay } from './detail-format.ts';

/**
 * Tarefas do detalhe do projeto (contrato da fase 6, seções 2.4, 2.6 e 7.4).
 *
 * A lista vem do servidor já agrupada por marco, na ordem de `position`, com "Sem marco" no
 * fim. Aqui só se desenha: criar, concluir, editar e apagar usam as rotas de tarefa; arrastar
 * e o menu "Mover para marco…" usam `POST /tasks/:id/move`, com `milestoneId` quando o grupo
 * muda. O menu é o caminho de teclado e de leitor de tela; o arrastar é um atalho.
 *
 * Toda escrita é de `editor`/`owner`; o `viewer` vê a lista sem controles (2.4).
 */

export interface DetailTasksProps {
  readonly projectId: string;
  readonly projectName: string;
  readonly groups: readonly ProjectTaskGroup[];
  readonly milestones: readonly ProjectMilestone[];
  readonly canEdit: boolean;
}

function groupLabel(t: Translate, milestone: ProjectMilestone | null): string {
  return milestone === null ? t('projetos.detail.noMilestone') : milestone.title;
}

export function DetailTasks({
  projectId,
  projectName,
  groups,
  milestones,
  canEdit,
}: DetailTasksProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const create = useCreateTask();
  const update = useUpdateTask();
  const complete = useCompleteTask();
  const reopen = useReopenTask();
  const move = useMoveTask();
  const remove = useDeleteTask();

  const [announcement, setAnnouncement] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<TaskSummary | null>(null);
  const [deleting, setDeleting] = useState<TaskSummary | null>(null);
  const [moving, setMoving] = useState<TaskSummary | null>(null);

  const refreshProjects = () => {
    void client.invalidateQueries({ queryKey: projectsKeys.all });
  };

  const findTask = (id: string): TaskSummary | undefined =>
    groups.flatMap((group) => group.tasks).find((task) => task.id === id);

  interface MoveRequest {
    readonly task: TaskSummary;
    readonly milestoneId: string | null;
    readonly beforeId: string | null;
    readonly label: string;
    readonly reordered: boolean;
  }

  const moveTask = ({ task, milestoneId, beforeId, label, reordered }: MoveRequest) => {
    move.mutate(
      {
        id: task.id,
        input: {
          beforeId,
          baseRevision: task.revision,
          milestoneId,
        },
      },
      {
        onSuccess: () => {
          setAnnouncement(
            reordered
              ? t('projetos.detail.taskReordered')
              : t('projetos.detail.taskMoved', { group: label }),
          );
          refreshProjects();
        },
        onError: (error) => {
          notifyError(error, t('projetos.detail.taskMoveFailed'));
        },
      },
    );
  };

  const moveBy = (group: ProjectTaskGroup, index: number, offset: -1 | 1) => {
    const task = group.tasks[index];
    if (task === undefined) return;
    const target = index + offset;
    if (target < 0 || target >= group.tasks.length) return;
    // Subir: antes do anterior; descer: antes do próximo do próximo (ou no fim).
    const beforeId =
      offset < 0 ? (group.tasks[target]?.id ?? null) : (group.tasks[index + 2]?.id ?? null);
    moveTask({
      task,
      milestoneId: group.milestone?.id ?? null,
      beforeId,
      label: groupLabel(t, group.milestone),
      reordered: true,
    });
  };

  const dropOnTask = (
    event: DragEvent<HTMLElement>,
    group: ProjectTaskGroup,
    target: TaskSummary,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const id = event.dataTransfer.getData('text/plain');
    const dragged = findTask(id.length > 0 ? id : (draggingId ?? ''));
    setDraggingId(null);
    if (dragged === undefined || dragged.id === target.id) return;
    const sameGroup = (dragged.milestoneId ?? null) === (group.milestone?.id ?? null);
    moveTask({
      task: dragged,
      milestoneId: group.milestone?.id ?? null,
      beforeId: target.id,
      label: groupLabel(t, group.milestone),
      reordered: sameGroup,
    });
  };

  const dropAtEnd = (event: DragEvent<HTMLElement>, group: ProjectTaskGroup) => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    const dragged = findTask(id.length > 0 ? id : (draggingId ?? ''));
    setDraggingId(null);
    if (dragged === undefined) return;
    const sameGroup = (dragged.milestoneId ?? null) === (group.milestone?.id ?? null);
    moveTask({
      task: dragged,
      milestoneId: group.milestone?.id ?? null,
      beforeId: null,
      label: groupLabel(t, group.milestone),
      reordered: sameGroup,
    });
  };

  const toggle = (task: TaskSummary, done: boolean | 'indeterminate') => {
    if (done !== true) {
      reopen.mutate(
        { id: task.id, input: { baseRevision: task.revision } },
        {
          onSuccess: refreshProjects,
          onError: (error) => {
            notifyError(error, t('projetos.detail.taskSaveFailed'));
          },
        },
      );
      return;
    }
    complete.mutate(
      { id: task.id, input: { baseRevision: task.revision } },
      {
        onSuccess: refreshProjects,
        onError: (error) => {
          notifyError(error, t('projetos.detail.taskSaveFailed'));
        },
      },
    );
  };

  const confirmDelete = (task: TaskSummary) => {
    remove.mutate(task.id, {
      onSuccess: () => {
        setDeleting(null);
        refreshProjects();
        toast({ tone: 'neutral', title: t('projetos.detail.taskDeleted') });
      },
      onError: (error) => {
        notifyError(error, t('projetos.detail.taskDeleteFailed'));
      },
    });
  };

  return (
    <section
      aria-label={t('projetos.detail.tasksLabel', { name: projectName })}
      className="grid gap-4"
    >
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <div className="grid gap-0.5">
          <h2 className="font-display text-xl leading-snug font-medium text-ink">
            {t('projetos.detail.tabTasks')}
          </h2>
          <p className="text-sm text-ink-3">{t('projetos.detail.dragHint')}</p>
        </div>
        {canEdit ? (
          <Button
            iconStart={<Plus aria-hidden="true" />}
            className="max-sm:min-h-11"
            onClick={() => {
              setCreating(true);
            }}
          >
            {t('projetos.detail.newTask')}
          </Button>
        ) : null}
      </div>

      {groups.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('projetos.detail.tasksEmpty')}
          description={t('projetos.detail.tasksEmptyDescription')}
        />
      ) : (
        <div className="grid gap-5">
          {groups.map((group) => {
            const label = groupLabel(t, group.milestone);
            const headingId = `projeto-grupo-${group.milestone?.id ?? 'sem-marco'}`;
            return (
              <section key={headingId} aria-labelledby={headingId} className="grid gap-2">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <h3
                    id={headingId}
                    className="font-display text-lg leading-snug font-medium text-ink"
                  >
                    <bdi>{label}</bdi>
                  </h3>
                  <p className="text-sm text-ink-3 tabular-nums">
                    {t('projetos.detail.groupCount', { count: group.tasks.length })}
                  </p>
                </div>
                <ul className="grid gap-1.5">
                  {group.tasks.length === 0 ? (
                    <li className="rounded-lg border border-dashed border-line px-3 py-2 text-sm text-ink-3">
                      {t('projetos.detail.tasksEmpty')}
                    </li>
                  ) : null}
                  {group.tasks.map((task, index) => {
                    const done = task.status === 'done';
                    const cancelled = task.status === 'cancelled';
                    return (
                      <li key={task.id} className="min-w-0">
                        <article
                          aria-label={task.title}
                          draggable={canEdit}
                          className={
                            draggingId === task.id
                              ? 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface-2 px-3 py-2 opacity-60'
                              : 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface px-3 py-2'
                          }
                          onDragStart={(event) => {
                            if (!canEdit) return;
                            event.dataTransfer.setData('text/plain', task.id);
                            event.dataTransfer.effectAllowed = 'move';
                            setDraggingId(task.id);
                          }}
                          onDragEnd={() => {
                            setDraggingId(null);
                          }}
                          onDragOver={(event) => {
                            if (!canEdit || draggingId === null) return;
                            event.preventDefault();
                            event.dataTransfer.dropEffect = 'move';
                          }}
                          onDrop={(event) => {
                            if (!canEdit) return;
                            dropOnTask(event, group, task);
                          }}
                        >
                          {canEdit && !cancelled ? (
                            <Checkbox
                              checked={done}
                              aria-label={
                                done
                                  ? t('projetos.detail.taskReopen', { title: task.title })
                                  : t('projetos.detail.taskComplete', { title: task.title })
                              }
                              onCheckedChange={(value) => {
                                toggle(task, value);
                              }}
                            />
                          ) : null}
                          {canEdit ? (
                            <GripVertical
                              aria-hidden="true"
                              className="size-4 shrink-0 text-ink-3 max-sm:hidden"
                            />
                          ) : null}
                          <div className="grid min-w-0 flex-1 gap-0.5">
                            <p
                              className={
                                cancelled
                                  ? 'text-md break-words text-ink-3 line-through'
                                  : done
                                    ? 'text-md break-words text-ink-3 line-through'
                                    : 'text-md break-words text-ink'
                              }
                            >
                              <bdi>{task.title}</bdi>
                            </p>
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-3">
                              {task.dueDate === null && task.dueAt === null ? null : (
                                <span className="tabular-nums">
                                  {t('projetos.detail.taskDueLabel', {
                                    day: formatDetailDay(
                                      task.dueDate ??
                                        new Date(task.dueAt ?? 0).toISOString().slice(0, 10),
                                    ),
                                  })}
                                </span>
                              )}
                              <span>
                                {t('projetos.detail.taskPriorityLabel', {
                                  priority: t(DETAIL_PRIORITY_KEY[task.priority]),
                                })}
                              </span>
                              {task.rrule === null ? null : (
                                <Badge tone="info" size="sm" shape="pill">
                                  <Repeat2 aria-hidden="true" />
                                  {t('projetos.detail.taskRecurring')}
                                </Badge>
                              )}
                              {done ? <span>{t('projetos.detail.taskDone')}</span> : null}
                              {cancelled ? <span>{t('projetos.detail.taskCancelled')}</span> : null}
                            </div>
                          </div>
                          {canEdit ? (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <IconButton
                                  label={t('projetos.detail.taskMenu', { title: task.title })}
                                  className="max-sm:min-h-11 max-sm:min-w-11"
                                >
                                  <MoreHorizontal aria-hidden="true" />
                                </IconButton>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                <DropdownMenuItem
                                  onSelect={() => {
                                    setEditing(task);
                                  }}
                                >
                                  <Pencil aria-hidden="true" />
                                  {t('projetos.detail.taskEdit', { title: task.title })}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={index === 0}
                                  onSelect={() => {
                                    moveBy(group, index, -1);
                                  }}
                                >
                                  <ArrowUp aria-hidden="true" />
                                  {t('projetos.detail.taskMoveUp', { title: task.title })}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  disabled={index === group.tasks.length - 1}
                                  onSelect={() => {
                                    moveBy(group, index, 1);
                                  }}
                                >
                                  <ArrowDown aria-hidden="true" />
                                  {t('projetos.detail.taskMoveDown', { title: task.title })}
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onSelect={() => {
                                    setMoving(task);
                                  }}
                                >
                                  <FolderInput aria-hidden="true" />
                                  {t('projetos.detail.taskMoveTo')}
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  tone="danger"
                                  onSelect={() => {
                                    setDeleting(task);
                                  }}
                                >
                                  <Trash2 aria-hidden="true" />
                                  {t('projetos.detail.taskDelete', { title: task.title })}
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          ) : null}
                        </article>
                      </li>
                    );
                  })}
                  {canEdit ? (
                    <li
                      className="h-2 rounded-sm"
                      aria-label={t('projetos.detail.dropEnd', { group: label })}
                      onDragOver={(event) => {
                        if (draggingId === null) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                      }}
                      onDrop={(event) => {
                        dropAtEnd(event, group);
                      }}
                    />
                  ) : null}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      <TaskCreateDialog
        open={creating}
        projectId={projectId}
        milestones={milestones}
        pending={create.isPending}
        onOpenChange={setCreating}
        onSubmit={(input) => {
          create.mutate(
            { input },
            {
              onSuccess: () => {
                setCreating(false);
                refreshProjects();
                toast({ tone: 'success', title: t('projetos.detail.taskCreated') });
              },
              onError: (error) => {
                notifyError(error, t('projetos.detail.taskCreateFailed'));
              },
            },
          );
        }}
      />

      <TaskEditDialog
        key={editing?.id ?? 'fechado'}
        open={editing !== null}
        task={editing}
        pending={update.isPending}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        onSubmit={(task, values) => {
          update.mutate(
            { id: task.id, input: { baseRevision: task.revision, ...values } },
            {
              onSuccess: () => {
                setEditing(null);
                refreshProjects();
                toast({ tone: 'success', title: t('projetos.detail.taskSaved') });
              },
              onError: (error) => {
                notifyError(error, t('projetos.detail.taskSaveFailed'));
              },
            },
          );
        }}
      />

      <TaskMoveDialog
        open={moving !== null}
        task={moving}
        milestones={milestones}
        onOpenChange={(open) => {
          if (!open) setMoving(null);
        }}
        onChoose={(task, milestone) => {
          setMoving(null);
          moveTask({
            task,
            milestoneId: milestone?.id ?? null,
            beforeId: null,
            label: groupLabel(t, milestone),
            reordered: false,
          });
        }}
      />

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('projetos.detail.taskDeleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {deleting === null ? null : (
              <bdi>{t('projetos.detail.taskDeleteDescription', { title: deleting.title })}</bdi>
            )}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="danger"
                loading={remove.isPending}
                onClick={() => {
                  if (deleting !== null) confirmDelete(deleting);
                }}
              >
                {t('projetos.detail.taskDeleteConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

interface TaskCreateDialogProps {
  readonly open: boolean;
  readonly projectId: string;
  readonly milestones: readonly ProjectMilestone[];
  readonly pending: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: {
    title: string;
    projectId: string;
    milestoneId: string | null;
    priority: TaskPriority;
    dueDate?: string;
  }) => void;
}

function TaskCreateDialog({
  open,
  projectId,
  milestones,
  pending,
  onOpenChange,
  onSubmit,
}: TaskCreateDialogProps) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('none');
  const [milestoneId, setMilestoneId] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (title.trim().length === 0) {
      setError(t('projetos.detail.taskTitleRequired'));
      return;
    }
    setError(undefined);
    onSubmit({
      title: title.trim(),
      projectId,
      milestoneId: milestoneId.length === 0 ? null : milestoneId,
      priority,
      ...(dueDate.length === 0 ? {} : { dueDate }),
    });
  };

  const reset = (next: boolean) => {
    if (!next) {
      setTitle('');
      setDueDate('');
      setPriority('none');
      setMilestoneId('');
      setError(undefined);
    }
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={reset}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <form noValidate onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('projetos.detail.newTaskTitle')}</DialogTitle>
            <DialogDescription>{t('projetos.detail.newTaskDescription')}</DialogDescription>
          </DialogHeader>
          <Field label={t('projetos.detail.taskTitle')} error={error} required>
            <Input
              autoFocus
              value={title}
              maxLength={LIMITS.taskTitle}
              dir="auto"
              placeholder={t('projetos.detail.taskTitlePlaceholder')}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>
          <Field label={t('projetos.detail.taskDue')}>
            <Input
              type="date"
              value={dueDate}
              onChange={(event) => {
                setDueDate(event.target.value);
              }}
            />
          </Field>
          <Field label={t('projetos.detail.taskPriority')}>
            <Select
              value={priority}
              onChange={(event) => {
                setPriority(event.target.value as TaskPriority);
              }}
            >
              {DETAIL_PRIORITY_ORDER.map((value) => (
                <option key={value} value={value}>
                  {t(DETAIL_PRIORITY_KEY[value])}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('projetos.detail.milestoneField')}>
            <Select
              value={milestoneId}
              onChange={(event) => {
                setMilestoneId(event.target.value);
              }}
            >
              <option value="">{t('projetos.detail.noMilestone')}</option>
              {milestones.map((milestone) => (
                <option key={milestone.id} value={milestone.id}>
                  {milestone.title}
                </option>
              ))}
            </Select>
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                reset(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={pending}>
              {t('projetos.detail.taskCreate')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface TaskEditDialogProps {
  readonly open: boolean;
  readonly task: TaskSummary | null;
  readonly pending: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (
    task: TaskSummary,
    values: { title: string; priority: TaskPriority; dueDate: string | null },
  ) => void;
}

function TaskEditDialog({ open, task, pending, onOpenChange, onSubmit }: TaskEditDialogProps) {
  const t = useT();
  const [title, setTitle] = useState(task?.title ?? '');
  const [dueDate, setDueDate] = useState(task?.dueDate ?? '');
  const [priority, setPriority] = useState<TaskPriority>(task?.priority ?? 'none');
  const [error, setError] = useState<string | undefined>(undefined);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (task === null) return;
    if (title.trim().length === 0) {
      setError(t('projetos.detail.taskTitleRequired'));
      return;
    }
    setError(undefined);
    onSubmit(task, {
      title: title.trim(),
      priority,
      dueDate: dueDate.length === 0 ? null : dueDate,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <form noValidate onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('projetos.detail.taskEditTitle')}</DialogTitle>
            <DialogDescription>{t('projetos.detail.newTaskDescription')}</DialogDescription>
          </DialogHeader>
          <Field label={t('projetos.detail.taskTitle')} error={error} required>
            <Input
              autoFocus
              value={title}
              maxLength={LIMITS.taskTitle}
              dir="auto"
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>
          <Field label={t('projetos.detail.taskDue')}>
            <Input
              type="date"
              value={dueDate}
              onChange={(event) => {
                setDueDate(event.target.value);
              }}
            />
          </Field>
          <Field label={t('projetos.detail.taskPriority')}>
            <Select
              value={priority}
              onChange={(event) => {
                setPriority(event.target.value as TaskPriority);
              }}
            >
              {DETAIL_PRIORITY_ORDER.map((value) => (
                <option key={value} value={value}>
                  {t(DETAIL_PRIORITY_KEY[value])}
                </option>
              ))}
            </Select>
          </Field>
          <DialogFooter>
            <Button
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={pending}>
              {t('projetos.detail.taskSave')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface TaskMoveDialogProps {
  readonly open: boolean;
  readonly task: TaskSummary | null;
  readonly milestones: readonly ProjectMilestone[];
  readonly onOpenChange: (open: boolean) => void;
  readonly onChoose: (task: TaskSummary, milestone: ProjectMilestone | null) => void;
}

/** "Mover para marco…": o caminho de teclado e de leitor de tela para trocar de grupo (2.6). */
function TaskMoveDialog({ open, task, milestones, onOpenChange, onChoose }: TaskMoveDialogProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <DialogHeader>
          <DialogTitle>{t('projetos.detail.taskMoveTitle')}</DialogTitle>
          <DialogDescription>
            {task === null ? null : (
              <bdi>{t('projetos.detail.taskMoveDescription', { title: task.title })}</bdi>
            )}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          {milestones.map((milestone) => (
            <Button
              key={milestone.id}
              variant="secondary"
              className="justify-start"
              disabled={task === null}
              onClick={() => {
                if (task !== null) onChoose(task, milestone);
              }}
            >
              {t('projetos.detail.taskMoveGroup', { group: milestone.title })}
            </Button>
          ))}
          <Button
            variant="secondary"
            className="justify-start"
            disabled={task === null}
            onClick={() => {
              if (task !== null) onChoose(task, null);
            }}
          >
            {t('projetos.detail.taskMoveGroup', { group: t('projetos.detail.noMilestone') })}
          </Button>
        </div>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
