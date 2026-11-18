import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import path from 'node:path';
import { LIMITS, MONEY_MAX_CENTS } from '@cupula/contracts';
import { newId } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, formatDay } from '../calendar-time.ts';
import { addMonths } from '../finance/months.ts';
import { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { fileHasLiveReference } from './file-refs.ts';
import { SUM_OVERFLOW_MESSAGE } from '../finance/money.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { Services } from './index.ts';

/**
 * Lançamentos (contrato da fase 5, seções 2.1, 2.3, 2.4, 4.3, 6.2 e 6.4): status padrão,
 * fatura calculada, parcelas, pagamento de fatura, cursor estável, filtros, tags, anexos,
 * tetos, 404/409 e desfazer do conjunto.
 */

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

function currentMonth(): string {
  return today().slice(0, 7);
}

function previousMonth(): string {
  return addMonths(currentMonth(), -1);
}

function nextMonth(): string {
  return addMonths(currentMonth(), 1);
}

function category(kind: 'income' | 'expense', name: string): { id: string } {
  const found = services.financeCategories
    .list(ctx)
    .items.flatMap((item) => [item, ...item.children])
    .find((item) => item.kind === kind && item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return { id: found.id };
}

function bank(): { id: string } {
  return services.financeAccounts.create(ctx, {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents: 100_000,
    openingDay: '2020-01-01',
    color: '#7f94a8',
  });
}

function wallet(): { id: string } {
  return services.financeAccounts.create(ctx, {
    name: 'Carteira',
    kind: 'cash',
    openingBalanceCents: 0,
    openingDay: '2020-01-01',
    color: '#b8a172',
  });
}

function card(): { id: string } {
  return services.financeAccounts.create(ctx, {
    name: 'Visa',
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: '2020-01-01',
    closingDay: 3,
    dueDay: 10,
    creditLimitCents: 500_000,
    color: '#8f9eb0',
  });
}

function listAll(accountId?: string) {
  return services.financeTransactions.list(ctx, {
    from: '2020-01-01',
    to: '2099-12-31',
    limit: 100,
    ...(accountId === undefined ? {} : { accountId }),
  }).items;
}

function parcelsOf(groupId: string) {
  return listAll()
    .filter((item) => item.installmentGroupId === groupId)
    .sort((left, right) => (left.installmentIndex ?? 0) - (right.installmentIndex ?? 0));
}

describe('status padrão e fatura', () => {
  it('previsto no futuro, efetivado no hoje e mês de fatura calculado', () => {
    const account = bank();
    const visa = card();
    const expense = category('expense', 'Compras');

    const past = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: addDays(today(), -2),
      amountCents: 1_000,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Passado',
    });
    const future = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: addDays(today(), 5),
      amountCents: 2_000,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Futuro',
    });
    expect(past.status).toBe('cleared');
    expect(future.status).toBe('planned');

    const beforeClosing = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${previousMonth()}-02`,
      amountCents: 3_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Antes do fechamento',
    });
    const afterClosing = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${previousMonth()}-04`,
      amountCents: 4_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Depois do fechamento',
    });
    expect(beforeClosing.statementMonth).toBe(previousMonth());
    expect(afterClosing.statementMonth).toBe(currentMonth());
    expect(beforeClosing.status).toBe('cleared');
  });
});

