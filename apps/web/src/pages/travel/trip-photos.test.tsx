import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { TravelTripDetail } from '@cupula/contracts';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TripPhotos, type PhotoResizer } from './trip-photos.tsx';

function setup(api: FakeApi, trip: TravelTripDetail, resizer?: PhotoResizer) {
  api.install();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter initialEntries={[`/viagens/${trip.id}?aba=fotos`]}>
        <TripPhotos trip={trip} resizer={resizer} />
      </MemoryRouter>
    </AppProviders>,
  );
}

function seed(api: FakeApi) {
  api.now = Date.UTC(2026, 10, 22, 12);
  return api.addTravelTrip('Lisboa e Porto 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
  });
}

describe('galeria da viagem', () => {
  it('mostra a grade com legenda, contagem e a capa', async () => {
    const api = new FakeApi();
    const trip = seed(api);
    api.addTravelPhoto(trip.id, { caption: 'Alfama ao entardecer' });
    api.addTravelPhoto(trip.id, { fileName: 'porto.jpg' });
    setup(api, trip);

    expect(await screen.findByText('2 de 200 fotos')).toBeVisible();
    expect(screen.getByText('Alfama ao entardecer')).toBeVisible();
    expect(screen.getByText('Capa')).toBeVisible();
    const images = screen.getAllByRole('img');
    expect(images[0]).toHaveAttribute('alt', 'Alfama ao entardecer');
    expect(images[1]).toHaveAttribute('alt', 'Foto 2 de 2');
  });

  it('reduz no navegador antes de enviar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    const resized = new File([new Uint8Array([1, 2, 3])], 'reduzida.jpg', { type: 'image/jpeg' });
    const resizer = vi.fn(() => Promise.resolve(resized));
    setup(api, trip, resizer);

    const input = await screen.findByLabelText('Enviar fotos');
    const original = new File([new Uint8Array([1, 2, 3, 4])], 'original.jpg', {
      type: 'image/jpeg',
    });
    await user.upload(input, original);

    await waitFor(() => {
      expect(api.callsTo('POST', `/travel/trips/${trip.id}/photos`)).toHaveLength(1);
    });
    expect(resizer).toHaveBeenCalledWith(original);
    await waitFor(() => {
      expect(screen.getByText('1 de 200 fotos')).toBeVisible();
    });
  });

  it('escolhe a capa da galeria', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    const first = api.addTravelPhoto(trip.id, { caption: 'Primeira' });
    const second = api.addTravelPhoto(trip.id, { caption: 'Segunda' });
    setup(api, trip);

    await screen.findByText('Segunda');
    const buttons = screen.getAllByRole('button', { name: 'Ações de Segunda' });
    await user.click(buttons[0] as HTMLElement);
    await user.click(await screen.findByRole('menuitem', { name: 'Usar como capa' }));

    await waitFor(() => {
      expect(api.callsTo('PUT', `/travel/trips/${trip.id}/cover`)).toHaveLength(1);
    });
    expect(api.callsTo('PUT', `/travel/trips/${trip.id}/cover`)[0]?.body).toMatchObject({
      photoId: second.id,
    });
    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
    expect(api.travelTrips.find((item) => item.id === trip.id)?.coverFileId).toBe(first.fileId);
  });

  it('navega na prévia da foto com as setas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    api.addTravelPhoto(trip.id, { caption: 'Primeira' });
    api.addTravelPhoto(trip.id, { caption: 'Segunda' });
    setup(api, trip);

    await screen.findByText('Segunda');
    await user.click(screen.getByRole('button', { name: /^Foto 1 de 2$/u }));
    expect(await screen.findByRole('dialog')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Primeira' })).toBeVisible();
    await user.keyboard('{ArrowRight}');
    expect(await screen.findByRole('heading', { name: 'Segunda' })).toBeVisible();
    await user.keyboard('{ArrowLeft}');
    expect(await screen.findByRole('heading', { name: 'Primeira' })).toBeVisible();
  });

  it('apaga com desfazer', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const trip = seed(api);
    api.addTravelPhoto(trip.id, { caption: 'Para apagar' });
    setup(api, trip);

    await screen.findByText('Para apagar');
    await user.click(screen.getByRole('button', { name: 'Ações de Para apagar' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Apagar Para apagar' }));
    const confirm = await screen.findByRole('alertdialog');
    await user.click(within(confirm).getByRole('button', { name: 'Apagar foto' }));

    await waitFor(() => {
      expect(
        api.calls.filter(
          (call) =>
            call.method === 'DELETE' && call.path.startsWith(`/travel/trips/${trip.id}/photos/`),
        ),
      ).toHaveLength(1);
    });

    await user.click(await screen.findByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      expect(
        api.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/undo')),
      ).toHaveLength(1);
    });
    const photo = api.travelPhotos.find((item) => item.tripId === trip.id);
    expect(photo?.deletedAt).toBeNull();
    expect(api.travelTrips.find((item) => item.id === trip.id)?.coverFileId).toBe(photo?.fileId);
    expect(await screen.findByText('Para apagar')).toBeVisible();
  });
});
