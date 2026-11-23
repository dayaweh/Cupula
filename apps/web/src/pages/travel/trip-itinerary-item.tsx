import {
  travelItineraryItemCreateInputSchema,
  travelItineraryItemUpdateInputSchema,
  type TravelItineraryItem,
  type TravelTripDetail,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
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
  Field,
  IconButton,
  Input,
  Select,
  Textarea,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpDown,
  CalendarCheck,
  GripVertical,
  ListPlus,
  MoreHorizontal,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  travelKeys,
  useCreateTravelItineraryItem,
  useRemoveTravelItineraryItem,
  useTravelItineraryItemToTask,
  useUpdateTravelItineraryItem,
} from '../../api/travel-hooks.ts';
import { useCreateTravelPlace } from '../../api/travel-place-hooks.ts';
import { formatTripDay } from './travel-format.ts';
import { TripItineraryMove, itineraryItemsByDay } from './trip-itinerary-move.tsx';

export type ManualItem = Extract<TravelItineraryItem, { derived: false }>;

type FormErrors = Readonly<Record<string, string>>;

function issuesToErrors(issues: readonly { path: PropertyKey[]; message: string }[]): FormErrors {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    if (errors[key] === undefined) errors[key] = issue.message;
  }
  return errors;
}

async function undoItineraryDelete(itemId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_itinerary_item' &&
      item.entityId === itemId &&
      item.action === 'delete' &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

interface ItineraryItemDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly tripId: string;
  readonly days: readonly string[];
  readonly item?: ManualItem;
  readonly defaultDay?: string | null;
}

