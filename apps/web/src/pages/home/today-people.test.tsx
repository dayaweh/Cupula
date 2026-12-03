import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { TodayPeople } from './today-people.tsx';

function renderCard(api: FakeApi) {
  const user = userEvent.setup();
  api.install();
  const router = createMemoryRouter(
    [
      { path: '/', element: <TodayPeople /> },
      { path: '/pessoas/:personId', element: <p>detalhe da pessoa</p> },
      { path: '/pessoas/aniversarios', element: <p>aniversários</p> },
      { path: '/pessoas/a-contatar', element: <p>a contatar</p> },
    ],
    { initialEntries: ['/'] },
  );
  const view = render(
    <AppProviders initialStatus={api.status()}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { api, router, user, ...view };
}

describe('cartão de Pessoas da Início', () => {
  it('mostra os aniversários próximos com dia, idade e dias que faltam, levando ao detalhe', async () => {
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado', {
      birthMonth: 11,
      birthDay: 20,
      birthYear: 1992,
    });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Pessoas' });
    expect(
      await within(card).findByRole('heading', { name: 'Aniversários próximos' }),
    ).toBeInTheDocument();
    expect(within(card).getByText('20/11')).toBeInTheDocument();
    expect(within(card).getByText('Faz 34 anos')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Helena Prado' })).toHaveAttribute(
      'href',
      `/pessoas/${helena.id}`,
    );
  });

  it('mostra quem está a contatar e a ação rápida "falei com ela"', async () => {
    const api = new FakeApi();
    const ruth = api.addPerson('Dona Ruth', {
      contactEveryDays: 30,
      cadenceStartedDay: '2026-09-01',
    });

    const { user } = renderCard(api);

    const card = await screen.findByRole('region', { name: 'Pessoas' });
    expect(await within(card).findByRole('heading', { name: 'A contatar' })).toBeInTheDocument();
    expect(within(card).getByText('Sem contato: nunca')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Dona Ruth' })).toHaveAttribute(
      'href',
      `/pessoas/${ruth.id}`,
    );

    await user.click(within(card).getByRole('button', { name: 'Falei com ela, Dona Ruth' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/people/${ruth.id}/contact`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Pessoas' })).not.toBeInTheDocument();
    });
  });

  it('liga às visões de aniversários e a contatar', async () => {
    const api = new FakeApi();
    api.addPerson('Helena Prado', { birthMonth: 11, birthDay: 20, birthYear: 1992 });
    api.addPerson('Dona Ruth', { contactEveryDays: 30, cadenceStartedDay: '2026-09-01' });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Pessoas' });
    expect(await within(card).findByRole('link', { name: 'Ver aniversários' })).toHaveAttribute(
      'href',
      '/pessoas/aniversarios',
    );
    expect(within(card).getByRole('link', { name: 'Ver quem contatar' })).toHaveAttribute(
      'href',
      '/pessoas/a-contatar',
    );
  });

  it('some da Início quando não há aniversário próximo nem pessoa a contatar', async () => {
    const api = new FakeApi();

    renderApp('/', { api });

    expect(await screen.findByRole('region', { name: 'Agenda de hoje' })).toBeInTheDocument();
    await waitFor(() => {
      expect(api.callsTo('GET', '/people/overview')).toHaveLength(1);
    });
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Pessoas' })).not.toBeInTheDocument();
    });
  });
});
