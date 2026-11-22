import type { TravelItineraryItem } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import { travelKeys, useMoveTravelItineraryItem } from '../../api/travel-hooks.ts';
import { formatTripDay } from './travel-format.ts';

type ManualItem = Extract<TravelItineraryItem, { derived: false }>;

type PositionChoice = 'start' | 'up' | 'down' | 'end';

async function undoItineraryMove(itemId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_itinerary_move' &&
      item.entityId === itemId &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

export interface TripItineraryMoveProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly tripId: string;
  readonly item: ManualItem;
  readonly days: readonly string[];
  readonly itemsByDay: ReadonlyMap<string | null, readonly ManualItem[]>;
}

const POSITIONS: readonly PositionChoice[] = ['start', 'up', 'down', 'end'];

const POSITION_KEY = {
  start: 'travel.itinerary.moveStart',
  up: 'travel.itinerary.moveUp',
  down: 'travel.itinerary.moveDown',
  end: 'travel.itinerary.moveEnd',
} as const;

export function TripItineraryMove({
  open,
  onOpenChange,
  tripId,
  item,
  days,
  itemsByDay,
}: TripItineraryMoveProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const move = useMoveTravelItineraryItem();
  const [targetDay, setTargetDay] = useState<string | null>(item.day);
  const [position, setPosition] = useState<PositionChoice>('end');

  const reset = () => {
    setTargetDay(item.day);
    setPosition('end');
  };

  const confirm = () => {
    if (move.isPending) return;
    const siblings = (itemsByDay.get(targetDay) ?? []).filter((entry) => entry.id !== item.id);
    const currentIndex =
      item.day === targetDay
        ? Math.max(
            0,
            (itemsByDay.get(targetDay) ?? []).findIndex((entry) => entry.id === item.id),
          )
        : siblings.length;
    const index =
      position === 'start'
        ? 0
        : position === 'up'
          ? Math.max(0, currentIndex - 1)
          : position === 'down'
            ? Math.min(siblings.length, currentIndex + 1)
            : siblings.length;
    const beforeId = siblings[index]?.id ?? null;
    move.mutate(
      { tripId, itemId: item.id, input: { day: targetDay, beforeId, baseRevision: item.revision } },
      {
        onSuccess: () => {
          onOpenChange(false);
          reset();
          const total = siblings.length + 1;
          toast({
            tone: 'neutral',
            title: t('travel.itinerary.moved'),
            description:
              targetDay === null
                ? t('travel.itinerary.movedToUndated', { position: index + 1, total })
                : t('travel.itinerary.movedTo', {
                    day: formatTripDay(targetDay),
                    position: index + 1,
                    total,
                  }),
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
                    await client.invalidateQueries({ queryKey: travelKeys.itinerary(tripId) });
                    await client.invalidateQueries({ queryKey: travelKeys.detail(tripId) });
                    toast({ tone: 'success', title: t('travel.itinerary.undone') });
                  } catch (error) {
                    notifyError(error, t('travel.itinerary.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.itinerary.moveFailed'));
        },
      },
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset();
        onOpenChange(next);
      }}
    >
      <DialogContent closeLabel={t('common.close')} size="md">
        <DialogHeader>
          <DialogTitle>{t('travel.itinerary.moveTitle')}</DialogTitle>
          <DialogDescription>
            <bdi>{t('travel.itinerary.moveDescription')}</bdi>
          </DialogDescription>
        </DialogHeader>

        <fieldset className="grid gap-1.5">
          <legend className="mb-1 text-md font-medium text-ink">
            {t('travel.itinerary.moveDay')}
          </legend>
          {days.map((day) => (
            <label key={day} className="inline-flex items-center gap-2 text-md text-ink-2">
              <input
                type="radio"
                name="itinerary-move-day"
                value={day}
                checked={targetDay === day}
                onChange={() => {
                  setTargetDay(day);
                }}
              />
              <bdi>{t('travel.itinerary.moveToDay', { day: formatTripDay(day) })}</bdi>
            </label>
          ))}
          <label className="inline-flex items-center gap-2 text-md text-ink-2">
            <input
              type="radio"
              name="itinerary-move-day"
              value=""
              checked={targetDay === null}
              onChange={() => {
                setTargetDay(null);
              }}
            />
            {t('travel.itinerary.moveToUndated')}
          </label>
        </fieldset>

        <fieldset className="grid gap-1.5">
          <legend className="mb-1 text-md font-medium text-ink">
            {t('travel.itinerary.movePosition')}
          </legend>
          {POSITIONS.map((choice) => (
            <label key={choice} className="inline-flex items-center gap-2 text-md text-ink-2">
              <input
                type="radio"
                name="itinerary-move-position"
                value={choice}
                checked={position === choice}
                onChange={() => {
                  setPosition(choice);
                }}
              />
              {t(POSITION_KEY[choice])}
            </label>
          ))}
        </fieldset>

        <DialogFooter>
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button className="max-sm:min-h-11" loading={move.isPending} onClick={confirm}>
            {t('travel.itinerary.moveConfirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function itineraryItemsByDay(
  days: readonly { day: string | null; items: readonly TravelItineraryItem[] }[],
): Map<string | null, ManualItem[]> {
  const map = new Map<string | null, ManualItem[]>();
  for (const entry of days) {
    map.set(
      entry.day,
      entry.items.filter((item): item is ManualItem => !item.derived),
    );
  }
  return map;
}