describe('parcelas no cartão', () => {
  it('3× divide igual e 10× põe o resto de centavos na primeira, um mês por fatura', () => {
    const visa = card();
    const expense = category('expense', 'Compras');
    const purchase = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${previousMonth()}-04`,
      amountCents: 60_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Compra parcelada',
      installmentCount: 3,
    });
    const group = purchase.installmentGroupId;
    if (group === null) {
      throw new Error('faltou o grupo de parcelas');
    }
    const three = parcelsOf(group);
    expect(three.map((item) => item.amountCents)).toEqual([20_000, 20_000, 20_000]);
    expect(three.map((item) => item.installmentIndex)).toEqual([1, 2, 3]);
    expect(three.every((item) => item.installmentCount === 3)).toBe(true);
    expect(three.every((item) => item.status === 'cleared')).toBe(true);
    expect(three.map((item) => item.statementMonth)).toEqual([
      currentMonth(),
      nextMonth(),
      addMonths(currentMonth(), 2),
    ]);
    // A dívida do cartão conta todas as parcelas desde a compra (2.4).
    expect(services.financeAccounts.get(ctx, visa.id).debtCents).toBe(60_000);

    const odd = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${previousMonth()}-04`,
      amountCents: 100_003,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Compra de dez',
      installmentCount: 10,
    });
    const ten = parcelsOf(odd.installmentGroupId ?? '');
    expect(ten).toHaveLength(10);
    expect(ten.map((item) => item.amountCents)).toEqual([
      10_003, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000, 10_000,
    ]);
    expect(ten.reduce((sum, item) => sum + item.amountCents, 0)).toBe(100_003);

    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: today(),
        amountCents: 1_000,
        accountId: visa.id,
        categoryId: expense.id,
        description: 'Muitas',
        installmentCount: 49,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: today(),
        amountCents: 1_000,
        accountId: bank().id,
        categoryId: expense.id,
        description: 'Fora do cartão',
        installmentCount: 3,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'income',
        day: today(),
        amountCents: 1_000,
        accountId: visa.id,
        categoryId: category('income', 'Salário').id,
        description: 'Receita parcelada',
        installmentCount: 3,
      }),
    ).toThrow(ValidationError);
  });

  it('editar e apagar "esta e as seguintes" atinge a parcela e as posteriores, com desfazer', () => {
    const visa = card();
    const expense = category('expense', 'Compras');
    const purchase = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${previousMonth()}-04`,
      amountCents: 30_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Três vezes',
      installmentCount: 3,
    });
    const group = purchase.installmentGroupId ?? '';
    const [, second] = parcelsOf(group);
    if (second === undefined) {
      throw new Error('faltou a segunda parcela');
    }

    expect(() =>
      services.financeTransactions.update(
        ctx,
        second.id,
        { baseRevision: second.revision + 9, amountCents: 15_000 },
        'following',
      ),
    ).toThrow(ConflictError);

    services.financeTransactions.update(
      ctx,
      second.id,
      { baseRevision: second.revision, amountCents: 15_000 },
      'following',
    );
    expect(parcelsOf(group).map((item) => item.amountCents)).toEqual([10_000, 15_000, 15_000]);

    const editUndo = services.activity
      .list(ctx, { limit: 100, entityType: 'finance_transaction_edit' })
      .items.find((entry) => entry.action === 'update');
    if (editUndo === undefined) {
      throw new Error('faltou entrada da edição');
    }
    services.activity.undo(ctx, editUndo.id);
    expect(parcelsOf(group).map((item) => item.amountCents)).toEqual([10_000, 10_000, 10_000]);

    const fresh = parcelsOf(group)[1];
    if (fresh === undefined) {
      throw new Error('faltou a segunda parcela');
    }
    services.financeTransactions.remove(ctx, fresh.id, 'following');
    expect(parcelsOf(group)).toHaveLength(1);

    const deleteUndo = services.activity
      .list(ctx, { limit: 100, entityType: 'finance_transaction_edit' })
      .items.find((entry) => entry.action === 'delete');
    if (deleteUndo === undefined) {
      throw new Error('faltou entrada da exclusão');
    }
    services.activity.undo(ctx, deleteUndo.id);
    expect(parcelsOf(group)).toHaveLength(3);
    expect(parcelsOf(group).map((item) => item.amountCents)).toEqual([10_000, 10_000, 10_000]);
  });

  it('mudar o dia em "esta e as próximas" mantém uma fatura por parcela (REV-5-04)', () => {
    const visa = card();
    const expense = category('expense', 'Compras');
    // Compra em 04/01 num cartão que fecha dia 3: faturas de fev, mar e abr.
    const purchase = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2026-01-04',
      amountCents: 30_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Três vezes',
      installmentCount: 3,
    });
    const group = purchase.installmentGroupId ?? '';
    expect(parcelsOf(group).map((item) => item.statementMonth)).toEqual([
      '2026-02',
      '2026-03',
      '2026-04',
    ]);

    const [, second] = parcelsOf(group);
    if (second === undefined) {
      throw new Error('faltou a segunda parcela');
    }
    services.financeTransactions.update(
      ctx,
      second.id,
      { baseRevision: second.revision, day: '2026-03-04' },
      'following',
    );

    // A parcela-alvo recebe o dia escolhido e as seguintes mantêm o deslocamento de mês:
    // cada uma continua na sua fatura, em vez de todas caírem na mesma.
    const after = parcelsOf(group);
    expect(after.map((item) => item.day)).toEqual(['2026-01-04', '2026-03-04', '2026-04-04']);
    expect(after.map((item) => item.statementMonth)).toEqual(['2026-02', '2026-04', '2026-05']);
    expect(after.map((item) => item.amountCents)).toEqual([10_000, 10_000, 10_000]);
  });

  it('o dia deslocado das seguintes cai no último dia real do mês (REV-5-04)', () => {
    const visa = card();
    const expense = category('expense', 'Compras');
    const purchase = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2026-01-31',
      amountCents: 20_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Fim do mês',
      installmentCount: 2,
    });
    const group = purchase.installmentGroupId ?? '';
    const [first] = parcelsOf(group);
    if (first === undefined) {
      throw new Error('faltou a primeira parcela');
    }
    services.financeTransactions.update(
      ctx,
      first.id,
      { baseRevision: first.revision, day: '2026-03-31' },
      'following',
    );
    const after = parcelsOf(group);
    // 31/03 mais um mês é 30/04, nunca 31/04.
    expect(after.map((item) => item.day)).toEqual(['2026-03-31', '2026-04-30']);
    expect(after.map((item) => item.statementMonth)).toEqual(['2026-04', '2026-05']);
  });
});

describe('fatura e pagamento', () => {
  it('mostra total, datas e estado; pagar parcial e total muda o estado', () => {
    const account = bank();
    const visa = card();
    const expense = category('expense', 'Compras');

    // Compra depois do fechamento cai na fatura do mês seguinte (aberta hoje).
    const first = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${currentMonth()}-04`,
      amountCents: 60_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Compra',
    });
    const open = services.financeTransactions.statement(ctx, visa.id, nextMonth());
    expect(open).toMatchObject({
      month: nextMonth(),
      closingDate: `${nextMonth()}-03`,
      dueDate: `${nextMonth()}-10`,
      totalCents: 60_000,
      paidCents: 0,
      state: 'open',
    });
    expect(open.items).toMatchObject([
      { transactionId: first.id, amountCents: 60_000, installmentIndex: null },
    ]);

    const partial = services.financeTransactions.payStatement(
      ctx,
      visa.id,
      nextMonth(),
      account.id,
      20_000,
      today(),
    );
    expect(partial.transaction).toMatchObject({
      kind: 'transfer',
      accountId: account.id,
      transferAccountId: visa.id,
      statementMonth: nextMonth(),
      status: 'cleared',
    });
    expect(partial.statement).toMatchObject({ paidCents: 20_000, state: 'partial' });

    const full = services.financeTransactions.payStatement(
      ctx,
      visa.id,
      nextMonth(),
      account.id,
      40_000,
      today(),
    );
    expect(full.statement).toMatchObject({ paidCents: 60_000, state: 'paid' });

    // Fatura atrasada: vencimento no dia 10 do mês corrente já passou.
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${currentMonth()}-02`,
      amountCents: 10_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Compra antiga',
    });
    expect(services.financeTransactions.statement(ctx, visa.id, currentMonth())).toMatchObject({
      totalCents: 10_000,
      paidCents: 0,
      state: 'overdue',
    });
    const paid = services.financeTransactions.payStatement(
      ctx,
      visa.id,
      currentMonth(),
      account.id,
      10_000,
      today(),
    );
    expect(paid.statement).toMatchObject({ paidCents: 10_000, state: 'paid' });

    expect(() =>
      services.financeTransactions.payStatement(ctx, visa.id, nextMonth(), visa.id, 100, today()),
    ).toThrow(ValidationError);
    expect(() => services.financeTransactions.statement(ctx, account.id, currentMonth())).toThrow(
      ValidationError,
    );
    expect(() =>
      services.financeTransactions.statements(
        ctx,
        visa.id,
        currentMonth(),
        addMonths(currentMonth(), 24),
      ),
    ).toThrow(ValidationError);
    expect(
      services.financeTransactions.statements(ctx, visa.id, nextMonth(), nextMonth()).items,
    ).toHaveLength(1);
  });

  it('mover a compra de fatura é edição explícita', () => {
    const visa = card();
    const expense = category('expense', 'Compras');
    const purchase = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${previousMonth()}-04`,
      amountCents: 5_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Compra',
    });
    expect(purchase.statementMonth).toBe(currentMonth());
    const moved = services.financeTransactions.update(
      ctx,
      purchase.id,
      { baseRevision: purchase.revision, statementMonth: nextMonth() },
      'one',
    );
    expect(moved.statementMonth).toBe(nextMonth());
    expect(services.financeTransactions.statement(ctx, visa.id, currentMonth()).totalCents).toBe(0);
    expect(services.financeTransactions.statement(ctx, visa.id, nextMonth()).totalCents).toBe(
      5_000,
    );
  });

  it('estorno como receita no cartão abate o total da fatura (REV-5-22)', () => {
    const visa = card();
    const expense = category('expense', 'Compras');
    const income = category('income', 'Renda extra');
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${currentMonth()}-04`,
      amountCents: 10_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Compra estornada em parte',
    });
    services.financeTransactions.create(ctx, {
      kind: 'income',
      day: `${currentMonth()}-04`,
      amountCents: 3_000,
      accountId: visa.id,
      categoryId: income.id,
      description: 'Estorno',
    });

    const statement = services.financeTransactions.statement(ctx, visa.id, nextMonth());
    expect(statement).toMatchObject({ totalCents: 7_000, paidCents: 0, state: 'open' });
    // O item é a compra bruta; o estorno entra no total líquido.
    expect(statement.items.map((item) => item.amountCents)).toEqual([10_000]);

    const paid = services.financeTransactions.payStatement(
      ctx,
      visa.id,
      nextMonth(),
      bank().id,
      7_000,
      today(),
    );
    expect(paid.statement).toMatchObject({ totalCents: 7_000, paidCents: 7_000, state: 'paid' });
  });

  it('estorno maior que as compras zera o total em vez de virar crédito negativo (REV-5-22)', () => {
    const visa = card();
    const expense = category('expense', 'Compras');
    const income = category('income', 'Renda extra');
    const month = addMonths(currentMonth(), 3);
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${month}-02`,
      amountCents: 2_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Compra pequena',
    });
    services.financeTransactions.create(ctx, {
      kind: 'income',
      day: `${month}-02`,
      amountCents: 5_000,
      accountId: visa.id,
      categoryId: income.id,
      description: 'Estorno maior',
    });
    const statement = services.financeTransactions.statement(ctx, visa.id, month);
    expect(statement).toMatchObject({ totalCents: 0, paidCents: 0 });
    expect(statement.totalCents).toBeGreaterThanOrEqual(0);
  });

  it('recusa pagar acima do que falta e não deixa dois cliques pagarem duas vezes (SEG-5-05)', () => {
    const account = bank();
    const visa = card();
    const expense = category('expense', 'Compras');
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: `${currentMonth()}-04`,
      amountCents: 10_000,
      accountId: visa.id,
      categoryId: expense.id,
      description: 'Compra de dez mil',
    });

    // Pagamento parcial continua permitido, duas vezes.
    services.financeTransactions.payStatement(
      ctx,
      visa.id,
      nextMonth(),
      account.id,
      4_000,
      today(),
    );
    services.financeTransactions.payStatement(
      ctx,
      visa.id,
      nextMonth(),
      account.id,
      4_000,
      today(),
    );
    // O terceiro clique passaria dos dez mil (8 000 + 3 000).
    expect(() =>
      services.financeTransactions.payStatement(
        ctx,
        visa.id,
        nextMonth(),
        account.id,
        3_000,
        today(),
      ),
    ).toThrow(ConflictError);
    const current = services.financeTransactions.statement(ctx, visa.id, nextMonth());
    expect(current).toMatchObject({ totalCents: 10_000, paidCents: 8_000, state: 'partial' });

    // Pagar o que falta fecha a fatura; o clique seguinte é recusado e não cria transferência.
    services.financeTransactions.payStatement(
      ctx,
      visa.id,
      nextMonth(),
      account.id,
      2_000,
      today(),
    );
    expect(() =>
      services.financeTransactions.payStatement(
        ctx,
        visa.id,
        nextMonth(),
        account.id,
        100,
        today(),
      ),
    ).toThrow(ConflictError);
    expect(services.financeTransactions.statement(ctx, visa.id, nextMonth())).toMatchObject({
      totalCents: 10_000,
      paidCents: 10_000,
      state: 'paid',
    });
    expect(
      listAll(account.id).filter((item) => item.description === 'Pagamento da fatura'),
    ).toHaveLength(3);
  });
});

