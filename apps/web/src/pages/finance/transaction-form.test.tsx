import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { REMEMBERED_ACCOUNT_KEY, remember, rememberedCategoryKey } from './finance-remember.ts';
import { TransactionForm } from './transaction-form.tsx';

/*
 * Lançamento rápido (contrato da fase 5, seção 7.2), contra a fake-api.
 *
 * O valor vem primeiro, o tipo são três botões e salvar mantém o formulário aberto. "Mais
 * opções" esconde o que é menos usado; parcelas só existem em despesa no cartão. Texto
 * inválido é recusado na tela sem chamar a API, e a conta e a categoria voltam do último uso.
 */

function setup() {
  const api = new FakeApi();
  api.now = Date.now();
  const checking = api.addFinanceAccount('Nubank', 'checking', { openingBalanceCents: 200_000 });
  const cash = api.addFinanceAccount('Carteira', 'cash', { position: 1 });
  const card = api.addFinanceAccount('Visa', 'credit_card', {
    closingDay: 3,
    dueDay: 10,
    creditLimitCents: 500_000,
    position: 2,
  });
  const food = api.addFinanceCategory('Alimentação', 'expense');
  const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
  const salary = api.addFinanceCategory('Salário', 'income');
  return { api, checking, cash, card, food, market, salary };
}

function renderForm(api: FakeApi) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 }, mutations: { retry: false } },
  });
  api.install();
  render(
    <I18nProvider>
      <QueryClientProvider client={client}>
        <ToastProvider regionLabel="Avisos" closeLabel="Fechar">
          <TransactionForm open transaction={null} onOpenChange={() => undefined} />
        </ToastProvider>
      </QueryClientProvider>
    </I18nProvider>,
  );
  return { api, client };
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('lançamento rápido', () => {
  it('começa pelo valor e esconde o resto em "mais opções"', async () => {
    const user = userEvent.setup();
    const { api } = setup();
    renderForm(api);

    const amount = await screen.findByLabelText('Valor');
    expect(amount).toHaveFocus();
    expect(screen.queryByLabelText('Forma de pagamento')).toBeNull();
    expect(screen.queryByLabelText('Parcelas')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Mais opções' }));
    expect(screen.getByLabelText('Forma de pagamento')).toBeVisible();
    expect(screen.getByLabelText('Parcelas')).toBeVisible();
    expect(screen.getByLabelText('Nota')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Tags do lançamento' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Escolher arquivos' })).toBeVisible();
    expect(screen.getByText('Nota ligada')).toBeVisible();
  });

  it('libera parcelas só em despesa no cartão', async () => {
    const user = userEvent.setup();
    const { api, card } = setup();
    renderForm(api);

    await user.click(await screen.findByRole('button', { name: 'Mais opções' }));
    expect(screen.getByLabelText('Parcelas')).toBeDisabled();

    await user.selectOptions(screen.getByLabelText('Conta'), card.id);
    expect(screen.getByLabelText('Parcelas')).toBeEnabled();

    await user.click(screen.getByRole('button', { name: 'Receita' }));
    expect(screen.getByLabelText('Parcelas')).toBeDisabled();
  });

  it('recusa valor inválido na tela, sem chamar a API', async () => {
    const user = userEvent.setup();
    const { api, market } = setup();
    renderForm(api);

    await user.type(await screen.findByLabelText('Valor'), '12,345');
    await user.selectOptions(screen.getByLabelText('Categoria'), market.id);
    await user.click(screen.getByRole('button', { name: 'Lançar' }));

    expect(await screen.findByText('Valor inválido. Use, por exemplo, 45,90.')).toBeVisible();
    expect(api.callsTo('POST', '/finance/transactions')).toHaveLength(0);
  });

  it('lembra a conta e a categoria do último uso', async () => {
    const { api, card, market } = setup();
    remember(REMEMBERED_ACCOUNT_KEY, card.id);
    remember(rememberedCategoryKey('expense'), market.id);
    renderForm(api);

    await waitFor(() => {
      expect(screen.getByLabelText('Conta')).toHaveValue(card.id);
    });
    expect(screen.getByLabelText('Categoria')).toHaveValue(market.id);
  });

  it('mantém o formulário aberto e limpa o valor para o próximo', async () => {
    const user = userEvent.setup();
    const { api, market } = setup();
    renderForm(api);

    const amount = await screen.findByLabelText('Valor');
    await user.type(amount, '45,90');
    await user.selectOptions(screen.getByLabelText('Categoria'), market.id);
    await user.click(screen.getByRole('button', { name: 'Lançar' }));

    expect(await screen.findByText('Lançamento salvo')).toBeVisible();
    await waitFor(() => {
      expect(screen.getByLabelText('Valor')).toHaveValue('');
    });
    expect(screen.getByRole('dialog', { name: 'Novo lançamento' })).toBeVisible();

    await user.type(screen.getByLabelText('Valor'), '10,00');
    await user.click(screen.getByRole('button', { name: 'Lançar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/finance/transactions')).toHaveLength(2);
    });
    const first = api.callsTo('POST', '/finance/transactions')[0];
    expect(first?.body).toMatchObject({
      kind: 'expense',
      amountCents: 4_590,
      categoryId: market.id,
      description: 'Alimentação › Mercado',
    });
  });

  it('sobe o anexo escolar depois de salvar o lançamento', async () => {
    const user = userEvent.setup();
    const { api, market } = setup();
    renderForm(api);

    await user.click(await screen.findByRole('button', { name: 'Mais opções' }));
    await user.upload(
      screen.getByLabelText('Escolher arquivos'),
      new File(['cupom'], 'cupom.png', { type: 'image/png' }),
    );
    await user.type(screen.getByLabelText('Valor'), '20,00');
    await user.selectOptions(screen.getByLabelText('Categoria'), market.id);
    await user.click(screen.getByRole('button', { name: 'Lançar' }));

    await waitFor(() => {
      expect(api.financeAttachments).toHaveLength(1);
    });
    expect(api.financeAttachments[0]?.transactionId).toBe(api.financeTransactions[0]?.id);
  });

  it('manda as tags escolhidas no mesmo salvamento', async () => {
    const user = userEvent.setup();
    const { api, market } = setup();
    const tag = {
      id: api.id(),
      name: 'Casa',
      color: null,
      createdAt: api.now,
      updatedAt: api.now,
    };
    api.tags.push(tag);
    renderForm(api);

    await user.click(await screen.findByRole('button', { name: 'Mais opções' }));
    await user.click(screen.getByRole('button', { name: 'Tags do lançamento' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Marcar a tag Casa' }));
    await user.type(screen.getByLabelText('Valor'), '30,00');
    await user.selectOptions(screen.getByLabelText('Categoria'), market.id);
    await user.click(screen.getByRole('button', { name: 'Lançar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/finance/transactions')).toHaveLength(1);
    });
    expect(api.callsTo('POST', '/finance/transactions')[0]?.body).toMatchObject({
      tagIds: [tag.id],
    });
  });
});
