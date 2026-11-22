import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { financeTransactions, newId, settings, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { DEFAULT_TIME_ZONE, addDays, formatDay } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, InvalidStateError, NotFoundError, ValidationError } from '../errors.ts';
import type { TravelRateClient } from '../external/types.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createTravelMoneyService } from './travel-money.ts';
import type { TravelMoneyService } from './travel-money.ts';
import { createTravelReservationsService } from './travel-reservations.ts';
import type { TravelReservationsService } from './travel-reservations.ts';
import { createTravelTripsService } from './travel-trips.ts';
import type { TravelTripsService } from './travel-trips.ts';

class FakeRateClient implements TravelRateClient {
  dailyCalls: { pair: string; days: number }[] = [];
  dayCalls: { pair: string; day: string }[] = [];
  points: { day: string; rateScaled: number; source: 'awesomeapi' | 'frankfurter' }[] = [];

  daily(
    pair: string,
    days: number,
  ): Promise<{ day: string; rateScaled: number; source: 'awesomeapi' | 'frankfurter' }[]> {
    this.dailyCalls.push({ pair, days });
    return Promise.resolve(this.points);
  }

  on(
    pair: string,
    day: string,
  ): Promise<{ day: string; rateScaled: number; source: 'awesomeapi' | 'frankfurter' } | null> {
    this.dayCalls.push({ pair, day });
    return Promise.resolve(this.points.find((point) => point.day === day) ?? null);
  }
}

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly money: TravelMoneyService;
  readonly trips: TravelTripsService;
  readonly reservations: TravelReservationsService;
  readonly accounts: FinanceAccountsService;
  readonly categories: FinanceCategoriesService;
  readonly transactions: FinanceTransactionsService;
  readonly goals: GoalsService;
  readonly activity: ActivityService;
  readonly rates: FakeRateClient;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-dinheiro-teste')),
    filesKey: Buffer.alloc(32, 95),
    dbKey: Buffer.alloc(32, 96),
    logger: silentLogger,
    now: env.clock.now,
  });
  const rates = new FakeRateClient();
  const goals = createGoalsService(core);
  const money = createTravelMoneyService(core, { rates, goals });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    money,
    trips: createTravelTripsService(core),
    reservations: createTravelReservationsService(core, { money }),
    accounts: createFinanceAccountsService(core),
    categories: createFinanceCategoriesService(core),
    transactions: createFinanceTransactionsService(core),
    goals,
    activity: createActivityService(core),
    rates,
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function today(): string {
  return formatDay(fixture.env.clock.now(), DEFAULT_TIME_ZONE);
}

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra', fixture.env.clock.now);
}

function createAccount(name = 'Conta'): string {
  return fixture.accounts.create(fixture.ctx, {
    name,
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: today(),
  }).id;
}

function createTrip(accountId = createAccount()): string {
  return fixture.trips.create(fixture.ctx, {
    name: 'Lisboa e Porto 2027',
    defaultAccountId: accountId,
  }).id;
}

function financeList() {
  return fixture.transactions.list(fixture.ctx, {
    from: '2020-01-01',
    to: '2099-12-31',
    limit: 100,
  });
}

function activityOf(entityType: string, entityId: string): string {
  const page = fixture.activity.list(fixture.ctx, { limit: 50, entityType, entityId });
  const entry = page.items.find((item) => item.undoable);
  if (entry === undefined) {
    throw new Error('faltou a atividade');
  }
  return entry.id;
}

function setOnline(enabled: boolean): void {
  const now = fixture.env.clock.now();
  fixture.handle.db
    .insert(settings)
    .values({
      id: newId(),
      userId: fixture.ctx.userId,
      createdAt: now,
      updatedAt: now,
      key: 'online',
      valueJson: { enabled },
    })
    .run();
}