describe('lista, filtros e cursor', () => {
  it('pagina com cursor estável mesmo com o mesmo dia e a mesma criação', () => {
    const account = bank();
    const expense = category('expense', 'Outros');
    const created = Array.from({ length: 5 }, (_, index) =>
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: today(),
        amountCents: 100 + index,
        accountId: account.id,
        categoryId: expense.id,
        description: `Item ${index}`,
      }),
    );
    const seen: string[] = [];
    let cursor: string | undefined;
    for (;;) {
      const page = services.financeTransactions.list(ctx, {
        from: '2020-01-01',
        to: '2099-12-31',
        limit: 2,
        ...(cursor === undefined ? {} : { cursor }),
      });
      seen.push(...page.items.map((item) => item.id));
      if (page.nextCursor === null) {
        break;
      }
      cursor = page.nextCursor;
    }
    expect(seen).toHaveLength(created.length);
    expect(new Set(seen).size).toBe(created.length);
    expect([...seen].sort()).toEqual(created.map((item) => item.id).sort());
    expect(() =>
      services.financeTransactions.list(ctx, {
        from: '2020-01-01',
        to: '2099-12-31',
        limit: 2,
        cursor: 'lixo',
      }),
    ).toThrow(ValidationError);
  });

  it('filtra por conta (as duas pontas da transferência), categoria, tipo, status, texto, tag e data', () => {
    const account = bank();
    const cash = wallet();
    const expense = category('expense', 'Outros');
    const income = category('income', 'Salário');
    const tag = services.tags.create(ctx, { name: 'Viagem' });

    const lunch = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 2_500,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Café 100%',
      note: 'com a equipe',
      tagIds: [tag.id],
    });
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 3_000,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Café 100 reais',
    });
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: addDays(today(), 7),
      amountCents: 4_000,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Futuro',
    });
    services.financeTransactions.create(ctx, {
      kind: 'income',
      day: today(),
      amountCents: 90_000,
      accountId: account.id,
      categoryId: income.id,
      description: 'Salário',
    });
    services.financeTransactions.create(ctx, {
      kind: 'transfer',
      day: today(),
      amountCents: 10_000,
      accountId: account.id,
      transferAccountId: cash.id,
      description: 'Saque',
    });

    const query = (extra: Record<string, unknown>) =>
      services.financeTransactions.list(ctx, {
        from: '2020-01-01',
        to: '2099-12-31',
        limit: 100,
        ...extra,
      }).items;

    expect(query({ accountId: cash.id })).toMatchObject([{ kind: 'transfer' }]);
    expect(query({ categoryId: expense.id })).toHaveLength(3);
    expect(query({ kind: 'income' }).map((item) => item.description)).toEqual(['Salário']);
    expect(query({ status: 'planned' }).map((item) => item.description)).toEqual(['Futuro']);
    // `%` e `_` são texto, não curinga.
    expect(query({ q: '100%' }).map((item) => item.id)).toEqual([lunch.id]);
    expect(query({ q: 'equipe' }).map((item) => item.id)).toEqual([lunch.id]);
    expect(query({ tagId: tag.id }).map((item) => item.id)).toEqual([lunch.id]);
    expect(query({ from: addDays(today(), 1), to: '2099-12-31' })).toHaveLength(1);
    expect(query({ to: addDays(today(), -1) })).toEqual([]);
  });
});

