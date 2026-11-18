import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import { dayStartMs, zonedDateTimeToInstant } from '../../calendar-time.ts';
import { Core } from '../../core.ts';
import type { Ctx } from '../../ctx.ts';
import { silentLogger } from '../../ctx.ts';
import { createRegistry } from '../../entities.ts';
import { createRecurrenceWork } from '../../recurrence.ts';
import { cleanup, openVault, rawHandle } from '../../test-helpers.ts';
import type { OpenVault } from '../../test-helpers.ts';
import { createFinanceAccountsService } from '../../services/finance-accounts.ts';
import type { FinanceAccountsService } from '../../services/finance-accounts.ts';
import { createFinanceCategoriesService } from '../../services/finance-categories.ts';
import { createFinanceTransactionsService } from '../../services/finance-transactions.ts';
import type { FinanceTransactionsService } from '../../services/finance-transactions.ts';
import type { AgendaBudget, AgendaRange } from '../registry.ts';
import { createFinanceProvider } from './finance.ts';

/**
 * Provedor de vencimentos do feed (contrato da fase 5, seção 2.4 e I1). O foco aqui é o
 * total **líquido** da fatura: o estorno lançado como receita no cartão abate as compras do
 * mesmo mês da fatura, com piso zero (REV-5-22), como no total devolvido por
 * `finance-transactions.ts`.
 */

const TZ = 'America/Sao_Paulo';

let env: OpenVault;
let handle: Awaited<ReturnType<typeof rawHandle>>;
let core: Core;
let ctx: Ctx;
let accounts: FinanceAccountsService;
let transactions: FinanceTransactionsService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'arquivos-provedor-financas')),
    filesKey: Buffer.alloc(32, 7),
    dbKey: Buffer.alloc(32, 8),
    logger: silentLogger,
    now: env.clock.now,
  });
  accounts = createFinanceAccountsService(core);
  transactions = createFinanceTransactionsService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

interface Fixture {
  readonly bankId: string;
  readonly cardId: string;
  readonly expenseId: string;
  readonly incomeId: string;
}

function fixture(): Fixture {
  const bank = accounts.create(ctx, {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents: 500_000,
    openingDay: '2027-01-01',
    color: '#7f94a8',
  });
  const card = accounts.create(ctx, {
    name: 'Visa',
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: '2027-01-01',
    color: '#a88f9e',
    closingDay: 3,
    dueDay: 10,
  });
  const categories = createFinanceCategoriesService(core)
    .list(ctx)
    .items.flatMap((item) => [item, ...item.children]);
  const expense = categories.find((item) => item.kind === 'expense' && item.name === 'Mercado');
  const income = categories.find((item) => item.kind === 'income' && item.name === 'Salário');
  if (expense === undefined || income === undefined) {
    throw new Error('faltou categoria semeada');
  }
  expect(card.id).toBeTruthy();
  return { bankId: bank.id, cardId: card.id, expenseId: expense.id, incomeId: income.id };
}

/** Itens de fatura da janela de fevereiro de 2027, pelo provedor real. */
function statementItems(ids: Fixture) {
  const range: AgendaRange = {
    from: zonedDateTimeToInstant('2027-02-01', '00:00', TZ),
    to: zonedDateTimeToInstant('2027-03-01', '00:00', TZ),
  };
  const budget: AgendaBudget = {
    limit: 100,
    remaining: 100,
    work: createRecurrenceWork(100),
  };
  return createFinanceProvider(core)
    .expand(ctx, range, budget)
    .filter((item) => item.meta.billOrigin === 'statement' && item.id === ids.cardId);
}

describe('total líquido da fatura no feed (REV-5-22)', () => {
  it('abate o estorno das compras do mesmo mês da fatura', () => {
    const ids = fixture();
    transactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-15',
      amountCents: 10_000,
      accountId: ids.cardId,
      categoryId: ids.expenseId,
      description: 'Loja',
    });
    transactions.create(ctx, {
      kind: 'income',
      day: '2027-01-16',
      amountCents: 3_000,
      accountId: ids.cardId,
      categoryId: ids.incomeId,
      description: 'Devolução',
    });

    expect(statementItems(ids)).toMatchObject([
      {
        start: dayStartMs('2027-02-10', TZ),
        meta: { amountCents: 7_000, kind: 'expense' },
      },
    ]);
  });

  it('fatura coberta pelo total líquido some do feed', () => {
    const ids = fixture();
    transactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-15',
      amountCents: 10_000,
      accountId: ids.cardId,
      categoryId: ids.expenseId,
      description: 'Loja',
    });
    transactions.create(ctx, {
      kind: 'income',
      day: '2027-01-16',
      amountCents: 3_000,
      accountId: ids.cardId,
      categoryId: ids.incomeId,
      description: 'Devolução',
    });
    transactions.payStatement(ctx, ids.cardId, '2027-02', ids.bankId, 7_000, '2027-01-15');

    expect(statementItems(ids)).toEqual([]);
  });

  it('estorno maior que as compras zera a fatura, nunca fica negativa', () => {
    const ids = fixture();
    transactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-15',
      amountCents: 10_000,
      accountId: ids.cardId,
      categoryId: ids.expenseId,
      description: 'Loja',
    });
    transactions.create(ctx, {
      kind: 'income',
      day: '2027-01-16',
      amountCents: 15_000,
      accountId: ids.cardId,
      categoryId: ids.incomeId,
      description: 'Devolução maior',
    });

    expect(statementItems(ids)).toEqual([]);
  });
});
