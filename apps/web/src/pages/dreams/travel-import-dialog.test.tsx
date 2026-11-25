import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TravelImportDialog } from './travel-import-dialog.tsx';

function setup(api: FakeApi, boardId: string) {
  api.install();
  const onOpenChange = vi.fn();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <TravelImportDialog open onOpenChange={onOpenChange} boardId={boardId} />
      </MemoryRouter>
    </AppProviders>,
  );
  return { onOpenChange };
}

function seedCandidates(api: FakeApi) {
  const board = api.ensureMainDreamBoard();
  const trip = api.addTravelTrip('Lisboa 2027', { status: 'dream' });
  const place = api.addTravelPlace('Sintra', {
    city: 'Sintra',
    country: 'Portugal',
    kind: 'wish',
  });
  return { board, trip, place };
}

describe('trazer de Viagens', () => {
  it('lista as viagens sonho e os lugares desejados em duas seções', async () => {
    const api = new FakeApi();
    const seeded = seedCandidates(api);
    setup(api, seeded.board.id);

    const dialog = await screen.findByRole('dialog', { name: 'Trazer de Viagens' });
    const trips = await within(dialog).findByRole('region', { name: 'Viagens sonho' });
    expect(within(trips).getByText('Lisboa 2027')).toBeVisible();
    const places = within(dialog).getByRole('region', { name: 'Quero conhecer' });
    expect(within(places).getByText('Sintra')).toBeVisible();
    expect(within(places).getByText('Sintra, Portugal')).toBeVisible();
    expect(api.callsTo('POST', `/dreams/boards/${seeded.board.id}/from-travel`).length).toBe(0);
  });

  it('traz a viagem sonho como sonho já ligado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedCandidates(api);
    const { onOpenChange } = setup(api, seeded.board.id);

    const dialog = await screen.findByRole('dialog', { name: 'Trazer de Viagens' });
    await within(dialog).findByText('Lisboa 2027');
    await user.click(within(dialog).getByRole('button', { name: 'Trazer a viagem Lisboa 2027' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/boards/${seeded.board.id}/from-travel`).length).toBe(1);
    });
    expect(api.callsTo('POST', `/dreams/boards/${seeded.board.id}/from-travel`)[0]?.body).toEqual({
      tripId: seeded.trip.id,
    });
    expect(await screen.findByText('Sonho criado de Viagens')).toBeVisible();
    const created = api.dreams.at(-1);
    expect(created?.title).toBe('Lisboa 2027');
    expect(
      api.dreamLinks.some(
        (link) =>
          link.dreamId === created?.id &&
          link.targetType === 'travel_trip' &&
          link.targetId === seeded.trip.id &&
          link.deletedAt === null,
      ),
    ).toBe(true);
    expect(
      api.dreamBoardItems.some(
        (item) => item.boardId === seeded.board.id && item.dreamId === created?.id,
      ),
    ).toBe(true);
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('traz o lugar de "Quero conhecer" como sonho já ligado', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedCandidates(api);
    setup(api, seeded.board.id);

    const dialog = await screen.findByRole('dialog', { name: 'Trazer de Viagens' });
    await within(dialog).findByText('Sintra');
    await user.click(within(dialog).getByRole('button', { name: 'Trazer o lugar Sintra' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/boards/${seeded.board.id}/from-travel`).length).toBe(1);
    });
    expect(api.callsTo('POST', `/dreams/boards/${seeded.board.id}/from-travel`)[0]?.body).toEqual({
      placeId: seeded.place.id,
    });
    const created = api.dreams.at(-1);
    expect(created?.title).toBe('Sintra, Portugal');
    expect(
      api.dreamLinks.some(
        (link) =>
          link.dreamId === created?.id &&
          link.targetType === 'travel_place' &&
          link.targetId === seeded.place.id &&
          link.deletedAt === null,
      ),
    ).toBe(true);
  });

  it('só mostra a viagem de cúpula para um quadro da mesma cúpula', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    const cupola = api.addCupola('Casa');
    api.addTravelTrip('Lisboa 2027', { status: 'dream', cupolaId: cupola.id });
    setup(api, board.id);

    const dialog = await screen.findByRole('dialog', { name: 'Trazer de Viagens' });
    expect(await within(dialog).findByText('Nada para trazer de Viagens.')).toBeVisible();
    expect(within(dialog).queryByText('Lisboa 2027')).toBeNull();
  });

  it('some com o que já virou sonho', async () => {
    const api = new FakeApi();
    const seeded = seedCandidates(api);
    const existing = api.addDream('Lisboa de novo');
    api.dreamLinks.push({
      id: api.id(),
      dreamId: existing.id,
      targetType: 'travel_trip',
      targetId: seeded.trip.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });
    setup(api, seeded.board.id);

    const dialog = await screen.findByRole('dialog', { name: 'Trazer de Viagens' });
    await within(dialog).findByText('Sintra');
    expect(within(dialog).queryByText('Lisboa 2027')).toBeNull();
    expect(
      within(dialog).queryByRole('button', { name: 'Trazer a viagem Lisboa 2027' }),
    ).toBeNull();
  });

  it('mostra o vazio quando nada resta para trazer', async () => {
    const api = new FakeApi();
    const board = api.ensureMainDreamBoard();
    setup(api, board.id);

    const dialog = await screen.findByRole('dialog', { name: 'Trazer de Viagens' });
    expect(await within(dialog).findByText('Nada para trazer de Viagens.')).toBeVisible();
  });
});