describe('tags, anexos e desfazer', () => {
  it('conta anexos, mantém a referência do arquivo viva e solta ao apagar', async () => {
    const account = bank();
    const expense = category('expense', 'Outros');
    const tag = services.tags.create(ctx, { name: 'Comprovante' });
    const transaction = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 4_590,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Mercado',
      tagIds: [tag.id],
    });
    expect(services.financeTransactions.get(ctx, transaction.id).tagIds).toEqual([tag.id]);

    const fileId = newId();
    const attachmentId = newId();
    const handle = await rawHandle(env.dataDir);
    try {
      handle.sqlite
        .prepare(
          `insert into files (id, user_id, created_at, updated_at, storage_key, sha256, mime, size, original_name)
           values (?, ?, ?, ?, ?, ?, 'image/jpeg', 10, 'cupom.jpg')`,
        )
        .run(fileId, ctx.userId, env.clock.now(), env.clock.now(), fileId, 'a'.repeat(64));
      handle.sqlite
        .prepare(
          `insert into attachments (id, user_id, created_at, updated_at, file_id, entity_type, entity_id, position)
           values (?, ?, ?, ?, ?, 'finance_transaction', ?, 0)`,
        )
        .run(attachmentId, ctx.userId, env.clock.now(), env.clock.now(), fileId, transaction.id);
      expect(fileHasLiveReference(handle.db, fileId)).toBe(true);
    } finally {
      handle.close();
    }
    expect(services.financeTransactions.get(ctx, transaction.id).attachmentCount).toBe(1);

    services.financeTransactions.remove(ctx, transaction.id, 'one');
    const afterDelete = await rawHandle(env.dataDir);
    try {
      expect(fileHasLiveReference(afterDelete.db, fileId)).toBe(false);
    } finally {
      afterDelete.close();
    }

    // Desfazer a exclusão devolve o lançamento, a tag e o anexo.
    const entry = services.activity
      .list(ctx, { limit: 100, entityType: 'finance_transaction_edit' })
      .items.find((item) => item.action === 'delete');
    if (entry === undefined) {
      throw new Error('faltou entrada da exclusão');
    }
    services.activity.undo(ctx, entry.id);
    const restored = services.financeTransactions.get(ctx, transaction.id);
    expect(restored.tagIds).toEqual([tag.id]);
    expect(restored.attachmentCount).toBe(1);

    const afterUndo = await rawHandle(env.dataDir);
    try {
      expect(fileHasLiveReference(afterUndo.db, fileId)).toBe(true);
    } finally {
      afterUndo.close();
    }
  });

  it('desfazer a criação apaga o lançamento e as tags', () => {
    const account = bank();
    const expense = category('expense', 'Outros');
    const tag = services.tags.create(ctx, { name: 'Rascunho' });
    const transaction = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 1_000,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Errado',
      tagIds: [tag.id],
    });
    const entry = services.activity
      .list(ctx, { limit: 100, entityType: 'finance_transaction_edit' })
      .items.find((item) => item.action === 'create');
    if (entry === undefined) {
      throw new Error('faltou entrada da criação');
    }
    services.activity.undo(ctx, entry.id);
    expect(() => services.financeTransactions.get(ctx, transaction.id)).toThrow(NotFoundError);
    expect(listAll()).toEqual([]);
    // O índice de busca também esquece o lançamento que o desfazer apagou.
    expect(services.search.query(ctx, { q: 'errado', limit: 10 }).items).toEqual([]);
  });

  it('efetivar previsto com valor novo é idempotente depois', () => {
    const account = bank();
    const expense = category('expense', 'Outros');
    const planned = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: addDays(today(), 3),
      amountCents: 5_000,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Conta de luz',
    });
    expect(planned.status).toBe('planned');
    const cleared = services.financeTransactions.clear(ctx, planned.id, { amountCents: 5_230 });
    expect(cleared).toMatchObject({ status: 'cleared', amountCents: 5_230 });

    const count = services.activity.list(ctx, {
      limit: 100,
      entityType: 'finance_transaction_edit',
    }).items.length;
    expect(services.financeTransactions.clear(ctx, planned.id, {}).amountCents).toBe(5_230);
    expect(
      services.activity.list(ctx, { limit: 100, entityType: 'finance_transaction_edit' }).items,
    ).toHaveLength(count);
    // O dia continua no futuro: o saldo só muda quando o dia chega; o dono pode editar a data.
    expect(services.financeAccounts.get(ctx, account.id).balanceCents).toBe(100_000);
  });
});

