import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { TravelTripDetail } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TripItinerary } from './trip-itinerary.tsx';

function fakeDataTransfer() {
  const data = new Map<string, string>();
  return {
    setData: (type: string, value: string) => {
      data.set(type, value);
    },
    getData: (type: string) => data.get(type) ?? '',
    effectAllowed: 'none',
    dropEffect: 'none',
  };
}

function renderItinerary(api: FakeApi, trip: TravelTripDetail) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/viagens/${trip.id}?aba=roteiro`]}>
        <TripItinerary trip={trip} />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seed(api: FakeApi) {
  api.now = Date.UTC(2026, 10, 22, 12);
  return api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
    stops: [
      {
        city: 'Lisboa',
        country: 'Portugal',
        countryCode: 'PT',
        startDay: '2027-03-03',
        endDay: '2027-03-06',
      },
      {
        city: 'Porto',
        country: 'Portugal',
        countryCode: 'PT',
        startDay: '2027-03-06',
        endDay: '2027-03-09',
      },
    ],
  });
}

describe('roteiro da viagem', () => {
  it('mostra os dias, a reserva derivada e abre a reserva', async () => {
    const api = new FakeApi();
    const trip = seed(api);
    api.addTravelReservation(trip.id, {
      type: 'flight',
      title: 'Voo TP 123',
      startAt: Date.UTC(2027, 2, 3, 22, 40),
      endAt: Date.UTC(2027, 2, 4, 1, 0),
      timeZone: 'Europe/Lisbon',
      place: 'Lisboa',
      status: 'confirmed',
    });
    renderItinerary(api, trip);

    const day = await screen.findByRole('region', { name: 'Dia 03/03/2027' });
    const link = within(day).getByRole('link', { name: 'Abrir a reserva Voo TP 123' });
    expect(link).toHaveAttribute(
      'href',
      `/viagens/${trip.id}?aba=reservas&reserva=${api.travelReservations[0]?.id ?? ''}`,
    );
    expect(within(day).getByText('Voo')).toBeVisible();
    expect(within(day).getByText('Lisboa')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Dia 09/03/2027' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Sem dia' })).toBeVisible();
    expect(within(day).getByText('22:40')).toBeVisible();
  });

  it('arrasta um item antes de outro no mesmo dia', async () => {
    const api = new FakeApi();
    const trip = seed(api);
    const first = api.addTravelItineraryItem(trip.id, {
      title: 'Pastéis de Belém',
      day: '2027-03-04',
    });
    const second = api.addTravelItineraryItem(trip.id, {
      title: 'Torre de Belém',
      day: '2027-03-04',
    });
    renderItinerary(api, trip);

    const day = await screen.findByRole('region', { name: 'Dia 04/03/2027' });
    const source = within(day).getByText('Torre de Belém').closest('article');
    const target = within(day).getByText('Pastéis de Belém').closest('article');
    if (source === null || target === null) throw new Error('Item não encontrado.');
    const dataTransfer = fakeDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() => {
      expect(
        api.callsTo('POST', `/travel/trips/${trip.id}/itinerary/${second.id}/move`),
      ).toHaveLength(1);
    });
    expect(
      api.callsTo('POST', `/travel/trips/${trip.id}/itinerary/${second.id}/move`)[0]?.body,
    ).toMatchObject({ day: '2027-03-04', beforeId: first.id });
  });

  it('move para outro dia arrastando e anuncia', async () => {
    const api = new FakeApi();
    const trip = seed(api);
    const item = api.addTravelItineraryItem(trip.id, {
      title: 'Pastéis de Belém',
      day: '2027-03-04',
    });
    renderItinerary(api, trip);

    const sourceDay = await screen.findByRole('region', { name: 'Dia 04/03/2027' });
    const targetDay = await screen.findByRole('region', { name: 'Dia 05/03/2027' });
    const source = within(sourceDay).getByText('Pastéis de Belém').closest('article');
    if (source === null) throw new Error('Item não encontrado.');
    const dataTransfer = fakeDataTransfer();
    fireEvent.dragStart(source, { dataTransfer });
    fireEvent.dragOver(targetDay, { dataTransfer });
    fireEvent.drop(targetDay, { dataTransfer });

    await waitFor(() => {
      expect(api.travelItinerary.find((entry) => entry.id === item.id)?.day).toBe('2027-03-05');
    });
    expect(await screen.findByText('Item movido')).toBeVisible();
  });

  it('move pelo teclado com "Mover para…" e desfaz', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    const item = api.addTravelItineraryItem(trip.id, {
      title: 'Pastéis de Belém',
      day: '2027-03-04',
    });
    renderItinerary(api, trip);

    const day = await screen.findByRole('region', { name: 'Dia 04/03/2027' });
    await user.click(within(day).getByRole('button', { name: 'Ações de Pastéis de Belém' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Mover para…' }));
    const dialog = await screen.findByRole('dialog', { name: 'Mover item' });
    await user.click(within(dialog).getByRole('radio', { name: 'Mover para 05/03/2027' }));
    await user.click(within(dialog).getByRole('button', { name: 'Mover' }));

    await waitFor(() => {
      expect(
        api.callsTo('POST', `/travel/trips/${trip.id}/itinerary/${item.id}/move`)[0]?.body,
      ).toMatchObject({ day: '2027-03-05' });
    });

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
  });

  it('cria e edita um item, inclusive em Sem dia', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    renderItinerary(api, trip);

    const undated = await screen.findByRole('region', { name: 'Sem dia' });
    await user.click(within(undated).getByRole('button', { name: 'Adicionar item' }));
    const dialog = await screen.findByRole('dialog', { name: 'Novo item do roteiro' });
    await user.selectOptions(within(dialog).getByLabelText('Dia'), '');
    await user.type(within(dialog).getByLabelText('Título'), 'Livre');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar item' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/trips/${trip.id}/itinerary`)).toHaveLength(1);
    });
    expect(api.callsTo('POST', `/travel/trips/${trip.id}/itinerary`)[0]?.body).toMatchObject({
      day: null,
      title: 'Livre',
    });

    const created = api.travelItinerary.find((entry) => entry.title === 'Livre');
    if (created === undefined) throw new Error('Item não criado.');
    const next = await screen.findByRole('region', { name: 'Sem dia' });
    await user.click(await within(next).findByRole('button', { name: 'Ações de Livre' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Editar item do roteiro' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Editar item do roteiro' });
    await user.clear(within(editDialog).getByLabelText('Título'));
    await user.type(within(editDialog).getByLabelText('Título'), 'Livre e leve');
    await user.selectOptions(within(editDialog).getByLabelText('Dia'), '2027-03-06');
    await user.click(within(editDialog).getByRole('button', { name: 'Salvar item' }));

    await waitFor(() => {
      expect(
        api.callsTo('PATCH', `/travel/trips/${trip.id}/itinerary/${created.id}`)[0]?.body,
      ).toMatchObject({ day: '2027-03-06', title: 'Livre e leve', baseRevision: 1 });
    });
  });

  it('transforma o item em tarefa e marca o local como visitado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    api.addTravelItineraryItem(trip.id, {
      title: 'Mosteiro dos Jerónimos',
      day: '2027-03-04',
      place: 'Belém',
    });
    renderItinerary(api, trip);

    const day = await screen.findByRole('region', { name: 'Dia 04/03/2027' });
    await user.click(within(day).getByRole('button', { name: 'Ações de Mosteiro dos Jerónimos' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Transformar em tarefa' }));
    expect(await screen.findByRole('link', { name: 'Abrir a tarefa' })).toHaveAttribute(
      'href',
      expect.stringContaining('/projetos/tarefas?tarefa='),
    );

    await user.click(within(day).getByRole('button', { name: 'Ações de Mosteiro dos Jerónimos' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Marcar local como visitado' }));
    const dialog = await screen.findByRole('dialog', { name: 'Marcar local como visitado' });
    await user.click(within(dialog).getByRole('button', { name: 'Marcar como visitado' }));

    await waitFor(() => {
      expect(api.travelPlaces).toHaveLength(1);
    });
    expect(api.travelPlaces[0]).toMatchObject({
      kind: 'visited',
      countryCode: 'PT',
      tripId: trip.id,
      visitedDay: '2027-03-04',
      city: 'Belém',
    });
    expect(
      api.calls.find((call) => call.method === 'POST' && call.path === '/travel/places')?.body,
    ).toMatchObject({ countryCode: 'PT' });
  });
});
