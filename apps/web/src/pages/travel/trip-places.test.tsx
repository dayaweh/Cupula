import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { TravelTripDetail } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TripPlaces } from './trip-places.tsx';

function setup(api: FakeApi, trip: TravelTripDetail) {
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/viagens/${trip.id}?aba=lugares`]}>
        <TripPlaces trip={trip} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('lugares da viagem', () => {
  it('lista os lugares visitados com o dia e o mapa externo', async () => {
    const api = new FakeApi();
    const trip = api.addTravelTrip('Lisboa 2027', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    api.addTravelPlace('Torre de Belém', {
      kind: 'visited',
      city: 'Lisboa',
      country: 'Portugal',
      countryCode: 'PT',
      lat: 38.6916,
      lon: -9.216,
      visitedDay: '2027-03-04',
      tripId: trip.id,
    });
    setup(api, trip);

    expect(await screen.findByText('Torre de Belém')).toBeVisible();
    expect(screen.getByText('Visitado em 4 mar 2027')).toBeVisible();
    const link = screen.getByRole('link', { name: 'Abrir no mapa' });
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
  });

  it('mostra o vazio quando a viagem não tem lugares', async () => {
    const api = new FakeApi();
    const trip = api.addTravelTrip('Lisboa 2027', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    setup(api, trip);
    expect(await screen.findByText('Nenhum lugar desta viagem ainda.')).toBeVisible();
  });
});
