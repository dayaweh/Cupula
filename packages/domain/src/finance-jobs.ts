import { eq } from 'drizzle-orm';
import { jobs, touch } from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import type { Core } from './core.ts';
import type { JobHandler } from './scheduler.ts';
import type {
  FinanceMaterializeCursor,
  FinanceRecurrencesService,
} from './services/finance-recurrences.ts';

/**
 * Job `finance.materialize` (contrato da fase 5, seções 4.4 e 4.7).
 *
 * Roda uma vez por dia e também na abertura do cofre (4.7), para cobrir os dias em que o app
 * ficou fechado. A regra é toda do `FinanceRecurrencesService`: aqui ficam só o nome do job,
 * o ponto de retomada entre rodadas e o próximo horário. O cursor mora no `payload_json` da
 * própria tarefa — o agendador não reescreve esse campo —, no mesmo desenho do horizonte de
 * lembretes (SEG-2-01), para uma rodada interrompida pelo orçamento continuar de onde parou
 * mesmo depois de reiniciar o processo.
 */

export const FINANCE_MATERIALIZE_JOB_KIND = 'finance.materialize';

const DAY_MS = 24 * 60 * 60_000;

/** Lê o ponto de retomada gravado no `payload_json` da tarefa. */
function readCursor(payload: JsonObject | null): FinanceMaterializeCursor | null {
  if (payload === null) {
    return null;
  }
  const recurrenceId = payload['financeRecurrenceId'];
  const occurrenceDay = payload['financeOccurrenceDay'];
  if (typeof recurrenceId !== 'string' || typeof occurrenceDay !== 'string') {
    return null;
  }
  return { recurrenceId, occurrenceDay };
}

/** Grava o ponto de retomada; `null` volta ao início do ciclo na próxima rodada. */
function saveCursor(core: Core, jobId: string, cursor: FinanceMaterializeCursor | null): void {
  core.db
    .update(jobs)
    .set({
      payloadJson:
        cursor === null
          ? null
          : {
              financeRecurrenceId: cursor.recurrenceId,
              financeOccurrenceDay: cursor.occurrenceDay,
            },
      ...touch(core.now()),
    })
    .where(eq(jobs.id, jobId))
    .run();
}

/** Manipulador do job diário: materializa, efetiva e guarda onde a próxima rodada retoma. */
export function createFinanceMaterializeJob(
  core: Core,
  recurrences: FinanceRecurrencesService,
): JobHandler {
  return (job, ctx) => {
    const result = recurrences.materializeDue(ctx, undefined, {
      after: readCursor(job.payload),
    });
    // O cursor só é gravado quando a rodada terminou de percorrer a lista: com orçamento
    // esgotado, a próxima tentativa retoma do ponto exato (SEG-2-01).
    saveCursor(core, job.id, result.nextCursor);
    return { nextRunAt: ctx.now() + DAY_MS };
  };
}
