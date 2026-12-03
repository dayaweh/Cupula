import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FINANCE_OVERVIEW_BILLS } from '@cupula/contracts';
import type { FinanceAccount, FinanceOverviewBill } from '@cupula/contracts';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { addDays, formatDay, instantAtWallClock } from '../calendar-time.ts';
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
import { createFinanceRecurrencesService } from './finance-recurrences.ts';
import type { FinanceRecurrencesService } from './finance-recurrences.ts';
import { createFinanceReportsService } from './finance-reports.ts';
import type { FinanceReportsService } from './finance-reports.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceTransactionsService } from './finance-transactions.ts';
import { createGoalsService } from './goals.ts';
import type { GoalsService } from './goals.ts';
import { createHomeService } from './home.ts';
import type { HomeService } from './home.ts';

const TIME_ZONE = 'America/Sao_Paulo';
const JANELA_DOS_VENCIMENTOS = 7;
const LIMITE_DA_INICIO = 3;

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let accounts: FinanceAccountsService;
let categories: FinanceCategoriesService;
let transactions: FinanceTransactionsService;
let recurrences: FinanceRecurrencesService;
let reports: FinanceReportsService;
let budgets: FinanceBudgetsService;
let goals: GoalsService;
let home: HomeService;
let categoriaDespesa: { readonly id: string };
let categoriaReceita: { readonly id: string };

function fixarHoje(day: string): void {
  const [ano = 0, mes = 1, dia = 1] = day.split('-').map(Number);
  const alvo = instantAtWallClock(Date.UTC(ano, mes - 1, dia, 12), TIME_ZONE);
  env.clock.advance(alvo - env.clock.now());
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  fixarHoje('2027-03-10');
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-inicio-relatorios-teste')),
    filesKey: Buffer.alloc(32, 3),
    dbKey: Buffer.alloc(32, 4),
    logger: silentLogger,
    now: env.clock.now,
  });
  accounts = createFinanceAccountsService(core);
  categories = createFinanceCategoriesService(core);
  transactions = createFinanceTransactionsService(core);
  recurrences = createFinanceRecurrencesService(core);
  reports = createFinanceReportsService(core);
  budgets = createFinanceBudgetsService(core);
  goals = createGoalsService(core);
  home = createHomeService(core, { budgets, reports, goals });
  categoriaDespesa = categories.create(ctx, { name: 'Mercado', kind: 'expense' });
  categoriaReceita = categories.create(ctx, { name: 'Salário', kind: 'income' });
});

afterEach(() => {
  handle.close();
  cleanup();
});

function hoje(): string {
  return formatDay(env.clock.now(), TIME_ZONE);
}

function dia(offset: number): string {
  return addDays(hoje(), offset);
}

function contaCorrente(nome = 'Conta'): FinanceAccount {
  return accounts.create(ctx, {
    name: nome,
    kind: 'checking',
    openingBalanceCents: 0,
    openingDay: '2026-01-01',
  });
}

function cartao(nome = 'Visa', fechamento = 5, vencimento = 12): FinanceAccount {
  return accounts.create(ctx, {
    name: nome,
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: '2026-01-01',
    closingDay: fechamento,
    dueDay: vencimento,
  });
}

function lancarDespesa(
  accountId: string,
  day: string,
  amountCents: number,
  status: 'cleared' | 'planned' = 'cleared',
  description = 'Compra',
) {
  return transactions.create(ctx, {
    kind: 'expense',
    day,
    amountCents,
    accountId,
    categoryId: categoriaDespesa.id,
    description,
    status,
  });
}

function lancarReceita(
  accountId: string,
  day: string,
  amountCents: number,
  status: 'cleared' | 'planned' = 'cleared',
  description = 'Entrada',
) {
  return transactions.create(ctx, {
    kind: 'income',
    day,
    amountCents,
    accountId,
    categoryId: categoriaReceita.id,
    description,
    status,
  });
}

function inicio() {
  const finance = home.finance(ctx);
  if (finance === null) {
    throw new Error('faltou o cartão de finanças da Início');
  }
  return finance;
}

function gastoEsperado(amountCents: number): void {
  const daInicio = inicio().spentCents;
  const doRelatorio = reports.overview(ctx, {}).expenseCents;
  expect(daInicio).toBe(amountCents);
  expect(doRelatorio).toBe(amountCents);
  expect(daInicio).toBe(doRelatorio);
}

function vencimento(
  day: string,
  description: string,
  amountCents: number,
  accountId: string,
  kind: 'income' | 'expense' = 'expense',
): FinanceOverviewBill {
  return { day, description, amountCents, accountId, kind };
}

function conferirVencimentos(esperado: readonly FinanceOverviewBill[]): void {
  const limite = addDays(hoje(), JANELA_DOS_VENCIMENTOS);
  const doRelatorio = reports
    .overview(ctx, {})
    .upcomingBills.filter((bill) => bill.kind === 'expense' && bill.day <= limite)
    .slice(0, LIMITE_DA_INICIO);
  expect(inicio().upcoming).toEqual(esperado);
  expect(doRelatorio).toEqual(esperado);
}

