import { daysBetween } from '../calendar-time.ts';
import { cadenceState } from './cadence.ts';
import type { PersonBirthday } from './dates.ts';
import { ageOn, nextBirthday } from './dates.ts';

export interface OverviewPerson {
  readonly id: string;
  readonly name: string;
  readonly photoFileId: string | null;
  readonly birthday: PersonBirthday | null;
  readonly contactEveryDays: number | null;
  readonly cadenceStartedDay: string | null;
  readonly contactSnoozedUntil: string | null;
  readonly lastContactDay: string | null;
}

export interface BirthdayItem {
  readonly personId: string;
  readonly name: string;
  readonly photoFileId: string | null;
  readonly day: string;
  readonly age: number | null;
  readonly daysUntil: number;
}

export interface ContactItem {
  readonly personId: string;
  readonly name: string;
  readonly photoFileId: string | null;
  readonly lastContactDay: string | null;
  readonly nextDueDay: string;
  readonly daysOverdue: number;
}

const OVERVIEW_LIMIT = 3;

function byName(left: { readonly name: string }, right: { readonly name: string }): number {
  return left.name.localeCompare(right.name, 'pt-BR');
}

export function nextBirthdays(
  people: readonly OverviewPerson[],
  today: string,
  days: number,
): BirthdayItem[] {
  const items: BirthdayItem[] = [];
  for (const person of people) {
    if (person.birthday === null) {
      continue;
    }
    const occurrence = nextBirthday(person.birthday, today);
    const daysUntil = daysBetween(today, occurrence);
    if (daysUntil < 0 || daysUntil > days) {
      continue;
    }
    items.push({
      personId: person.id,
      name: person.name,
      photoFileId: person.photoFileId,
      day: occurrence.slice(5),
      age: ageOn(person.birthday, occurrence),
      daysUntil,
    });
  }
  items.sort((left, right) => {
    if (left.daysUntil !== right.daysUntil) {
      return left.daysUntil - right.daysUntil;
    }
    return byName(left, right);
  });
  return items.slice(0, OVERVIEW_LIMIT);
}

export function toContactOrder(people: readonly OverviewPerson[], today: string): ContactItem[] {
  const items: ContactItem[] = [];
  for (const person of people) {
    if (person.contactEveryDays === null) {
      continue;
    }
    const state = cadenceState(
      {
        everyDays: person.contactEveryDays,
        lastContactDay: person.lastContactDay,
        startedDay: person.cadenceStartedDay,
        snoozedUntil: person.contactSnoozedUntil,
      },
      today,
    );
    if (!state.isDue || state.nextDueDay === null || state.daysUntilDue === null) {
      continue;
    }
    items.push({
      personId: person.id,
      name: person.name,
      photoFileId: person.photoFileId,
      lastContactDay: person.lastContactDay,
      nextDueDay: state.nextDueDay,
      daysOverdue: state.daysUntilDue === 0 ? 0 : -state.daysUntilDue,
    });
  }
  items.sort((left, right) => {
    if (left.nextDueDay !== right.nextDueDay) {
      return left.nextDueDay < right.nextDueDay ? -1 : 1;
    }
    return byName(left, right);
  });
  return items;
}
