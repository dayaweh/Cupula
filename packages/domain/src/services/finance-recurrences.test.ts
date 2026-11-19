import path from 'node:path';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FinanceRecurrenceCreateInput } from '@cupula/contracts';
import { financeTransactions, newId } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceRecurrencesService } from './finance-recurrences.ts';
import type { FinanceRecurrencesService } from './finance-recurrences.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';

/**
 * `FinanceRecurrencesService` (contrato da fase 5, seções 2.5, 2.10, 4.4 e 4.7): CRUD,
 * dia 31 em fevereiro, materialização idempotente (duas rodadas e duas chamadas), corrida do
 * índice único, `autoClear`, pular, pausar/retomar, orçamento por rodada e assinaturas.
 */

const TZ = 'America/Sao_Paulo';
const DAY_MS = 24 * 60 * 60_000;

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let accounts: FinanceAccountsService;
let categories: FinanceCategoriesService;
let transactions: FinanceTransactionsService;
let recurrences: FinanceRecurrencesService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-recorrencias-teste')),
    filesKey: Buffer.alloc(32, 11),
    dbKey: Buffer.alloc(32, 12),
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    now: env.clock.now,
  });
  accounts = createFinanceAccountsService(core);
  categories = createFinanceCategoriesService(core);
  transactions = createFinanceTransactionsService(core);
  recurrences = createFinanceRecurrencesService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function today(): string {
  return formatDay(env.clock.now(), TZ);
}

function advanceDays(days: number): void {
  env.clock.advance(days * DAY_MS);
}

function checking(overrides: { name?: string; openingBalanceCents?: number } = {}) {
  return accounts.create(ctx, {
    name: overrides.name ?? 'Nubank',
    kind: 'checking',
    openingBalanceCents: overrides.openingBalanceCents ?? 500_000,
    openingDay: '2027-01-01',
    color: '#7f94a8',
  });
}

function card() {
  return accounts.create(ctx, {
    name: 'Visa',
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: '2027-01-01',
    color: '#a88f9e',
    closingDay: 3,
    dueDay: 10,
  });
}

function categoryId(kind: 'expense' | 'income', name: string): string {
  const flat = categories
    .list(ctx)
    .items.flatMap((item) => [item, ...item.children])
    .filter((item) => item.kind === kind);
  const found = flat.find((item) => item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return found.id;
}

function createRecurrence(
  overrides: Partial<FinanceRecurrenceCreateInput> = {},
): ReturnType<FinanceRecurrencesService['create']> {
  return recurrences.create(ctx, {
    kind: 'expense',
    amountCents: 150_000,
    accountId: checking().id,
    categoryId: categoryId('expense', 'Mercado'),
    description: 'Aluguel',
    rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
    startDay: '2027-02-05',
    remindDaysBefore: 2,
    ...overrides,
  });
}

function liveOccurrenceDays(recurrenceId: string): string[] {
  return handle.db
    .select({
      day: financeTransactions.occurrenceDay,
    })
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.recurrenceId, recurrenceId),
        isNull(financeTransactions.deletedAt),
      ),
    )
    .all()
    .map((row) => row.day)
    .filter((day): day is string => day !== null)
    .sort();
}