describe('gasto do mês igual entre a Início e o relatório (10.5)', () => {
  it('compra no cartão antes e depois do fechamento segue o mês da fatura', () => {
    const visa = cartao();
    lancarDespesa(visa.id, '2027-03-03', 10_000, 'cleared', 'Antes do fechamento');
    lancarDespesa(visa.id, '2027-03-10', 20_000, 'cleared', 'Depois do fechamento');

    gastoEsperado(10_000);
    expect(reports.overview(ctx, { month: '2027-04' }).expenseCents).toBe(20_000);
    conferirVencimentos([]);
  });

  it('compra do mês anterior com fatura no mês atual conta no mês atual', () => {
    const visa = cartao();
    lancarDespesa(visa.id, '2027-02-20', 15_000);

    gastoEsperado(15_000);
  });

  it('despesa em conta corrente conta pelo dia do lançamento', () => {
    const conta = contaCorrente();
    lancarDespesa(conta.id, '2027-03-04', 7_000, 'cleared', 'Feira');
    lancarDespesa(conta.id, '2027-03-08', 3_000, 'cleared', 'Farmácia');

    gastoEsperado(10_000);
  });

  it('despesa prevista não conta como gasto', () => {
    const conta = contaCorrente();
    lancarDespesa(conta.id, '2027-03-02', 5_000, 'cleared', 'Feira');
    lancarDespesa(conta.id, '2027-03-12', 9_000, 'planned', 'Conta de luz');

    gastoEsperado(5_000);
    conferirVencimentos([vencimento('2027-03-12', 'Conta de luz', 9_000, conta.id)]);
  });

  it('transferência e ajuste de saldo não contam', () => {
    const conta = contaCorrente();
    const poupanca = accounts.create(ctx, {
      name: 'Poupança',
      kind: 'savings',
      openingBalanceCents: 50_000,
      openingDay: '2026-01-01',
    });
    transactions.create(ctx, {
      kind: 'transfer',
      day: '2027-03-05',
      amountCents: 10_000,
      accountId: conta.id,
      transferAccountId: poupanca.id,
      description: 'Reserva',
    });
    accounts.adjustBalance(ctx, poupanca.id, { day: '2027-03-06', targetBalanceCents: 55_000 });

    gastoEsperado(0);
    conferirVencimentos([]);
  });

  it('lançamento apagado não conta no gasto nem nos vencimentos', () => {
    const conta = contaCorrente();
    lancarDespesa(conta.id, '2027-03-04', 6_000, 'cleared', 'Feira');
    const apagada = lancarDespesa(conta.id, '2027-03-06', 4_000, 'cleared', 'Cinema');
    const previstaApagada = lancarDespesa(conta.id, dia(2), 8_000, 'planned', 'Internet');
    transactions.remove(ctx, apagada.id, 'one');
    transactions.remove(ctx, previstaApagada.id, 'one');

    gastoEsperado(6_000);
    conferirVencimentos([]);
  });

  it('conta arquivada continua contando', () => {
    const conta = contaCorrente();
    lancarDespesa(conta.id, '2027-03-04', 6_000);
    accounts.archive(ctx, conta.id);

    gastoEsperado(6_000);
  });

  it('conta apagada não muda o gasto', () => {
    const conta = contaCorrente('Principal');
    lancarDespesa(conta.id, '2027-03-04', 6_000);
    const vazia = contaCorrente('Vazia');
    accounts.remove(ctx, vazia.id);

    gastoEsperado(6_000);
  });
});

