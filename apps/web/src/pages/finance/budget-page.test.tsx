import { TIME_ZONE, t } from '@cupula/i18n';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { FinanceBudgetPage } from './budget-page.tsx';
import { monthInZone, monthLabel, shiftMonth } from './finance-format.ts';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

function setup(): { api: FakeApi; month: string } {
  const month = monthInZone(FIXED_NOW, TIME_ZONE);
  const year = Number(month.slice(0, 4));
  const number = Number(month.slice(5, 7));
  const api = new FakeApi();
  api.now = Date.UTC(year, number - 1, 15, 15, 0);
  api.install();
  return { api, month };
}

function addBudget(api: FakeApi, month: string): void {
  const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 500_000 });
  const food = api.addFinanceCategory('Alimentação', 'expense');
  const housing = api.addFinanceCategory('Moradia', 'expense');
  const transport = api.addFinanceCategory('Transporte', 'expense');
  api.addFinanceCategory('Salário', 'income');
  api.addFinanceBudget(food.id, 80_000, { startMonth: month });
  api.addFinanceBudget(housing.id, 100_000, { startMonth: month });

  const day = `${month}-05`;
  api.addFinanceTransaction('Feira', {
    accountId: checking.id,
    categoryId: food.id,
    kind: 'expense',
    amountCents: 68_000,
    day,
  });
  api.addFinanceTransaction('Aluguel', {
    accountId: checking.id,
    categoryId: housing.id,
    kind: 'expense',
    amountCents: 110_000,
    day,
  });
  api.addFinanceTransaction('Ônibus', {
    accountId: checking.id,
    categoryId: transport.id,
    kind: 'expense',
    amountCents: 5_000,
    day,
  });
}

