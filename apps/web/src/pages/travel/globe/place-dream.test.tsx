import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { listTravelPlaces } from '../../../api/travel.ts';
import { FakeApi } from '../../../test/fake-api.ts';
import { PlaceDream } from './place-dream.tsx';
import { PlaceList } from './place-list.tsx';

function renderBlock(dream: { id: string; title: string } | null) {
  const api = new FakeApi();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <PlaceDream dream={dream} />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('origem do sonho no lugar', () => {
  it('mostra "Do Quadro dos Sonhos" com o link do sonho', () => {
    renderBlock({ id: 'dream-4', title: 'Sintra em 2027' });
    expect(screen.getByText('Do Quadro dos Sonhos:')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sintra em 2027' })).toHaveAttribute(
      'href',
      '/sonhos/sonho/dream-4',
    );
  });

  it('não mostra nada quando o sonho não é legível', () => {
    render(
      <AppProviders initialStatus={new FakeApi().status()}>
        <MemoryRouter>
          <div data-testid="origin">
            <PlaceDream dream={null} />
          </div>
        </MemoryRouter>
      </AppProviders>,
    );
    expect(screen.getByTestId('origin')).toBeEmptyDOMElement();
  });

  it('aparece na lista de lugares quando a saída traz o sonho', async () => {
    const api = new FakeApi();
    const dream = api.addDream('Sintra em 2027');
    const place = api.addTravelPlace('Sintra', {
      city: 'Sintra',
      country: 'Portugal',
      kind: 'wish',
    });
    api.dreamLinks.push({
      id: api.id(),
      dreamId: dream.id,
      targetType: 'travel_place',
      targetId: place.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });
    api.install();
    const list = await listTravelPlaces();

    render(
      <AppProviders initialStatus={api.status()}>
        <MemoryRouter>
          <PlaceList
            places={list.items}
            emptyTitle="Nenhum lugar"
            emptyDescription="Adicione um lugar."
          />
        </MemoryRouter>
      </AppProviders>,
    );

    expect(await screen.findByText('Do Quadro dos Sonhos:')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Sintra em 2027' })).toHaveAttribute(
      'href',
      `/sonhos/sonho/${dream.id}`,
    );
  });
});
