import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { PersonTrips } from './person-trips.tsx';

function renderPersonTrips(api: FakeApi, personId: string) {
  api.install();
  return render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/pessoas/${personId}`]}>
        <PersonTrips personId={personId} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('viagens da pessoa', () => {
  it('lista as viagens em que a pessoa é companheira', async () => {
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const helena = api.addPerson('Helena Prado');
    const lisboa = api.addTravelTrip('Lisboa e Porto 2027', {
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    const sintra = api.addTravelTrip('Sintra', { status: 'dream' });
    for (const trip of [lisboa, sintra]) {
      api.travelCompanions.push({
        tripId: trip.id,
        personId: helena.id,
        revision: 1,
        deletedAt: null,
      });
    }
    renderPersonTrips(api, helena.id);

    const section = await screen.findByRole('region', { name: 'Viagens' });
    expect(await within(section).findByRole('link', { name: 'Lisboa e Porto 2027' })).toBeVisible();
    expect(within(section).getByText('3–9 mar 2027')).toBeVisible();
    expect(within(section).getByText('Sonho')).toBeVisible();
    expect(within(section).getByRole('link', { name: 'Sintra' })).toBeVisible();
  });

  it('mostra o vazio', async () => {
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    renderPersonTrips(api, helena.id);

    const section = await screen.findByRole('region', { name: 'Viagens' });
    expect(await within(section).findByText('Nenhuma viagem com essa pessoa ainda.')).toBeVisible();
  });

  it('mostra o erro com tentar de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const helena = api.addPerson('Helena Prado');
    api.force(`GET /people/${helena.id}/trips`, 500, 'internal_error');
    renderPersonTrips(api, helena.id);

    const section = await screen.findByRole('region', { name: 'Viagens' });
    expect(await within(section).findByText('Não foi possível carregar as viagens.')).toBeVisible();
    await user.click(within(section).getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'GET' && call.path.endsWith('/trips')).length,
      ).toBe(2);
    });
  });
});
