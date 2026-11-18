import { TIME_ZONE } from '@cupula/i18n';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { FinanceStatementState } from '@cupula/contracts';
import { FakeApi } from '../../test/fake-api.ts';
import { monthShortLabel, monthOf, shiftMonth, todayDay } from './finance-format.ts';
import { FinanceAccountDetailPage } from './account-detail-page.tsx';
import { StatementStateBadge } from './statement-panel.tsx';

/*
 * Detalhe da conta e faturas do cartão (contrato da fase 5, seções 2.2, 2.4 e 7.1).
 *
 * Conta comum: saldo do servidor e extrato paginado. Cartão: fatura atual, navegação de mês,
 * estado por texto, itens com parcela, pagamento total e parcial pela conta pagadora — sempre
 * contra a fake-api, com o estado da fatura calculado pelo servidor de mentira.
 */

const TODAY = todayDay(TIME_ZONE);
const THIS_MONTH = monthOf(TODAY);
const NEXT_MONTH = shiftMonth(THIS_MONTH, 1);
const PREV_MONTH = shiftMonth(THIS_MONTH, -1);
const FOLLOWING_MONTH = shiftMonth(THIS_MONTH, 2);

function dayIn(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, '0')}`;
}

function renderDetail(api: FakeApi, accountId: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <MemoryRouter initialEntries={[`/financas/contas/${accountId}`]}>
            <Routes>
              <Route path="/financas/contas/:accountId" element={<FinanceAccountDetailPage />} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

/** Fatura montada em torno de hoje: aberta no mês seguinte, vencida no anterior. */
function cardScenario(api: FakeApi) {
  const card = api.addFinanceAccount('Visa', 'credit_card', {
    closingDay: 10,
    dueDay: 20,
    creditLimitCents: 500_000,
  });
  const bank = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
  const food = api.addFinanceCategory('Alimentação', 'expense');
  const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
  api.addFinanceTransaction('Mercado', {
    accountId: card.id,
    categoryId: market.id,
    amountCents: 60_000,
    day: dayIn(NEXT_MONTH, 5),
    statementMonth: NEXT_MONTH,
    paymentMethod: 'credit',
  });
  api.addFinanceTransaction('Farmácia', {
    accountId: card.id,
    categoryId: market.id,
    amountCents: 10_000,
    day: dayIn(PREV_MONTH, 12),
    statementMonth: PREV_MONTH,
    paymentMethod: 'credit',
  });
  return { card, bank };
}

describe('detalhe da conta comum', () => {
  it('mostra o saldo do servidor e o extrato paginado da conta', async () => {
    const api = new FakeApi();
    const account = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
    const salary = api.addFinanceCategory('Salário', 'income');
    const food = api.addFinanceCategory('Alimentação', 'expense');
    const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
    api.addFinanceTransaction('Compra do mês', {
      accountId: account.id,
      categoryId: market.id,
      amountCents: 4_590,
      day: TODAY,
    });
    api.addFinanceTransaction('Salário', {
      kind: 'income',
      accountId: account.id,
      categoryId: salary.id,
      amountCents: 100_000,
      day: TODAY,
    });
    renderDetail(api, account.id);

    expect(await screen.findByRole('heading', { level: 1, name: 'Nubank' })).toBeVisible();
    expect(screen.getByText('Saldo atual')).toBeVisible();
    // 2.000,00 − 45,90 + 1.000,00 = 2.954,10, calculado no servidor (2.2).
    expect(screen.getByText('R$ 2.954,10')).toBeVisible();
    expect(await screen.findByText('Extrato')).toBeVisible();
    expect(screen.getByText('Compra do mês')).toBeVisible();
    expect(screen.getByText('Mercado')).toBeVisible();
    expect(screen.getByText('− R$ 45,90')).toBeVisible();
    expect(screen.getByText('+ R$ 1.000,00')).toBeVisible();
    expect(screen.getByLabelText('Despesa: − R$ 45,90')).toBeVisible();

    const calls = api.callsTo('GET', '/finance/transactions');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.query.get('accountId')).toBe(account.id);
    // A lista não soma nem recalcula: a tela só formata o que veio.
    expect(screen.queryByText('Carregar mais')).toBeNull();
  });

  it('avisa quando a conta está arquivada e mantém o histórico', async () => {
    const api = new FakeApi();
    const account = api.addFinanceAccount('Carteira', 'cash', {
      openingBalanceCents: 5_000,
      archivedAt: Date.now(),
    });
    renderDetail(api, account.id);

    expect(await screen.findByRole('status', { name: 'Conta arquivada' })).toBeVisible();
    expect(screen.getAllByText('R$ 50,00').length).toBeGreaterThan(0);
    expect(await screen.findByText('Nenhum lançamento ainda')).toBeVisible();
  });
});

describe('faturas do cartão', () => {
  it.each([
    ['open', 'Aberta'],
    ['closed', 'Fechada'],
    ['paid', 'Paga'],
    ['partial', 'Parcial'],
    ['overdue', 'Vencida'],
  ] as const satisfies readonly (readonly [FinanceStatementState, string])[])(
    'o estado %s aparece por texto e não só por cor',
    (state, label) => {
      render(<StatementStateBadge state={state} />);
      expect(screen.getByText(label)).toBeVisible();
    },
  );

  it('abre na fatura atual, mostra o estado por texto e navega entre os meses', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { card } = cardScenario(api);
    renderDetail(api, card.id);

    // O mês seguinte é a fatura aberta com movimento: é ela que a tela mostra primeiro.
    expect(
      await screen.findByText(`Fatura de ${monthShortLabel(NEXT_MONTH)}, Aberta`),
    ).toBeInTheDocument();
    expect(screen.getAllByText('R$ 600,00').length).toBeGreaterThan(0);
    expect(screen.getByText('Falta pagar R$ 600,00')).toBeVisible();
    expect(
      screen.getByRole('button', { name: `Fatura de ${monthShortLabel(PREV_MONTH)}, Vencida` }),
    ).toBeVisible();

    // Uma fatura vazia no meio do caminho continua navegável.
    await user.click(screen.getByRole('button', { name: 'Fatura anterior' }));
    expect(await screen.findByText(monthShortLabel(THIS_MONTH))).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Fatura anterior' }));
    expect(
      await screen.findByText(`Fatura de ${monthShortLabel(PREV_MONTH)}, Vencida`),
    ).toBeInTheDocument();
    expect(screen.getAllByText('R$ 100,00').length).toBeGreaterThan(0);
    expect(screen.getByText('Farmácia')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Próxima fatura' }));
    await user.click(screen.getByRole('button', { name: 'Próxima fatura' }));
    expect(
      await screen.findByText(`Fatura de ${monthShortLabel(NEXT_MONTH)}, Aberta`),
    ).toBeInTheDocument();
    expect(screen.getByText('Mercado')).toBeVisible();
  });

  it('paga a fatura inteira com o valor padrão e o estado vira Paga', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { card } = cardScenario(api);
    renderDetail(api, card.id);

    await user.click(await screen.findByRole('button', { name: 'Pagar fatura' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Valor do pagamento')).toHaveValue('600,00');
    expect(within(dialog).getByLabelText('Conta pagadora')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Pagar' }));

    expect(await screen.findByText('Fatura paga')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: `Fatura de ${monthShortLabel(NEXT_MONTH)}, Paga` }),
    ).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Pagar fatura' })).toBeDisabled();

    const payments = api.callsTo('POST', `/finance/cards/${card.id}/statements/${NEXT_MONTH}/pay`);
    expect(payments).toHaveLength(1);
    expect(payments[0]?.body).toMatchObject({ amountCents: 60_000 });
  });

  it('fecha o diálogo ao pagar e não deixa um segundo clique pagar a fatura seguinte (QA-5-02)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { card } = cardScenario(api);
    // Uma segunda fatura aberta com movimento: depois do pagamento ela vira a "atual" e é o
    // que antes reapontava o diálogo ainda aberto.
    api.addFinanceTransaction('Notebook', {
      accountId: card.id,
      amountCents: 30_000,
      day: dayIn(FOLLOWING_MONTH, 5),
      statementMonth: FOLLOWING_MONTH,
      paymentMethod: 'credit',
    });
    renderDetail(api, card.id);

    await user.click(await screen.findByRole('button', { name: 'Pagar fatura' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Valor do pagamento')).toHaveValue('600,00');
    await user.click(within(dialog).getByRole('button', { name: 'Pagar' }));

    expect(await screen.findByText('Fatura paga')).toBeVisible();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    // A lista já mostra a próxima fatura e o botão volta a ficar disponível para ela, mas o
    // diálogo foi fechado antes: nada de pagar em sequência sem pedir.
    expect(
      await screen.findByText(`Fatura de ${monthShortLabel(FOLLOWING_MONTH)}, Aberta`),
    ).toBeVisible();
    expect(await screen.findByRole('button', { name: 'Pagar fatura' })).toBeEnabled();
    expect(
      api.callsTo('POST', `/finance/cards/${card.id}/statements/${NEXT_MONTH}/pay`),
    ).toHaveLength(1);
    expect(
      api.callsTo('POST', `/finance/cards/${card.id}/statements/${FOLLOWING_MONTH}/pay`),
    ).toHaveLength(0);
  });

  it('aceita pagamento parcial e fecha a fatura depois', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { card } = cardScenario(api);
    renderDetail(api, card.id);

    await user.click(await screen.findByRole('button', { name: 'Fatura anterior' }));
    await user.click(await screen.findByRole('button', { name: 'Fatura anterior' }));
    expect(
      await screen.findByText(`Fatura de ${monthShortLabel(PREV_MONTH)}, Vencida`),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Pagar fatura' }));
    const first = await screen.findByRole('dialog');
    const amount = within(first).getByLabelText('Valor do pagamento');
    await user.clear(amount);
    await user.type(amount, '50,00');
    await user.click(within(first).getByRole('button', { name: 'Pagar' }));

    expect(await screen.findByText('Pagamento registrado')).toBeInTheDocument();
    // Parcial e vencida é `overdue` (o servidor ordena pago → vencida → parcial → fechada →
    // aberta, REV-5-16); a tela mostra o que o servidor devolve.
    expect(
      await screen.findByRole('button', {
        name: `Fatura de ${monthShortLabel(PREV_MONTH)}, Vencida`,
      }),
    ).toBeVisible();
    expect(await screen.findByText('Falta pagar R$ 50,00')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Pagar fatura' }));
    const second = await screen.findByRole('dialog');
    expect(within(second).getByLabelText('Valor do pagamento')).toHaveValue('50,00');
    await user.click(within(second).getByRole('button', { name: 'Pagar' }));

    expect(await screen.findByText('Fatura paga')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: `Fatura de ${monthShortLabel(PREV_MONTH)}, Paga` }),
    ).toBeVisible();

    const payments = api.callsTo('POST', `/finance/cards/${card.id}/statements/${PREV_MONTH}/pay`);
    expect(payments.map((call) => call.body)).toMatchObject([
      { amountCents: 5_000 },
      { amountCents: 5_000 },
    ]);
  });

  it('mostra as parcelas e o limite usado e disponível', async () => {
    const api = new FakeApi();
    const { card } = cardScenario(api);
    api.addFinanceTransaction('Notebook', {
      accountId: card.id,
      amountCents: 30_000,
      day: dayIn(NEXT_MONTH, 6),
      statementMonth: NEXT_MONTH,
      installmentGroupId: 'grupo-1',
      installmentIndex: 1,
      installmentCount: 3,
      paymentMethod: 'credit',
    });
    renderDetail(api, card.id);

    expect(await screen.findByText('1/3')).toBeVisible();
    expect(screen.getByText('Limite usado')).toBeVisible();
    expect(screen.getByText('Disponível')).toBeVisible();
    expect(screen.getByText('R$ 4.000,00')).toBeVisible();
  });

  it('o teclado abre o pagamento e os alvos de 360 px têm 44 px', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { card } = cardScenario(api);
    renderDetail(api, card.id);

    const previous = await screen.findByRole('button', { name: 'Fatura anterior' });
    expect(previous).toHaveClass('max-sm:size-11');
    const pay = await screen.findByRole('button', { name: 'Pagar fatura' });
    expect(pay).toHaveClass('max-sm:min-h-11');

    pay.focus();
    expect(pay).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog')).toBeVisible();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
  });
});