describe('contas a vencer iguais entre a Início e o relatório (10.5)', () => {
  it('inclui hoje e daqui a 7 dias e corta em 8 dias', () => {
    const conta = contaCorrente();
    lancarDespesa(conta.id, '2027-03-10', 1_000, 'planned', 'Hoje');
    lancarDespesa(conta.id, '2027-03-12', 500, 'planned', 'Dia 12');
    lancarDespesa(conta.id, '2027-03-17', 2_000, 'planned', 'Sete dias');
    lancarDespesa(conta.id, '2027-03-18', 3_000, 'planned', 'Oito dias');

    gastoEsperado(0);
    conferirVencimentos([
      vencimento('2027-03-10', 'Hoje', 1_000, conta.id),
      vencimento('2027-03-12', 'Dia 12', 500, conta.id),
      vencimento('2027-03-17', 'Sete dias', 2_000, conta.id),
    ]);
    expect(inicio().upcoming.map((bill) => bill.description)).not.toContain('Oito dias');
  });

  it('receita prevista não aparece nos vencimentos', () => {
    const conta = contaCorrente();
    lancarReceita(conta.id, dia(2), 50_000, 'planned', 'Freela');
    lancarDespesa(conta.id, dia(3), 8_000, 'planned', 'Água');

    gastoEsperado(0);
    conferirVencimentos([vencimento(dia(3), 'Água', 8_000, conta.id)]);
  });

  it('recorrência de despesa pendente aparece uma vez', () => {
    const conta = contaCorrente();
    recurrences.create(ctx, {
      kind: 'expense',
      amountCents: 4_000,
      accountId: conta.id,
      categoryId: categoriaDespesa.id,
      description: 'Streaming',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=13',
      startDay: '2027-03-13',
    });

    gastoEsperado(0);
    conferirVencimentos([vencimento('2027-03-13', 'Streaming', 4_000, conta.id)]);
  });

  it('recorrência já lançada não duplica no vencimento', () => {
    const conta = contaCorrente();
    recurrences.create(ctx, {
      kind: 'expense',
      amountCents: 4_000,
      accountId: conta.id,
      categoryId: categoriaDespesa.id,
      description: 'Streaming',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=10',
      startDay: '2027-03-10',
    });
    recurrences.materializeDue(ctx);

    gastoEsperado(0);
    conferirVencimentos([vencimento('2027-03-10', 'Streaming', 4_000, conta.id)]);
  });

  it('recorrência pausada e recorrência com exceção não aparecem', () => {
    const conta = contaCorrente();
    const pausada = recurrences.create(ctx, {
      kind: 'expense',
      amountCents: 2_000,
      accountId: conta.id,
      categoryId: categoriaDespesa.id,
      description: 'Pausada',
      rrule: 'FREQ=WEEKLY',
      startDay: dia(3),
    });
    const comExcecao = recurrences.create(ctx, {
      kind: 'expense',
      amountCents: 3_000,
      accountId: conta.id,
      categoryId: categoriaDespesa.id,
      description: 'Exceção',
      rrule: 'FREQ=WEEKLY',
      startDay: dia(4),
    });
    recurrences.pause(ctx, pausada.id);
    recurrences.skip(ctx, comExcecao.id, dia(4));

    gastoEsperado(0);
    conferirVencimentos([]);
  });

  it('com mais de 50 previstos o relatório corta a lista e a Início ainda mostra a despesa', () => {
    const conta = contaCorrente();
    for (let index = 0; index < FINANCE_OVERVIEW_BILLS + 10; index += 1) {
      lancarReceita(conta.id, '2027-03-11', 1_000, 'planned', `Receita ${String(index)}`);
      env.clock.advance(1);
    }
    lancarDespesa(conta.id, '2027-03-12', 9_000, 'planned', 'Aluguel');

    const doRelatorio = reports.overview(ctx, {}).upcomingBills;
    expect(doRelatorio).toHaveLength(FINANCE_OVERVIEW_BILLS);
    expect(doRelatorio.every((bill) => bill.kind === 'income')).toBe(true);
    expect(inicio().upcoming).toEqual([vencimento('2027-03-12', 'Aluguel', 9_000, conta.id)]);
  });

  it('atravessa a virada do mês', () => {
    fixarHoje('2027-03-31');
    const conta = contaCorrente();
    lancarDespesa(conta.id, '2027-04-02', 1_000, 'planned', 'Aluguel');
    lancarDespesa(conta.id, '2027-04-07', 2_000, 'planned', 'Sete dias');
    lancarDespesa(conta.id, '2027-04-08', 3_000, 'planned', 'Oito dias');

    gastoEsperado(0);
    conferirVencimentos([
      vencimento('2027-04-02', 'Aluguel', 1_000, conta.id),
      vencimento('2027-04-07', 'Sete dias', 2_000, conta.id),
    ]);
  });

  it('atravessa a virada do ano com a fatura no mês seguinte', () => {
    fixarHoje('2027-12-30');
    const visa = cartao();
    lancarDespesa(visa.id, '2027-12-03', 10_000, 'cleared', 'Antes do fechamento');
    lancarDespesa(visa.id, '2027-12-28', 20_000, 'cleared', 'Depois do fechamento');

    gastoEsperado(10_000);
    expect(reports.overview(ctx, { month: '2028-01' }).expenseCents).toBe(20_000);
    lancarDespesa(visa.id, '2027-12-31', 1_000, 'planned', 'Aluguel');
    lancarDespesa(visa.id, '2028-01-06', 2_000, 'planned', 'Sete dias');
    lancarDespesa(visa.id, '2028-01-07', 3_000, 'planned', 'Oito dias');
    conferirVencimentos([
      vencimento('2027-12-31', 'Aluguel', 1_000, visa.id),
      vencimento('2028-01-06', 'Sete dias', 2_000, visa.id),
    ]);
  });

  it('compra de novembro cai na fatura de dezembro e a de dezembro cai em janeiro', () => {
    fixarHoje('2027-12-30');
    const visa = cartao();
    lancarDespesa(visa.id, '2027-11-20', 12_000);
    lancarDespesa(visa.id, '2027-12-20', 7_000);
    lancarDespesa(visa.id, '2027-12-02', 5_000);

    gastoEsperado(17_000);
  });
});
