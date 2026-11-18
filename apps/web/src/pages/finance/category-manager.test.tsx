import { TIME_ZONE } from '@cupula/i18n';
import { I18nProvider } from '@cupula/i18n/react';
import { ToastProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { FinanceAccountsPage } from './accounts-page.tsx';
import { todayDay } from './finance-format.ts';

/*
 * Gerenciador de categorias (contrato da fase 5, seção 2.3), contra a fake-api.
 *
 * A árvore é de dois níveis: raiz e subcategoria, cada uma de receita ou despesa. O que este
 * teste protege: criar raiz e filha com o tipo certo, e apagar com lançamentos **escolhendo
 * quem recebe** — sem escolha o servidor recusa (409) e a tela pede a escolha em vez de sumir.
 */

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

async function openManager(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Categorias' }));
  return screen.getByRole('dialog', { name: 'Categorias' });
}

describe('categorias de Finanças', () => {
  it('mostra a árvore de dois níveis nas duas naturezas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const food = api.addFinanceCategory('Alimentação', 'expense');
    api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
    api.addFinanceCategory('Salário', 'income');
    renderAccounts(api);

    const dialog = await openManager(user);
    expect(within(dialog).getByRole('heading', { name: 'Despesas' })).toBeVisible();
    expect(within(dialog).getByRole('heading', { name: 'Receitas' })).toBeVisible();
    expect(within(dialog).getByText('Alimentação')).toBeVisible();
    expect(within(dialog).getByText('Mercado')).toBeVisible();
    expect(within(dialog).getByText('Salário')).toBeVisible();
  });

  it('cria categoria raiz e subcategoria com o tipo e a mãe certos', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const food = api.addFinanceCategory('Alimentação', 'expense');
    renderAccounts(api);

    const dialog = await openManager(user);
    await user.click(within(dialog).getByRole('button', { name: 'Nova categoria de despesa' }));
    const name = within(dialog).getByLabelText('Nome');
    await user.type(name, 'Transporte');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByText('Categoria criada')).toBeVisible();
    expect(within(dialog).getByText('Transporte')).toBeVisible();
    expect(api.callsTo('POST', '/finance/categories')[0]?.body).toMatchObject({
      name: 'Transporte',
      kind: 'expense',
      parentId: null,
    });

    await user.click(
      within(dialog).getByRole('button', { name: 'Nova subcategoria em Alimentação' }),
    );
    expect(within(dialog).getByText('Dentro de "Alimentação".')).toBeVisible();
    const childName = within(dialog).getByLabelText('Nome');
    await user.type(childName, 'Padaria');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));

    expect(await within(dialog).findByText('Padaria')).toBeVisible();
    expect(api.callsTo('POST', '/finance/categories')[1]?.body).toMatchObject({
      name: 'Padaria',
      kind: 'expense',
      parentId: food.id,
    });
  });

  it('apaga com lançamentos movendo para a categoria escolhida, antes e depois do 409', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.now = Date.now();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const food = api.addFinanceCategory('Alimentação', 'expense');
    const market = api.addFinanceCategory('Mercado', 'expense', { parentId: food.id });
    const leisure = api.addFinanceCategory('Lazer', 'expense');
    api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      categoryId: market.id,
      day: todayDay(TIME_ZONE),
      amountCents: 4_590,
    });
    renderAccounts(api);

    const dialog = await openManager(user);
    await user.click(within(dialog).getByRole('button', { name: 'Apagar Mercado' }));
    const confirm = within(dialog).getByRole('alertdialog', { name: 'Apagar "Mercado"?' });

    // Sem destino, o servidor recusa porque há lançamentos (2.3).
    await user.click(within(confirm).getByRole('button', { name: 'Apagar categoria' }));
    expect(
      await within(confirm).findByText('Esta categoria tem lançamentos. Escolha para onde mover.'),
    ).toBeVisible();

    await user.selectOptions(within(confirm).getByLabelText('Mover para'), leisure.id);
    await user.click(within(confirm).getByRole('button', { name: 'Apagar categoria' }));

    expect(await screen.findByText('Categoria apagada')).toBeVisible();
    const deleteCall = api.callsTo('DELETE', `/finance/categories/${market.id}`).at(-1);
    expect(deleteCall?.query.get('moveTo')).toBe(leisure.id);
    expect(api.financeTransactions[0]?.categoryId).toBe(leisure.id);
    expect(within(dialog).queryByText('Mercado')).toBeNull();
  });
});
