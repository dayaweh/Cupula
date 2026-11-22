import { LIMITS } from '@cupula/contracts';
import { addDays, daysBetween, parseDay } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

export interface CadenceInput {
  readonly everyDays: number | null;
  readonly lastContactDay: string | null;
  readonly startedDay: string | null;
  readonly snoozedUntil: string | null;
}

export interface CadenceState {
  readonly anchorDay: string | null;
  readonly nextDueDay: string | null;
  readonly daysUntilDue: number | null;
  readonly isDue: boolean;
}

const MIN_EVERY_DAYS = LIMITS.personContactEveryDaysMin;
const MAX_EVERY_DAYS = LIMITS.personContactEveryDaysMax;

const IDLE: CadenceState = {
  anchorDay: null,
  nextDueDay: null,
  daysUntilDue: null,
  isDue: false,
};

function assertEveryDays(everyDays: number | null): void {
  if (everyDays === null) {
    return;
  }
  if (!Number.isInteger(everyDays) || everyDays < MIN_EVERY_DAYS || everyDays > MAX_EVERY_DAYS) {
    throw new ValidationError('Cadência inválida.');
  }
}

function laterOf(left: string, right: string | null): string {
  return right !== null && right > left ? right : left;
}

export function cadenceState(input: CadenceInput, today: string): CadenceState {
  assertEveryDays(input.everyDays);
  parseDay(today);
  if (input.lastContactDay !== null) {
    parseDay(input.lastContactDay);
  }
  if (input.startedDay !== null) {
    parseDay(input.startedDay);
  }
  if (input.snoozedUntil !== null) {
    parseDay(input.snoozedUntil);
  }

  if (input.everyDays === null) {
    return IDLE;
  }

  const anchorDay = input.lastContactDay ?? input.startedDay;
  if (anchorDay === null) {
    return IDLE;
  }

  const base = addDays(anchorDay, input.everyDays);
  const nextDueDay = laterOf(base, input.snoozedUntil);
  const daysUntilDue = daysBetween(today, nextDueDay);
  return {
    anchorDay,
    nextDueDay,
    daysUntilDue,
    isDue: daysUntilDue <= 0,
  };
}
