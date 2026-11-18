import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
import type { FinanceAccount } from '@cupula/contracts';
import { DEFAULT_FINANCE_COLOR } from '@cupula/contracts';
import { formatDay } from '../calendar-time.ts';
import type { Ctx } from '../ctx.ts';
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { Services } from './index.ts';

/**
 * Contas (contrato da fase 5, seções 2.2, 2.4, 4.2 e 6.2): saldo calculado por agregado,
 * cartão com dívida e limite, arquivamento, exclusão recusada e ajuste de saldo.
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

function categoryOf(kind: 'income' | 'expense', name: string): { id: string } {
  const found = services.financeCategories
    .list(ctx)
    .items.flatMap((item) => [item, ...item.children])
    .find((item) => item.kind === kind && item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return { id: found.id };
}

function checking(name = 'Nubank', openingBalanceCents = 200_000): FinanceAccount {
  return services.financeAccounts.create(ctx, {
    name,
    kind: 'checking',
    openingBalanceCents,
    openingDay: '2027-01-01',
    color: '#7f94a8',
  });
}

describe('saldo calculado da conta', () => {
  it('soma receita, despesa, transferência e ajuste, e ignora o previsto', () => {
    const bank = checking();
    const wallet = services.financeAccounts.create(ctx, {
      name: 'Carteira',
      kind: 'cash',
      openingBalanceCents: 0,
      openingDay: '2027-01-01',
      color: '#b8a172',
    });
    const expense = categoryOf('expense', 'Outros');
    const income = categoryOf('income', 'Salário');

    services.financeTransactions.create(ctx, {
      kind: 'income',
      day: today(),
      amountCents: 50_000,
      accountId: bank.id,
      categoryId: income.id,
      description: 'Pagamento',
    });
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 4_590,
      accountId: bank.id,
      categoryId: expense.id,
      description: 'Mercado',
    });
    services.financeTransactions.create(ctx, {
      kind: 'transfer',
      day: today(),
      amountCents: 10_000,
      accountId: bank.id,
      transferAccountId: wallet.id,
      description: 'Saque',
    });
    // Previsto não entra no saldo, só na projeção (2.2).
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: '2099-01-10',
      amountCents: 20_000,
      accountId: bank.id,
      categoryId: expense.id,
      description: 'Conta futura',
    });

    expect(services.financeAccounts.get(ctx, bank.id).balanceCents).toBe(235_410);
    expect(services.financeAccounts.get(ctx, wallet.id).balanceCents).toBe(10_000);

    // Ajuste de saldo: diferença de 5 000 vira lançamento `adjustment` e muda o saldo.
    const adjusted = services.financeAccounts.adjustBalance(ctx, wallet.id, {
      day: today(),
      targetBalanceCents: 15_000,
    });
    expect(adjusted.balanceCents).toBe(15_000);
    const adjustment = services.financeTransactions.list(ctx, {
      from: '2027-01-01',
      to: '2027-12-31',
      kind: 'adjustment',
      limit: 10,
    });
    expect(adjustment.items).toMatchObject([
      { kind: 'adjustment', amountCents: 5_000, accountId: wallet.id },
    ]);

    // Ajuste com a mesma diferença zero não grava nada.
    const before = services.financeTransactions.list(ctx, {
      from: '2027-01-01',
      to: '2099-12-31',
      limit: 100,
    }).items.length;
    services.financeAccounts.adjustBalance(ctx, wallet.id, {
      day: today(),
      targetBalanceCents: 15_000,
    });
    expect(
      services.financeTransactions.list(ctx, {
        from: '2027-01-01',
        to: '2099-12-31',
        limit: 100,
      }).items.length,
    ).toBe(before);
  });

  it('conta arquivada fica com o saldo do dia do arquivamento e some da lista', () => {
    const bank = checking();
    const income = categoryOf('income', 'Salário');
    services.financeTransactions.create(ctx, {
      kind: 'income',
      day: today(),
      amountCents: 1_000,
      accountId: bank.id,
      categoryId: income.id,
      description: 'Depósito',
    });

    const archived = services.financeAccounts.archive(ctx, bank.id);
    expect(archived.archivedAt).toBe(env.clock.now());
    expect(archived.balanceCents).toBe(201_000);
    expect(services.financeAccounts.list(ctx).items.map((item) => item.id)).not.toContain(bank.id);
    expect(
      services.financeAccounts.list(ctx, { archived: true }).items.map((item) => item.id),
    ).toEqual([bank.id]);

    env.clock.advance(24 * 60 * 60_000);
    // O saldo mostrado continua o do dia do arquivamento, não zero.
    expect(services.financeAccounts.get(ctx, bank.id).balanceCents).toBe(201_000);
    expect(() => {
      services.financeAccounts.adjustBalance(ctx, bank.id, {
        day: today(),
        targetBalanceCents: 0,
      });
    }).toThrow(ConflictError);
    expect(services.financeAccounts.unarchive(ctx, bank.id).archivedAt).toBeNull();
  });

  it('excluir conta com lançamento é conflito e sugere arquivar; sem lançamento funciona', () => {
    const bank = checking();
    const expense = categoryOf('expense', 'Outros');
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 100,
      accountId: bank.id,
      categoryId: expense.id,
      description: 'Café',
    });
    expect(() => {
      services.financeAccounts.remove(ctx, bank.id);
    }).toThrow(ConflictError);
    expect(services.financeAccounts.get(ctx, bank.id).id).toBe(bank.id);

    const empty = checking('Conta vazia', 0);
    services.financeAccounts.remove(ctx, empty.id);
    expect(() => services.financeAccounts.get(ctx, empty.id)).toThrow(NotFoundError);
  });

  it('excluir conta usada por recorrência é conflito, e sem a recorrência funciona (SEG-5-06)', () => {
    const bank = checking('Conta da assinatura', 0);
    const wallet = checking('Carteira', 0);
    const expense = categoryOf('expense', 'Assinaturas');
    const created = services.financeRecurrences.create(ctx, {
      kind: 'expense',
      amountCents: 5_000,
      accountId: bank.id,
      categoryId: expense.id,
      description: 'Streaming',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=5',
      startDay: '2027-01-05',
      remindDaysBefore: 2,
    });
    // Transferência recorrente: a conta de destino também não pode sumir.
    const transfer = services.financeRecurrences.create(ctx, {
      kind: 'transfer',
      amountCents: 10_000,
      accountId: bank.id,
      transferAccountId: wallet.id,
      description: 'Reserva',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=10',
      startDay: '2027-01-10',
      remindDaysBefore: 2,
    });

    let message = '';
    try {
      services.financeAccounts.remove(ctx, bank.id);
    } catch (error) {
      message = error instanceof Error ? error.message : '';
    }
    expect(message).toContain('recorrência');
    expect(() => {
      services.financeAccounts.remove(ctx, wallet.id);
    }).toThrow(ConflictError);
    // A conta continua viva: a série não fica órfã.
    expect(services.financeAccounts.get(ctx, bank.id).id).toBe(bank.id);
    expect(services.financeAccounts.get(ctx, wallet.id).id).toBe(wallet.id);

    services.financeRecurrences.remove(ctx, created.id);
    expect(() => {
      services.financeAccounts.remove(ctx, bank.id);
    }).toThrow(ConflictError);
    services.financeRecurrences.remove(ctx, transfer.id);
    services.financeAccounts.remove(ctx, bank.id);
    services.financeAccounts.remove(ctx, wallet.id);
    expect(() => services.financeAccounts.get(ctx, bank.id)).toThrow(NotFoundError);
  });
});

describe('cartão de crédito', () => {
  it('mostra dívida, limite usado e disponível, e não aceita saldo inicial positivo', () => {
    const card = services.financeAccounts.create(ctx, {
      name: 'Visa',
      kind: 'credit_card',
      openingBalanceCents: 0,
      openingDay: '2027-01-01',
      color: '#8f9eb0',
      closingDay: 3,
      dueDay: 10,
      creditLimitCents: 100_000,
    });
    const expense = categoryOf('expense', 'Compras');
    services.financeTransactions.create(ctx, {
      kind: 'expense',
      day: today(),
      amountCents: 60_000,
      accountId: card.id,
      categoryId: expense.id,
      description: 'Loja',
    });
    const read = services.financeAccounts.get(ctx, card.id);
    expect(read.balanceCents).toBe(-60_000);
    expect(read.debtCents).toBe(60_000);
    expect(read.creditLimitCents).toBe(100_000);
    expect(read.availableCents).toBe(40_000);

    expect(() =>
      services.financeAccounts.create(ctx, {
        name: 'Cartão estranho',
        kind: 'credit_card',
        openingBalanceCents: 100,
        openingDay: '2027-01-01',
        color: '#8f9eb0',
        closingDay: 3,
        dueDay: 10,
      }),
    ).toThrow(ValidationError);
    expect(() =>
      services.financeAccounts.create(ctx, {
        name: 'Cartão sem dia',
        kind: 'credit_card',
        openingBalanceCents: 0,
        openingDay: '2027-01-01',
        color: '#8f9eb0',
      }),
    ).toThrow(ValidationError);
  });
});

describe('revisão, ordem e isolamento', () => {
  it('revisão divergente é 409 e reordenar tem desfazer', () => {
    const first = checking('Primeira', 0);
    const second = checking('Segunda', 0);
    expect(() =>
      services.financeAccounts.update(ctx, first.id, {
        baseRevision: first.revision + 5,
        name: 'Outra',
      }),
    ).toThrow(ConflictError);
    const renamed = services.financeAccounts.update(ctx, first.id, {
      baseRevision: first.revision,
      name: 'Renomeada',
    });
    expect(renamed).toMatchObject({ name: 'Renomeada', revision: first.revision + 1 });

    const before = services.financeAccounts.list(ctx).items.map((item) => item.id);
    const reversed = [...before].reverse();
    expect(services.financeAccounts.reorder(ctx, { ids: reversed }).items.map((i) => i.id)).toEqual(
      reversed,
    );
    const reordered = services.activity
      .list(ctx, { limit: 100, entityType: 'finance_account_order' })
      .items.at(-1);
    if (reordered === undefined) {
      throw new Error('faltou entrada da reordenação');
    }
    services.activity.undo(ctx, reordered.id);
    expect(services.financeAccounts.list(ctx).items.map((item) => item.id)).toEqual(before);
    expect(second.id).toBeTruthy();
  });

  it('recusa a 51ª conta', () => {
    for (let index = 0; index < 50; index += 1) {
      services.financeAccounts.create(ctx, {
        name: `Conta ${String(index)}`,
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2027-01-01',
        color: '#7f94a8',
      });
    }
    expect(() =>
      services.financeAccounts.create(ctx, {
        name: 'Excedente',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2027-01-01',
        color: '#7f94a8',
      }),
    ).toThrow(ConflictError);
  });

  it('conta, categoria, tag e nota de outro usuário respondem 404', async () => {
    const otherUser = newId();
    const otherAccount = newId();
    const otherCategory = newId();
    const otherTag = newId();
    const handle = await rawHandle(env.dataDir);
    const now = env.clock.now();
    try {
      handle.db
        .insert(users)
        .values({ id: otherUser, displayName: 'Outra pessoa', createdAt: now, updatedAt: now })
        .run();
      handle.sqlite
        .prepare(
          `insert into finance_accounts (id, user_id, created_at, updated_at, name, kind, opening_balance_cents, opening_day, color, position, revision)
           values (?, ?, ?, ?, 'Conta alheia', 'checking', 0, '2027-01-01', '#7f94a8', 0, 1)`,
        )
        .run(otherAccount, otherUser, now, now);
      handle.sqlite
        .prepare(
          `insert into finance_categories (id, user_id, created_at, updated_at, name, kind, color, position)
           values (?, ?, ?, ?, 'Categoria alheia', 'expense', '#b8a172', 0)`,
        )
        .run(otherCategory, otherUser, now, now);
      handle.sqlite
        .prepare(
          `insert into tags (id, user_id, created_at, updated_at, name, name_key)
           values (?, ?, ?, ?, 'Alheia', 'alheia')`,
        )
        .run(otherTag, otherUser, now, now);
    } finally {
      handle.close();
    }

    expect(() => services.financeAccounts.get(ctx, otherAccount)).toThrow(NotFoundError);
    expect(() =>
      services.financeAccounts.update(ctx, otherAccount, {
        baseRevision: 1,
        name: 'x',
      }),
    ).toThrow(NotFoundError);
    expect(() => {
      services.financeAccounts.remove(ctx, otherAccount);
    }).toThrow(NotFoundError);
    expect(() =>
      services.financeAccounts.create(ctx, {
        name: 'Minha',
        kind: 'checking',
        openingBalanceCents: 0,
        openingDay: '2027-01-01',
        color: '#7f94a8',
        pageId: newId(),
      }),
    ).toThrow(NotFoundError);
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: today(),
        amountCents: 100,
        accountId: checking().id,
        categoryId: otherCategory,
        description: 'Alheia',
      }),
    ).toThrow(NotFoundError);
    expect(() =>
      services.financeTransactions.create(ctx, {
        kind: 'expense',
        day: today(),
        amountCents: 100,
        accountId: checking('Outra').id,
        categoryId: categoryOf('expense', 'Outros').id,
        description: 'Tag alheia',
        tagIds: [otherTag],
      }),
    ).toThrow(NotFoundError);
  });
});

describe('cor padr�o da conta (2.2)', () => {
  it('usa a cor da �rea quando a entrada n�o traz uma', () => {
    const account = services.financeAccounts.create(ctx, {
      name: 'Sem cor',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
    });
    expect(account.color).toBe(DEFAULT_FINANCE_COLOR);
  });
});