describe('CRUD e validação (4.4)', () => {
  it('cria, consulta, altera com revisão e exclui', () => {
    const created = createRecurrence();
    expect(created).toMatchObject({
      kind: 'expense',
      amountCents: 150_000,
      description: 'Aluguel',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      remindDaysBefore: 2,
      autoClear: false,
      isSubscription: false,
      paused: false,
      revision: 1,
    });
    expect(created.nextOccurrences[0]).toBe('2027-02-05');
    expect(recurrences.list(ctx).items.map((item) => item.id)).toEqual([created.id]);

    const updated = recurrences.update(ctx, created.id, {
      baseRevision: 1,
      amountCents: 160_000,
      description: 'Aluguel reajustado',
    });
    expect(updated).toMatchObject({ amountCents: 160_000, revision: 2 });
    expect(() => recurrences.update(ctx, created.id, { baseRevision: 1, amountCents: 1 })).toThrow(
      ConflictError,
    );

    recurrences.remove(ctx, created.id);
    expect(recurrences.list(ctx).items).toEqual([]);
    expect(() => recurrences.get(ctx, created.id)).toThrow(NotFoundError);
  });

  it('recusa regra fora das três frequências, assinatura que não é despesa e transferência sem destino', () => {
    expect(() => createRecurrence({ rrule: 'FREQ=DAILY' })).toThrow(ValidationError);
    expect(() => createRecurrence({ isSubscription: true, kind: 'income' })).toThrow(
      ValidationError,
    );
    expect(() => createRecurrence({ kind: 'transfer', categoryId: null })).toThrow(ValidationError);
    expect(() => createRecurrence({ startDay: '1999-12-31' })).toThrow(ValidationError);
    expect(() => createRecurrence({ remindDaysBefore: 31 })).toThrow(ValidationError);
    expect(recurrences.list(ctx).items).toEqual([]);
  });

  it('guarda tags e devolve o conjunto na leitura (I6)', () => {
    const tag = env.vault.services.tags.create(ctx, { name: 'casa' });
    const created = createRecurrence({ tagIds: [tag.id] });
    expect(recurrences.get(ctx, created.id).tagIds).toEqual([tag.id]);
  });

  it('desfazer a criação devolve a lista vazia (I8)', () => {
    const created = createRecurrence();
    const entry = env.vault.services.activity.list(ctx, { limit: 10, entityId: created.id })
      .items[0];
    if (entry === undefined) {
      throw new Error('faltou a entrada de atividade');
    }
    env.vault.services.activity.undo(ctx, entry.id);
    expect(recurrences.list(ctx).items).toEqual([]);
  });
});