export function ItineraryItemDialog({
  open,
  onOpenChange,
  tripId,
  days,
  item,
  defaultDay = null,
}: ItineraryItemDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateTravelItineraryItem();
  const update = useUpdateTravelItineraryItem();
  const [day, setDay] = useState<string>(item?.day ?? defaultDay ?? '');
  const [title, setTitle] = useState(item?.title ?? '');
  const [time, setTime] = useState(item?.time ?? '');
  const [place, setPlace] = useState(item?.place ?? '');
  const [note, setNote] = useState(item?.note ?? '');
  const [link, setLink] = useState(item?.link ?? '');
  const [errors, setErrors] = useState<FormErrors>({});
  const pending = create.isPending || update.isPending;

  const base = {
    day: day === '' ? null : day,
    title,
    time: time === '' ? null : time,
    place: place === '' ? null : place,
    note: note === '' ? null : note,
    link: link === '' ? null : link,
  };

  const submit = () => {
    if (pending) return;
    if (item === undefined) {
      const parsed = travelItineraryItemCreateInputSchema.safeParse(base);
      if (!parsed.success) {
        setErrors(issuesToErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      create.mutate(
        { tripId, input: parsed.data },
        {
          onSuccess: () => {
            toast({ tone: 'success', title: t('travel.itinerary.created') });
            onOpenChange(false);
          },
          onError: (error) => {
            notifyError(error, t('travel.itinerary.saveFailed'));
          },
        },
      );
      return;
    }
    const parsed = travelItineraryItemUpdateInputSchema.safeParse({
      ...base,
      baseRevision: item.revision,
    });
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    update.mutate(
      { tripId, itemId: item.id, input: parsed.data },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.itinerary.updated') });
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('travel.itinerary.saveFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="md"
        className="max-sm:max-h-[92vh] max-sm:max-w-none max-sm:rounded-b-none max-lg:[&_button]:min-h-11"
      >
        <DialogHeader>
          <DialogTitle>
            {item === undefined ? t('travel.itinerary.newItem') : t('travel.itinerary.editItem')}
          </DialogTitle>
          <DialogDescription>{t('travel.itinerary.dragHint')}</DialogDescription>
        </DialogHeader>

        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('travel.itinerary.fieldTitle')} error={errors['title']} required>
            <Input
              value={title}
              maxLength={200}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('travel.itinerary.fieldDay')} error={errors['day']}>
              <Select
                value={day}
                onChange={(event) => {
                  setDay(event.target.value);
                }}
              >
                <option value="">{t('travel.itinerary.noDay')}</option>
                {days.map((option) => (
                  <option key={option} value={option}>
                    {formatTripDay(option)}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('travel.itinerary.fieldTime')} error={errors['time']}>
              <Input
                type="time"
                value={time}
                onChange={(event) => {
                  setTime(event.target.value);
                }}
              />
            </Field>
          </div>
          <Field label={t('travel.itinerary.fieldPlace')} error={errors['place']}>
            <Input
              value={place}
              maxLength={200}
              onChange={(event) => {
                setPlace(event.target.value);
              }}
            />
          </Field>
          <Field label={t('travel.itinerary.fieldNote')} error={errors['note']}>
            <Textarea
              value={note}
              maxLength={500}
              size="sm"
              onChange={(event) => {
                setNote(event.target.value);
              }}
            />
          </Field>
          <Field label={t('travel.itinerary.fieldLink')} error={errors['link']}>
            <Input
              type="url"
              value={link}
              maxLength={2048}
              onChange={(event) => {
                setLink(event.target.value);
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
            <Button type="submit" className="max-sm:min-h-11" loading={pending}>
              {t('travel.itinerary.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface VisitPlaceDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly trip: TravelTripDetail;
  readonly item: ManualItem;
}

function VisitPlaceDialog({ open, onOpenChange, trip, item }: VisitPlaceDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const createPlace = useCreateTravelPlace();
  const stop = trip.stops.find(
    (entry) => item.day !== null && entry.startDay <= item.day && entry.endDay >= item.day,
  );
  const [name, setName] = useState(item.place ?? item.title);
  const [city, setCity] = useState(item.place ?? stop?.city ?? '');
  const [country, setCountry] = useState(stop?.country ?? '');
  const [day, setDay] = useState(item.day ?? trip.startDay ?? '');
  const [error, setError] = useState<string | null>(null);

  const submit = () => {
    if (createPlace.isPending) return;
    if (day === '') {
      setError(t('travel.itinerary.visitDay'));
      return;
    }
    createPlace.mutate(
      {
        name,
        city,
        country,
        countryCode: stop?.countryCode ?? null,
        kind: 'visited',
        visitedDay: day,
        tripId: trip.id,
        itineraryItemId: item.id,
      },
      {
        onSuccess: () => {
          setError(null);
          toast({ tone: 'success', title: t('travel.itinerary.visitDone') });
          onOpenChange(false);
        },
        onError: (failure) => {
          notifyError(failure, t('travel.itinerary.visitFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="md">
        <DialogHeader>
          <DialogTitle>{t('travel.itinerary.visitTitle')}</DialogTitle>
          <DialogDescription>{t('travel.itinerary.visitDescription')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('travel.itinerary.fieldPlace')} required>
            <Input
              value={name}
              maxLength={120}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t('travel.itinerary.fieldVisitCity')} required>
              <Input
                value={city}
                maxLength={120}
                onChange={(event) => {
                  setCity(event.target.value);
                }}
              />
            </Field>
            <Field label={t('travel.itinerary.fieldVisitCountry')} required>
              <Input
                value={country}
                maxLength={80}
                onChange={(event) => {
                  setCountry(event.target.value);
                }}
              />
            </Field>
          </div>
          <Field label={t('travel.itinerary.visitDay')} error={error ?? undefined} required>
            <Input
              type="date"
              value={day}
              onChange={(event) => {
                setDay(event.target.value);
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
            <Button type="submit" className="max-sm:min-h-11" loading={createPlace.isPending}>
              {t('travel.itinerary.visitConfirm')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export interface TripItineraryItemProps {
  readonly trip: TravelTripDetail;
  readonly item: ManualItem;
  readonly days: readonly string[];
  readonly itineraryDays: readonly { day: string | null; items: readonly TravelItineraryItem[] }[];
  readonly canEdit: boolean;
  readonly dragging: boolean;
  readonly onDragStart: (event: DragEvent<HTMLElement>, item: ManualItem) => void;
  readonly onDragEnd: () => void;
  readonly onDropOnItem: (event: DragEvent<HTMLElement>, item: ManualItem) => void;
}

export function TripItineraryItem({
  trip,
  item,
  days,
  itineraryDays,
  canEdit,
  dragging,
  onDragStart,
  onDragEnd,
  onDropOnItem,
}: TripItineraryItemProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const remove = useRemoveTravelItineraryItem();
  const toTask = useTravelItineraryItemToTask();
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [visiting, setVisiting] = useState(false);
  const [taskId, setTaskId] = useState<string | null>(null);

  const itemsByDay = itineraryItemsByDay(itineraryDays);

  const confirmDelete = () => {
    remove.mutate(
      { tripId: trip.id, itemId: item.id },
      {
        onSuccess: () => {
          setDeleting(false);
          toast({
            tone: 'neutral',
            title: t('travel.itinerary.deleted'),
            description: item.title,
            action: {
              label: t('travel.itinerary.undoDelete'),
              altText: t('travel.itinerary.undoAlt', { title: item.title }),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoItineraryDelete(item.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('travel.itinerary.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: travelKeys.itinerary(trip.id) });
                    await client.invalidateQueries({ queryKey: travelKeys.detail(trip.id) });
                    toast({ tone: 'success', title: t('travel.itinerary.undoneDelete') });
                  } catch (error) {
                    notifyError(error, t('travel.itinerary.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.itinerary.deleteFailed'));
        },
      },
    );
  };

  const createTask = () => {
    toTask.mutate(
      { tripId: trip.id, itemId: item.id },
      {
        onSuccess: (link) => {
          setTaskId(link.taskId);
          toast({ tone: 'success', title: t('travel.itinerary.taskCreated') });
        },
        onError: (error) => {
          notifyError(error, t('travel.itinerary.taskFailed'));
        },
      },
    );
  };

  return (
    <li className="min-w-0">
      <article
        aria-label={item.title}
        draggable={canEdit}
        className={
          dragging
            ? 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface-2 px-3 py-2 opacity-60'
            : 'flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-line bg-surface px-3 py-2'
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
        {canEdit ? (
          <GripVertical aria-hidden="true" className="size-4 shrink-0 text-ink-3 max-sm:hidden" />
        ) : null}
        <div className="grid min-w-0 flex-1 gap-0.5">
          <p className="text-md break-words text-ink">
            {item.time === null ? null : (
              <span className="mr-2 text-sm text-ink-3 tabular-nums">{item.time}</span>
            )}
            <bdi>{item.title}</bdi>
          </p>
          {item.place === null ? null : (
            <p className="text-sm text-ink-2">
              <bdi>{item.place}</bdi>
            </p>
          )}
          {item.note === null ? null : (
            <p className="text-sm text-ink-3">
              <bdi>{item.note}</bdi>
            </p>
          )}
          {item.link === null ? null : (
            <a
              href={item.link}
              target="_blank"
              rel="noreferrer noopener"
              className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
            >
              {t('travel.itinerary.fieldLink')}
            </a>
          )}
          {taskId === null ? null : (
            <Link
              to={`/projetos/tarefas?tarefa=${encodeURIComponent(taskId)}`}
              className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
            >
              {t('travel.itinerary.taskLink')}
            </Link>
          )}
        </div>
        {canEdit ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <IconButton
                label={t('travel.itinerary.itemMenu', { title: item.title })}
                className="max-sm:min-h-11 max-sm:min-w-11"
              >
                <MoreHorizontal aria-hidden="true" />
              </IconButton>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onSelect={() => {
                  setEditing(true);
                }}
              >
                <Pencil aria-hidden="true" />
                {t('travel.itinerary.editItem')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setMoving(true);
                }}
              >
                <ArrowUpDown aria-hidden="true" />
                {t('travel.itinerary.moveTo')}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={taskId !== null || toTask.isPending}
                onSelect={createTask}
              >
                <ListPlus aria-hidden="true" />
                {t('travel.itinerary.toTask')}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() => {
                  setVisiting(true);
                }}
              >
                <CalendarCheck aria-hidden="true" />
                {t('travel.itinerary.visit')}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                tone="danger"
                onSelect={() => {
                  setDeleting(true);
                }}
              >
                <Trash2 aria-hidden="true" />
                {t('travel.itinerary.delete', { title: item.title })}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </article>

      {editing ? (
        <ItineraryItemDialog
          open
          onOpenChange={setEditing}
          tripId={trip.id}
          days={days}
          item={item}
        />
      ) : null}
      {moving ? (
        <TripItineraryMove
          open
          onOpenChange={setMoving}
          tripId={trip.id}
          item={item}
          days={days}
          itemsByDay={itemsByDay}
        />
      ) : null}
      {visiting ? (
        <VisitPlaceDialog open onOpenChange={setVisiting} trip={trip} item={item} />
      ) : null}
      <AlertDialog open={deleting} onOpenChange={setDeleting}>
        <AlertDialogContent>
          <AlertDialogTitle>{t('travel.itinerary.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            <bdi>{t('travel.itinerary.deleteDescription', { title: item.title })}</bdi>
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('travel.itinerary.delete', { title: item.title })}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
