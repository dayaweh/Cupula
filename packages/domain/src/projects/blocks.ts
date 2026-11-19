import { LIMITS } from '@cupula/contracts';
import { dayStartMs, formatDay, resolveTimeZone } from '../calendar-time.ts';
import { ValidationError } from '../errors.ts';

/**
 * Bloco de tempo de tarefa (contrato da fase 6, seção 2.7).
 *
 * Módulo **puro** do evento local que nasce ao arrastar uma tarefa para a grade:
 *
 * - `blockEnd` soma a duração em minutos ao início;
 * - `assertBlockWindow` confere a janela: instantes inteiros, 5–480 minutos e o mesmo dia
 *   local do fuso (um bloco nunca atravessa a meia-noite);
 * - `blockOccurrenceOf` fixa a ocorrência da tarefa no momento da criação: `dueAt`, a
 *   meia-noite local de `dueDate` ou nulo.
 *
 * O bloco nunca vai ao Google e não aceita `rrule` nem dia inteiro: a rota recusa (6.4),
 * e este módulo só trata da janela de horário.
 */

/** O mínimo que a ocorrência do bloco precisa de uma tarefa (2.7). */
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

/** Fim do bloco: início + duração em minutos (2.7). A janela é conferida à parte. */
export function blockEnd(startAt: number, durationMinutes: number): number {
  assertInstant(startAt, 'Início do bloco inválido.');
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0) {
    throw new ValidationError('Duração do bloco inválida.');
  }
  return startAt + durationMinutes * MINUTE_MS;
}

/**
 * Janela do bloco (2.7): início e fim inteiros, fim depois do início, duração de 5 a 480
 * minutos e o mesmo dia local no fuso do usuário. Lança `ValidationError` fora da regra.
 */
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

/**
 * Ocorrência da tarefa gravada em `events.task_occurrence_at` (2.7): `dueAt` quando a
 * tarefa tem hora, a meia-noite local de `dueDate` quando tem dia, e nulo sem prazo.
 */
export function blockOccurrenceOf(task: ProjectBlockTask, timeZone: string): number | null {
  if (task.dueAt !== null) {
    return task.dueAt;
  }
  if (task.dueDate !== null) {
    return dayStartMs(task.dueDate, resolveTimeZone(timeZone));
  }
  return null;
}
