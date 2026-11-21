import { formatDay, parseDay } from '../calendar-time.ts';

export type InteractionKind = 'call' | 'message' | 'meeting' | 'email' | 'other';

export interface ContactEvent {
  readonly id: string;
  readonly title: string;
  readonly startAt: number;
  readonly origin: string;
  readonly rrule: string | null;
  readonly status: string;
  readonly deletedAt: number | null;
}

export interface ManualInteraction {
  readonly id: string;
  readonly kind: InteractionKind;
  readonly occurredOn: string;
  readonly summary: string;
  readonly derived: false;
}

export interface DerivedMeeting {
  readonly id: string;
  readonly eventId: string;
  readonly kind: 'meeting';
  readonly occurredOn: string;
  readonly summary: string;
  readonly derived: true;
}

export interface InteractionDay {
  readonly id: string;
  readonly occurredOn: string;
}

function latestOf(days: readonly string[], today: string): string | null {
  let latest: string | null = null;
  for (const day of days) {
    parseDay(day);
    if (day > today) {
      continue;
    }
    if (latest === null || day > latest) {
      latest = day;
    }
  }
  return latest;
}

export function lastContactDay(
  interactionDays: readonly string[],
  eventDays: readonly string[],
  today: string,
): string | null {
  parseDay(today);
  const latestInteraction = latestOf(interactionDays, today);
  const latestEvent = latestOf(eventDays, today);
  if (latestInteraction === null) {
    return latestEvent;
  }
  if (latestEvent === null) {
    return latestInteraction;
  }
  return latestInteraction > latestEvent ? latestInteraction : latestEvent;
}

function isDerivedCandidate(event: ContactEvent, now: number): boolean {
  return (
    event.origin === 'local' &&
    event.rrule === null &&
    event.status !== 'cancelled' &&
    event.deletedAt === null &&
    event.startAt <= now
  );
}

export function derivedMeetings(
  events: readonly ContactEvent[],
  timeZone: string,
  now: number,
): DerivedMeeting[] {
  const meetings: DerivedMeeting[] = [];
  for (const event of events) {
    if (!isDerivedCandidate(event, now)) {
      continue;
    }
    meetings.push({
      id: event.id,
      eventId: event.id,
      kind: 'meeting',
      occurredOn: formatDay(event.startAt, timeZone),
      summary: event.title,
      derived: true,
    });
  }
  return meetings;
}

function compareInteractions(left: InteractionDay, right: InteractionDay): number {
  if (left.occurredOn !== right.occurredOn) {
    return left.occurredOn < right.occurredOn ? 1 : -1;
  }
  if (left.id === right.id) {
    return 0;
  }
  return left.id < right.id ? 1 : -1;
}

export function mergeInteractions<T extends InteractionDay>(
  manual: readonly T[],
  derived: readonly T[],
): T[] {
  const seen = new Set<string>();
  const merged: T[] = [];
  for (const interaction of [...manual, ...derived]) {
    if (seen.has(interaction.id)) {
      continue;
    }
    seen.add(interaction.id);
    merged.push(interaction);
  }
  return merged.sort(compareInteractions);
}