describe('cotação: cache, stale e recurso online', () => {
  it('busca a série uma vez, guarda por dia e não repete a chamada', async () => {
    fixture.rates.points = [{ day: today(), rateScaled: 612_000_000, source: 'awesomeapi' }];
    const first = await fixture.money.rates(fixture.ctx, { currency: 'EUR' });
    expect(first.rateScaled).toBe(612_000_000);
    expect(first.source).toBe('awesomeapi');
    expect(first.stale).toBe(false);
    expect(fixture.rates.dailyCalls).toEqual([{ pair: 'EUR-BRL', days: 30 }]);

    const second = await fixture.money.rates(fixture.ctx, { currency: 'EUR' });
    expect(second.rateScaled).toBe(612_000_000);
    expect(fixture.rates.dailyCalls).toHaveLength(1);
  });

  it('marca stale quando a cotação vem de outro dia', async () => {
    fixture.rates.points = [{ day: today(), rateScaled: 500_000_000, source: 'awesomeapi' }];
    const rate = await fixture.money.rates(fixture.ctx, {
      currency: 'EUR',
      day: addDays(today(), -2),
    });
    expect(rate.stale).toBe(true);
    expect(rate.rateScaled).toBe(500_000_000);
  });

  it('força nova coleta no refresh e aceita BRL sem rede', async () => {
    fixture.rates.points = [{ day: today(), rateScaled: 612_000_000, source: 'awesomeapi' }];
    await fixture.money.refreshRate(fixture.ctx, { currency: 'EUR' });
    await fixture.money.refreshRate(fixture.ctx, { currency: 'EUR' });
    expect(fixture.rates.dailyCalls).toHaveLength(2);

    const brl = await fixture.money.refreshRate(fixture.ctx, { currency: 'BRL' });
    expect(brl.rateScaled).toBe(100_000_000);
    expect(fixture.rates.dailyCalls).toHaveLength(2);
  });

  it('com recursos online desligados não chama a fonte e usa o cache guardado', async () => {
    fixture.rates.points = [{ day: today(), rateScaled: 612_000_000, source: 'awesomeapi' }];
    await fixture.money.rates(fixture.ctx, { currency: 'EUR' });
    fixture.rates.dailyCalls = [];
    setOnline(false);

    await expect(fixture.money.refreshRate(fixture.ctx, { currency: 'EUR' })).rejects.toThrow(
      InvalidStateError,
    );
    expect(fixture.rates.dailyCalls).toHaveLength(0);

    const cached = await fixture.money.rates(fixture.ctx, { currency: 'EUR' });
    expect(cached.rateScaled).toBe(612_000_000);

    const stale = await fixture.money.rates(fixture.ctx, {
      currency: 'EUR',
      day: addDays(today(), -3),
    });
    expect(stale.rateScaled).toBe(612_000_000);
    expect(stale.stale).toBe(true);

    await expect(fixture.money.rates(fixture.ctx, { currency: 'USD' })).rejects.toThrow(
      InvalidStateError,
    );
  });
});