function renderPage(api: FakeApi) {
  const router = createMemoryRouter(
    [
      { path: '/financas/orcamento', element: <FinanceBudgetPage /> },
      { path: '/financas/contas', element: <p>Contas</p> },
    ],
    { initialEntries: ['/financas/orcamento'] },
  );
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

describe('orçamento mensal', () => {
  it('mostra orçado, gasto, barra, situação por texto e o total do mês', async () => {
    const { api, month } = setup();
    addBudget(api, month);
    renderPage(api);

    expect(await screen.findByRole('heading', { level: 1, name: 'Orçamento' })).toBeVisible();
    expect(screen.getByText(monthLabel(month, t))).toBeVisible();

    expect(
      await screen.findByRole('progressbar', {
        name: 'Orçamento de Alimentação: 85% usado',
      }),
    ).toBeVisible();
    expect(screen.getByText('Entre 80 % e 100 %')).toBeVisible();
    expect(screen.getByText(/85% do orçamento/)).toBeVisible();

    expect(
      screen.getByRole('progressbar', { name: 'Orçamento de Moradia: 110% usado' }),
    ).toBeVisible();
    expect(screen.getByText('Acima de 100 %')).toBeVisible();

    expect(screen.getByText('Sem orçamento')).toBeVisible();
    expect(screen.queryByRole('progressbar', { name: /Transporte/ })).toBeNull();

    const total = screen.getByRole('region', { name: 'Total do mês' });
    expect(within(total).getByText('R$ 1.800,00')).toBeVisible();
    expect(within(total).getByText('R$ 1.780,00')).toBeVisible();
    expect(within(total).getByText('3 categorias de despesa')).toBeVisible();
  });

  it('salva o padrão, o ajuste só deste mês e remove o ajuste, pelo teclado', async () => {
    const user = userEvent.setup();
    const { api, month } = setup();
    addBudget(api, month);
    renderPage(api);

    const label = monthLabel(month, t);
    const edit = await screen.findByRole('button', { name: 'Editar orçamento de Alimentação' });
    edit.focus();
    await user.keyboard('{Enter}');

    const dialog = await screen.findByRole('dialog', { name: 'Orçamento de Alimentação' });
    const defaultInput = within(dialog).getByLabelText(
      `Valor padrão (todo mês a partir de ${label})`,
    );
    expect(defaultInput).toHaveValue('800,00');
    await user.clear(defaultInput);
    await user.type(defaultInput, '900,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar padrão' }));

    expect(await screen.findByText('Orçamento padrão salvo')).toBeVisible();
    const defaultCall = api.callsTo('PUT', '/finance/budgets/default/'.concat(apiCategoryId(api)));
    expect(defaultCall).toHaveLength(1);
    expect(defaultCall[0]?.body).toEqual({ amountCents: 90_000, startMonth: month });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByText('R$ 900,00')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Editar orçamento de Alimentação' }));
    const monthDialog = await screen.findByRole('dialog', { name: 'Orçamento de Alimentação' });
    const monthInput = within(monthDialog).getByLabelText(`Ajuste só deste mês (${label})`);
    await user.type(monthInput, '300,00');
    await user.click(within(monthDialog).getByRole('button', { name: 'Salvar ajuste do mês' }));

    expect(await screen.findByText('Ajuste do mês salvo')).toBeVisible();
    const monthCall = api.callsTo('PUT', `/finance/budgets/${month}/${apiCategoryId(api)}`);
    expect(monthCall).toHaveLength(1);
    expect(monthCall[0]?.body).toEqual({ amountCents: 30_000 });

    await user.click(screen.getByRole('button', { name: 'Editar orçamento de Alimentação' }));
    const removeDialog = await screen.findByRole('dialog', { name: 'Orçamento de Alimentação' });
    await user.click(within(removeDialog).getByRole('button', { name: 'Remover ajuste do mês' }));

    expect(await screen.findByText('Ajuste do mês removido')).toBeVisible();
    const removeCall = api.callsTo('PUT', `/finance/budgets/${month}/${apiCategoryId(api)}`);
    expect(removeCall).toHaveLength(2);
    expect(removeCall[1]?.body).toEqual({ amountCents: null });
  });

  it('trata 80 % e 100 % como os limiares do contrato, por texto e cor', async () => {
    const { api, month } = setup();
    const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 500_000 });
    const education = api.addFinanceCategory('Educação', 'expense');
    const health = api.addFinanceCategory('Saúde', 'expense');
    api.addFinanceBudget(education.id, 50_000, { startMonth: month });
    api.addFinanceBudget(health.id, 30_000, { startMonth: month });
    api.addFinanceTransaction('Curso', {
      accountId: checking.id,
      categoryId: education.id,
      kind: 'expense',
      amountCents: 40_000,
      day: `${month}-05`,
    });
    api.addFinanceTransaction('Consulta', {
      accountId: checking.id,
      categoryId: health.id,
      kind: 'expense',
      amountCents: 30_000,
      day: `${month}-05`,
    });

    renderPage(api);

    expect(
      await screen.findByRole('progressbar', { name: 'Orçamento de Educação: 80% usado' }),
    ).toBeVisible();
    expect(
      screen.getByRole('progressbar', { name: 'Orçamento de Saúde: 100% usado' }),
    ).toBeVisible();

    const near = screen.getByText('Entre 80 % e 100 %');
    expect(near).toHaveClass('bg-warning-soft');
    const over = screen.getByText('Acima de 100 %');
    expect(over).toHaveClass('bg-danger-soft');
  });

  it('abre o editor com o padrão real e o ajuste do mês, e só oferece removê-lo quando existe', async () => {
    const user = userEvent.setup();
    const { api, month } = setup();
    const food = api.addFinanceCategory('Alimentação', 'expense');
    api.addFinanceBudget(food.id, 80_000, { startMonth: month });
    api.addFinanceBudget(food.id, 120_000, { month, startMonth: month });
    renderPage(api);

    const label = monthLabel(month, t);
    expect(await screen.findByText('Ajuste do mês: R$ 1.200,00')).toBeVisible();

    const edit = await screen.findByRole('button', { name: 'Editar orçamento de Alimentação' });
    await user.click(edit);
    const dialog = await screen.findByRole('dialog', { name: 'Orçamento de Alimentação' });
    expect(
      within(dialog).getByLabelText(`Valor padrão (todo mês a partir de ${label})`),
    ).toHaveValue('800,00');
    expect(within(dialog).getByLabelText(`Ajuste só deste mês (${label})`)).toHaveValue('1200,00');
    expect(within(dialog).getByText('Este mês tem ajuste de R$ 1.200,00.')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Remover ajuste do mês' }));
    expect(await screen.findByText('Ajuste do mês removido')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(screen.queryByText('Ajuste do mês: R$ 1.200,00')).toBeNull();

    await user.click(
      await screen.findByRole('button', { name: 'Editar orçamento de Alimentação' }),
    );
    const restored = await screen.findByRole('dialog', { name: 'Orçamento de Alimentação' });
    expect(within(restored).getByLabelText(`Ajuste só deste mês (${label})`)).toHaveValue('');
    expect(within(restored).getByText('Este mês está usando o valor padrão.')).toBeVisible();
    expect(within(restored).queryByRole('button', { name: 'Remover ajuste do mês' })).toBeNull();
  });

  it('lê o valor pelo leitor único de reais do contrato (REV-5-10)', async () => {
    const user = userEvent.setup();
    const { api, month } = setup();
    addBudget(api, month);
    renderPage(api);

    const label = monthLabel(month, t);
    await user.click(
      await screen.findByRole('button', { name: 'Editar orçamento de Alimentação' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Orçamento de Alimentação' });
    const input = within(dialog).getByLabelText(`Valor padrão (todo mês a partir de ${label})`);
    await user.clear(input);
    await user.type(input, '+900,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar padrão' }));

    expect(await screen.findByText('Orçamento padrão salvo')).toBeVisible();
    const call = api.callsTo('PUT', `/finance/budgets/default/${apiCategoryId(api)}`);
    expect(call[0]?.body).toEqual({ amountCents: 90_000, startMonth: month });
  });

  it('navega para o mês anterior e mostra o orçamento daquele mês', async () => {
    const user = userEvent.setup();
    const { api, month } = setup();
    addBudget(api, month);
    renderPage(api);

    const previous = shiftMonth(month, -1);
    await screen.findByRole('heading', { level: 1, name: 'Orçamento' });
    expect(screen.getByRole('button', { name: 'Mês anterior' })).toHaveClass('max-sm:min-h-11');
    expect(screen.getByRole('button', { name: 'Mês seguinte' })).toHaveClass('max-sm:min-h-11');
    expect(
      await screen.findByRole('button', { name: 'Editar orçamento de Alimentação' }),
    ).toHaveClass('max-sm:min-h-11');
    await user.click(screen.getByRole('button', { name: 'Mês anterior' }));

    expect(await screen.findByText(monthLabel(previous, t))).toBeVisible();
    await waitFor(() => {
      expect(api.callsTo('GET', `/finance/budgets/${previous}`)).toHaveLength(1);
    });
    expect(await screen.findAllByText('Sem orçamento')).toHaveLength(3);
  });
});

function apiCategoryId(api: FakeApi): string {
  const category = api.financeCategories.find((item) => item.name === 'Alimentação');
  if (category === undefined) throw new Error('Categoria de Alimentação ausente no fake.');
  return category.id;
}
