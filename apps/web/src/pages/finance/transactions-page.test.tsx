import { TIME_ZONE } from '@cupula/i18n';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { monthOf, todayDay } from './finance-format.ts';
import { FinanceTransactionsPage } from './transactions-page.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const TODAY = todayDay(TIME_ZONE);
const MONTH = monthOf(TODAY);
const dayInMonth = (day: number): string => `${MONTH}-${String(day).padStart(2, '0')}`;

function renderPage(api: FakeApi, entry = '/financas/lancamentos') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[entry]}>
            <FinanceTransactionsPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

function baseFixture() {
  const api = new FakeApi();
  api.now = FIXED_NOW;
  const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
  const cash = api.addFinanceAccount('Carteira', 'cash', { position: 1 });
  const food = api.addFinanceCategory('Alimentação', 'expense');
  const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
  const salary = api.addFinanceCategory('Salário', 'income');
  return { api, checking, cash, food, market, salary };
}

async function findRows(): Promise<HTMLElement> {
  return screen.findByRole('list', { name: 'Lançamentos do filtro' });
}

describe('lista de lançamentos', () => {
  it('mostra os lançamentos do mês, os filtros e os totais do filtro', async () => {
    const user = userEvent.setup();
    const { api, checking, cash, market, salary } = baseFixture();
    api.addFinanceTransaction('Pagamento', {
      kind: 'income',
      accountId: checking.id,
      categoryId: salary.id,
      day: dayInMonth(5),
      amountCents: 500_000,
    });
    api.addFinanceTransaction('Mercado', {
      kind: 'expense',
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(10),
      amountCents: 4_590,
    });
    api.addFinanceTransaction('Saque', {
      kind: 'transfer',
      accountId: checking.id,
      transferAccountId: cash.id,
      day: dayInMonth(12),
      amountCents: 10_000,
    });
    renderPage(api);

    const list = await findRows();
    expect(within(list).getByText('Pagamento')).toBeVisible();
    expect(within(list).getByText('Mercado')).toBeVisible();
    expect(within(list).getByText('Saque')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Limpar filtros' })).toHaveClass('max-sm:min-h-11');

    const totals = screen.getByRole('region', { name: 'Totais do filtro' });
    expect(within(totals).getByText('R$ 5.000,00')).toBeVisible();
    expect(within(totals).getByText('R$ 45,90')).toBeVisible();
    expect(within(totals).getByText('R$ 4.954,10')).toBeVisible();
    expect(within(totals).queryByText('R$ 100,00')).toBeNull();

    await user.selectOptions(screen.getByLabelText('Tipo'), 'expense');
    await waitFor(() => {
      expect(within(list).queryByText('Pagamento')).toBeNull();
    });
    expect(within(list).getByText('Mercado')).toBeVisible();
    expect(within(list).queryByText('Saque')).toBeNull();
    expect(within(totals).getByText('R$ 0,00')).toBeVisible();
  });

  it('filtra por tag e busca descrição e nota', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    const tag = {
      id: api.id(),
      name: 'Casa',
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.tags.push(tag);
    api.addFinanceTransaction('Mercado', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(10),
      amountCents: 4_590,
      tagIds: [tag.id],
    });
    api.addFinanceTransaction('Feira', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(11),
      amountCents: 1_000,
      note: 'Compra do mês',
    });
    renderPage(api);

    const list = await findRows();
    await waitFor(() => {
      expect(within(list).getByText('Feira')).toBeVisible();
    });
    await user.selectOptions(screen.getByLabelText('Tag'), tag.id);
    await waitFor(() => {
      expect(within(list).queryByText('Feira')).toBeNull();
    });
    expect(within(list).getByText('Mercado')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Tag'), '');
    const search = screen.getByLabelText('Buscar');
    await user.type(search, 'do mês');
    await waitFor(() => {
      expect(within(list).queryByText('Mercado')).toBeNull();
    });
    expect(within(list).getByText('Feira')).toBeVisible();
  });

  it('carrega mais uma página por cursor', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    for (let index = 0; index < 55; index += 1) {
      api.addFinanceTransaction(`Compra ${String(index + 1).padStart(2, '0')}`, {
        accountId: checking.id,
        categoryId: market.id,
        day: dayInMonth(15),
        amountCents: 100 + index,
      });
    }
    renderPage(api);

    expect(await screen.findByText('Compra 01')).toBeVisible();
    expect(screen.queryByText('Compra 55')).toBeNull();
    expect(screen.getByRole('button', { name: 'Carregar mais' })).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    expect(await screen.findByText('Compra 55')).toBeVisible();
    expect(screen.getByText('Fim da lista')).toBeVisible();
  });

  it('confirma um previsto e mostra os selos de parcela e de fatura', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    const card = api.addFinanceAccount('Visa', 'credit_card', {
      closingDay: 3,
      dueDay: 10,
      creditLimitCents: 500_000,
      position: 2,
    });
    const planned = api.addFinanceTransaction('Aluguel', {
      kind: 'expense',
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(20),
      amountCents: 150_000,
      status: 'planned',
    });
    api.addFinanceTransaction('Notebook', {
      kind: 'expense',
      accountId: card.id,
      categoryId: market.id,
      day: dayInMonth(2),
      amountCents: 60_000,
      installmentGroupId: api.id(),
      installmentIndex: 1,
      installmentCount: 3,
      status: 'cleared',
    });
    renderPage(api);

    expect(await screen.findByRole('button', { name: 'Confirmar Aluguel' })).toBeVisible();
    expect(screen.getByText('1/3')).toBeVisible();
    expect(screen.getByText(/Fatura/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Confirmar Aluguel' }));
    await waitFor(() => {
      expect(api.financeTransactions.find((item) => item.id === planned.id)?.status).toBe(
        'cleared',
      );
    });
    expect(await screen.findByText('Lançamento confirmado')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Confirmar Aluguel' })).toBeNull();
  });

  it('trata descrição e nota como texto, nunca como HTML', async () => {
    const { api, checking, market } = baseFixture();
    api.addFinanceTransaction('<b>negrito</b>', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(10),
      amountCents: 1_000,
      note: '<script>alert(1)</script>',
    });
    renderPage(api);

    expect(await screen.findByText('<b>negrito</b>')).toBeVisible();
    expect(document.querySelector('b')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
  });

  it('abre o lançamento rápido pela tecla N, com o foco no valor', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    api.addFinanceTransaction('Mercado', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(10),
      amountCents: 1_000,
    });
    renderPage(api);

    await findRows();
    await user.keyboard('n');

    const dialog = await screen.findByRole('dialog', { name: 'Novo lançamento' });
    expect(dialog).toBeVisible();
    expect(within(dialog).getByLabelText('Valor')).toHaveFocus();
  });

  it('edita parcela com o escopo "esta e as próximas"', async () => {
    const user = userEvent.setup();
    const { api, market } = baseFixture();
    const card = api.addFinanceAccount('Visa', 'credit_card', {
      closingDay: 3,
      dueDay: 10,
      creditLimitCents: 500_000,
      position: 2,
    });
    const group = api.id();
    for (let index = 1; index <= 3; index += 1) {
      api.addFinanceTransaction('Notebook', {
        accountId: card.id,
        categoryId: market.id,
        day: dayInMonth(2),
        amountCents: 20_000,
        installmentGroupId: group,
        installmentIndex: index,
        installmentCount: 3,
        status: 'cleared',
      });
    }
    renderPage(api);

    await findRows();
    const editButtons = screen.getAllByRole('button', { name: 'Editar Notebook' });
    const editButton = editButtons[0];
    if (editButton === undefined) throw new Error('Faltou o botão de editar a parcela.');
    await user.click(editButton);

    const dialog = await screen.findByRole('dialog', { name: 'Editar lançamento' });
    const amount = within(dialog).getByLabelText('Valor');
    await user.clear(amount);
    await user.type(amount, '25,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    const scope = await screen.findByRole('alertdialog', {
      name: 'Este lançamento é uma parcela',
    });
    await user.click(within(scope).getByRole('button', { name: 'Esta e as próximas' }));

    const transactionId = api.financeTransactions[0]?.id;
    await waitFor(() => {
      expect(api.callsTo('PATCH', `/finance/transactions/${transactionId}`)).toHaveLength(1);
    });
    const call = api.callsTo('PATCH', `/finance/transactions/${transactionId}`)[0];
    expect(call?.query.get('scope')).toBe('following');
  });

  it('apaga parcela com escopo "só esta"', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    const group = api.id();
    api.addFinanceTransaction('Notebook', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(2),
      amountCents: 20_000,
      installmentGroupId: group,
      installmentIndex: 1,
      installmentCount: 2,
    });
    api.addFinanceTransaction('Notebook', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(2),
      amountCents: 20_000,
      installmentGroupId: group,
      installmentIndex: 2,
      installmentCount: 2,
    });
    renderPage(api);

    const list = await findRows();
    await waitFor(() => {
      expect(within(list).getAllByText('Notebook')).toHaveLength(2);
    });
    const deletes = screen.getAllByRole('button', { name: 'Apagar Notebook' });
    const deleteButton = deletes[0];
    if (deleteButton === undefined) throw new Error('Faltou o botão de apagar a parcela.');
    await user.click(deleteButton);
    const scope = await screen.findByRole('alertdialog', {
      name: 'Este lançamento é uma parcela',
    });
    await user.click(within(scope).getByRole('button', { name: 'Só esta' }));

    const transactionId = api.financeTransactions[0]?.id;
    await waitFor(() => {
      const call = api.callsTo('DELETE', `/finance/transactions/${transactionId}`)[0];
      expect(call?.query.get('scope')).toBe('one');
    });
  });

  it('desfaz a exclusão de um lançamento pelo aviso', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    api.addFinanceTransaction('Mercado', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(10),
      amountCents: 4_590,
    });
    renderPage(api);

    const list = await findRows();
    await waitFor(() => {
      expect(within(list).getByText('Mercado')).toBeVisible();
    });

    await user.click(screen.getByRole('button', { name: 'Apagar Mercado' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Apagar o lançamento?' });
    await user.click(within(confirm).getByRole('button', { name: 'Apagar lançamento' }));

    expect(await screen.findByText('Lançamento apagado')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));

    await waitFor(() => {
      expect(
        api.financeTransactions.find((item) => item.description === 'Mercado')?.deletedAt,
      ).toBeNull();
    });
    expect(await screen.findByText('Lançamento restaurado')).toBeVisible();
  });

  it('mostra o vazio quando o período não tem lançamento', async () => {
    const { api } = baseFixture();
    renderPage(api);
    expect(await screen.findByText('Nenhum lançamento no período')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Criar o primeiro lançamento' })).toBeVisible();
  });

  it('lê filtros da URL (7.1)', async () => {
    const { api, checking, market } = baseFixture();
    api.addFinanceTransaction('Mercado', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(10),
      amountCents: 4_590,
    });
    renderPage(api, `/financas/lancamentos?accountId=${checking.id}&status=cleared&q=merc`);

    const filters = await screen.findByRole('search', { name: 'Filtros' });
    await waitFor(() => {
      expect(within(filters).getByLabelText('Conta')).toHaveValue(checking.id);
    });
    expect(within(filters).getByLabelText('Situação')).toHaveValue('cleared');
    expect(within(filters).getByLabelText('Buscar')).toHaveValue('merc');
  });

  it('abre o lançamento rápido pelo parâmetro `novo` (7.2)', async () => {
    const { api } = baseFixture();
    renderPage(api, '/financas/lancamentos?novo=1');
    expect(await screen.findByRole('dialog', { name: 'Novo lançamento' })).toBeVisible();
  });

  it('abre o lançamento em foco pelo parâmetro da busca (I5)', async () => {
    const { api, checking, market } = baseFixture();
    const focus = api.addFinanceTransaction('Mercado do mês', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(10),
      amountCents: 4_590,
    });
    renderPage(api, `/financas/lancamentos?lancamento=${focus.id}`);

    expect(await screen.findByRole('dialog', { name: 'Editar lançamento' })).toBeVisible();
  });

  it('totais vêm do filtro inteiro, mesmo com paginação (7.1)', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    for (let index = 0; index < 55; index += 1) {
      api.addFinanceTransaction(`Compra ${String(index)}`, {
        accountId: checking.id,
        categoryId: market.id,
        day: dayInMonth(10),
        amountCents: 100,
      });
    }
    renderPage(api);

    const totals = await screen.findByRole('region', { name: 'Totais do filtro' });
    expect(within(totals).getByText('R$ 55,00')).toBeVisible();
    expect(within(totals).getByText(/filtro inteiro/)).toBeVisible();
    expect(within(totals).getByText(/50 lançamentos carregados até aqui/)).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Carregar mais' }));
    await waitFor(() => {
      expect(api.callsTo('GET', '/finance/transactions')).toHaveLength(2);
    });
    expect(within(totals).getByText('R$ 55,00')).toBeVisible();
    expect(within(totals).getByText(/55 lançamentos carregados até aqui/)).toBeVisible();
  });

  it('mostra o selo da viagem e o valor original no extrato', async () => {
    const { api, checking } = baseFixture();
    const trip = api.addTravelTrip('Lisboa e Porto 2027');
    const expense = api.addTravelExpense(trip.id, {
      category: 'food',
      description: 'Jantar em Alfama',
      day: dayInMonth(10),
      amountMinor: 4_500,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'manual',
      accountId: checking.id,
    });
    renderPage(api);

    const list = await findRows();
    const badge = await within(list).findByRole('link', { name: '✈ Lisboa e Porto 2027' });
    expect(badge).toHaveAttribute('href', `/viagens/${trip.id}?aba=orcamento&gasto=${expense.id}`);
    expect(within(list).getByText('Jantar em Alfama')).toBeVisible();
    expect(within(list).getByText('€ 45,00 a R$ 6,12')).toBeVisible();
  });

  it('filtra só os lançamentos de viagem, com os totais do filtro', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    api.addFinanceTransaction('Mercado', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(8),
      amountCents: 4_590,
    });
    const trip = api.addTravelTrip('Lisboa e Porto 2027');
    api.addTravelExpense(trip.id, {
      category: 'food',
      description: 'Jantar em Alfama',
      day: dayInMonth(10),
      amountMinor: 4_500,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'manual',
      accountId: checking.id,
    });
    renderPage(api);

    const list = await findRows();
    expect(await within(list).findByText('Jantar em Alfama')).toBeVisible();
    expect(within(list).getByText('Mercado')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Viagens'), '1');
    await waitFor(() => {
      expect(screen.queryByText('Mercado')).toBeNull();
    });
    const filtered = screen.getByRole('list', { name: 'Lançamentos do filtro' });
    expect(within(filtered).getByText('Jantar em Alfama')).toBeVisible();

    const totals = screen.getByRole('region', { name: 'Totais do filtro' });
    expect(within(totals).getByText('R$ 275,40')).toBeVisible();
    expect(within(totals).queryByText('R$ 45,90')).toBeNull();
  });

  it('escolhe a viagem no filtro e pede os totais ao servidor (REV-8-27)', async () => {
    const user = userEvent.setup();
    const { api, checking, market } = baseFixture();
    api.addFinanceTransaction('Mercado', {
      accountId: checking.id,
      categoryId: market.id,
      day: dayInMonth(8),
      amountCents: 4_590,
    });
    const lisbon = api.addTravelTrip('Lisboa');
    api.addTravelExpense(lisbon.id, {
      category: 'food',
      description: 'Jantar em Alfama',
      day: dayInMonth(10),
      amountMinor: 4_500,
      accountId: checking.id,
    });
    const porto = api.addTravelTrip('Porto');
    api.addTravelExpense(porto.id, {
      category: 'stay',
      description: 'Hotel em Cedofeita',
      day: dayInMonth(11),
      amountMinor: 30_000,
      accountId: checking.id,
    });
    renderPage(api);

    const list = await findRows();
    expect(await within(list).findByText('Jantar em Alfama')).toBeVisible();
    expect(within(list).getByText('Hotel em Cedofeita')).toBeVisible();

    await user.selectOptions(screen.getByLabelText('Viagens'), '1');
    await user.selectOptions(await screen.findByLabelText('Viagem'), lisbon.id);

    await waitFor(() => {
      expect(screen.queryByText('Hotel em Cedofeita')).toBeNull();
    });
    const filtered = screen.getByRole('list', { name: 'Lançamentos do filtro' });
    expect(within(filtered).getByText('Jantar em Alfama')).toBeVisible();
    expect(within(filtered).queryByText('Mercado')).toBeNull();

    const totals = screen.getByRole('region', { name: 'Totais do filtro' });
    expect(within(totals).getByText('R$ 45,00')).toBeVisible();
    expect(within(totals).queryByText('R$ 300,00')).toBeNull();

    const calls = api.calls.filter(
      (call) => call.method === 'GET' && call.path === '/finance/transactions',
    );
    expect(calls.at(-1)?.query.get('travel')).toBe('1');
    expect(calls.at(-1)?.query.get('travelTripId')).toBe(lisbon.id);
  });

  it('abre o lançamento de viagem em leitura, com editar na viagem', async () => {
    const user = userEvent.setup();
    const { api, checking } = baseFixture();
    const trip = api.addTravelTrip('Lisboa e Porto 2027');
    const expense = api.addTravelExpense(trip.id, {
      category: 'food',
      description: 'Jantar em Alfama',
      day: dayInMonth(10),
      amountMinor: 4_500,
      currency: 'EUR',
      rateScaled: 612_000_000,
      rateSource: 'manual',
      accountId: checking.id,
    });
    renderPage(api);

    const list = await findRows();
    await user.click(await within(list).findByRole('button', { name: 'Editar Jantar em Alfama' }));

    const dialog = await screen.findByRole('dialog', { name: 'Lançamento de viagem' });
    expect(within(dialog).getByRole('link', { name: 'Editar na viagem' })).toHaveAttribute(
      'href',
      `/viagens/${trip.id}?aba=orcamento&gasto=${expense.id}`,
    );
    expect(within(dialog).getByText('€ 45,00 a R$ 6,12')).toBeVisible();
    expect(within(dialog).queryByLabelText('Valor')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Salvar' })).toBeNull();

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
