import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { jobs, newId } from '@cupula/db';
import type { DatabaseHandle, JsonObject } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { formatDay } from './calendar-time.ts';
import { Core } from './core.ts';
import type { Ctx } from './ctx.ts';
import { createRegistry } from './entities.ts';
import { createFinanceMaterializeJob, FINANCE_MATERIALIZE_JOB_KIND } from './finance-jobs.ts';
import { cleanup, createClock, openVault, PASSWORD, rawHandle } from './test-helpers.ts';
import type { OpenVault } from './test-helpers.ts';
import { createCupula } from './vault.ts';
import { createFinanceAccountsService } from './services/finance-accounts.ts';
import { createFinanceCategoriesService } from './services/finance-categories.ts';
import { createFinanceRecurrencesService } from './services/finance-recurrences.ts';
import { JOB_KINDS } from './services/index.ts';

/**
 * Job `finance.materialize` (contrato da fase 5, seções 4.4 e 4.7): registrado e agendado na
 * abertura do cofre, diário, com o ponto de retomada no `payload_json` e materialização
 * chamada também no `#activate` do cofre (dias com o app fechado).
 */

const TZ = 'America/Sao_Paulo';
const DAY_MS = 24 * 60 * 60_000;
const TEST_KDF = { memoryKiB: 8, iterations: 1, parallelism: 1 };

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-jobs-teste')),
    filesKey: Buffer.alloc(32, 13),
    dbKey: Buffer.alloc(32, 14),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    now: env.clock.now,
  });
});

afterEach(() => {
  handle.close();
  cleanup();
});

function fixture(): { accountId: string; categoryId: string } {
  const accounts = createFinanceAccountsService(core);
  const categories = createFinanceCategoriesService(core);
  const account = accounts.create(ctx, {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents: 100_000,
    openingDay: '2027-01-01',
    color: '#7f94a8',
  });
  const merchant = categories
    .list(ctx)
    .items.flatMap((item) => [item, ...item.children])
    .find((item) => item.kind === 'expense' && item.name === 'Mercado');
  if (merchant === undefined) {
    throw new Error('faltou a categoria Mercado');
  }
  return { accountId: account.id, categoryId: merchant.id };
}

function insertJob(userId: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(jobs)
    .values({
      id,
      userId,
      createdAt: now,
      updatedAt: now,
      kind: FINANCE_MATERIALIZE_JOB_KIND,
      runAt: now,
    })
    .run();
  return id;
}

function payloadOf(jobId: string): JsonObject | null {
  const row = handle.db.select().from(jobs).where(eq(jobs.id, jobId)).get();
  if (row === undefined) {
    throw new Error('faltou a tarefa');
  }
  return row.payloadJson;
}

describe('registro e agendamento (4.7)', () => {
  it('nasce registrado e agendado na abertura do cofre', () => {
    const scheduled = env.vault.scheduler
      .list(ctx, { limit: 100 })
      .items.filter((job) => job.kind === FINANCE_MATERIALIZE_JOB_KIND);
    expect(scheduled).toHaveLength(1);
    expect(JOB_KINDS.financeMaterialize).toBe(FINANCE_MATERIALIZE_JOB_KIND);
    expect(scheduled[0]?.runAt).toBeLessThanOrEqual(env.clock.now());
  });

  it('materializa o vencido ao abrir o cofre, cobrindo dias com o app fechado', async () => {
    const services = env.vault.services;
    const { accountId, categoryId } = fixture();
    const today = formatDay(env.clock.now(), TZ);
    services.financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 9_900,
      accountId,
      categoryId,
      description: 'Internet',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=15',
      startDay: today,
      remindDaysBefore: 2,
    });
    expect(
      services.financeTransactions.list(ctx, { from: today, to: today, limit: 10 }).items,
    ).toEqual([]);

    env.vault.close();
    const clock = createClock(env.clock.now());
    const reopened = createCupula({ dataDir: env.dataDir, now: clock.now, testKdf: TEST_KDF });
    try {
      await reopened.login(PASSWORD);
      const opened = reopened.ctx({ userId: ctx.userId }, 'req-reaberto');
      expect(
        reopened.services.financeTransactions.list(opened, {
          from: today,
          to: today,
          limit: 10,
        }).items,
      ).toMatchObject([{ description: 'Internet', status: 'planned', occurrenceDay: today }]);
    } finally {
      reopened.close();
    }
  });
});

describe('cursor entre rodadas (SEG-2-01)', () => {
  it('grava o ponto de retomada no payload e continua de onde parou', async () => {
    const fixtureData = fixture();
    const recurrences = createFinanceRecurrencesService(core, { iterationBudget: 1 });
    const weekly = (description: string) =>
      recurrences.create(ctx, {
        kind: 'expense',
        amountCents: 1_000,
        accountId: fixtureData.accountId,
        categoryId: fixtureData.categoryId,
        description,
        rrule: 'FREQ=WEEKLY;BYDAY=FR',
        startDay: '2027-01-01',
        remindDaysBefore: 2,
      });
    weekly('Feira');
    weekly('Padaria');

    const job = createFinanceMaterializeJob(core, recurrences);
    const jobId = insertJob(ctx.userId);
    let payload: JsonObject | null = null;
    let rounds = 0;
    for (;;) {
      const outcome = await job(
        { id: jobId, kind: FINANCE_MATERIALIZE_JOB_KIND, userId: ctx.userId, payload, attempts: 1 },
        ctx,
      );
      expect(outcome?.nextRunAt).toBe(env.clock.now() + DAY_MS);
      payload = payloadOf(jobId);
      rounds += 1;
      if (payload === null) {
        break;
      }
      if (rounds > 10) {
        throw new Error('o cursor não fechou o ciclo');
      }
    }

    const materialized = env.vault.services.financeTransactions.list(ctx, {
      from: '2027-01-01',
      to: '2027-01-31',
      limit: 100,
    }).items;
    expect(materialized).toHaveLength(6);
    expect(materialized.every((item) => item.occurrenceDay !== null)).toBe(true);
    // Seis ocorrências com orçamento de uma por rodada: a última rodada termina com o cursor
    // em `null` porque não sobrou nada (e nada se repete).
    expect(rounds).toBe(6);
  });
});
