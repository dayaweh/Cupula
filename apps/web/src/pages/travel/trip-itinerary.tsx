import type {
  TravelItineraryItem,
  TravelReservationType,
  TravelTripDetail,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, EmptyState, useToast } from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import {
  BedDouble,
  CalendarRange,
  CarFront,
  Plane,
  Plus,
  Ticket,
  TrainFront,
  UtensilsCrossed,
} from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  travelKeys,
  useMoveTravelItineraryItem,
  useTravelItinerary,
} from '../../api/travel-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import {
  formatDayWeekday,
  formatTripDay,
  formatZonedDay,
  reservationTypeLabel,
} from './travel-format.ts';
import { ItineraryItemDialog, TripItineraryItem, type ManualItem } from './trip-itinerary-item.tsx';

export const RESERVATION_TYPE_ICON = {
  flight: Plane,
  stay: BedDouble,
  car: CarFront,
  train: TrainFront,
  tour: Ticket,
  restaurant: UtensilsCrossed,
  other: CalendarRange,
} as const satisfies Record<TravelReservationType, typeof Plane>;

function undoItineraryMove(itemId: string): Promise<boolean> {
  return listActivity(undefined, 50).then(async (page) => {
    const entry = page.items.find(
      (item) =>
        item.entityType === 'travel_itinerary_move' &&
        item.entityId === itemId &&
        item.undoneAt === null,
    );
    if (entry === undefined) return false;
    await undoActivity(entry.id);
    return true;
  });
}

interface DayHeadingProps {
  readonly day: string;
  readonly today: boolean;
}

function DayHeading({ day, today }: DayHeadingProps) {
  const t = useT();
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h3 className="font-display text-lg leading-snug font-medium text-ink">
        <bdi>{formatTripDay(day)}</bdi>
        <span className="ml-2 text-sm font-normal text-ink-3 capitalize">
          {formatDayWeekday(day)}
        </span>
      </h3>
      {today ? (
        <Badge tone="area" size="sm">
          {t('travel.itinerary.today')}
        </Badge>
      ) : null}
    </div>
  );
}

interface DerivedItemProps {
  readonly item: Extract<TravelItineraryItem, { derived: true }>;
  readonly tripId: string;
}

function DerivedItem({ item, tripId }: DerivedItemProps) {
  const t = useT();
  const Icon = RESERVATION_TYPE_ICON[item.type];
  return (
    <li className="min-w-0">
      <Link
        to={`/viagens/${encodeURIComponent(tripId)}?aba=reservas&reserva=${encodeURIComponent(item.reservationId)}`}
        aria-label={t('travel.itinerary.reservationOpen', { title: item.title })}
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface-2 px-3 py-2 transition-colors duration-150 hover:border-line-strong"
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 text-area-deep" />
        <span className="min-w-0 flex-1 text-md break-words text-ink">
          {item.time === null ? null : (
            <span className="mr-2 text-sm text-ink-3 tabular-nums">{item.time}</span>
          )}
          <bdi>{item.title}</bdi>
        </span>
        <span className="text-sm text-ink-3">{reservationTypeLabel(t, item.type)}</span>
        {item.place === null ? null : (
          <span className="text-sm text-ink-3">
            <bdi>{item.place}</bdi>
          </span>
        )}
        <span className="text-xs text-ink-3">{t('travel.itinerary.readonlyHint')}</span>
      </Link>
    </li>
  );
}

export interface TripItineraryProps {
  readonly trip: TravelTripDetail;
}

