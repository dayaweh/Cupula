import { LIMITS } from '@cupula/contracts';
import { dayStartMs, formatDay, resolveTimeZone } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

export interface ProjectBlockTask {
  readonly dueAt: number | null;
  readonly dueDate: string | null;
}

const MINUTE_MS = 60_000;

function assertInstant(value: number, message: string): void {
  if (!Number.isSafeInteger(value)) {
    throw new ValidationError(message);
  }
}

export function blockEnd(startAt: number, durationMinutes: number): number {
  assertInstant(startAt, 'Início do bloco inválido.');
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0) {
    throw new ValidationError('Duração do bloco inválida.');
  }
  return startAt + durationMinutes * MINUTE_MS;
}

export function assertBlockWindow(startAt: number, endAt: number, timeZone: string): void {
  assertInstant(startAt, 'Início do bloco inválido.');
  assertInstant(endAt, 'Fim do bloco inválido.');
  const durationMs = endAt - startAt;
  if (durationMs <= 0 || durationMs % MINUTE_MS !== 0) {
    throw new ValidationError('Duração do bloco inválida.');
  }
  const minutes = durationMs / MINUTE_MS;
  if (minutes < LIMITS.projectBlockMinutesMin || minutes > LIMITS.projectBlockMinutesMax) {
    throw new ValidationError('Duração do bloco fora do permitido.');
  }
  const zone = resolveTimeZone(timeZone);
  if (formatDay(startAt, zone) !== formatDay(endAt, zone)) {
    throw new ValidationError('O bloco precisa começar e terminar no mesmo dia.');
  }
}

export function blockOccurrenceOf(task: ProjectBlockTask, timeZone: string): number | null {
  if (task.dueAt !== null) {
    return task.dueAt;
  }
  if (task.dueDate !== null) {
    return dayStartMs(task.dueDate, resolveTimeZone(timeZone));
  }
  return null;
}
