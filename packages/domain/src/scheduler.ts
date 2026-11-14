import { and, asc, eq, inArray, isNull, lt, lte } from 'drizzle-orm';
import type { Job, JobList, LimitQuery } from '@cupula/contracts';
import { jobs, notDeleted, scoped, touch } from '@cupula/db';
import type { Job as JobRow, JsonObject } from '@cupula/db';
import type { Core } from './core.ts';
import { systemCtx } from './ctx.ts';
import type { Ctx } from './ctx.ts';
import { sanitizeError } from './errors.ts';

export const DEFAULT_TICK_INTERVAL_MS = 30_000;
/** Tarefa em `running` há mais que isso é considerada presa (processo caiu no meio). */
export const STALE_JOB_MS = 15 * 60_000;
const BACKOFF_BASE_MS = 60_000;
const BACKOFF_MAX_MS = 60 * 60_000;
const MAX_JOBS_PER_TICK = 20;

export interface JobRun {
  readonly id: string;
  readonly kind: string;
  readonly userId: string;
  readonly payload: JsonObject | null;
  readonly attempts: number;
}

/** Devolver `nextRunAt` torna a tarefa recorrente; sem ele, ela termina como `done`. */
export interface JobOutcome {
  readonly nextRunAt?: number;
}

export type JobHandler = (
  job: JobRun,
  ctx: Ctx,
) => Promise<JobOutcome | undefined> | JobOutcome | undefined;

export interface TickResult {
  readonly ran: number;
  readonly failed: number;
  readonly recovered: number;
}

function toJob(row: JobRow): Job {
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    runAt: row.runAt,
    attempts: row.attempts,
    lastError: row.lastError,
    lockedAt: row.lockedAt,
    finishedAt: row.finishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function backoffMs(attempts: number): number {
  return Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.max(0, attempts - 1));
}

/** Fila de tarefas na tabela `jobs`. O relógio vem de fora para os testes controlarem. */
export class Scheduler {
  readonly #core: Core;
  readonly #handlers = new Map<string, JobHandler>();
  #timer: NodeJS.Timeout | undefined;
  #ticking = false;
  #stopRequested = false;
  #currentTick: Promise<unknown> = Promise.resolve();

  constructor(core: Core) {
    this.#core = core;
  }

  register(kind: string, handler: JobHandler): void {
    if (this.#handlers.has(kind)) {
      throw new Error(`Manipulador de tarefa registrado duas vezes: ${kind}`);
    }
    this.#handlers.set(kind, handler);
  }