describe('gasto: conversão, lançamento e taxa manual', () => {
  it('cria gasto em reais e o lançamento na categoria Viagem > Compras', async () => {
    const tripId = createTrip();
    const expense = await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'shopping',
      description: 'Souvenir',
      day: today(),
      amountMinor: 10_000,
      currency: 'BRL',
    });
    expect(expense.brlCents).toBe(10_000);
    expect(expense.rateScaled).toBe(100_000_000);
    expect(expense.rateSource).toBe('api');
    expect(expense.rateDay).toBe(today());
    expect(expense.paidByName).toBe('Você');
    expect(expense.transactionId).not.toBeNull();

    const transaction = financeList().items.find((item) => item.id === expense.transactionId);
    expect(transaction?.amountCents).toBe(10_000);
    expect(transaction?.note).toBe('Viagem: Lisboa e Porto 2027');
    const tree = fixture.categories.list(fixture.ctx).items;
    const travel = tree.find((item) => item.name === 'Viagem');
    const shopping = travel?.children.find((item) => item.name === 'Compras');
    expect(transaction?.categoryId).toBe(shopping?.id);
    expect(transaction?.travel?.tripName).toBe('Lisboa e Porto 2027');
    expect(transaction?.travelExpenseId).toBe(expense.id);
  });

  it('converte moeda estrangeira com a cotação do dia do gasto', async () => {
    fixture.rates.points = [{ day: today(), rateScaled: 612_000_000, source: 'awesomeapi' }];
    const tripId = createTrip();
    const expense = await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'food',
      description: 'Jantar',
      day: today(),
      amountMinor: 4_200,
      currency: 'EUR',
    });
    expect(expense.brlCents).toBe(25_704);
    expect(expense.rateScaled).toBe(612_000_000);
    expect(expense.rateSource).toBe('api');
    expect(expense.rateDay).toBe(today());
  });

  it('recusa dia futuro e moeda sem cotação pedindo a taxa manual', async () => {
    const tripId = createTrip();
    await expect(
      fixture.money.createExpense(fixture.ctx, tripId, {
        category: 'food',
        description: 'Amanhã',
        day: addDays(today(), 1),
        amountMinor: 100,
        currency: 'BRL',
      }),
    ).rejects.toThrow(ValidationError);

    fixture.rates.points = [];
    await expect(
      fixture.money.createExpense(fixture.ctx, tripId, {
        category: 'food',
        description: 'Sem cotação',
        day: today(),
        amountMinor: 100,
        currency: 'EUR',
      }),
    ).rejects.toThrow(InvalidStateError);
  });

  it('a taxa manual nunca é sobrescrita por edição nem por recarga', async () => {
    fixture.rates.points = [{ day: today(), rateScaled: 612_000_000, source: 'awesomeapi' }];
    const tripId = createTrip();
    const created = await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'tours',
      description: 'Ingresso',
      day: today(),
      amountMinor: 10_000,
      currency: 'EUR',
      rateScaled: 500_000_000,
    });
    expect(created.rateSource).toBe('manual');
    expect(created.brlCents).toBe(50_000);

    const edited = await fixture.money.updateExpense(fixture.ctx, tripId, created.id, 1, {
      description: 'Ingresso do museu',
    });
    expect(edited.rateSource).toBe('manual');
    expect(edited.rateScaled).toBe(500_000_000);
    expect(edited.brlCents).toBe(50_000);

    await fixture.money.rates(fixture.ctx, { currency: 'EUR' });
    const again = fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items[0];
    expect(again?.rateScaled).toBe(500_000_000);
    expect(again?.rateSource).toBe('manual');
  });

  it('corrigir a taxa recalcula o valor em reais e o lançamento', async () => {
    fixture.rates.points = [{ day: today(), rateScaled: 612_000_000, source: 'awesomeapi' }];
    const tripId = createTrip();
    const created = await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'food',
      description: 'Almoço',
      day: today(),
      amountMinor: 1_000,
      currency: 'EUR',
    });
    const corrected = fixture.money.manualRate(
      fixture.ctx,
      tripId,
      created.id,
      550_000_000,
      created.revision,
    );
    expect(corrected.rateSource).toBe('manual');
    expect(corrected.brlCents).toBe(5_500);
    const transaction = financeList().items.find((item) => item.id === corrected.transactionId);
    expect(transaction?.amountCents).toBe(5_500);
  });

  it('desfazer a criação apaga gasto e lançamento; desfazer a exclusão devolve os dois', async () => {
    const tripId = createTrip();
    const created = await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'other',
      description: 'Passeio',
      day: today(),
      amountMinor: 2_000,
      currency: 'BRL',
    });
    fixture.activity.undo(fixture.ctx, activityOf('travel_expense', created.id));
    expect(fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items).toHaveLength(0);
    expect(financeList().items).toHaveLength(0);

    const recreated = await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'other',
      description: 'Passeio',
      day: today(),
      amountMinor: 2_000,
      currency: 'BRL',
    });
    fixture.money.removeExpense(fixture.ctx, tripId, recreated.id);
    expect(fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items).toHaveLength(0);

    fixture.activity.undo(fixture.ctx, activityOf('travel_expense_delete', recreated.id));
    const restored = fixture.money.listExpenses(fixture.ctx, tripId, { limit: 100 }).items[0];
    expect(restored?.id).toBe(recreated.id);
    expect(restored?.transactionId).toBe(recreated.transactionId);
    expect(
      financeList().items.filter((item) => item.travelExpenseId === recreated.id),
    ).toHaveLength(1);
  });

  it('recria o lançamento que sumiu por fora e recusa quando ele existe', async () => {
    const tripId = createTrip();
    const created = await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'shopping',
      description: 'Livro',
      day: today(),
      amountMinor: 3_000,
      currency: 'BRL',
    });
    expect(() => fixture.money.recreateTransaction(fixture.ctx, tripId, created.id)).toThrow(
      ConflictError,
    );

    fixture.handle.db
      .update(financeTransactions)
      .set({ deletedAt: fixture.env.clock.now() })
      .where(eq(financeTransactions.id, created.transactionId ?? ''))
      .run();

    const recreated = fixture.money.recreateTransaction(fixture.ctx, tripId, created.id);
    expect(recreated.transactionId).not.toBe(created.transactionId);
    const live = financeList().items.filter((item) => item.travelExpenseId === created.id);
    expect(live).toHaveLength(1);
    expect(live[0]?.id).toBe(recreated.transactionId);
  });

  it('gasto de outro dono responde 404', async () => {
    const tripId = createTrip();
    await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'other',
      description: 'Café',
      day: today(),
      amountMinor: 500,
      currency: 'BRL',
    });
    await expect(
      fixture.money.createExpense(syntheticUser('Outra pessoa'), tripId, {
        category: 'other',
        description: 'Café',
        day: today(),
        amountMinor: 500,
        currency: 'BRL',
      }),
    ).rejects.toThrow();
  });

  it('recusa conta arquivada e conta de outro dono', async () => {
    const accountId = createAccount('Arquivada');
    const tripId = createTrip(accountId);
    fixture.accounts.archive(fixture.ctx, accountId);
    await expect(
      fixture.money.createExpense(fixture.ctx, tripId, {
        category: 'other',
        description: 'Café',
        day: today(),
        amountMinor: 500,
        currency: 'BRL',
      }),
    ).rejects.toThrow(ConflictError);

    const other = syntheticUser('Outra pessoa');
    const otherAccount = fixture.accounts.create(other, {
      name: 'Conta alheia',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: today(),
    });
    await expect(
      fixture.money.createExpense(fixture.ctx, tripId, {
        category: 'other',
        description: 'Café',
        day: today(),
        amountMinor: 500,
        currency: 'BRL',
        accountId: otherAccount.id,
      }),
    ).rejects.toThrow(NotFoundError);
  });
});

