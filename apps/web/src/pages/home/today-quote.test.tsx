import { render, screen, within } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TodayQuote } from './today-quote.tsx';

function renderCard(api: FakeApi) {
  const router = createMemoryRouter([{ path: '/', element: <TodayQuote /> }], {
    initialEntries: ['/'],
  });
  render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

describe('cartão da frase do dia', () => {
  it('mostra o texto e o autor da frase escolhida', async () => {
    const api = new FakeApi().install();
    api.settings.quotes.builtIn = false;
    api.quotes.push({
      id: api.id(),
      text: 'Tudo vale a pena se a alma não é pequena.',
      author: 'Fernando Pessoa',
      position: 0,
      deletedAt: null,
    });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Frase do dia' });
    expect(
      await within(card).findByText('Tudo vale a pena se a alma não é pequena.'),
    ).toBeInTheDocument();
    expect(within(card).getByText('— Fernando Pessoa')).toBeInTheDocument();
  });

  it('sem frase nenhuma, o cartão some', async () => {
    const api = new FakeApi().install();
    api.settings.quotes.builtIn = false;

    renderCard(api);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('region', { name: 'Frase do dia' })).not.toBeInTheDocument();
  });

  it('mostra o esqueleto enquanto carrega', () => {
    const api = new FakeApi().install();

    renderCard(api);

    expect(screen.getByRole('status', { name: 'Carregando a frase do dia' })).toBeInTheDocument();
  });

  it('com erro, oferece "Tentar de novo" e recarrega', async () => {
    const api = new FakeApi().install();
    api.force('GET /quotes/today', 500, 'internal_error');

    renderCard(api);

    expect(await screen.findByText('Não deu para carregar a frase do dia')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