describe('teto, referências e conflito', () => {
  it('recusa valor fora do teto, ajuste zero, transferência para a mesma conta e conta alheia', async () => {
    const account = bank();
    const expense = category('expense', 'Outros');
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: today(),
        amountCents: MONEY_MAX_CENTS + 1,
        accountId: account.id,
        categoryId: expense.id,
        description: 'Acima',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'adjustment',
        day: today(),
        amountCents: 0,
        accountId: account.id,
        description: 'Zero',
      }),
    ).toThrow(ValidationError);
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'transfer',
        day: today(),
        amountCents: 100,
        accountId: account.id,
        transferAccountId: account.id,
        description: 'Mesma',
      }),
    ).toThrow(ValidationError);
    expect(() => services.financeTransactions.get(ctx, newId())).toThrow(NotFoundError);

    // Referência de outro usuário é 404 (conta, categoria, tag e nota).
    const otherUser = newId();
    const handle = await rawHandle(env.dataDir);
    try {
      handle.sqlite
        .prepare(
          `insert into users (id, display_name, created_at, updated_at)
           values (?, 'Outra pessoa', ?, ?)`,
        )
        .run(otherUser, env.clock.now(), env.clock.now());
      handle.sqlite
        .prepare(
          `insert into finance_accounts (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day, color, position, revision)
           values (?, ?, ?, ?, 'Alheia', 'checking', 0, '2027-01-01', '#7f94a8', 0, 1)`,
        )
        .run(newId(), otherUser, env.clock.now(), env.clock.now());
      handle.sqlite
        .prepare(
          `insert into finance_categories (id, user_id, created_at, updated_at, name, kind, color, position)
           values (?, ?, ?, ?, 'Alheia', 'expense', '#b8a172', 0)`,
        )
        .run(newId(), otherUser, env.clock.now(), env.clock.now());
    } finally {
      handle.close();
    }
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: today(),
        amountCents: 100,
        accountId: account.id,
        categoryId: expense.id,
        description: 'Nota',
        pageId: newId(),
      }),
    ).toThrow(NotFoundError);
    expect(() =>
      services.financeTransactions.update(
        ctx,
        newId(),
        { baseRevision: 1, description: 'x' },
        'one',
      ),
    ).toThrow(NotFoundError);
    expect(() => {
      services.financeTransactions.remove(ctx, newId(), 'one');
    }).toThrow(NotFoundError);
  });

  it('a edição do lançamento confere a nota: inexistente, na lixeira e de outro dono (6.2)', async () => {
    const account = bank();
    const expense = category('expense', 'Outros');
    const target = services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 1_000,
      accountId: account.id,
      categoryId: expense.id,
      description: 'Com nota',
    });

    // Nota viva do dono é aceita, como na criação.
    const note = services.pages.create(ctx, { title: 'Nota do lançamento' });
    const linked = services.financeTransactions.update(
      ctx,
      target.id,
      { baseRevision: target.revision, pageId: note.id },
      'one',
    );
    expect(linked.pageId).toBe(note.id);

    // Id inexistente é 404, nunca 500 da FK (SEG-5-02).
    expect(() =>
      services.financeTransactions.update(
        ctx,
        target.id,
        { baseRevision: linked.revision, pageId: newId() },
        'one',
      ),
    ).toThrow(NotFoundError);

    // Nota de outro dono é 404: o vínculo cruzado trava a purga da nota alheia.
    const otherUser = newId();
    const foreignPage = newId();
    const handle = await rawHandle(env.dataDir);
    try {
      handle.sqlite
        .prepare(
          `insert into users (id, display_name, created_at, updated_at)
           values (?, 'Outra pessoa', ?, ?)`,
        )
        .run(otherUser, env.clock.now(), env.clock.now());
      handle.sqlite
        .prepare(
          `insert into pages (id, user_id, created_at, updated_at, title, title_key, position, is_favorite, is_pinned)
           values (?, ?, ?, ?, 'Nota alheia', 'nota alheia', 0, 0, 0)`,
        )
        .run(foreignPage, otherUser, env.clock.now(), env.clock.now());
    } finally {
      handle.close();
    }
    expect(() =>
      services.financeTransactions.update(
        ctx,
        target.id,
        { baseRevision: linked.revision, pageId: foreignPage },
        'one',
      ),
    ).toThrow(NotFoundError);

    // Nota na lixeira também é recusada.
    services.pages.trash(ctx, note.id);
    expect(() =>
      services.financeTransactions.update(
        ctx,
        target.id,
        { baseRevision: linked.revision, pageId: note.id },
        'one',
      ),
    ).toThrow(NotFoundError);
    expect(services.financeTransactions.get(ctx, target.id).pageId).toBe(note.id);
  });

  it('recusa o lançamento além do teto configurado (padrão 200 000 por usuário)', async () => {
    // O padrão de produção continua sendo o teto do contrato (6.4).
    expect(LIMITS.financeTransactions).toBe(200_000);
    const account = bank();
    const expense = category('expense', 'Outros');

    // A fábrica aceita um teto menor para o teste rodar em milissegundos: a regra conferida é
    // exatamente a mesma (`count + parcelas > teto`), sem semear 200 000 linhas sob carga.
    const limit = 3;
    const handle = await rawHandle(env.dataDir);
    const core = new Core({
      handle,
      registry: createRegistry(),
      dataDir: env.dataDir,
      fileStore: new DiskFileStore(path.join(env.dataDir, 'files-teto-teste')),
      filesKey: Buffer.alloc(32, 1),
      dbKey: Buffer.alloc(32, 2),
      logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
      now: env.clock.now,
    });
    const limited = createFinanceTransactionsService(core, { transactionLimit: limit });
    try {
      handle.sqlite
        .prepare(
          `with recursive seq(x) as (select 1 union all select x + 1 from seq where x < ?)
             insert into finance_transactions
               (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id, description, status, auto_clear, revision)
             select 'bulk-' || x, ?, ?, ?, 'expense', ?, 100, ?, ?, 'Lote', 'cleared', 0, 1 from seq`,
        )
        .run(limit, ctx.userId, env.clock.now(), env.clock.now(), today(), account.id, expense.id);

      expect(() =>
        limited.create(ctx, {
          kind: 'expense',
          day: today(),
          amountCents: 100,
          accountId: account.id,
          categoryId: expense.id,
          description: 'Mais um',
        }),
      ).toThrow(ConflictError);
      // Parcelas contam no teto: 3 já é o limite, então 2 parcelas também estouram.
      expect(() =>
        limited.create(ctx, {
          kind: 'expense',
          day: today(),
          amountCents: 200,
          accountId: account.id,
          categoryId: expense.id,
          description: 'Parcelado',
          installmentCount: 2,
        }),
      ).toThrow(ConflictError);
    } finally {
      handle.close();
    }
  });
});

