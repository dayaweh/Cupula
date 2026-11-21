import { daysBetween, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

export interface PersonBirthday {
  readonly month: number;
  readonly day: number;
  readonly year?: number | null;
}

export interface PersonDateInput {
  readonly id?: string;
  readonly label: string;
  readonly month: number;
  readonly day: number;
  readonly year?: number | null;
  readonly yearly: boolean;
}

export interface PersonOccurrence {
  readonly kind: 'birthday' | 'date';
  readonly day: string;
  readonly age: number | null;
  readonly dateId: string | null;
  readonly label: string | null;
}

export interface PersonOccurrenceSource {
  readonly birthday: PersonBirthday | null;
  readonly dates: readonly PersonDateInput[];
}

const MONTH_DAYS = [0, 31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

function padded(value: number): string {
  return String(value).padStart(2, '0');
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function assertMonthDay(month: number, day: number): void {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new ValidationError('Mês inválido.');
  }
  const limit = MONTH_DAYS[month] ?? 0;
  if (!Number.isInteger(day) || day < 1 || day > limit) {
    throw new ValidationError('Dia inválido.');
  }
}

function assertYear(year: number | null): void {
  if (year === null) {
    return;
  }
  if (!Number.isInteger(year) || year < 1800 || year > 2100) {
    throw new ValidationError('Ano inválido.');
  }
}

function assertBirthday(birth: PersonBirthday): void {
  assertMonthDay(birth.month, birth.day);
  assertYear(birth.year ?? null);
}

function dayOf(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${padded(month)}-${padded(day)}`;
}

function resolveDay(year: number, month: number, day: number, yearly: boolean): string | null {
  if (month === 2 && day === 29 && !isLeapYear(year)) {
    return yearly ? dayOf(year, 2, 28) : null;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1) {
    return null;
  }
  if (check.getUTCDate() !== day) {
    return null;
  }
  return dayOf(year, month, day);
}

function birthdayOccurrenceIn(year: number, birth: PersonBirthday): string {
  return resolveDay(year, birth.month, birth.day, true) ?? dayOf(year, birth.month, birth.day);
}

export function nextBirthday(birth: PersonBirthday, today: string): string {
  assertBirthday(birth);
  const parsed = parseDay(today);
  const thisYear = birthdayOccurrenceIn(parsed.year, birth);
  if (thisYear >= today) {
    return thisYear;
  }
  return birthdayOccurrenceIn(parsed.year + 1, birth);
}

export function ageOn(birth: PersonBirthday, occurrenceDay: string): number | null {
  assertBirthday(birth);
  const birthYear = birth.year ?? null;
  if (birthYear === null) {
    return null;
  }
  const parsed = parseDay(occurrenceDay);
  if (parsed.year < birthYear) {
    return null;
  }
  const occurrence = birthdayOccurrenceIn(parsed.year, birth);
  const completed =
    occurrenceDay >= occurrence ? parsed.year - birthYear : parsed.year - birthYear - 1;
  return completed < 0 ? null : completed;
}

export function dateOccurrenceIn(year: number, date: PersonDateInput): string | null {
  assertMonthDay(date.month, date.day);
  const dateYear = date.year ?? null;
  assertYear(dateYear);
  if (!date.yearly) {
    if (dateYear === null || dateYear !== year) {
      return null;
    }
    return resolveDay(year, date.month, date.day, false);
  }
  if (dateYear !== null && year < dateYear) {
    return null;
  }
  return resolveDay(year, date.month, date.day, true);
}

interface OccurrenceEntry extends PersonOccurrence {
  readonly order: number;
}

function compareOccurrences(left: OccurrenceEntry, right: OccurrenceEntry): number {
  if (left.day !== right.day) {
    return left.day < right.day ? -1 : 1;
  }
  return left.order - right.order;
}

export function occurrencesInRange(
  person: PersonOccurrenceSource,
  fromDay: string,
  toDay: string,
): PersonOccurrence[] {
  if (daysBetween(fromDay, toDay) < 0) {
    throw new ValidationError('O fim da janela precisa ser no mesmo dia do início ou depois.');
  }
  if (person.birthday !== null) {
    assertBirthday(person.birthday);
  }

  const from = parseDay(fromDay);
  const to = parseDay(toDay);
  const entries: OccurrenceEntry[] = [];

  for (let year = from.year; year <= to.year; year += 1) {
    if (person.birthday !== null) {
      const day = birthdayOccurrenceIn(year, person.birthday);
      if (day >= fromDay && day <= toDay) {
        entries.push({
          kind: 'birthday',
          day,
          age: ageOn(person.birthday, day),
          dateId: null,
          label: null,
          order: 0,
        });
      }
    }
    person.dates.forEach((date, index) => {
      const day = dateOccurrenceIn(year, date);
      if (day !== null && day >= fromDay && day <= toDay) {
        entries.push({
          kind: 'date',
          day,
          age: null,
          dateId: date.id ?? null,
          label: date.label,
          order: index + 1,
        });
      }
    });
  }

  return entries.sort(compareOccurrences).map((entry) => ({
    kind: entry.kind,
    day: entry.day,
    age: entry.age,
    dateId: entry.dateId,
    label: entry.label,
  }));
}
