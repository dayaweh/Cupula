import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { newId, travelExpenses, travelTrips, users } from '@cupula/db';
import type { FinanceCategory } from '@cupula/contracts';
import { DEFAULT_FINANCE_COLOR } from '@cupula/contracts';
import { formatDay } from '../calendar-time.ts';
import { userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';
import { ensureTravelCategories, travelCategoryId } from './finance-categories.ts';

let env: OpenVault;
let ctx: Ctx;
let services: Services;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  services = env.vault.services;
});

afterEach(cleanup);

const TIME_ZONE = 'America/Sao_Paulo';

function today(): string {
  return formatDay(env.clock.now(), TIME_ZONE);
}

function tree() {
  return services.financeCategories.list(ctx).items;
}

function flat() {
  return tree().flatMap((item) => [item, ...item.children]);
}

function named(kind: 'income' | 'expense', name: string): FinanceCategory {
  const found = tree().find((item) => item.kind === kind && item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return found;
}

function account(): { id: string } {
  return services.financeAccounts.create(ctx, {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: '2027-01-01',
    color: '#7f94a8',
  });
}

describe('árvore e semeadura', () => {
  it('o cofre novo nasce com o conjunto padrão, de um nível e idempotente', () => {
    const roots = tree();
    expect(roots.filter((item) => item.kind === 'expense').map((item) => item.name)).toEqual([
      'Moradia',
      'Alimentação',
      'Transporte',
      'Saúde',
      'Educação',
      'Lazer',
      'Assinaturas',
      'Compras',
      'Impostos e taxas',
      'Outros',
    ]);
    expect(roots.filter((item) => item.kind === 'income').map((item) => item.name)).toEqual([
      'Salário',
      'Renda extra',
      'Rendimentos',
      'Outros',
    ]);
    const food = named('expense', 'Alimentação');
    expect(food.children.map((child) => child.name)).toEqual(['Mercado', 'Restaurante']);
    for (const root of roots) {
      for (const child of root.children) {
        expect(child).toMatchObject({ parentId: root.id, kind: root.kind });
      }
    }

    const count = flat().length;
    expect(flat()).toHaveLength(count);
  });

  it('usuário que nunca teve categoria recebe a semeadura preguiçosa', async () => {
    const otherUser = newId();
    const handle = await rawHandle(env.dataDir);
    try {
      handle.db
        .insert(users)
        .values({
          id: otherUser,
          displayName: 'Outra pessoa',
          createdAt: env.clock.now(),
          updatedAt: env.clock.now(),
        })
        .run();
    } finally {
      handle.close();
    }
    const other = userCtx(otherUser, 'req-outro', env.clock.now);
    expect(services.financeCategories.list(other).items).toHaveLength(14);
    expect(services.financeCategories.list(other).items).toHaveLength(14);
  });

  it('quem apagou todas as categorias não recebe a lista de volta', () => {
    for (const root of tree()) {
      for (const child of root.children) {
        services.financeCategories.remove(ctx, child.id, null);
      }
      services.financeCategories.remove(ctx, root.id, null);
    }
    expect(tree()).toEqual([]);
    expect(tree()).toEqual([]);
  });

  it('filho do mesmo tipo é aceito; segundo nível e tipo trocado são recusados', () => {
    const travel = services.financeCategories.create(ctx, {
      name: 'Viagem',
      kind: 'expense',
      color: '#7f94a8',
    });
    const ticket = services.financeCategories.create(ctx, {
      name: 'Passagens',
      kind: 'expense',
      color: '#7f94a8',
      parentId: travel.id,
    });
    expect(ticket.parentId).toBe(travel.id);
    expect(
      tree()
        .find((item) => item.id === travel.id)
        ?.children.map((c) => c.id),
    ).toEqual([ticket.id]);
    expect(() =>
      services.financeCategories.create(ctx, {
        name: 'Neto',
        kind: 'expense',
        color: '#7f94a8',
        parentId: ticket.id,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      services.financeCategories.create(ctx, {
        name: 'Receita',
        kind: 'income',
        color: '#7fa88f',
        parentId: travel.id,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      services.financeCategories.update(ctx, travel.id, { parentId: named('expense', 'Lazer').id }),
    ).toThrow(ValidationError);
    expect(
      services.financeCategories.update(ctx, ticket.id, { parentId: null }).parentId,
    ).toBeNull();
  });
});

describe('apagar com lançamento e orçamento', () => {
  it('exige destino do mesmo tipo, move lançamentos e orçamentos e desfaz o conjunto', async () => {
    const bank = account();
    const source = services.financeCategories.create(ctx, {
      name: 'Mercado do mês',
      kind: 'expense',
      color: '#b8a172',
    });
    const target = named('expense', 'Outros');
    const expense = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 4_590,
      accountId: bank.id,
      categoryId: source.id,
      description: 'Compra',
    });

    const budgetId = newId();
    const handle = await rawHandle(env.dataDir);
    try {
      handle.sqlite
        .prepare(
          `insert into finance_budgets (id, user_id, created_at, updated_at, category_id, month, start_month, amount_cents)
           values (?, ?, ?, ?, ?, null, '2027-01', 80000)`,
        )
        .run(budgetId, ctx.userId, env.clock.now(), env.clock.now(), source.id);
    } finally {
      handle.close();
    }

    expect(() => {
      services.financeCategories.remove(ctx, source.id, null);
    }).toThrow(ConflictError);
    expect(() => {
      services.financeCategories.remove(ctx, source.id, named('income', 'Salário').id);
    }).toThrow(ValidationError);
    expect(() => {
      services.financeCategories.remove(ctx, source.id, newId());
    }).toThrow(NotFoundError);

    services.financeCategories.remove(ctx, source.id, target.id);
    expect(flat().map((item) => item.id)).not.toContain(source.id);
    expect(services.financeTransactions.get(ctx, expense.id).categoryId).toBe(target.id);

    const afterMove = await rawHandle(env.dataDir);
    try {
      const row = afterMove.sqlite
        .prepare('select category_id as categoryId from finance_budgets where id = ?')
        .get(budgetId);
      expect(row).toEqual({ categoryId: target.id });
    } finally {
      afterMove.close();
    }

    const entry = services.activity.list(ctx, { limit: 100, entityType: 'finance_category_delete' })
      .items[0];
    if (entry === undefined) {
      throw new Error('faltou entrada da exclusão');
    }
    services.activity.undo(ctx, entry.id);
    expect(flat().map((item) => item.id)).toContain(source.id);
    expect(services.financeTransactions.get(ctx, expense.id).categoryId).toBe(source.id);

    const afterUndo = await rawHandle(env.dataDir);
    try {
      const row = afterUndo.sqlite
        .prepare('select category_id as categoryId from finance_budgets where id = ?')
        .get(budgetId);
      expect(row).toEqual({ categoryId: source.id });
    } finally {
      afterUndo.close();
    }
  });

  it('recorrência acompanha a categoria no destino e a exclusão sem destino é recusada (SEG-5-06)', () => {
    const bank = account();
    const source = services.financeCategories.create(ctx, {
      name: 'Assinaturas da casa',
      kind: 'expense',
      color: '#9a8fb0',
    });
    const target = named('expense', 'Outros');
    const recurrence = services.financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 9_000,
      accountId: bank.id,
      categoryId: source.id,
      description: 'Streaming',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-01-05',
      remindDaysBefore: 2,
    });

    let message = '';
    try {
      services.financeCategories.remove(ctx, source.id, null);
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('recorrência');
    expect(() => {
      services.financeCategories.remove(ctx, source.id, null);
    }).toThrow(ConflictError);
    expect(flat().map((item) => item.id)).toContain(source.id);

    services.financeCategories.remove(ctx, source.id, target.id);
    expect(services.financeRecurrences.get(ctx, recurrence.id).categoryId).toBe(target.id);

    const entry = services.activity.list(ctx, { limit: 100, entityType: 'finance_category_delete' })
      .items[0];
    if (entry === undefined) {
      throw new Error('faltou entrada da exclusão');
    }
    services.activity.undo(ctx, entry.id);
    expect(flat().map((item) => item.id)).toContain(source.id);
    expect(services.financeRecurrences.get(ctx, recurrence.id).categoryId).toBe(source.id);

    services.financeCategories.remove(ctx, source.id, target.id);
    expect(services.financeRecurrences.materializeDue(ctx)).toMatchObject({ created: 1 });
    const planned = services.financeTransactions.list(ctx, {
      from: '2027-01-01',
      to: '2027-01-31',
      limit: 10,
    });
    expect(planned.items).toMatchObject([
      { recurrenceId: recurrence.id, categoryId: target.id, status: 'planned' },
    ]);
  });

  it('recusa a categoria além do teto de 200', () => {
    let total = flat().length;
    while (total < 200) {
      services.financeCategories.create(ctx, {
        name: `Extra ${String(total)}`,
        kind: 'expense',
        color: '#a0a0a0',
      });
      total += 1;
    }
    expect(() =>
      services.financeCategories.create(ctx, {
        name: 'Excedente',
        kind: 'expense',
        color: '#a0a0a0',
      }),
    ).toThrow(ConflictError);
  });

  it('reordenar grava uma entrada e o desfazer volta a ordem anterior', () => {
    const beforeRoots = tree().map((item) => item.id);
    const beforeFlat = flat().map((item) => item.id);
    const reversed = [...beforeRoots].reverse();
    expect(
      services.financeCategories.reorder(ctx, { ids: reversed }).items.map((i) => i.id),
    ).toEqual(reversed);
    expect([...flat().map((item) => item.id)].sort()).toEqual([...beforeFlat].sort());

    const entry = services.activity.list(ctx, { limit: 100, entityType: 'finance_category_order' })
      .items[0];
    if (entry === undefined) {
      throw new Error('faltou entrada da reordenação');
    }
    services.activity.undo(ctx, entry.id);
    expect(tree().map((item) => item.id)).toEqual(beforeRoots);
  });
});

describe('cor padr�o da categoria (2.3)', () => {
  it('usa a cor da �rea quando a entrada n�o traz uma', () => {
    const created = services.financeCategories.create(ctx, {
      name: 'Sem cor',
      kind: 'expense',
    });
    expect(created.color).toBe(DEFAULT_FINANCE_COLOR);
  });
});

describe('categoria "Viagem"', () => {
  it('semeia a mãe e as seis filhas por preguiça, sem duplicar', async () => {
    const handle = await rawHandle(env.dataDir);
    try {
      ensureTravelCategories(handle.db, ctx.userId, env.clock.now());
      ensureTravelCategories(handle.db, ctx.userId, env.clock.now());
    } finally {
      handle.close();
    }
    const roots = tree().filter((item) => item.name === 'Viagem');
    expect(roots).toHaveLength(1);
    const travel = roots[0];
    expect(travel?.kind).toBe('expense');
    expect(travel?.children.map((item) => item.name)).toEqual([
      'Transporte',
      'Hospedagem',
      'Alimentação',
      'Passeios',
      'Compras',
      'Outros',
    ]);
  });

  it('renomear a filha não duplica e renomear a mãe mantém a árvore', async () => {
    const handle = await rawHandle(env.dataDir);
    try {
      ensureTravelCategories(handle.db, ctx.userId, env.clock.now());
      const travel = tree().find((item) => item.name === 'Viagem');
      const transport = travel?.children.find((item) => item.name === 'Transporte');
      if (travel === undefined || transport === undefined) {
        throw new Error('faltaram as categorias de viagem');
      }
      services.financeCategories.update(ctx, transport.id, { name: 'Voos' });
      const again = travelCategoryId(handle.db, ctx.userId, 'transport', env.clock.now());
      expect(again).toBe(transport.id);

      services.financeCategories.update(ctx, travel.id, { name: 'Viagens' });
      const stay = travelCategoryId(handle.db, ctx.userId, 'stay', env.clock.now());
      expect(stay).toBe(travel.children.find((item) => item.name === 'Hospedagem')?.id);
    } finally {
      handle.close();
    }

    const roots = tree().filter((item) => item.kind === 'expense' && item.name === 'Viagens');
    expect(roots).toHaveLength(1);
    expect(roots[0]?.children.map((item) => item.name)).toEqual([
      'Voos',
      'Hospedagem',
      'Alimentação',
      'Passeios',
      'Compras',
      'Outros',
    ]);
  });

  it('mover lançamento de viagem para uma filha continua valendo com a mãe renomeada', async () => {
    const handle = await rawHandle(env.dataDir);
    ensureTravelCategories(handle.db, ctx.userId, env.clock.now());
    const travel = tree().find((item) => item.name === 'Viagem');
    const transport = travel?.children.find((item) => item.name === 'Transporte');
    const shopping = travel?.children.find((item) => item.name === 'Compras');
    if (travel === undefined || transport === undefined || shopping === undefined) {
      handle.close();
      throw new Error('faltaram as categorias de viagem');
    }
    services.financeCategories.update(ctx, travel.id, { name: 'Viagens' });
    const wallet = account();
    const now = env.clock.now();
    const tripId = newId();
    handle.db
      .insert(travelTrips)
      .values({
        id: tripId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: 'Lisboa e Porto 2027',
        status: 'planning',
        timeZone: TIME_ZONE,
        defaultAccountId: wallet.id,
        position: 0,
        revision: 1,
      })
      .run();
    const expenseId = newId();
    handle.db
      .insert(travelExpenses)
      .values({
        id: expenseId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        tripId,
        category: 'transport',
        description: 'Voo Lisboa',
        day: today(),
        amountMinor: 42_000,
        currency: 'EUR',
        rateScaled: 612_000_000,
        rateSource: 'api',
        rateDay: today(),
        brlCents: 257_040,
        accountId: wallet.id,
        paidByUserId: ctx.userId,
        revision: 1,
      })
      .run();
    const transactionId = services.financeTransactions.createTravelTransaction(ctx, {
      userId: ctx.userId,
      travelExpenseId: expenseId,
      day: today(),
      amountCents: 257_040,
      accountId: wallet.id,
      categoryId: transport.id,
      description: 'Voo Lisboa',
      note: 'Viagem: Lisboa e Porto 2027',
    });
    handle.db
      .update(travelExpenses)
      .set({ transactionId })
      .where(eq(travelExpenses.id, expenseId))
      .run();
    handle.close();

    services.financeCategories.remove(ctx, transport.id, shopping.id);
    expect(services.financeTransactions.get(ctx, transactionId).categoryId).toBe(shopping.id);
  });

  it('recusa mover lançamento de viagem para fora de "Viagem"', async () => {
    const handle = await rawHandle(env.dataDir);
    ensureTravelCategories(handle.db, ctx.userId, env.clock.now());
    const travel = tree().find((item) => item.name === 'Viagem');
    const transport = travel?.children.find((item) => item.name === 'Transporte');
    const shopping = travel?.children.find((item) => item.name === 'Compras');
    if (travel === undefined || transport === undefined || shopping === undefined) {
      handle.close();
      throw new Error('faltaram as categorias de viagem');
    }
    const wallet = account();
    const now = env.clock.now();
    const tripId = newId();
    handle.db
      .insert(travelTrips)
      .values({
        id: tripId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        name: 'Lisboa e Porto 2027',
        status: 'planning',
        timeZone: TIME_ZONE,
        defaultAccountId: wallet.id,
        position: 0,
        revision: 1,
      })
      .run();
    const expenseId = newId();
    handle.db
      .insert(travelExpenses)
      .values({
        id: expenseId,
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        tripId,
        category: 'transport',
        description: 'Voo Lisboa',
        day: today(),
        amountMinor: 42_000,
        currency: 'EUR',
        rateScaled: 612_000_000,
        rateSource: 'api',
        rateDay: today(),
        brlCents: 257_040,
        accountId: wallet.id,
        paidByUserId: ctx.userId,
        revision: 1,
      })
      .run();
    const transactionId = services.financeTransactions.createTravelTransaction(ctx, {
      userId: ctx.userId,
      travelExpenseId: expenseId,
      day: today(),
      amountCents: 257_040,
      accountId: wallet.id,
      categoryId: transport.id,
      description: 'Voo Lisboa',
      note: 'Viagem: Lisboa e Porto 2027',
    });
    handle.db
      .update(travelExpenses)
      .set({ transactionId })
      .where(eq(travelExpenses.id, expenseId))
      .run();
    handle.close();

    const leisure = tree().find((item) => item.kind === 'expense' && item.name === 'Lazer');
    if (leisure === undefined) {
      throw new Error('faltou Lazer');
    }
    expect(() => {
      services.financeCategories.remove(ctx, transport.id, leisure.id);
    }).toThrow(ConflictError);

    services.financeCategories.remove(ctx, transport.id, shopping.id);
    const moved = services.financeTransactions.get(ctx, transactionId);
    expect(moved.categoryId).toBe(shopping.id);
  });
});
