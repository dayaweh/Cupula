import type {
  TravelItineraryItem,
  TravelReservationStatus,
  TravelReservationType,
} from '@cupula/contracts';
import { formatDay, toZonedParts } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

export interface ItineraryReservationSource {
  readonly id: string;
  readonly type: TravelReservationType;
  readonly title: string;
  readonly startAt: number;
  readonly timeZone: string;
  readonly place: string | null;
  readonly status: TravelReservationStatus;
}

export type ManualItineraryItem = Extract<TravelItineraryItem, { derived: false }>;
export type DerivedItineraryItem = Extract<TravelItineraryItem, { derived: true }>;

function padded(value: number): string {
  return String(value).padStart(2, '0');
}

function compareItems(left: TravelItineraryItem, right: TravelItineraryItem): number {
  if (left.time === null && right.time !== null) {
    return 1;
  }
  if (left.time !== null && right.time === null) {
    return -1;
  }
  if (left.time !== null && right.time !== null && left.time !== right.time) {
    return left.time < right.time ? -1 : 1;
  }
  const leftPosition = left.derived ? -1 : left.position;
  const rightPosition = right.derived ? -1 : right.position;
  if (leftPosition !== rightPosition) {
    return leftPosition - rightPosition;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function derivedReservationItem(
  reservation: ItineraryReservationSource,
): DerivedItineraryItem {
  const parts = toZonedParts(reservation.startAt, reservation.timeZone);
  return {
    id: `${reservation.id}:r`,
    derived: true,
    reservationId: reservation.id,
    day: formatDay(reservation.startAt, reservation.timeZone),
    time: `${padded(parts.hour)}:${padded(parts.minute)}`,
    title: reservation.title,
    type: reservation.type,
    place: reservation.place,
    status: reservation.status,
  };
}

export interface ItineraryDayGroup {
  readonly day: string | null;
  readonly items: readonly TravelItineraryItem[];
}

export interface ItineraryGroups {
  readonly days: readonly ItineraryDayGroup[];
  readonly undated: ItineraryDayGroup;
}

function itemKey(item: TravelItineraryItem): string {
  return item.derived ? `r:${item.reservationId}` : `i:${item.id}`;
}

export function mergeDay(
  items: readonly TravelItineraryItem[],
  derived: readonly TravelItineraryItem[],
): TravelItineraryItem[] {
  const seen = new Set<string>();
  const merged: TravelItineraryItem[] = [];
  for (const item of [...items, ...derived]) {
    const key = itemKey(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(item);
  }
  return merged.sort(compareItems);
}

export interface ItineraryPlacement {
  readonly id: string;
  readonly day: string | null;
  readonly position: number;
}

export interface MoveWithinResult {
  readonly previous: readonly ItineraryPlacement[];
  readonly next: readonly ItineraryPlacement[];
}

function placementsOf(list: readonly ItineraryPlacement[]): ItineraryPlacement[] {
  return list.map((item) => ({ id: item.id, day: item.day, position: item.position }));
}

function samePlacement(left: ItineraryPlacement, right: ItineraryPlacement): boolean {
  return left.day === right.day && left.position === right.position;
}

export function moveWithin(
  list: readonly ItineraryPlacement[],
  itemId: string,
  day: string | null,
  beforeId: string | null,
): MoveWithinResult {
  if (beforeId === itemId) {
    throw new ValidationError('O item não pode ir antes dele mesmo.');
  }
  const target = list.find((item) => item.id === itemId);
  if (target === undefined) {
    throw new ValidationError('O item não está no roteiro.');
  }
  const destination = list
    .filter((item) => item.day === day && item.id !== itemId)
    .sort((left, right) => left.position - right.position);
  let insertAt = destination.length;
  if (beforeId !== null) {
    const index = destination.findIndex((item) => item.id === beforeId);
    if (index < 0) {
      throw new ValidationError('O item de referência precisa estar no dia de destino.');
    }
    insertAt = index;
  }
  const ordered = destination.map((item) => item.id);
  ordered.splice(insertAt, 0, itemId);

  const original = placementsOf(list);
  const moved: ItineraryPlacement[] = ordered.map((id, index) => ({
    id,
    day,
    position: index,
  }));
  const sourceDay = target.day;
  let source: ItineraryPlacement[] = [];
  if (sourceDay !== day) {
    const remaining = list
      .filter((item) => item.day === sourceDay && item.id !== itemId)
      .sort((left, right) => left.position - right.position);
    source = remaining.map((item, index) => ({ id: item.id, day: sourceDay, position: index }));
  }

  const updated = new Map<string, ItineraryPlacement>();
  for (const placement of [...moved, ...source]) {
    updated.set(placement.id, placement);
  }
  const previous = original
    .filter((placement) => {
      const after = updated.get(placement.id);
      return after !== undefined && !samePlacement(placement, after);
    })
    .sort(comparePlacements);
  const next = previous
    .map((placement) => updated.get(placement.id))
    .filter((placement): placement is ItineraryPlacement => placement !== undefined)
    .sort(comparePlacements);
  return { previous, next };
}

function comparePlacements(left: ItineraryPlacement, right: ItineraryPlacement): number {
  if (left.day !== right.day) {
    if (left.day === null) {
      return 1;
    }
    if (right.day === null) {
      return -1;
    }
    return left.day < right.day ? -1 : 1;
  }
  if (left.position !== right.position) {
    return left.position - right.position;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function groupByDay(
  items: readonly ManualItineraryItem[],
  reservations: readonly ItineraryReservationSource[],
  days: readonly string[],
): ItineraryGroups {
  const manualByDay = new Map<string, ManualItineraryItem[]>();
  for (const item of items) {
    if (item.day === null) {
      continue;
    }
    const bucket = manualByDay.get(item.day);
    if (bucket === undefined) {
      manualByDay.set(item.day, [item]);
    } else {
      bucket.push(item);
    }
  }
  const derivedByDay = new Map<string, DerivedItineraryItem[]>();
  for (const reservation of reservations) {
    if (reservation.status === 'cancelled') {
      continue;
    }
    const derived = derivedReservationItem(reservation);
    const bucket = derivedByDay.get(derived.day);
    if (bucket === undefined) {
      derivedByDay.set(derived.day, [derived]);
    } else {
      bucket.push(derived);
    }
  }
  const undated = undatedBox(items, days);
  const known = new Set(days);
  const outsideDerived = [...derivedByDay.entries()]
    .filter(([day]) => !known.has(day))
    .flatMap(([, list]) => list);
  return {
    days: days.map((day) => ({
      day,
      items: [...(manualByDay.get(day) ?? []), ...(derivedByDay.get(day) ?? [])].sort(compareItems),
    })),
    undated: { day: null, items: [...undated, ...outsideDerived].sort(compareItems) },
  };
}

export function undatedBox(
  items: readonly ManualItineraryItem[],
  days: readonly string[],
): ManualItineraryItem[] {
  const known = new Set(days);
  return items
    .filter((item) => item.day === null || !known.has(item.day))
    .sort((left, right) => left.position - right.position);
}
