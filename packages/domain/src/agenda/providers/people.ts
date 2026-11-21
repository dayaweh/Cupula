import { and, asc, eq, gte, isNotNull, isNull, lte, or } from 'drizzle-orm';
import type { AnyColumn, SQL } from 'drizzle-orm';
import type { AgendaOccurrence, AgendaOccurrenceMeta } from '@cupula/contracts';
import { people, personDates } from '@cupula/db';
import { formatDay, parseDay } from '../../calendar-time.ts';
import type { Core } from '../../core.ts';
import { occurrencesInRange } from '../../people/dates.ts';
import type { PersonBirthday, PersonDateInput } from '../../people/dates.ts';
import { userTimeZone } from '../../services/settings.ts';
import { createDayBounds } from '../day-bounds.ts';
import type { AgendaBudget, AgendaProvider, AgendaRange } from '../registry.ts';
import { compareAgendaOccurrences } from '../registry.ts';

const PEOPLE_ICON = 'users-round' as const;
const PEOPLE_PALETTE = 'magenta' as const;

interface DaySegment {
  readonly month: number;
  readonly first: number;
  readonly last: number;
}

function monthLength(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function daySegments(firstDay: string, lastDay: string): DaySegment[] {
  const start = parseDay(firstDay);
  const end = parseDay(lastDay);
  const segments: DaySegment[] = [];
  let year = start.year;
  let month = start.month;
  let day = start.date;
  while (
    year < end.year ||
    (year === end.year && (month < end.month || (month === end.month && day <= end.date)))
  ) {
    const lastOfMonth = monthLength(year, month);
    let last = year === end.year && month === end.month ? end.date : lastOfMonth;
    if (month === 2 && day <= 28 && last >= 28) {
      last = 29;
    }
    segments.push({ month, first: day, last });
    month += 1;
    day = 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return segments;
}

export function personDayWindowFilter(
  month: AnyColumn,
  day: AnyColumn,
  firstDay: string,
  lastDay: string,
): SQL | undefined {
  return or(
    ...daySegments(firstDay, lastDay).map((segment) =>
      and(eq(month, segment.month), gte(day, segment.first), lte(day, segment.last)),
    ),
  );
}

function titleOf(name: string, age: number | null): string {
  return age === null ? name : `${name} · ${age} anos`;
}

function occurrenceItem(input: {
  readonly id: string;
  readonly title: string;
  readonly start: number;
  readonly end: number;
  readonly timeZone: string;
  readonly meta: AgendaOccurrenceMeta;
}): AgendaOccurrence {
  return {
    kind: 'person',
    id: input.id,
    occurrenceAt: input.start,
    title: input.title,
    start: input.start,
    end: input.end,
    allDay: true,
    timeZone: input.timeZone,
    palette: PEOPLE_PALETTE,
    icon: PEOPLE_ICON,
    sourceId: null,
    navigable: true,
    meta: input.meta,
  };
}

export function createPeopleProvider(core: Core): AgendaProvider {
  const { db } = core;

  return {
    id: 'people',
    label: 'Pessoas',
    palettes: [PEOPLE_PALETTE],
    icon: PEOPLE_ICON,

    expand(ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[] {
      if (budget.limit <= 0) {
        return [];
      }
      const timeZone = userTimeZone(db, ctx.userId);
      const boundsOf = createDayBounds(timeZone);
      const firstDay = formatDay(range.from, timeZone);
      const lastDay = formatDay(range.to - 1, timeZone);
      const result: AgendaOccurrence[] = [];
      const push = (item: AgendaOccurrence): void => {
        if (result.length > budget.limit) {
          return;
        }
        result.push(item);
      };

      const birthdays = db
        .select({
          id: people.id,
          name: people.name,
          month: people.birthMonth,
          day: people.birthDay,
          year: people.birthYear,
        })
        .from(people)
        .where(
          and(
            eq(people.userId, ctx.userId),
            isNull(people.deletedAt),
            isNotNull(people.birthMonth),
            isNotNull(people.birthDay),
            personDayWindowFilter(people.birthMonth, people.birthDay, firstDay, lastDay),
          ),
        )
        .orderBy(asc(people.birthMonth), asc(people.birthDay), asc(people.id))
        .limit(budget.limit + 1)
        .all();

      for (const row of birthdays) {
        if (row.month === null || row.day === null) {
          continue;
        }
        const birthday: PersonBirthday = { month: row.month, day: row.day, year: row.year };
        for (const occurrence of occurrencesInRange({ birthday, dates: [] }, firstDay, lastDay)) {
          push(
            occurrenceItem({
              id: row.id,
              title: titleOf(row.name, occurrence.age),
              ...boundsOf(occurrence.day),
              timeZone,
              meta: {
                personId: row.id,
                personName: row.name,
                personItem: 'birthday',
                ...(occurrence.age === null ? {} : { age: occurrence.age }),
              },
            }),
          );
        }
      }

      const dates = db
        .select({
          id: personDates.id,
          personId: people.id,
          personName: people.name,
          label: personDates.label,
          month: personDates.month,
          day: personDates.day,
          year: personDates.year,
          yearly: personDates.yearly,
        })
        .from(personDates)
        .innerJoin(people, eq(people.id, personDates.personId))
        .where(
          and(
            eq(personDates.userId, ctx.userId),
            isNull(personDates.deletedAt),
            isNull(people.deletedAt),
            personDayWindowFilter(personDates.month, personDates.day, firstDay, lastDay),
          ),
        )
        .orderBy(asc(personDates.month), asc(personDates.day), asc(personDates.id))
        .limit(budget.limit + 1)
        .all();

      for (const row of dates) {
        const date: PersonDateInput = {
          id: row.id,
          label: row.label,
          month: row.month,
          day: row.day,
          year: row.year,
          yearly: row.yearly,
        };
        for (const occurrence of occurrencesInRange(
          { birthday: null, dates: [date] },
          firstDay,
          lastDay,
        )) {
          push(
            occurrenceItem({
              id: row.id,
              title: `${row.personName} · ${row.label}`,
              ...boundsOf(occurrence.day),
              timeZone,
              meta: {
                personId: row.personId,
                personName: row.personName,
                personItem: 'date',
                dateId: row.id,
                label: row.label,
              },
            }),
          );
        }
      }

      result.sort(compareAgendaOccurrences);
      return result.slice(0, budget.limit + 1);
    },
  };
}
