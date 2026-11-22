import { addDays, assertSupportedTimeZone, daysBetween } from '../calendar-time.ts';

export interface TripDatesSource {
  readonly startDay: string | null;
  readonly endDay: string | null;
}

export interface TripStopDates {
  readonly startDay: string;
  readonly endDay: string;
}

export interface TripRange {
  readonly startDay: string;
  readonly endDay: string;
}

export function effectiveRange(
  trip: TripDatesSource,
  stops: readonly TripStopDates[],
): TripRange | null {
  const first = stops[0];
  if (first !== undefined) {
    let startDay = first.startDay;
    let endDay = first.endDay;
    for (const stop of stops) {
      if (stop.startDay < startDay) {
        startDay = stop.startDay;
      }
      if (stop.endDay > endDay) {
        endDay = stop.endDay;
      }
    }
    return { startDay, endDay };
  }
  if (trip.startDay === null || trip.endDay === null) {
    return null;
  }
  return { startDay: trip.startDay, endDay: trip.endDay };
}

export function tripDays(range: TripRange | null, timeZone: string): string[] {
  assertSupportedTimeZone(timeZone);
  if (range === null) {
    return [];
  }
  const days: string[] = [];
  const total = daysBetween(range.startDay, range.endDay);
  for (let offset = 0; offset <= total; offset += 1) {
    days.push(addDays(range.startDay, offset));
  }
  return days;
}

export interface DatedItem {
  readonly day: string | null;
}

export function daysOutside<T extends DatedItem>(
  range: TripRange | null,
  items: readonly T[],
): T[] {
  return items.filter((item) => {
    if (item.day === null) {
      return false;
    }
    return range === null || item.day < range.startDay || item.day > range.endDay;
  });
}

export function tripDurationDays(range: TripRange | null): number {
  if (range === null) {
    return 0;
  }
  return daysBetween(range.startDay, range.endDay) + 1;
}

export function daysUntil(range: TripRange | null, today: string): number | null {
  if (range === null) {
    return null;
  }
  return daysBetween(today, range.startDay);
}
