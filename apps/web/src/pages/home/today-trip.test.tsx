import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { TodayTrip } from './today-trip.tsx';

function renderCard(api: FakeApi) {
  const user = userEvent.setup();
  api.install();
  const router = createMemoryRouter(
    [
      { path: '/', element: <TodayTrip /> },
      { path: '/viagens/:tripId', element: <p>detalhe da viagem</p> },
      { path: '/viagens/quero-conhecer', element: <p>quero conhecer</p> },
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

describe('cartão de embarque da Início', () => {
  it('mostra o destino, a contagem, a próxima reserva e o anel da mala antes da viagem', async () => {
    const api = new FakeApi();
    const trip = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2026-11-25',
      endDay: '2026-11-30',
      stops: [
        {
          city: 'Lisboa',
          country: 'Portugal',
          startDay: '2026-11-25',
          endDay: '2026-11-30',
        },
      ],
      seedChecklists: true,
    });
    api.addTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo TP 82',
      startAt: Date.parse('2026-11-25T22:40:00Z'),
      endAt: Date.parse('2026-11-26T02:00:00Z'),
      timeZone: 'Europe/Lisbon',
      confirmationCode: 'ZXCV99',
    });
    for (const item of api.travelChecklistItems
      .filter((entry) => entry.deletedAt === null)
      .slice(0, 2)) {
      item.checked = true;
    }

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Próxima viagem' });
    expect(card).toHaveClass('max-w-[460px]');
    expect(within(card).getByText('LIS')).toBeInTheDocument();
    expect(within(card).getAllByText('Lisboa e Porto 2027').length).toBeGreaterThan(0);
    expect(
      within(card).getByRole('img', { name: 'Faltam 12 dias para a viagem a Lisboa e Porto 2027' }),
    ).toBeInTheDocument();
    expect(within(card).getByText('faltam')).toBeInTheDocument();
    expect(within(card).getByText('Próxima reserva')).toBeInTheDocument();
    expect(within(card).getByText('Voo TP 82')).toBeInTheDocument();
    expect(within(card).getByText('25/11 · 22:40')).toBeInTheDocument();
    expect(
      within(card).getByRole('img', { name: 'Checklist Mala: 2 de 5 itens prontos' }),
    ).toBeInTheDocument();
    expect(within(card).getByText('2 de 5')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Abrir viagem' })).toHaveAttribute(
      'href',
      `/viagens/${trip.id}`,
    );
  });

  it('limita o bloco do destino para o nome longo não engolir a linha do voo', async () => {
    const api = new FakeApi();
    const longName =
      'Portugal em família: Lisboa, Porto, Sintra, Cascais e Óbidos com roteiro detalhado e diário e diário e diário'.slice(
        0,
        120,
      );
    api.addTravelTrip(longName, {
      startDay: '2026-11-25',
      endDay: '2026-11-30',
      stops: [
        {
          city: 'Lisboa',
          country: 'Portugal',
          startDay: '2026-11-25',
          endDay: '2026-11-30',
        },
      ],
    });
    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Próxima viagem' });
    const labels = within(card).getAllByText(longName);
    const routeLabel = labels.find((label) => label.className.includes('truncate'));
    if (routeLabel === undefined) throw new Error('Nome da rota não achado');
    expect(routeLabel.parentElement).toHaveClass('min-w-0');
    const route = routeLabel.closest('.grid.items-end');
    expect(route?.className).toContain('minmax(0,55%)');
  });

  it('vira "Dia N de M" com o roteiro de hoje durante a viagem', async () => {
    const api = new FakeApi();
    const trip = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2026-11-11',
      endDay: '2026-11-17',
      stops: [
        {
          city: 'Lisboa',
          country: 'Portugal',
          startDay: '2026-11-11',
          endDay: '2026-11-17',
        },
      ],
    });
    api.addTravelItineraryItem(trip.id, {
      day: '2026-11-13',
      title: 'Pastéis de Belém',
      time: '09:00',
    });
    api.addTravelItineraryItem(trip.id, {
      day: '2026-11-13',
      title: 'Torre de Belém',
      time: '13:30',
    });
    api.addTravelItineraryItem(trip.id, {
      day: '2026-11-13',
      title: 'Fado na Alfama',
      time: '20:00',
    });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Viagem em curso' });
    expect(within(card).getByRole('img', { name: 'Dia 3 de 7 da viagem' })).toBeInTheDocument();
    expect(within(card).getByText('dia')).toBeInTheDocument();
    expect(within(card).getByText('de 7')).toBeInTheDocument();
    const itinerary = within(card).getByRole('list', { name: 'Roteiro de hoje' });
    expect(within(itinerary).getAllByRole('listitem')).toHaveLength(3);
    expect(within(itinerary).getByText('09:00')).toBeInTheDocument();
    expect(within(itinerary).getByText('Pastéis de Belém')).toBeInTheDocument();
  });

  it('sem viagem marcada, sorteia um lugar de "Quero conhecer" e cria a viagem sonho', async () => {
    const api = new FakeApi();
    const place = api.addTravelPlace('Kyoto', { city: 'Kyoto', country: 'Japão' });

    const { router, user } = renderCard(api);

    const card = await screen.findByRole('region', { name: 'Quero conhecer' });
    expect(card).toHaveClass('max-w-[460px]');
    expect(within(card).getByText('Que tal')).toBeInTheDocument();
    expect(within(card).getByText('Kyoto?')).toBeInTheDocument();
    expect(within(card).getAllByText(/Japão/).length).toBeGreaterThan(0);
    expect(within(card).getByText('Sem data marcada')).toBeInTheDocument();
    expect(card.textContent).toContain('Kyoto, Japão · sorteado de Quero conhecer');
    expect(card.textContent).not.toContain('Â·');

    await user.click(within(card).getByRole('button', { name: 'Planejar viagem' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/places/${place.id}/trip`)).toHaveLength(1);
    });
    await waitFor(() => {
      expect(router.state.location.pathname).toMatch(/^\/viagens\/./);
    });
  });

  it('mostra a capa da galeria com véu água-marinha', async () => {
    const api = new FakeApi();
    const trip = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2026-11-25',
      endDay: '2026-11-30',
    });
    const photo = api.addTravelPhoto(trip.id, { fileName: 'lisboa.jpg' });

    renderCard(api);

    const card = await screen.findByRole('region', { name: 'Próxima viagem' });
    expect(
      within(card).getByRole('img', { name: 'Capa da viagem Lisboa e Porto 2027' }),
    ).toHaveAttribute('src', `/api/v1/files/${photo.fileId}`);
  });

  it('entra na Início, no molde dos cartões da home', async () => {
    const api = new FakeApi();
    const trip = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2026-11-25',
      endDay: '2026-11-30',
    });

    renderApp('/', { api });

    const card = await screen.findByRole('region', { name: 'Próxima viagem' });
    expect(within(card).getByRole('link', { name: 'Abrir viagem' })).toHaveAttribute(
      'href',
      `/viagens/${trip.id}`,
    );
    await waitFor(() => {
      expect(api.callsTo('GET', '/travel/trips/overview')).toHaveLength(1);
    });
  });

  it('não aparece quando não há viagem nem lugar em "Quero conhecer"', async () => {
    const api = new FakeApi();

    renderApp('/', { api });

    await screen.findByRole('region', { name: 'Agenda de hoje' });
    await waitFor(() => {
      expect(api.callsTo('GET', '/travel/trips/overview')).toHaveLength(1);
    });
    expect(screen.queryByRole('region', { name: 'Próxima viagem' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Viagem em curso' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Quero conhecer' })).not.toBeInTheDocument();
  });
});
