import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { getHomeFinance, getHomeGoals } from './home.ts';

function setup(): FakeApi {
  return new FakeApi().install();
}

describe('cliente da Início: leitura', () => {
  it('sem conta, finanças responde 204 e o cliente devolve null', async () => {
    setup();
    await expect(getHomeFinance()).resolves.toBeNull();
  });

  it('finanças do mês traz gasto, orçado, as categorias mais perto do limite e os vencimentos', async () => {
    const api = setup();
    const account = api.addFinanceAccount('Conta', 'checking');
    const casa = api.addFinanceCategory('Casa', 'expense');
    const mercado = api.addFinanceCategory('Mercado', 'expense');
    const lazer = api.addFinanceCategory('Lazer', 'expense');
    const transporte = api.addFinanceCategory('Transporte', 'expense');
    api.addFinanceBudget(casa.id, 10_000);
    api.addFinanceBudget(mercado.id, 10_000);
    api.addFinanceBudget(lazer.id, 10_000);
    api.addFinanceBudget(transporte.id, 10_000);
    api.addFinanceTransaction('Aluguel', {
      accountId: account.id,
      categoryId: casa.id,
      amountCents: 9_500,
      day: '2026-11-02',
    });
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: mercado.id,
      amountCents: 8_000,
      day: '2026-11-03',
    });
    api.addFinanceTransaction('Cinema', {
      accountId: account.id,
      categoryId: lazer.id,
      amountCents: 2_000,
      day: '2026-11-04',
    });
    api.addFinanceTransaction('Ônibus', {
      accountId: account.id,
      categoryId: transporte.id,
      amountCents: 500,
      day: '2026-11-05',
    });
    api.addFinanceTransaction('Luz', {
      accountId: account.id,
      amountCents: 3_000,
      day: '2026-11-16',
      status: 'planned',
    });
    api.addFinanceTransaction('Internet', {
      accountId: account.id,
      amountCents: 1_500,
      day: '2026-11-20',
      status: 'planned',
    });
    api.addFinanceTransaction('Aluguel de dezembro', {
      accountId: account.id,
      amountCents: 9_500,
      day: '2026-12-02',
      status: 'planned',
    });

    const finance = await getHomeFinance();

    expect(finance?.month).toBe('2026-11');
    expect(finance?.spentCents).toBe(20_000);
    expect(finance?.budgetCents).toBe(40_000);
    expect(finance?.categories.map((item) => item.categoryName)).toEqual([
      'Casa',
      'Mercado',
      'Lazer',
    ]);
    expect(finance?.categories.map((item) => item.percent)).toEqual([95, 80, 20]);
    expect(finance?.upcoming.map((item) => item.description)).toEqual(['Luz', 'Internet']);
  });

  it('metas em andamento: três ativas, prazo mais próximo primeiro e sem prazo no fim', async () => {
    const api = setup();
    const semPrazoAntiga = api.addGoal('Sem prazo antiga', { dueDay: null });
    api.addGoal('Prazo perto', { dueDay: '2026-12-01' });
    api.addGoal('Concluída', { dueDay: '2026-11-20', completedAt: api.now });
    api.addGoal('Arquivada', { dueDay: '2026-11-21', archivedAt: api.now });
    api.addGoal('Prazo médio', { dueDay: '2027-01-15' });
    const semPrazoNova = api.addGoal('Sem prazo nova', { dueDay: null });
    const antiga = api.goals.find((item) => item.id === semPrazoAntiga.id);
    const nova = api.goals.find((item) => item.id === semPrazoNova.id);
    if (antiga !== undefined) antiga.updatedAt = api.now - 1_000;
    if (nova !== undefined) nova.updatedAt = api.now + 1_000;

    const goals = await getHomeGoals();

    expect(goals.items.map((item) => item.title)).toEqual([
      'Prazo perto',
      'Prazo médio',
      'Sem prazo nova',
    ]);
  });
});