  /** Cria a tarefa se o usuário ainda não tiver uma viva desse tipo. */
  ensureJob(userId: string, kind: string, runAt: number): void {
    const { db } = this.#core;
    this.#core.transaction(() => {
      const existing = db
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(scoped(jobs, userId), eq(jobs.kind, kind)))
        .get();
      if (existing === undefined) {
        const now = this.#core.now();
        db.insert(jobs).values({ userId, createdAt: now, updatedAt: now, kind, runAt }).run();
      }
    });
  }

  /** Agenda uma tarefa avulsa. */
  enqueue(userId: string, kind: string, runAt: number, payload?: JsonObject): string {
    const now = this.#core.now();
    const [row] = this.#core.db
      .insert(jobs)
      .values({ userId, createdAt: now, updatedAt: now, kind, runAt, payloadJson: payload ?? null })
      .returning({ id: jobs.id })
      .all();
    if (row === undefined) {
      throw new Error('A tarefa não foi criada.');
    }
    return row.id;
  }

  /** Estado das tarefas do usuário (`GET /system/jobs`). */
  list(ctx: Ctx, query: LimitQuery): JobList {
    const rows = this.#core.db
      .select()
      .from(jobs)
      .where(scoped(jobs, ctx.userId))
      .orderBy(asc(jobs.runAt), asc(jobs.id))
      .limit(query.limit)
      .all();
    return { items: rows.map(toJob) };
  }

  /** Executa as tarefas vencidas. Chamadas sobrepostas são ignoradas. */
  tick(): Promise<TickResult> {
    if (this.#ticking) {
      return Promise.resolve({ ran: 0, failed: 0, recovered: 0 });
    }
    this.#ticking = true;
    const current = this.#tick();
    this.#currentTick = current;
    return current;
  }

  async #tick(): Promise<TickResult> {
    try {
      const { db } = this.#core;
      const now = this.#core.now();

      const recovered = db
        .update(jobs)
        .set({ status: 'pending', lockedAt: null, ...touch(now) })
        .where(
          and(notDeleted(jobs), eq(jobs.status, 'running'), lt(jobs.lockedAt, now - STALE_JOB_MS)),
        )
        .run().changes;

      const due = db
        .select()
        .from(jobs)
        .where(
          and(
            notDeleted(jobs),
            inArray(jobs.status, ['pending', 'failed']),
            lte(jobs.runAt, now),
            isNull(jobs.lockedAt),
          ),
        )
        .orderBy(asc(jobs.runAt), asc(jobs.id))
        .limit(MAX_JOBS_PER_TICK)
        .all();

      let ran = 0;
      let failed = 0;
      for (const job of due) {
        if (this.#stopRequested) {
          break;
        }
        const claimed = db
          .update(jobs)
          .set({ status: 'running', lockedAt: now, ...touch(now) })
          .where(and(eq(jobs.id, job.id), inArray(jobs.status, ['pending', 'failed'])))
          .run().changes;
        if (claimed !== 1) {
          continue;
        }
        ran += 1;
        if (!(await this.#run(job))) {
          failed += 1;
        }
      }
      return { ran, failed, recovered };
    } finally {
      this.#ticking = false;
      this.#stopRequested = false;
    }
  }

  async #run(job: JobRow): Promise<boolean> {
    const { db, logger } = this.#core;
    const attempts = job.attempts + 1;
    try {
      const handler = this.#handlers.get(job.kind);
      if (handler === undefined) {
        throw new Error('Tipo de tarefa sem manipulador.');
      }
      const outcome = await handler(
        {
          id: job.id,
          kind: job.kind,
          userId: job.userId,
          payload: job.payloadJson,
          attempts,
        },
        systemCtx(job.userId, `job:${job.id}`, this.#core.now),
      );
      const finishedAt = this.#core.now();
      const nextRunAt = outcome?.nextRunAt;
      db.update(jobs)
        .set({
          status: nextRunAt === undefined ? 'done' : 'pending',
          runAt: nextRunAt ?? job.runAt,
          attempts: nextRunAt === undefined ? attempts : 0,
          lastError: null,
          lockedAt: null,
          finishedAt,
          ...touch(finishedAt),
        })
        .where(eq(jobs.id, job.id))
        .run();
      return true;
    } catch (error) {
      const failedAt = this.#core.now();
      const lastError = sanitizeError(error);
      db.update(jobs)
        .set({
          status: 'failed',
          runAt: failedAt + backoffMs(attempts),
          attempts,
          lastError,
          lockedAt: null,
          finishedAt: failedAt,
          ...touch(failedAt),
        })
        .where(eq(jobs.id, job.id))
        .run();
      logger.warn('Tarefa do agendador falhou.', { kind: job.kind, attempts, error: lastError });
      return false;
    }
  }

  start(intervalMs = DEFAULT_TICK_INTERVAL_MS): void {
    if (this.#timer !== undefined) {
      return;
    }
    this.#timer = setInterval(() => {
      this.tick().catch((error: unknown) => {
        this.#core.logger.error('Falha no laço do agendador.', { error: sanitizeError(error) });
      });
    }, intervalMs);
    // O laço não deve segurar o processo aberto na hora de encerrar.
    this.#timer.unref();
  }

  /**
   * Desliga o laço. A tarefa em execução termina; as que faltavam na mesma rodada ficam
   * para depois. Use `idle()` para esperar essa tarefa antes de fechar o banco.
   */
  stop(): void {
    if (this.#timer !== undefined) {
      clearInterval(this.#timer);
      this.#timer = undefined;
    }
    if (this.#ticking) {
      this.#stopRequested = true;
    }
  }

  /** Resolve quando não há rodada em andamento (nunca rejeita). */
  idle(): Promise<void> {
    return this.#currentTick.then(
      () => undefined,
      () => undefined,
    );
  }

  get running(): boolean {
    return this.#timer !== undefined;
  }
}