describe('ocorrências e materialização (2.5 e 4.7)', () => {
  it('mensal no dia 31 cai no último dia de fevereiro', () => {
    const created = createRecurrence({
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=31',
      startDay: '2027-01-31',
    });
    // 15/01 + 45 dias = 01/03: janeiro e fevereiro já venceram.
    advanceDays(45);
    const result = recurrences.materializeDue(ctx);
    expect(result).toMatchObject({ created: 2, cleared: 0, more: false, nextCursor: null });
    expect(liveOccurrenceDays(created.id)).toEqual(['2027-01-31', '2027-02-28']);
    expect(recurrences.get(ctx, created.id).nextOccurrences[0]).toBe('2027-03-31');
  });

  it('mensal no dia 30 materializa fevereiro no dia 28, sem duplicar', () => {
    const created = createRecurrence({
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=30',
      startDay: '2027-01-30',
    });
    // 15/01 + 45 dias = 01/03: janeiro e fevereiro já venceram.
    advanceDays(45);
    const result = recurrences.materializeDue(ctx);
    expect(result).toMatchObject({ created: 2, cleared: 0, more: false, nextCursor: null });
    // O único `(recurrence_id, occurrence_day)` não é violado: fevereiro entra uma vez só.
    expect(liveOccurrenceDays(created.id)).toEqual(['2027-01-30', '2027-02-28']);
    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 0 });
    expect(recurrences.get(ctx, created.id).nextOccurrences[0]).toBe('2027-03-30');
  });

  it('materializa como previsto, é idempotente em duas rodadas e em duas chamadas', async () => {
    const created = createRecurrence({
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2026-12-05',
    });
    expect(today()).toBe('2027-01-15');
    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 2, cleared: 0 });
    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 0, cleared: 0 });
    expect(liveOccurrenceDays(created.id)).toEqual(['2026-12-05', '2027-01-05']);

    const all = transactions.list(ctx, {
      from: '2026-12-01',
      to: '2027-01-31',
      limit: 100,
    });
    expect(all.items.every((item) => item.status === 'planned')).toBe(true);
    expect(all.items.map((item) => item.recurrenceId)).toEqual([created.id, created.id]);

    // Duas chamadas "ao mesmo tempo": o driver é síncrono, então a segunda encontra tudo.
    const [first, second] = await Promise.all([
      Promise.resolve().then(() => recurrences.materializeDue(ctx)),
      Promise.resolve().then(() => recurrences.materializeDue(ctx)),
    ]);
    expect(first.created + second.created).toBe(0);
    expect(liveOccurrenceDays(created.id)).toHaveLength(2);
  });

  it('a materialização entrega a despesa ao gancho de orçamento (REV-5-06)', () => {
    const calls: { categoryId: string; month: string }[] = [];
    const hooked = createFinanceRecurrencesService(core, {
      onExpenseChanged: (_hookCtx, change) => {
        calls.push({ categoryId: change.categoryId, month: change.month });
      },
    });
    const account = checking();
    const subscriptions = categoryId('expense', 'Assinaturas');
    hooked.create(ctx, {
      kind: 'expense',
      amountCents: 90_000,
      accountId: account.id,
      categoryId: subscriptions,
      description: 'Streaming',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-01-05',
      remindDaysBefore: 2,
      autoClear: true,
    });

    expect(hooked.materializeDue(ctx)).toMatchObject({ created: 1, cleared: 0 });
    // A despesa materializada é a mesma escrita que a rota faria: o gancho recebe categoria e mês.
    expect(calls).toEqual([{ categoryId: subscriptions, month: '2027-01' }]);
  });

  it('a rodada entrega uma vez por categoria × mês, com atividade e desfazer por linha (5.6)', () => {
    const calls: { categoryId: string; month: string }[] = [];
    const hooked = createFinanceRecurrencesService(core, {
      onExpenseChanged: (_hookCtx, change) => {
        calls.push({ categoryId: change.categoryId, month: change.month });
      },
    });
    const account = checking();
    const market = categoryId('expense', 'Mercado');
    const create = (startDay: string) =>
      hooked.create(ctx, {
        kind: 'expense',
        amountCents: 10_000,
        accountId: account.id,
        categoryId: market,
        description: 'Feira',
        rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
        startDay,
        remindDaysBefore: 2,
      });
    // Duas séries, mesma categoria e mesmo mês: antes da rodada em lote o gancho era chamado
    // duas vezes; agora é uma vez por par categoria × mês.
    const first = create('2027-01-05');
    const second = create('2027-01-01');

    expect(hooked.materializeDue(ctx)).toMatchObject({ created: 2, cleared: 0 });
    expect(calls).toEqual([{ categoryId: market, month: '2027-01' }]);

    // Cada ocorrência continua com a própria atividade e o desfazer devolve o estado vazio.
    const planned = transactions.list(ctx, { from: '2027-01-01', to: '2027-01-31', limit: 10 });
    expect(planned.items).toHaveLength(2);
    for (const item of planned.items) {
      const entry = env.vault.services.activity
        .list(ctx, { limit: 10, entityType: 'finance_transaction', entityId: item.id })
        .items.find((candidate) => candidate.action === 'create');
      expect(entry).toBeDefined();
      if (entry === undefined) {
        throw new Error('faltou a atividade do lançamento materializado');
      }
      env.vault.services.activity.undo(ctx, entry.id);
    }
    expect(liveOccurrenceDays(first.id)).toEqual([]);
    expect(liveOccurrenceDays(second.id)).toEqual([]);
  });

  it('a corrida do índice único vira "já materializado", sem duplicar nem erro', () => {
    const created = createRecurrence({
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2026-12-05',
    });
    let injected = false;
    const racing = createFinanceRecurrencesService(core, {
      beforeCreate: (recurrenceId, day) => {
        if (injected) {
          return;
        }
        injected = true;
        // A "outra execução" grava o par primeiro; o nosso UPDATE esbarra no único.
        const now = env.clock.now();
        handle.db
          .insert(financeTransactions)
          .values({
            id: newId(),
            userId: ctx.userId,
            createdAt: now,
            updatedAt: now,
            kind: 'expense',
            day,
            amountCents: 150_000,
            accountId: created.accountId,
            categoryId: created.categoryId,
            description: 'Aluguel',
            status: 'planned',
            recurrenceId,
            occurrenceDay: day,
            autoClear: false,
          })
          .run();
      },
    });
    const result = racing.materializeDue(ctx);
    expect(result).toMatchObject({ conflicts: 1, created: 1 });
    expect(liveOccurrenceDays(created.id)).toEqual(['2026-12-05', '2027-01-05']);

    // Na rodada seguinte o par já está lá: nada é recriado.
    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 0, conflicts: 0 });
    expect(liveOccurrenceDays(created.id)).toHaveLength(2);
  });

  it('autoClear nasce efetivado e efetiva o previsto agendado com auto_clear', () => {
    const account = checking({ openingBalanceCents: 100_000 });
    const created = createRecurrence({
      accountId: account.id,
      autoClear: true,
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-01-05',
    });
    const scheduled = transactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 4_000,
      accountId: account.id,
      categoryId: categoryId('expense', 'Outros'),
      description: 'Luz',
      status: 'planned',
      autoClear: true,
    });

    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 1, cleared: 1 });
    expect(transactions.get(ctx, scheduled.id).status).toBe('cleared');
    expect(transactions.get(ctx, liveTransactionId(created.id))).toMatchObject({
      status: 'cleared',
      occurrenceDay: '2027-01-05',
    });
    expect(accounts.get(ctx, account.id).balanceCents).toBe(100_000 - 150_000 - 4_000);
  });

  it('compra de recorrência no cartão entra na fatura certa (2.4)', () => {
    const visa = card();
    const created = createRecurrence({
      accountId: visa.id,
      amountCents: 4_500,
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-01-05',
    });
    recurrences.materializeDue(ctx);
    const row = transactions.get(ctx, liveTransactionId(created.id));
    // Compra no dia 5 com fechamento no 3 cai na fatura do mês seguinte.
    expect(row.statementMonth).toBe('2027-02');
  });

  it('pular grava a exceção, apaga o previsto do dia e não recria', () => {
    const created = createRecurrence({
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-01-05',
    });
    recurrences.materializeDue(ctx);
    const plannedId = liveTransactionId(created.id);
    expect(transactions.get(ctx, plannedId).status).toBe('planned');

    recurrences.skip(ctx, created.id, '2027-01-05');
    expect(() => transactions.get(ctx, plannedId)).toThrow(NotFoundError);
    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 0 });
    expect(liveOccurrenceDays(created.id)).toEqual([]);

    expect(() => recurrences.skip(ctx, created.id, '2027-01-07')).toThrow(ValidationError);
  });

  it('pausar não materializa; retomar não gera o atraso do período pausado', () => {
    const created = createRecurrence({
      rrule: 'FREQ=WEEKLY;BYDAY=MO',
      startDay: '2027-01-04',
    });
    // Segundas de 04/01 e 11/01 já venceram; materializa e deixa o resto em dia.
    recurrences.materializeDue(ctx);
    expect(liveOccurrenceDays(created.id)).toEqual(['2027-01-04', '2027-01-11']);

    const paused = recurrences.pause(ctx, created.id);
    expect(paused.paused).toBe(true);

    advanceDays(14);
    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 0 });

    const resumed = recurrences.resume(ctx, created.id);
    expect(resumed.paused).toBe(false);
    // 18/01 e 25/01 ficaram no período pausado: viram exceção, não lançamento.
    expect(liveOccurrenceDays(created.id)).toEqual(['2027-01-04', '2027-01-11']);
    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 0 });
    expect(liveOccurrenceDays(created.id)).toEqual(['2027-01-04', '2027-01-11']);

    // A retomada segue na primeira ocorrência depois dela (segunda, 01/02).
    advanceDays(4);
    expect(recurrences.materializeDue(ctx)).toMatchObject({ created: 1 });
    expect(liveOccurrenceDays(created.id)).toEqual(['2027-01-04', '2027-01-11', '2027-02-01']);
  });

  it('o orçamento por rodada corta e retoma no ponto exato (SEG-2-01)', () => {
    const account = checking();
    const weekly = (description: string) =>
      recurrences.create(ctx, {
        kind: 'expense',
        amountCents: 1_000,
        accountId: account.id,
        categoryId: categoryId('expense', 'Mercado'),
        description,
        rrule: 'FREQ=WEEKLY;BYDAY=FR',
        startDay: '2027-01-01',
        remindDaysBefore: 2,
      });
    const first = weekly('Feira');
    const second = weekly('Padaria');
    const limited = createFinanceRecurrencesService(core, { iterationBudget: 2 });

    // A ordem das recorrências é a do id; o teste não supõe qual vem primeiro.
    const round1 = limited.materializeDue(ctx);
    expect(round1).toMatchObject({ created: 2, more: true, iterations: 2 });
    expect(round1.nextCursor).not.toBeNull();

    let cursor = round1.nextCursor;
    let total = round1.created;
    let more = round1.more;
    let rounds = 1;
    while (more && rounds < 10) {
      const round = limited.materializeDue(ctx, undefined, { after: cursor });
      expect(round.iterations).toBeLessThanOrEqual(2);
      total += round.created;
      cursor = round.nextCursor;
      more = round.more;
      rounds += 1;
    }
    expect(total).toBe(6);
    expect(more).toBe(false);
    expect(cursor).toBeNull();

    expect(liveOccurrenceDays(first.id)).toEqual(['2027-01-01', '2027-01-08', '2027-01-15']);
    expect(liveOccurrenceDays(second.id)).toEqual(['2027-01-01', '2027-01-08', '2027-01-15']);
  });
});

