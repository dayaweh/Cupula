import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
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
  Progress,
  useToast,
} from '@cupula/ui';
import type { TravelChecklist, TravelChecklistItem, TravelTripDetail } from '@cupula/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ListPlus, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  travelKeys,
  useAddTravelChecklistItem,
  useRemoveTravelChecklist,
  useRemoveTravelChecklistItem,
  useTravelChecklistItemToTask,
  useTravelChecklists,
  useUpdateTravelChecklist,
  useUpdateTravelChecklistItem,
} from '../../api/travel-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ChecklistDialog } from './checklist-dialog.tsx';

const CHECKLIST_ACTIVITY_TYPE = 'travel_checklist_apply';

async function undoChecklistDelete(checklistId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === CHECKLIST_ACTIVITY_TYPE &&
      item.entityId === checklistId &&
      item.action === 'delete' &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

async function undoChecklistChange(checklistId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === CHECKLIST_ACTIVITY_TYPE &&
      item.entityId === checklistId &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

interface RenameChecklistDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly tripId: string;
  readonly checklist: TravelChecklist;
}

function RenameChecklistDialog({
  open,
  onOpenChange,
  tripId,
  checklist,
}: RenameChecklistDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateTravelChecklist();
  const [name, setName] = useState(checklist.name);
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed.length === 0) {
      setError(t('travel.checklist.nameRequired'));
      return;
    }
    update.mutate(
      {
        tripId,
        checklistId: checklist.id,
        input: { baseRevision: checklist.revision, name: trimmed },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.checklist.saved') });
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('travel.checklist.saveFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <DialogHeader>
          <DialogTitle>{t('travel.checklist.renameTitle')}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('travel.checklist.name')} error={error ?? undefined} required>
            <Input
              value={name}
              maxLength={120}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="max-sm:min-h-11" loading={update.isPending}>
              {t('travel.checklist.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface RenameItemDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly tripId: string;
  readonly checklistId: string;
  readonly item: TravelChecklistItem;
}

function RenameItemDialog({
  open,
  onOpenChange,
  tripId,
  checklistId,
  item,
}: RenameItemDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateTravelChecklistItem();
  const [title, setTitle] = useState(item.title);
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    const trimmed = title.trim();
    if (trimmed.length === 0) {
      setError(t('travel.checklist.nameRequired'));
      return;
    }
    update.mutate(
      {
        tripId,
        checklistId,
        itemId: item.id,
        input: { baseRevision: item.revision, title: trimmed },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.checklist.itemSaved') });
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('travel.checklist.itemSaveFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <DialogHeader>
          <DialogTitle>{t('travel.checklist.itemEditTitle')}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('travel.checklist.itemPlaceholder')} error={error ?? undefined} required>
            <Input
              value={title}
              maxLength={200}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="max-sm:min-h-11" loading={update.isPending}>
              {t('travel.checklist.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface ChecklistItemRowProps {
  readonly tripId: string;
  readonly checklist: TravelChecklist;
  readonly item: TravelChecklistItem;
  readonly canEdit: boolean;
  readonly index: number;
  readonly dragging: boolean;
  readonly onMove: (item: TravelChecklistItem, offset: -1 | 1) => void;
  readonly onDragStart: (event: DragEvent<HTMLElement>, item: TravelChecklistItem) => void;
  readonly onDragEnd: () => void;
  readonly onDropOnItem: (event: DragEvent<HTMLElement>, item: TravelChecklistItem) => void;
}

function ChecklistItemRow({
  tripId,
  checklist,
  item,
  canEdit,
  index,
  dragging,
  onMove,
  onDragStart,
  onDragEnd,
  onDropOnItem,
}: ChecklistItemRowProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateTravelChecklistItem();
  const remove = useRemoveTravelChecklistItem();
  const toTask = useTravelChecklistItemToTask();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmingTask, setConfirmingTask] = useState(false);

  const toggle = (checked: boolean) => {
    update.mutate(
      {
        tripId,
        checklistId: checklist.id,
        itemId: item.id,
        input: { baseRevision: item.revision, checked },
      },
      {
        onError: (error) => {
          notifyError(error, t('travel.checklist.checkFailed'));
        },
      },
    );
  };

  const confirmDelete = () => {
    remove.mutate(
      { tripId, checklistId: checklist.id, itemId: item.id },
      {
        onSuccess: () => {
          setDeleting(false);
          toast({
            tone: 'neutral',
            title: t('travel.checklist.itemDeleted'),
            description: item.title,
            action: {
              label: t('travel.checklist.undo'),
              altText: t('travel.checklist.undoAlt', { name: item.title }),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoChecklistChange(checklist.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('travel.checklist.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: travelKeys.checklists(tripId) });
                    await client.invalidateQueries({ queryKey: travelKeys.detail(tripId) });
                    toast({ tone: 'success', title: t('travel.checklist.undone') });
                  } catch (error) {
                    notifyError(error, t('travel.checklist.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.checklist.itemDeleteFailed'));
        },
      },
    );
  };

  const createTask = () => {
    toTask.mutate(
      { tripId, checklistId: checklist.id, itemId: item.id },
      {
        onSuccess: () => {
          setConfirmingTask(false);
          toast({ tone: 'success', title: t('travel.checklist.taskCreated') });
        },
        onError: (error) => {
          notifyError(error, t('travel.checklist.taskFailed'));
        },
      },
    );
  };

  return (
    <li className="min-w-0">
      <div
        draggable={canEdit}
        className={
          dragging
            ? 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface-2 px-3 py-1.5 opacity-60'
            : 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface px-3 py-1.5'
        }
        onDragStart={(event) => {
          if (!canEdit) return;
          onDragStart(event, item);
        }}
        onDragEnd={onDragEnd}
        onDragOver={(event) => {
          if (!canEdit) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(event) => {
          if (!canEdit) return;
          onDropOnItem(event, item);
        }}
      >
        <Checkbox
          checked={item.checked}
          disabled={!canEdit}
          aria-label={
            item.checked
              ? t('travel.checklist.uncheckLabel', { title: item.title })
              : t('travel.checklist.checkLabel', { title: item.title })
          }
          onCheckedChange={(value) => {
            toggle(value === true);
          }}
        />
        <span
          className={
            item.checked
              ? 'min-w-0 flex-1 text-md break-words text-ink-3 line-through'
              : 'min-w-0 flex-1 text-md break-words text-ink'
          }
        >
          <bdi>{item.title}</bdi>
        </span>
        {item.taskId === null ? null : (
          <Link
            to={`/projetos/tarefas?tarefa=${encodeURIComponent(item.taskId)}`}
            className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
          >
            {t('travel.checklist.taskLink')}
          </Link>
        )}
        {canEdit ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                label={t('travel.checklist.itemMenu', { title: item.title })}
                size="sm"
                className="max-sm:min-h-11 max-sm:min-w-11"
              >
                <MoreHorizontal aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => {
                  setRenaming(true);
                }}
              >
                <Pencil aria-hidden="true" />
                {t('travel.checklist.itemEdit', { title: item.title })}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === 0}
                onSelect={() => {
                  onMove(item, -1);
                }}
              >
                <ArrowUp aria-hidden="true" />
                {t('travel.checklist.itemMoveUp', { title: item.title })}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === checklist.items.length - 1}
                onSelect={() => {
                  onMove(item, 1);
                }}
              >
                <ArrowDown aria-hidden="true" />
                {t('travel.checklist.itemMoveDown', { title: item.title })}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={item.taskId !== null || toTask.isPending}
                onSelect={() => {
                  setConfirmingTask(true);
                }}
              >
                <ListPlus aria-hidden="true" />
                {t('travel.checklist.toTask')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                tone="danger"
                onSelect={() => {
                  setDeleting(true);
                }}
              >
                <Trash2 aria-hidden="true" />
                {t('travel.checklist.itemDelete', { title: item.title })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      {renaming ? (
        <RenameItemDialog
          open
          onOpenChange={setRenaming}
          tripId={tripId}
          checklistId={checklist.id}
          item={item}
        />
      ) : null}

      <AlertDialog open={confirmingTask} onOpenChange={setConfirmingTask}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('travel.checklist.taskTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('travel.checklist.taskDescription', { title: item.title })}</bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button loading={toTask.isPending} onClick={createTask}>
              {t('travel.checklist.taskConfirm')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('travel.checklist.itemDeleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('travel.checklist.itemDeleteDescription', { title: item.title })}</bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('travel.checklist.itemDelete', { title: item.title })}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}

interface ChecklistCardProps {
  readonly trip: TravelTripDetail;
  readonly checklist: TravelChecklist;
  readonly canEdit: boolean;
  readonly index: number;
  readonly count: number;
  readonly onMoveChecklist: (checklist: TravelChecklist, offset: -1 | 1) => void;
}

function ChecklistCard({
  trip,
  checklist,
  canEdit,
  index,
  count,
  onMoveChecklist,
}: ChecklistCardProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const remove = useRemoveTravelChecklist();
  const addItem = useAddTravelChecklistItem();
  const updateItem = useUpdateTravelChecklistItem();
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [newItem, setNewItem] = useState('');
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const percent =
    checklist.itemCount === 0
      ? 0
      : Math.round((checklist.checkedCount * 100) / checklist.itemCount);

  const add = () => {
    const trimmed = newItem.trim();
    if (trimmed === '' || addItem.isPending) return;
    addItem.mutate(
      { tripId: trip.id, checklistId: checklist.id, input: { title: trimmed } },
      {
        onSuccess: () => {
          setNewItem('');
          toast({ tone: 'success', title: t('travel.checklist.itemAdded') });
        },
        onError: (error) => {
          notifyError(error, t('travel.checklist.itemAddFailed'));
        },
      },
    );
  };

  const moveItem = (item: TravelChecklistItem, offset: -1 | 1) => {
    const target = checklist.items[index + offset];
    if (target === undefined) return;
    updateItem.mutate({
      tripId: trip.id,
      checklistId: checklist.id,
      itemId: item.id,
      input: { baseRevision: item.revision, position: target.position },
    });
    updateItem.mutate({
      tripId: trip.id,
      checklistId: checklist.id,
      itemId: target.id,
      input: { baseRevision: target.revision, position: item.position },
    });
    toast({ tone: 'neutral', title: t('travel.checklist.itemMoved'), description: item.title });
  };

  const startDrag = (event: DragEvent<HTMLElement>, item: TravelChecklistItem) => {
    event.dataTransfer.setData('text/plain', item.id);
    event.dataTransfer.effectAllowed = 'move';
    setDraggingId(item.id);
  };

  const dropOnItem = (event: DragEvent<HTMLElement>, target: TravelChecklistItem) => {
    event.preventDefault();
    event.stopPropagation();
    const id = event.dataTransfer.getData('text/plain');
    setDraggingId(null);
    const item = checklist.items.find((entry) => entry.id === (id.length > 0 ? id : draggingId));
    if (item === undefined || item.id === target.id) return;
    updateItem.mutate({
      tripId: trip.id,
      checklistId: checklist.id,
      itemId: item.id,
      input: { baseRevision: item.revision, position: target.position },
    });
    updateItem.mutate({
      tripId: trip.id,
      checklistId: checklist.id,
      itemId: target.id,
      input: { baseRevision: target.revision, position: item.position },
    });
    toast({ tone: 'neutral', title: t('travel.checklist.itemMoved'), description: item.title });
  };

  const confirmDelete = () => {
    remove.mutate(
      { tripId: trip.id, checklistId: checklist.id },
      {
        onSuccess: () => {
          setDeleting(false);
          toast({
            tone: 'neutral',
            title: t('travel.checklist.deleted'),
            description: checklist.name,
            action: {
              label: t('travel.checklist.undo'),
              altText: t('travel.checklist.undoAlt', { name: checklist.name }),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoChecklistDelete(checklist.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('travel.checklist.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: travelKeys.checklists(trip.id) });
                    await client.invalidateQueries({ queryKey: travelKeys.detail(trip.id) });
                    toast({ tone: 'success', title: t('travel.checklist.undone') });
                  } catch (error) {
                    notifyError(error, t('travel.checklist.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.checklist.deleteFailed'));
        },
      },
    );
  };

  return (
    <section
      aria-label={checklist.name}
      className="grid gap-2 rounded-xl border border-line bg-surface p-card"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <div className="grid min-w-0 flex-1 gap-1">
          <h3 className="font-display text-lg leading-snug font-medium text-ink">
            <bdi>{checklist.name}</bdi>
          </h3>
          <p className="text-sm text-ink-2 tabular-nums">
            {t('travel.checklist.progress', {
              checked: checklist.checkedCount,
              total: checklist.itemCount,
            })}
          </p>
        </div>
        {canEdit ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                label={t('travel.checklist.itemMenu', { title: checklist.name })}
                className="max-sm:min-h-11 max-sm:min-w-11"
              >
                <MoreHorizontal aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => {
                  setRenaming(true);
                }}
              >
                <Pencil aria-hidden="true" />
                {t('travel.checklist.rename', { name: checklist.name })}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === 0}
                onSelect={() => {
                  onMoveChecklist(checklist, -1);
                }}
              >
                <ArrowUp aria-hidden="true" />
                {t('travel.checklist.moveUp', { name: checklist.name })}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={index === count - 1}
                onSelect={() => {
                  onMoveChecklist(checklist, 1);
                }}
              >
                <ArrowDown aria-hidden="true" />
                {t('travel.checklist.moveDown', { name: checklist.name })}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                tone="danger"
                onSelect={() => {
                  setDeleting(true);
                }}
              >
                <Trash2 aria-hidden="true" />
                {t('travel.checklist.delete', { name: checklist.name })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>

      <Progress
        value={percent}
        max={100}
        label={t('travel.checklist.progress', {
          checked: checklist.checkedCount,
          total: checklist.itemCount,
        })}
      />

      {checklist.items.length === 0 ? (
        <p className="text-sm text-ink-3">{t('travel.checklist.emptyDescription')}</p>
      ) : (
        <ul className="grid gap-1.5">
          {checklist.items.map((item, itemIndex) => (
            <ChecklistItemRow
              key={item.id}
              tripId={trip.id}
              checklist={checklist}
              item={item}
              canEdit={canEdit}
              index={itemIndex}
              dragging={draggingId === item.id}
              onMove={moveItem}
              onDragStart={startDrag}
              onDragEnd={() => {
                setDraggingId(null);
              }}
              onDropOnItem={dropOnItem}
            />
          ))}
        </ul>
      )}

      {canEdit ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            add();
          }}
        >
          <div className="min-w-0 flex-1">
            <Field label={t('travel.checklist.addItem')}>
              <Input
                value={newItem}
                maxLength={200}
                placeholder={t('travel.checklist.itemPlaceholder')}
                onChange={(event) => {
                  setNewItem(event.target.value);
                }}
              />
            </Field>
          </div>
          <Button
            type="submit"
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Plus aria-hidden="true" />}
            loading={addItem.isPending}
          >
            {t('travel.checklist.addItem')}
          </Button>
        </form>
      ) : null}

      {renaming ? (
        <RenameChecklistDialog
          open
          onOpenChange={setRenaming}
          tripId={trip.id}
          checklist={checklist}
        />
      ) : null}

      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('travel.checklist.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('travel.checklist.deleteDescription', { name: checklist.name })}</bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('travel.checklist.delete', { name: checklist.name })}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

export interface TripChecklistsProps {
  readonly trip: TravelTripDetail;
}

export function TripChecklists({ trip }: TripChecklistsProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const list = useTravelChecklists(trip.id);
  const update = useUpdateTravelChecklist();
  const [creating, setCreating] = useState(false);
  const canEdit = trip.myRole === null || trip.myRole !== 'viewer';
  const checklists = list.data?.items ?? [];

  const moveChecklist = (checklist: TravelChecklist, offset: -1 | 1) => {
    const index = checklists.findIndex((item) => item.id === checklist.id);
    const target = checklists[index + offset];
    if (target === undefined) return;
    update.mutate(
      {
        tripId: trip.id,
        checklistId: checklist.id,
        input: { baseRevision: checklist.revision, position: target.position },
      },
      {
        onError: (error) => {
          notifyError(error, t('travel.checklist.moveFailed'));
        },
      },
    );
    update.mutate(
      {
        tripId: trip.id,
        checklistId: target.id,
        input: { baseRevision: target.revision, position: checklist.position },
      },
      {
        onError: (error) => {
          notifyError(error, t('travel.checklist.moveFailed'));
        },
      },
    );
    toast({ tone: 'neutral', title: t('travel.checklist.moved'), description: checklist.name });
  };

  if (list.isPending) {
    return <LoadingRows label={t('travel.checklist.loading')} rows={3} />;
  }

  if (list.isError) {
    return (
      <LoadError
        title={t('travel.checklist.errorTitle')}
        error={list.error}
        onRetry={() => {
          void list.refetch();
        }}
      />
    );
  }

  return (
    <section aria-label={t('travel.checklist.add')} className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-xl leading-snug font-medium text-ink">
          {t('travel.tabs.checklists')}
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/viagens/modelos"
            className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
          >
            {t('travel.checklist.templatesLink')}
          </Link>
          {canEdit ? (
            <Button
              iconStart={<Plus aria-hidden="true" />}
              className="max-sm:min-h-11"
              onClick={() => {
                setCreating(true);
              }}
            >
              {t('travel.checklist.add')}
            </Button>
          ) : null}
        </div>
      </div>

      {checklists.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('travel.checklist.empty')}
          description={t('travel.checklist.emptyDescription')}
        />
      ) : (
        <div className="grid gap-4">
          {checklists.map((checklist, index) => (
            <ChecklistCard
              key={checklist.id}
              trip={trip}
              checklist={checklist}
              canEdit={canEdit}
              index={index}
              count={checklists.length}
              onMoveChecklist={moveChecklist}
            />
          ))}
        </div>
      )}

      <p className="text-sm text-ink-3">
        {t('travel.checklist.progress', {
          checked: checklists.reduce((sum, item) => sum + item.checkedCount, 0),
          total: checklists.reduce((sum, item) => sum + item.itemCount, 0),
        })}
      </p>

      {creating ? <ChecklistDialog open onOpenChange={setCreating} tripId={trip.id} /> : null}
    </section>
  );
}