export function TripItinerary({ trip }: TripItineraryProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const itinerary = useTravelItinerary(trip.id);
  const move = useMoveTravelItineraryItem();
  const [creating, setCreating] = useState(false);
  const [createDay, setCreateDay] = useState<string | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const canEdit = trip.myRole === null || trip.myRole !== 'viewer';

  const data = itinerary.data;
  const allDays = data?.days.map((entry) => entry.day).filter((day) => day !== null) ?? [];
  const [todayDay] = useState(() => formatZonedDay(Date.now(), trip.timeZone));

  const moveItem = (item: ManualItem, day: string | null, beforeId: string | null) => {
    if (move.isPending) return;
    const siblings =
      data?.days
        .find((entry) => entry.day === day)
        ?.items.filter((entry): entry is ManualItem => !entry.derived && entry.id !== item.id) ??
      [];
    const index =
      beforeId === null
        ? siblings.length
        : Math.max(
            0,
            siblings.findIndex((entry) => entry.id === beforeId),
          );
    move.mutate(
      { tripId: trip.id, itemId: item.id, input: { day, beforeId, baseRevision: item.revision } },
      {
        onSuccess: () => {
          setAnnouncement(
            day === null
              ? t('travel.itinerary.movedToUndated', {
                  position: index + 1,
                  total: siblings.length + 1,
                })
              : t('travel.itinerary.movedTo', {
                  day: formatTripDay(day),
                  position: index + 1,
                  total: siblings.length + 1,
                }),
          );
          toast({
            tone: 'neutral',
            title: t('travel.itinerary.moved'),
            description: item.title,
            action: {
              label: t('travel.itinerary.undo'),
              altText: t('travel.itinerary.undoAlt', { title: item.title }),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoItineraryMove(item.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('travel.itinerary.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: travelKeys.itinerary(trip.id) });
                    await client.invalidateQueries({ queryKey: travelKeys.detail(trip.id) });
                    toast({ tone: 'success', title: t('travel.itinerary.undone') });
                  } catch (failure) {
                    notifyError(failure, t('travel.itinerary.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (failure) => {
          notifyError(failure, t('travel.itinerary.moveFailed'));
        },
      },
    );
  };

  const findDragged = (id: string): ManualItem | undefined => {
    const fromDays = data?.days.flatMap((entry) => entry.items) ?? [];
    const fromUndated = data?.undated.items ?? [];
    const found = [...fromDays, ...fromUndated].find((entry) => entry.id === id);
    return found !== undefined && !found.derived ? found : undefined;
  };

  const startDrag = (event: DragEvent<HTMLElement>, item: ManualItem) => {
    event.dataTransfer.setData('text/plain', item.id);
    event.dataTransfer.effectAllowed = 'move';
    setDraggingId(item.id);
  };

  const dropOnItem = (event: DragEvent<HTMLElement>, target: ManualItem) => {
    event.preventDefault();
    event.stopPropagation();
    const id = event.dataTransfer.getData('text/plain');
    setDraggingId(null);
    const dragged = findDragged(id.length > 0 ? id : (draggingId ?? ''));
    if (dragged === undefined || dragged.id === target.id) return;
    moveItem(dragged, target.day, target.id);
  };

  const dropOnDay = (event: DragEvent<HTMLElement>, day: string | null) => {
    event.preventDefault();
    const id = event.dataTransfer.getData('text/plain');
    setDraggingId(null);
    const dragged = findDragged(id.length > 0 ? id : (draggingId ?? ''));
    if (dragged === undefined) return;
    if (dragged.day === day) return;
    moveItem(dragged, day, null);
  };

  const openCreate = (day: string | null) => {
    setCreateDay(day);
    setCreating(true);
  };

  if (itinerary.isPending) {
    return <LoadingRows label={t('travel.itinerary.loading')} rows={5} />;
  }

  if (itinerary.isError) {
    return (
      <LoadError
        title={t('travel.itinerary.errorTitle')}
        error={itinerary.error}
        onRetry={() => {
          void itinerary.refetch();
        }}
      />
    );
  }

  const markToday = trip.status === 'ongoing';
  const days = data?.days ?? [];
  const undated = data?.undated.items ?? [];
  const groups = [...days, data?.undated ?? { day: null, items: [] }];
  const totalItems = days.reduce((sum, entry) => sum + entry.items.length, 0) + undated.length;

  return (
    <section aria-label={t('travel.itinerary.title')} className="grid min-w-0 gap-4">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <div className="grid gap-0.5">
          <h2 className="font-display text-xl leading-snug font-medium text-ink">
            {t('travel.itinerary.title')}
          </h2>
          <p className="text-sm text-ink-3">{t('travel.itinerary.dragHint')}</p>
        </div>
        {canEdit ? (
          <Button
            iconStart={<Plus aria-hidden="true" />}
            className="max-sm:min-h-11"
            onClick={() => {
              openCreate(days[0]?.day ?? null);
            }}
          >
            {t('travel.itinerary.addItem')}
          </Button>
        ) : null}
      </div>

      {trip.status === 'dream' ? (
        <section
          aria-label={t('travel.itinerary.dreamNotice')}
          className="grid gap-1 rounded-xl border border-line bg-surface-2 p-card"
        >
          <h3 className="font-display text-lg leading-snug font-medium text-ink">
            {t('travel.itinerary.dreamNotice')}
          </h3>
          <p className="text-sm text-ink-2">{t('travel.itinerary.dreamHint')}</p>
        </section>
      ) : null}

      {days.length === 0 ? null : (
        <div className="grid gap-5">
          {days.map((entry) => {
            const day = entry.day;
            if (day === null) return null;
            const manual = entry.items.filter((item): item is ManualItem => !item.derived);
            const derived = entry.items.filter(
              (item): item is Extract<TravelItineraryItem, { derived: true }> => item.derived,
            );
            return (
              <section
                key={day}
                aria-label={t('travel.itinerary.dayLabel', { day: formatTripDay(day) })}
                className="grid gap-2 rounded-xl border border-line bg-surface p-card"
                onDragOver={(event) => {
                  if (!canEdit) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'move';
                }}
                onDrop={(event) => {
                  if (!canEdit) return;
                  dropOnDay(event, day);
                }}
              >
                <DayHeading day={day} today={markToday && day === todayDay} />
                <ul className="grid gap-1.5">
                  {derived.map((item) => (
                    <DerivedItem key={item.id} item={item} tripId={trip.id} />
                  ))}
                  {manual.map((item) => (
                    <TripItineraryItem
                      key={item.id}
                      trip={trip}
                      item={item}
                      days={allDays}
                      itineraryDays={groups}
                      canEdit={canEdit}
                      dragging={draggingId === item.id}
                      onDragStart={startDrag}
                      onDragEnd={() => {
                        setDraggingId(null);
                      }}
                      onDropOnItem={dropOnItem}
                    />
                  ))}
                  {manual.length === 0 && derived.length === 0 ? (
                    <li className="rounded-lg border border-dashed border-line px-3 py-2 text-sm text-ink-3">
                      {t('travel.itinerary.emptyDay')}
                    </li>
                  ) : null}
                </ul>
                {canEdit ? (
                  <div>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="max-sm:min-h-11"
                      iconStart={<Plus aria-hidden="true" />}
                      onClick={() => {
                        openCreate(day);
                      }}
                    >
                      {t('travel.itinerary.addItem')}
                    </Button>
                  </div>
                ) : null}
              </section>
            );
          })}
        </div>
      )}

      <section
        aria-label={t('travel.itinerary.undated')}
        className="grid gap-2 rounded-xl border border-dashed border-line-strong bg-surface-2 p-card"
        onDragOver={(event) => {
          if (!canEdit) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
        }}
        onDrop={(event) => {
          if (!canEdit) return;
          dropOnDay(event, null);
        }}
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <h3 className="font-display text-lg leading-snug font-medium text-ink">
            {t('travel.itinerary.undated')}
          </h3>
          <p className="text-sm text-ink-3 tabular-nums">
            {t('travel.itinerary.undatedCount', { count: undated.length })}
          </p>
        </div>
        <p className="text-sm text-ink-3">{t('travel.itinerary.undatedHint')}</p>
        {undated.length === 0 ? null : (
          <ul className="grid gap-1.5">
            {undated.map((item) => {
              if (item.derived) return null;
              return (
                <TripItineraryItem
                  key={item.id}
                  trip={trip}
                  item={item}
                  days={allDays}
                  itineraryDays={groups}
                  canEdit={canEdit}
                  dragging={draggingId === item.id}
                  onDragStart={startDrag}
                  onDragEnd={() => {
                    setDraggingId(null);
                  }}
                  onDropOnItem={dropOnItem}
                />
              );
            })}
          </ul>
        )}
        {canEdit ? (
          <div>
            <Button
              size="sm"
              variant="secondary"
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={() => {
                openCreate(null);
              }}
            >
              {t('travel.itinerary.addItem')}
            </Button>
          </div>
        ) : null}
      </section>

      {totalItems === 0 && trip.status !== 'dream' ? (
        <EmptyState
          size="sm"
          title={t('travel.itinerary.empty')}
          description={t('travel.itinerary.emptyDescription')}
        />
      ) : null}

      {creating ? (
        <ItineraryItemDialog
          open
          onOpenChange={setCreating}
          tripId={trip.id}
          days={allDays}
          defaultDay={createDay}
        />
      ) : null}
    </section>
  );
}