describe('assinaturas (2.5)', () => {
  it('calcula próxima cobrança, custo mensal e anual, e exclui pausada', () => {
    const account = checking();
    const subscription = (rrule: string, amountCents: number, description: string) =>
      recurrences.create(ctx, {
        kind: 'expense',
        amountCents,
        accountId: account.id,
        categoryId: categoryId('expense', 'Assinaturas'),
        description,
        rrule,
        startDay: '2027-01-01',
        remindDaysBefore: 2,
        isSubscription: true,
      });
    subscription('FREQ=WEEKLY;BYDAY=FR', 1_000, 'Jornal');
    subscription('FREQ=MONTHLY;INTERVAL=2;BYMONTHDAY=5', 12_000, 'Curso');
    subscription('FREQ=YEARLY;BYMONTH=3;BYMONTHDAY=5', 12_000, 'Seguro');
    const paused = subscription('FREQ=MONTHLY;BYMONTHDAY=8', 5_000, 'Pausada');
    recurrences.pause(ctx, paused.id);
    // Recorrência comum não é assinatura.
    createRecurrence({ accountId: account.id, isSubscription: false });

    const panel = recurrences.subscriptions(ctx);
    expect(panel.items.map((item) => item.description)).toEqual(['Jornal', 'Curso', 'Seguro']);
    expect(panel.items.map((item) => [item.monthlyCents, item.annualCents])).toEqual([
      [4_333, 52_000],
      [6_000, 72_000],
      [1_000, 12_000],
    ]);
    expect(panel.totalAnnualCents).toBe(136_000);
    expect(panel.items[0]?.nextChargeDay).toBe('2027-01-15');
  });
});

/** Id do lançamento vivo da ocorrência mais antiga da recorrência (auxiliar dos testes). */
function liveTransactionId(recurrenceId: string): string {
  const row = handle.db
    .select({ id: financeTransactions.id, day: financeTransactions.day })
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.recurrenceId, recurrenceId),
        isNull(financeTransactions.deletedAt),
      ),
    )
    .orderBy(asc(financeTransactions.day))
    .get();
  if (row === undefined) {
    throw new Error('faltou o lançamento da ocorrência');
  }
  return row.id;
}
