import { TIME_ZONE } from '@cupula/i18n';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { FinanceAccountsPage } from './accounts-page.tsx';
import { monthOf, todayDay } from './finance-format.ts';

/*
 * Contas e cartões (contrato da fase 5, seções 2.2, 2.4 e 7.1), contra a fake-api.
 *
 * Cobre patrimônio, agrupamento por tipo, cartão com dívida e disponível, formulário com os
 * campos de cartão só no cartão, "Atualizar saldo" virando ajuste, arquivar avisando sobre o
 * saldo e a recusa de apagar conta com lançamentos, que oferece arquivar em vez de insistir.
 */

const TODAY = todayDay(TIME_ZONE);

function renderAccounts(api: FakeApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={['/financas/contas']}>
            <FinanceAccountsPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

function region(name: string): HTMLElement {
  return screen.getByRole('region', { name });
}

describe('tela de contas', () => {
  it('mostra patrimônio, as contas agrupadas e o cartão com dívida e disponível', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    api.addFinanceAccount('Carteira', 'cash', { openingBalanceCents: 0, position: 1 });
    const card = api.addFinanceAccount('Visa', 'credit_card', {
      closingDay: 3,
      dueDay: 10,
      creditLimitCents: 500_000,
      position: 2,
    });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      amountCents: 4_500,
      day: TODAY,
    });
    renderAccounts(api);

    expect(await screen.findByText('Patrimônio líquido')).toBeVisible();
    // 2.000,00 + 0,00 − 45,00 = 1.955,00; o cartão entra negativo (2.2).
    expect(screen.getByText('R$ 1.955,00')).toBeVisible();

    const checking = await screen.findByRole('region', { name: 'Corrente' });
    expect(within(checking).getByText('Nubank')).toBeVisible();
    expect(within(checking).getByText('R$ 2.000,00')).toBeVisible();

    const cards = region('Cartão de crédito');
    expect(within(cards).getByText('Dívida')).toBeVisible();
    expect(within(cards).getByText('R$ 45,00')).toBeVisible();
    expect(within(cards).getByText('R$ 4.955,00')).toBeVisible();
    expect(within(cards).getByText('Fecha dia 3 · Vence dia 10')).toBeVisible();
  });

  it('liga a conta a uma nota pelo formulário, como o lançamento (I4)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const note = api.addPage('Viagem');
    renderAccounts(api);

    await user.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const dialog = screen.getByRole('dialog', { name: 'Nova conta' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Poupança');
    await user.click(within(dialog).getByRole('button', { name: 'Escolher nota' }));

    const picker = await screen.findByRole('dialog', { name: 'Ligar a uma nota' });
    await user.type(within(picker).getByLabelText('Buscar nota'), 'Viagem');
    await user.click(await within(picker).findByRole('button', { name: 'Viagem' }));
    expect(within(dialog).getByText('Viagem')).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/finance/accounts')[0]?.body).toMatchObject({ pageId: note.id });
    });
  });

  it('mostra fechamento, vencimento e limite só no cartão e envia o saldo em centavos', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    renderAccounts(api);

    await user.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const dialog = screen.getByRole('dialog', { name: 'Nova conta' });
    expect(within(dialog).queryByLabelText('Dia do fechamento')).toBeNull();

    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'credit_card');
    expect(within(dialog).getByLabelText('Dia do fechamento')).toBeVisible();
    expect(within(dialog).getByLabelText('Dia do vencimento')).toBeVisible();
    expect(within(dialog).getByLabelText('Limite do cartão')).toBeVisible();

    await user.type(within(dialog).getByLabelText('Nome'), 'Visa');
    const balance = within(dialog).getByLabelText('Saldo inicial');
    await user.clear(balance);
    await user.type(balance, '-123,45');
    await user.type(within(dialog).getByLabelText('Limite do cartão'), '5.000,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Conta criada')).toBeVisible();
    const call = api.callsTo('POST', '/finance/accounts')[0];
    expect(call?.body).toMatchObject({
      name: 'Visa',
      kind: 'credit_card',
      openingBalanceCents: -12_345,
      creditLimitCents: 500_000,
      closingDay: 3,
      dueDay: 10,
    });
  });

  it('recusa saldo inicial positivo no cartão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    renderAccounts(api);

    await user.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const dialog = screen.getByRole('dialog', { name: 'Nova conta' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Visa');
    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'credit_card');
    const balance = within(dialog).getByLabelText('Saldo inicial');
    await user.clear(balance);
    await user.type(balance, '10,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(
      await within(dialog).findByText('No cartão, o saldo inicial não pode ser positivo.'),
    ).toBeVisible();
    expect(api.callsTo('POST', '/finance/accounts')).toHaveLength(0);
  });

  it('atualiza o saldo com um ajuste e mostra o novo valor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const account = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    renderAccounts(api);

    await user.click(await screen.findByRole('button', { name: 'Atualizar saldo de Nubank' }));
    const dialog = screen.getByRole('dialog', { name: 'Atualizar saldo' });
    expect(within(dialog).getByText('R$ 2.000,00')).toBeVisible();
    const target = within(dialog).getByLabelText('Novo saldo');
    await user.clear(target);
    await user.type(target, '2.500,00');
    await user.click(within(dialog).getByRole('button', { name: 'Atualizar saldo' }));

    expect(await screen.findByText('Saldo atualizado')).toBeVisible();
    const call = api.callsTo('POST', `/finance/accounts/${account.id}/adjust`)[0];
    expect(call?.body).toMatchObject({ targetBalanceCents: 250_000 });
    const checking = screen.getByRole('region', { name: 'Corrente' });
    await waitFor(() => {
      expect(within(checking).getByText('R$ 2.500,00')).toBeVisible();
    });
  });

  it('arquiva avisando quando a conta ainda tem saldo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    renderAccounts(api);

    await user.click(await screen.findByRole('button', { name: 'Arquivar Nubank' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Arquivar conta?' });
    expect(
      within(dialog).getByText(
        'Esta conta tem saldo de R$ 2.000,00 e deixa de contar no patrimônio.',
      ),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Arquivar' }));

    expect(await screen.findByText('Conta arquivada')).toBeVisible();
    const archived = await screen.findByRole('region', { name: 'Arquivadas' });
    expect(within(archived).getByText('Nubank')).toBeVisible();
  });

  it('recusa apagar conta com lançamentos e oferece arquivar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const account = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    api.addFinanceCategory('Mercado', 'expense');
    const category = api.financeCategories[0];
    api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      categoryId: category?.id ?? null,
      day: TODAY,
      amountCents: 4_590,
    });
    renderAccounts(api);

    await user.click(await screen.findByRole('button', { name: 'Apagar Nubank' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Apagar conta?' });
    await user.click(within(dialog).getByRole('button', { name: 'Apagar conta' }));

    expect(
      await within(dialog).findByText('Esta conta tem lançamentos. Arquive em vez de apagar.'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Arquivar em vez de apagar' }));

    expect(await screen.findByText('Conta arquivada')).toBeVisible();
    expect(api.financeAccounts[0]?.archivedAt).not.toBeNull();
  });

  it('mostra o vazio quando não há conta', async () => {
    renderAccounts(new FakeApi());
    expect(await screen.findByText('Nenhuma conta ainda')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Criar a primeira conta' })).toBeVisible();
  });

  /*
   * REV-5-12: patrimônio é regra do servidor (2.2 e 2.8). A tela de contas mostra o número
   * da visão geral; se somasse a lista por conta própria, este valor forçado não apareceria.
   */
  it('mostra o patrimônio que o servidor manda, sem somar as contas na tela', async () => {
    const api = new FakeApi();
    api.now = Date.now();
    api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    api.addFinanceAccount('Carteira', 'cash', { openingBalanceCents: 50_000, position: 1 });
    api.forced.set('GET /finance/overview', {
      status: 200,
      body: {
        today: TODAY,
        month: monthOf(TODAY),
        netWorthCents: 777_700,
        accounts: [],
        incomeCents: 0,
        expenseCents: 0,
        budgets: [],
        upcomingBills: [],
        statements: [],
      },
    });
    renderAccounts(api);

    expect(await screen.findByText('R$ 7.777,00')).toBeVisible();
    expect(screen.queryByText('R$ 2.500,00')).toBeNull();
    expect(api.callsTo('GET', '/finance/overview')).toHaveLength(1);
  });

  /*
   * REV-5-14: mudar fechamento ou vencimento vale para compras novas (2.4); a tela avisa em
   * vez de deixar o dono supor que as faturas antigas se reorganizam.
   */
  it('avisa que as compras antigas ficam na fatura ao mudar os dias do cartão', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const card = api.addFinanceAccount('Visa', 'credit_card', { closingDay: 3, dueDay: 10 });
    api.addFinanceTransaction('Mercado', {
      accountId: card.id,
      amountCents: 4_500,
      day: TODAY,
    });
    renderAccounts(api);

    await user.click(await screen.findByRole('button', { name: 'Editar Visa' }));
    const dialog = screen.getByRole('dialog', { name: 'Editar conta' });
    expect(within(dialog).queryByRole('note')).toBeNull();

    await user.selectOptions(within(dialog).getByLabelText('Dia do fechamento'), '20');
    const note = within(dialog).getByRole('note');
    expect(note).toHaveTextContent('As compras já lançadas continuam na fatura em que estavam');
  });

  it('não avisa da mudança de dias ao criar um cartão novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    renderAccounts(api);

    await user.click(await screen.findByRole('button', { name: 'Nova conta' }));
    const dialog = screen.getByRole('dialog', { name: 'Nova conta' });
    await user.selectOptions(within(dialog).getByLabelText('Tipo'), 'credit_card');
    await user.selectOptions(within(dialog).getByLabelText('Dia do fechamento'), '20');

    expect(within(dialog).queryByRole('note')).toBeNull();
  });
});
