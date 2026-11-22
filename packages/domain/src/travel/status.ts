import type { TravelStatus, TravelStoredStatus } from '@cupula/contracts';
import type { TripRange } from './dates.ts';

export interface TripStatusInput {
  readonly stored: TravelStoredStatus;
  readonly range: TripRange | null;
  readonly hasConfirmedReservation: boolean;
  readonly today: string;
}

export function statusOf(input: TripStatusInput): TravelStatus {
  if (input.stored === 'cancelled') {
    return 'cancelled';
  }
  if (input.range === null) {
    return 'dream';
  }
  if (input.today >= input.range.startDay && input.today <= input.range.endDay) {
    return 'ongoing';
  }
  if (input.today > input.range.endDay) {
    return 'done';
  }
  if (input.hasConfirmedReservation) {
    return 'booked';
  }
  return 'planning';
}
