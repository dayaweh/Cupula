import { render, screen, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TodayFinance } from './today-finance.tsx';

function renderCard(api: FakeApi) {
  const router = createMemoryRouter([{ path: '/', element: <TodayFinance /> }], {
    initialEntries: ['/'],
  });
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

function withMonth(api: FakeApi): void {
  const account = api.addFinanceAccount('Conta', 'checking');
  const mercado = api.addFinanceCategory('Mercado', 'expense');
  api.addFinanceBudget(mercado.id, 450_000);
  api.addFinanceTransaction('Feira', {
    accountId: account.id,
    categoryId: mercado.id,
    amountCents: 324_000,
  });
  const internet = api.addFinanceCategory('Internet', 'expense');
  api.addFinanceTransaction('Internet', {
    accountId: account.id,
    categoryId: internet.id,
    amountCents: 12_000,
    day: '2026-11-16',
    status: 'planned',
    kind: 'expense',
  });
}

describe('cartão de finanças do mês', () => {
  it('mostra o gasto contra o orçamento, a categoria mais perto do limite e o próximo vencimento', async () => {
    const api = new FakeApi().install();
    withMonth(api);

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Finanças do mês' });
    expect(await within(card).findByText('R$ 3.240,00 de R$ 4.500,00')).toBeInTheDocument();
    const bar = within(card).getByRole('progressbar', { name: 'Gasto do mês' });
    expect(bar).toHaveAttribute('aria-valuenow', '324000');
    expect(bar).toHaveAttribute('aria-valuemax', '450000');
    expect(within(card).getByText('Mercado')).toBeInTheDocument();
    expect(within(card).getByText('72%')).toBeInTheDocument();
    expect(within(card).getByText('Internet')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Ver finanças' })).toHaveAttribute(
      'href',
      '/financas',
    );
  });

  it('sem orçamento definido, mostra só o gasto do mês e nenhuma barra', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Conta', 'checking');
    const mercado = api.addFinanceCategory('Mercado', 'expense');
    api.addFinanceTransaction('Feira', {
      accountId: account.id,
      categoryId: mercado.id,
      amountCents: 32_400,
    });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Finanças do mês' });
    expect(await within(card).findByText('R$ 324,00 gastos no mês')).toBeInTheDocument();
    expect(within(card).queryByText(/de R\$ 0,00/)).not.toBeInTheDocument();
    expect(
      within(card).queryByRole('progressbar', { name: 'Gasto do mês' }),
    ).not.toBeInTheDocument();
  });

  it('sem conta, o cartão some', async () => {
    const api = new FakeApi().install();

    renderCard(api);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('region', { name: 'Finanças do mês' })).not.toBeInTheDocument();
  });

  it('mostra o esqueleto enquanto carrega', () => {
    const api = new FakeApi().install();

    renderCard(api);

    expect(
      screen.getByRole('status', { name: 'Carregando as finanças do mês' }),
    ).toBeInTheDocument();
  });

  it('com erro, mostra "Tentar de novo"', async () => {
    const api = new FakeApi().install();
    api.force('GET /home/finance', 500, 'internal_error');

    renderCard(api);

    expect(await screen.findByText('Não deu para carregar as finanças do mês')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
