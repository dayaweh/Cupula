import { createHash } from 'node:crypto';

export interface SyncHashTime {
  readonly date: string | null;
  readonly dateTime: string | null;
  readonly timeZone: string | null;
}

export interface SyncHashProjection {
  readonly summary: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly start: SyncHashTime;
  readonly end: SyncHashTime;
  readonly status: string;
  readonly recurrence: readonly string[];
  readonly reminders: readonly number[] | null;
}

function canonicalTime(time: SyncHashTime): SyncHashTime {
  return { date: time.date, dateTime: time.dateTime, timeZone: time.timeZone };
}

export function syncHash(projection: SyncHashProjection): string {
  const canonical = {
    summary: projection.summary,
    description: projection.description,
    location: projection.location,
    start: canonicalTime(projection.start),
    end: canonicalTime(projection.end),
    status: projection.status,
    recurrence: [...projection.recurrence],
    ...(projection.reminders === null ? {} : { reminders: [...projection.reminders] }),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
