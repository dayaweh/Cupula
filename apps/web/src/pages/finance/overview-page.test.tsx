import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { FinanceOverviewPage } from './overview-page.tsx';

/*
 * Visão geral de Finanças (contrato da fase 5, seções 7.1 e 2.8) contra a fake-api: saldos e
 * patrimônio, receita × despesa do mês, orçamento resumido pelas categorias mais perto do
 * limite, próximos vencimentos (recorrência, previsto e fatura) e faturas abertas. O vazio
 * convida a criar a primeira conta e o teclado chega a todos os caminhos.
 */

function setup(): FakeApi {
  const api = new FakeApi();
  // O fake nasce em novembro de 2026; a visão geral usa o mês que o servidor manda.
  api.now = Date.UTC(2026, 10, 13, 15, 0);
  api.install();
  return api;
}

function renderPage(api: FakeApi): void {
  const router = createMemoryRouter(
    [
      { path: '/financas', element: <FinanceOverviewPage /> },
      { path: '/financas/contas', element: <p>Contas prontas</p> },
      { path: '/financas/contas/:accountId', element: <p>Detalhe da conta</p> },
      { path: '/calendario', element: <p>Agenda pronta</p> },
    ],
    { initialEntries: ['/financas'] },
  );
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('visão geral de finanças', () => {
  it('sem contas mostra o vazio e o atalho de criar conta, alcançável pelo teclado', async () => {
    const user = userEvent.setup();
    const api = setup();
    renderPage(api);

    expect(await screen.findByRole('heading', { name: 'Comece pelas contas' })).toBeVisible();
    const create = screen.getByRole('link', { name: 'Criar conta' });
    expect(create).toHaveAttribute('href', '/financas/contas');

    create.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByText('Contas prontas')).toBeVisible();
  });

  it('mostra saldos, patrimônio, receita × despesa, orçamento, vencimentos e faturas', async () => {
    const api = setup();
    const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    api.addFinanceAccount('Carteira', 'cash', { openingBalanceCents: 5_000, position: 1 });
    const card = api.addFinanceAccount('Visa', 'credit_card', {
      closingDay: 3,
      dueDay: 10,
      position: 2,
      creditLimitCents: 100_000,
    });
    const food = api.addFinanceCategory('Alimentação', 'expense');
    const salary = api.addFinanceCategory('Salário', 'income');
    api.addFinanceBudget(food.id, 80_000, { startMonth: '2026-11' });

    api.addFinanceTransaction('Salário de novembro', {
      accountId: checking.id,
      categoryId: salary.id,
      kind: 'income',
      amountCents: 500_000,
      day: '2026-11-01',
    });
    api.addFinanceTransaction('Feira', {
      accountId: checking.id,
      categoryId: food.id,
      kind: 'expense',
      amountCents: 68_000,
      day: '2026-11-05',
    });
    api.addFinanceTransaction('Mercado no cartão', {
      accountId: card.id,
      kind: 'expense',
      amountCents: 10_000,
      day: '2026-11-02',
    });
    api.addFinanceTransaction('Luz', {
      accountId: checking.id,
      categoryId: food.id,
      kind: 'expense',
      amountCents: 8_000,
      day: '2026-11-20',
      status: 'planned',
    });
    api.addFinanceRecurrence('Aluguel', {
      accountId: checking.id,
      categoryId: food.id,
      amountCents: 150_000,
      startDay: '2026-11-25',
      rrule: 'FREQ=MONTHLY;BYMONTHDAY=25',
    });

    renderPage(api);

    // Patrimônio: corrente (200.000 + 500.000 − 68.000) + carteira (5.000) − cartão (10.000).
    expect(await screen.findByText('R$ 6.270,00')).toBeVisible();
    const accounts = screen.getByRole('region', { name: 'Saldos e patrimônio' });
    expect(within(accounts).getByText('R$ 6.320,00')).toBeVisible();
    expect(within(accounts).getByText('R$ 50,00')).toBeVisible();
    expect(within(accounts).getByText('-R$ 100,00')).toBeVisible();
    expect(within(accounts).getByText('Corrente')).toBeVisible();
    expect(within(accounts).getByText('Cartão')).toBeVisible();
    expect(within(accounts).getByRole('link', { name: /Nubank/ })).toHaveAttribute(
      'href',
      `/financas/contas/${checking.id}`,
    );

    // Receita × despesa do mês: 5.000,00 de receita e 780,00 de despesa (68.000 + 10.000).
    const month = screen.getByRole('region', { name: 'Receita e despesa do mês' });
    expect(within(month).getByText('R$ 5.000,00')).toBeVisible();
    expect(within(month).getByText('R$ 780,00')).toBeVisible();

    // Orçamento: 680,00 efetivados + 80,00 previstos = 760,00 de 800,00 — 95%, com a
    // situação escrita além da cor (2.6 conta o previsto).
    const budgets = screen.getByRole('region', { name: 'Receita e despesa do mês' });
    expect(within(budgets).getByText(/R\$ 760,00 de R\$ 800,00/)).toBeVisible();
    expect(within(budgets).getByText('Entre 80 % e 100 %')).toBeVisible();
    expect(within(budgets).getByText(/95% do orçamento/)).toBeVisible();

    // Vencimentos: previsto e recorrência, com o caminho para a conta e para a Agenda.
    const bills = screen.getByRole('region', { name: 'Próximos vencimentos' });
    expect(within(bills).getByText('Luz')).toBeVisible();
    expect(within(bills).getByText('Aluguel')).toBeVisible();
    expect(within(bills).getByText('20/11/2026')).toBeVisible();
    expect(within(bills).getByText('25/11/2026')).toBeVisible();
    expect(within(bills).getAllByRole('link', { name: /Luz/ })[0]).toHaveAttribute(
      'href',
      `/financas/contas/${checking.id}`,
    );
    expect(within(bills).getByRole('link', { name: 'Ver na Agenda' })).toHaveAttribute(
      'href',
      '/calendario',
    );

    // Faturas abertas: a compra do cartão, o cartão dono e o estado escrito.
    const statements = screen.getByRole('region', { name: 'Faturas abertas' });
    expect(within(statements).getByText(/Fatura de/)).toBeVisible();
    expect(within(statements).getByText('R$ 100,00')).toBeVisible();
    expect(within(statements).getAllByText(/Aberta|Fechada|Vencida/)[0]).toBeVisible();
    // A fatura traz o nome do cartão e liga para a conta dele (7.1).
    expect(within(statements).getByText('Cartão')).toBeVisible();
    const statementLink = within(statements).getByRole('link', { name: /Visa/ });
    expect(statementLink).toHaveAttribute('href', `/financas/contas/${card.id}`);
    expect(within(statements).getByRole('link', { name: /Ver contas e cartões/ })).toHaveAttribute(
      'href',
      '/financas/contas',
    );
  });

  it('abre a conta pelo teclado a partir da lista de saldos', async () => {
    const user = userEvent.setup();
    const api = setup();
    const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    renderPage(api);

    const link = await screen.findByRole('link', { name: /Nubank/ });
    link.focus();
    expect(link).toHaveFocus();
    await user.keyboard('{Enter}');

    expect(await screen.findByText('Detalhe da conta')).toBeVisible();
    expect(link).toHaveAttribute('href', `/financas/contas/${checking.id}`);
  });

  it('mostra erro com "tentar de novo" quando a visão geral falha', async () => {
    const api = setup();
    api.force('GET /finance/overview', 500, 'internal_error');
    renderPage(api);

    expect(
      await screen.findByRole('heading', { name: 'Não deu para carregar a visão geral' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeVisible();
  });
});