describe('orçamento: planejado, previsto, realizado e meta', () => {
  it('soma planejado, previsto e realizado e mostra quem pagou', async () => {
    fixture.rates.points = [{ day: today(), rateScaled: 612_000_000, source: 'awesomeapi' }];
    await fixture.money.rates(fixture.ctx, { currency: 'EUR' });
    const accountId = createAccount();
    const tripId = createTrip(accountId);
    fixture.money.setTotal(fixture.ctx, tripId, 500_000);
    fixture.money.setBudget(fixture.ctx, tripId, 'transport', 120_000);
    fixture.money.setBudget(fixture.ctx, tripId, 'food', 50_000);

    await fixture.money.createExpense(fixture.ctx, tripId, {
      category: 'transport',
      description: 'Táxi',
      day: today(),
      amountMinor: 30_000,
      currency: 'BRL',
    });

    const startAt = Date.UTC(2027, 2, 3, 12, 0);
    fixture.reservations.create(fixture.ctx, tripId, {
      type: 'stay',
      title: 'Hotel',
      startAt,
      endAt: startAt + 48 * 60 * 60_000,
      timeZone: 'UTC',
      amountMinor: 10_000,
      currency: 'EUR',
    });

    const budget = fixture.money.budget(fixture.ctx, tripId);
    expect(budget.totalCents).toBe(500_000);
    expect(budget.plannedCents).toBe(170_000);
    expect(budget.realizedCents).toBe(30_000);
    expect(budget.predictedCents).toBe(61_200);
    const transport = budget.categories.find((line) => line.category === 'transport');
    expect(transport).toMatchObject({
      plannedCents: 120_000,
      predictedCents: 0,
      realizedCents: 30_000,
    });
    const stay = budget.categories.find((line) => line.category === 'stay');
    expect(stay?.predictedCents).toBe(61_200);
    expect(budget.payers).toEqual([{ userId: fixture.ctx.userId, name: 'Você', brlCents: 30_000 }]);
    expect(budget.goal).toBeNull();
  });

  it('liga a meta da fase 5 ao orçamento', () => {
    const accountId = createAccount();
    const tripId = createTrip(accountId);
    const goal = fixture.goals.create(fixture.ctx, {
      title: 'Viagem',
      kind: 'numeric',
      source: 'finance',
      financeMetric: 'balance',
      financeAccountIds: [accountId],
      startValue: 0,
      targetValue: 1_000_000,
      startDay: today(),
    });
    fixture.trips.setGoal(fixture.ctx, tripId, goal.id);
    const budget = fixture.money.budget(fixture.ctx, tripId);
    expect(budget.goal?.id).toBe(goal.id);
    expect(budget.goal?.title).toBe('Viagem');
    expect(budget.goal?.targetValue).toBe(1_000_000);
  });

  it('planejado não pode ser negativo e o teto é por categoria', () => {
    const tripId = createTrip();
    expect(() => fixture.money.setTotal(fixture.ctx, tripId, -1)).toThrow(ValidationError);
    expect(() => fixture.money.setBudget(fixture.ctx, tripId, 'other', -1)).toThrow(
      ValidationError,
    );
    const budget = fixture.money.setBudget(fixture.ctx, tripId, 'other', 1_000);
    expect(budget.categories.find((line) => line.category === 'other')?.plannedCents).toBe(1_000);
  });
});
