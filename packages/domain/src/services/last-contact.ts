import { inArray, sql } from 'drizzle-orm';
import type { CupulaDatabase } from '@cupula/db';
import { eventPeople, personInteractions } from '@cupula/db';
import { formatDay } from '../calendar-time.ts';
import { lastContactDay } from '../people/contact.ts';

const WIDE_LIMIT = 1_000;

interface ContactRow {
  readonly personId: string;
  readonly interactionDay: string | null;
  readonly startedAt: number | null;
}

export function loadLastContactDays(
  db: CupulaDatabase,
  userId: string,
  personIds: readonly string[],
  now: number,
  timeZone: string,
): Map<string, string | null> {
  const result = new Map<string, string | null>();
  const ids = [...new Set(personIds)];
  if (ids.length === 0) {
    return result;
  }
  const wide = ids.length > WIDE_LIMIT;
  const interactionFilter = wide ? sql`` : sql` and ${inArray(personInteractions.personId, ids)}`;
  const eventFilter = wide ? sql`` : sql` and ${inArray(eventPeople.personId, ids)}`;
  const rows = db.all<ContactRow>(sql`
    select person_id as personId, max(occurred_on) as interactionDay, null as startedAt
      from person_interactions
     where user_id = ${userId} and deleted_at is null${interactionFilter}
     group by person_id
    union all
    select event_people.person_id as personId, null as interactionDay, max(e.start_at) as startedAt
      from event_people
      join events e on e.id = event_people.event_id
     where event_people.user_id = ${userId}
       and event_people.deleted_at is null
       and e.deleted_at is null
       and e.origin = 'local'
       and e.rrule is null
       and e.status <> 'cancelled'
       and e.start_at <= ${now}${eventFilter}
     group by event_people.person_id
  `);
  const today = formatDay(now, timeZone);
  const manual = new Map<string, string>();
  const derived = new Map<string, string>();
  for (const row of rows) {
    if (row.interactionDay !== null) {
      manual.set(row.personId, row.interactionDay);
    }
    if (row.startedAt !== null) {
      derived.set(row.personId, formatDay(row.startedAt, timeZone));
    }
  }
  for (const id of ids) {
    const manualDay = manual.get(id);
    const derivedDay = derived.get(id);
    result.set(
      id,
      lastContactDay(
        manualDay === undefined ? [] : [manualDay],
        derivedDay === undefined ? [] : [derivedDay],
        today,
      ),
    );
  }
  return result;
}