describe('exportação CSV (2.9)', () => {
  it('filtra o período, mostra as duas pontas e neutraliza a fórmula', () => {
    const account = bank();
    const cash = wallet();
    const expense = category('expense', 'Compras');
    const income = category('income', 'Salário');
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 123_456,
      accountId: account.id,
      categoryId: expense.id,
      description: '=HYPERLINK("x")',
    });
    services.financeTransactions.create(ctx, {
      kind: 'income',
      day: today(),
      amountCents: 1_000,
      accountId: account.id,
      categoryId: income.id,
      description: 'Receita comum',
    });
    services.financeTransactions.create(ctx, {
      kind: 'transfer',
      day: today(),
      amountCents: 500,
      accountId: account.id,
      transferAccountId: cash.id,
      description: 'Para a carteira',
    });

    const exported = services.financeTransactions.exportCsv(ctx, {
      from: '2020-01-01',
      to: '2099-12-31',
    });

    expect(exported.fileName).toBe(`lancamentos-${today()}.csv`);
    expect(exported.csv.startsWith('\uFEFFData;Descrição;Categoria;Conta;Tipo;Valor')).toBe(true);
    // Célula de texto do usuário: apóstrofo e aspas do RFC 4180.
    expect(exported.csv).toContain(`"'=HYPERLINK(""x"")"`);
    expect(exported.csv).not.toContain(';=HYPERLINK');
    expect(exported.csv).toContain('Receita comum');
    expect(exported.csv).toContain('Nubank → Carteira');
    // Sinal do extrato: despesa e transferência negativas, receita positiva.
    expect(exported.csv).toContain('-1.234,56');
    expect(exported.csv).toContain(';10,00;');
    expect(exported.csv).toContain('-5,00');

    // O filtro do período vale para a exportação como vale para a lista.
    const onlyAugust = services.financeTransactions.exportCsv(ctx, {
      from: '2019-08-01',
      to: '2019-08-31',
    });
    expect(onlyAugust.csv.trim().split('\r\n')).toHaveLength(1);
  });
});

