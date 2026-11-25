import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TripDream } from './trip-dream.tsx';
import { TripPage } from './trip-page.tsx';

function renderBlock(dream: { id: string; title: string } | null) {
  const api = new FakeApi();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <TripDream dream={dream} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('origem do sonho na viagem', () => {
  it('mostra "Do Quadro dos Sonhos" com o link do sonho', () => {
    renderBlock({ id: 'dream-3', title: 'Morar perto de um farol' });
    expect(screen.getByText('Do Quadro dos Sonhos:')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Morar perto de um farol' })).toHaveAttribute(
      'href',
      '/sonhos/sonho/dream-3',
    );
  });

  it('não mostra nada quando o sonho não é legível', () => {
    render(
      <AppProviders initialStatus={new FakeApi().status()}>
        <MemoryRouter>
          <div data-testid="origin">
            <TripDream dream={null} />
          </div>
        </MemoryRouter>
      </AppProviders>,
    );
    expect(screen.getByTestId('origin')).toBeEmptyDOMElement();
  });

  it('aparece no detalhe da viagem quando a saída traz o sonho', async () => {
    const api = new FakeApi();
    api.now = Date.UTC(2026, 10, 22, 12);
    const dream = api.addDream('Morar perto de um farol');
    const trip = api.addTravelTrip('Costa portuguesa', {
      status: 'planning',
      startDay: '2027-03-03',
      endDay: '2027-03-09',
    });
    api.dreamLinks.push({
      id: api.id(),
      dreamId: dream.id,
      targetType: 'travel_trip',
      targetId: trip.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });
    api.install();
    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter initialEntries={[`/viagens/${trip.id}`]}>
          <Routes>
            <Route path="/viagens/:tripId" element={<TripPage />} />
          </Routes>
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByText('Do Quadro dos Sonhos:')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Morar perto de um farol' })).toHaveAttribute(
      'href',
      `/sonhos/sonho/${dream.id}`,
    );
  });
});
