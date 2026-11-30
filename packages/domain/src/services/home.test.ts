import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import type { DatabaseHandle } from '@cupula/db';
import { homeFinanceSchema, homeGoalsSchema } from '@cupula/contracts';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceBudgetsService } from './finance-budgets.ts';
import type { FinanceBudgetsService } from './finance-budgets.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import { createFinanceReportsService } from './finance-reports.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createHomeService } from './home.ts';
import type { HomeService } from './home.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let accounts: FinanceAccountsService;
let categories: FinanceCategoriesService;
let transactions: FinanceTransactionsService;
let budgets: FinanceBudgetsService;
let goals: GoalsService;
let home: HomeService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-inicio-teste')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  accounts = createFinanceAccountsService(core);
  categories = createFinanceCategoriesService(core);
  transactions = createFinanceTransactionsService(core);
  budgets = createFinanceBudgetsService(core);
  goals = createGoalsService(core);
  home = createHomeService(core, {
    budgets,
    reports: createFinanceReportsService(core),
    goals,
  });
});

afterEach(() => {
  handle.close();
  cleanup();
});

describe('metas em andamento (2.2)', () => {
  it('traz as 3 metas ativas pelo prazo mais próximo, sem prazo depois por atualização', () => {
    const comPrazoLonge = goals.create(ctx, {
      title: 'Reserva',
      kind: 'numeric',
      startValue: 0,
      targetValue: 100,
      dueDay: '2027-03-01',
    });
    const comPrazoPerto = goals.create(ctx, {
      title: 'Meia maratona',
      kind: 'numeric',
      startValue: 0,
      targetValue: 100,
      dueDay: '2027-02-01',
    });
    goals.addCheckin(ctx, comPrazoPerto.id, { day: '2027-01-15', value: 61 });
    goals.create(ctx, {
      title: 'Sem prazo antiga',
      kind: 'boolean',
    });
    env.clock.advance(1_000);
    const semPrazoNova = goals.create(ctx, {
      title: 'Sem prazo nova',
      kind: 'boolean',
    });
    const concluida = goals.create(ctx, {
      title: 'Concluída',
      kind: 'boolean',
      dueDay: '2027-01-20',
    });
    goals.complete(ctx, concluida.id);
    const arquivada = goals.create(ctx, {
      title: 'Arquivada',
      kind: 'boolean',
      dueDay: '2027-01-21',
    });
    goals.archive(ctx, arquivada.id);

    const result = home.goals(ctx);

    expect(result.items.map((item) => item.id)).toEqual([
      comPrazoPerto.id,
      comPrazoLonge.id,
      semPrazoNova.id,
    ]);
    expect(result.items[0]?.progress.percent).toBe(61);
  });

  it('sem meta ativa, o cartão fica vazio', () => {
    const concluida = goals.create(ctx, { title: 'Concluída', kind: 'boolean' });
    goals.complete(ctx, concluida.id);

    expect(home.goals(ctx)).toEqual({ items: [] });
  });
});

describe('finanças do mês (2.2)', () => {
  it('sem conta, o cartão some', () => {
    expect(home.finance(ctx)).toBeNull();
  });

  it('mostra gasto contra orçamento, as 3 categorias mais perto do limite e os vencimentos em 7 dias', () => {
    const account = accounts.create(ctx, {
      name: 'Conta',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
    });
    const mercado = categories.create(ctx, { name: 'Mercado', kind: 'expense' });
    const lazer = categories.create(ctx, { name: 'Lazer', kind: 'expense' });
    const moradia = categories.create(ctx, { name: 'Moradia', kind: 'expense' });
    const saude = categories.create(ctx, { name: 'Saúde', kind: 'expense' });
    const salario = categories.create(ctx, { name: 'Salário', kind: 'income' });
    const month = '2027-01';
    budgets.setDefault(ctx, mercado.id, 450_000, month);
    budgets.setDefault(ctx, lazer.id, 100_000, month);
    budgets.setDefault(ctx, moradia.id, 200_000, month);
    budgets.setDefault(ctx, saude.id, 100_000, month);
    const expense = (
      categoryId: string,
      amountCents: number,
      day: string,
      description: string,
    ): void => {
      transactions.create(ctx, {
        kind: 'expense',
        day,
        amountCents,
        accountId: account.id,
        categoryId,
        description,
      });
    };
    expense(mercado.id, 324_000, '2027-01-05', 'Feira');
    expense(lazer.id, 80_000, '2027-01-06', 'Cinema');
    expense(moradia.id, 10_000, '2027-01-07', 'Condomínio');
    expense(saude.id, 50_000, '2027-01-08', 'Farmácia');
    expense(lazer.id, 12_000, '2027-01-16', 'Internet');
    expense(lazer.id, 30_000, '2027-01-25', 'Show');
    transactions.create(ctx, {
      kind: 'income',
      day: '2027-01-17',
      amountCents: 50_000,
      accountId: account.id,
      categoryId: salario.id,
      description: 'Freela',
    });

    const finance = home.finance(ctx);

    expect(finance).toMatchObject({
      month: '2027-01',
      spentCents: 464_000,
      budgetCents: 850_000,
    });
    expect(finance?.categories.map((item) => [item.categoryName, item.percent])).toEqual([
      ['Lazer', 122],
      ['Mercado', 72],
      ['Saúde', 50],
    ]);
    expect(finance?.upcoming).toEqual([
      {
        day: '2027-01-16',
        description: 'Internet',
        amountCents: 12_000,
        accountId: account.id,
        kind: 'expense',
      },
    ]);
  });
});

describe('os cartões seguem o contrato da Início (2.2, 3.2, 5.3)', () => {
  it('as finanças do mês saem no formato do contrato', () => {
    const account = accounts.create(ctx, {
      name: 'Conta',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2027-01-01',
    });
    const category = categories.create(ctx, { name: 'Casa', kind: 'expense' });
    transactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-05',
      amountCents: 4_000,
      accountId: account.id,
      categoryId: category.id,
      description: 'Feira',
    });
    transactions.create(ctx, {
      kind: 'expense',
      day: '2027-01-18',
      amountCents: 12_000,
      accountId: account.id,
      categoryId: category.id,
      description: 'Internet',
      status: 'planned',
    });

    const finance = home.finance(ctx);

    expect(homeFinanceSchema.safeParse(finance).success).toBe(true);
    expect(finance?.upcoming.map((bill) => bill.description)).toEqual(['Internet']);
  });

  it('as metas em andamento saem no formato do contrato', () => {
    goals.create(ctx, { title: 'Correr 5 km', kind: 'boolean' });

    expect(homeGoalsSchema.safeParse(home.goals(ctx)).success).toBe(true);
  });
});