describe('totais do filtro (7.1)', () => {
  it('devolve a soma do filtro inteiro, não só da página', () => {
    const account = bank();
    const expense = category('expense', 'Outros');
    const income = category('income', 'Salário');
    for (let index = 0; index < 30; index += 1) {
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: today(),
        amountCents: 100,
        accountId: account.id,
        categoryId: expense.id,
        description: `Despesa ${String(index)}`,
      });
    }
    services.financeTransactions.create(ctx, {
      kind: 'income',
      day: today(),
      amountCents: 50_000,
      accountId: account.id,
      categoryId: income.id,
      description: 'Salário',
    });
    // Transferência e ajuste não entram no total, como nos painéis (2.8).
    services.financeTransactions.create(ctx, {
      kind: 'transfer',
      day: today(),
      amountCents: 1_000,
      accountId: account.id,
      transferAccountId: wallet().id,
      description: 'Para a carteira',
    });
    services.financeTransactions.create(ctx, {
      kind: 'adjustment',
      day: today(),
      amountCents: -500,
      accountId: account.id,
      description: 'Ajuste',
    });

    const first = services.financeTransactions.list(ctx, {
      from: '2020-01-01',
      to: '2099-12-31',
      limit: 10,
    });
    expect(first.items).toHaveLength(10);
    expect(first.nextCursor).not.toBeNull();
    expect(first.totals).toEqual({
      incomeCents: 50_000,
      expenseCents: 3_000,
      netCents: 47_000,
    });

    // A última página devolve os mesmos totais: eles são do filtro, não do cursor.
    const last = services.financeTransactions.list(ctx, {
      from: '2020-01-01',
      to: '2099-12-31',
      limit: 10,
      cursor: first.nextCursor ?? '',
    });
    expect(last.totals).toEqual(first.totals);
  });
});

