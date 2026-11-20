import { eq } from 'drizzle-orm';
import { jobs, touch } from '@cupula/db';
import type { JsonObject } from '@cupula/db';
import type { Core } from './core.ts';
import type { JobHandler } from './scheduler.ts';
import type {
  FinanceMaterializeCursor,
  FinanceRecurrencesService,
} from './services/finance-recurrences.ts';

export const FINANCE_MATERIALIZE_JOB_KIND = 'finance.materialize';

const DAY_MS = 24 * 60 * 60_000;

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

export function createFinanceMaterializeJob(
  core: Core,
  recurrences: FinanceRecurrencesService,
): JobHandler {
  return (job, ctx) => {
    const result = recurrences.materializeDue(ctx, undefined, {
      after: readCursor(job.payload),
    });
    saveCursor(core, job.id, result.nextCursor);
    return { nextRunAt: ctx.now() + DAY_MS };
  };
}