/**
 * SEG-5-09: encher a conta até o inteiro seguro. Os ~90 mil lançamentos no teto entram de
 * uma vez, por uma CTE recursiva, para o teste não pagar 90 mil `create` — o valor e a conta
 * são os mesmos que a leitura de saldo somaria.
 */
async function fillAccountToCeiling(
  accountId: string,
  openingBalanceCents: number,
  categoryId: string,
): Promise<void> {
  const handle = await rawHandle(env.dataDir);
  try {
    // A pasta é temporária e a carga é descartável: sem sincronizar a cada página, os 90 mil
    // lançamentos entram em milissegundos em vez de segundos.
    handle.sqlite.pragma('synchronous = OFF');
    const perRow = MONEY_MAX_CENTS;
    const count = Math.floor((Number.MAX_SAFE_INTEGER - openingBalanceCents) / perRow);
    const rest = Number.MAX_SAFE_INTEGER - openingBalanceCents - count * perRow;
    const insert = handle.sqlite.prepare(
      `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < ?)
       INSERT INTO finance_transactions
         (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
          description, status, auto_clear, revision)
       SELECT ? || printf('%06d', x), ?, ?, ?, 'income', '2021-01-01', ?, ?, ?,
              'Carga', 'cleared', 0, 1
         FROM n`,
    );
    const now = env.clock.now();
    insert.run(count, 'seg509-', env.ctx.userId, now, now, perRow, accountId, categoryId);
    if (rest > 0) {
      // O resto fecha o saldo exatamente no inteiro seguro.
      insert.run(1, 'seg509-rest-', env.ctx.userId, now, now, rest, accountId, categoryId);
    }
  } finally {
    handle.close();
  }
}

describe('teto da soma na escrita (SEG-5-09)', () => {
  it('recusa criar e editar quando o saldo da conta passaria do inteiro seguro', async () => {
    const account = bank();
    const income = category('income', 'Salário');
    const expense = category('expense', 'Outros');
    const small = services.financeTransactions.create(ctx, {
      kind: 'income',
      day: '2021-01-02',
      amountCents: 1,
      accountId: account.id,
      categoryId: income.id,
      description: 'Antes da carga',
    });
    await fillAccountToCeiling(account.id, 100_000, income.id);

    const written = () =>
      services.financeTransactions.list(ctx, {
        from: '2021-01-03',
        to: '2021-01-03',
        limit: 10,
      }).items;
    expect(written()).toHaveLength(0);
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'income',
        day: '2021-01-03',
        amountCents: 1,
        accountId: account.id,
        categoryId: income.id,
        description: 'Estouro',
      }),
    ).toThrow(SUM_OVERFLOW_MESSAGE);
    // A escrita recusada não deixou linha: a transação voltou inteira.
    expect(written()).toHaveLength(0);

    expect(() =>
      services.financeTransactions.update(
        ctx,
        small.id,
        { baseRevision: small.revision, amountCents: 3 },
        'one',
      ),
    ).toThrow(SUM_OVERFLOW_MESSAGE);
    expect(services.financeTransactions.get(ctx, small.id).amountCents).toBe(1);

    // Outra conta continua aceitando: o teto é do saldo de cada conta, não do cofre.
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: '2021-01-03',
        amountCents: 100,
        accountId: wallet().id,
        categoryId: expense.id,
        description: 'Carteira',
      }),
    ).not.toThrow();
  });
});
