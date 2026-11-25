import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { LinkDialog } from './link-dialog.tsx';

function seedTargets(api: FakeApi) {
  const dream = api.addDream('Casa de pedra com vista para o mar');
  const goal = api.addGoal('Juntar a entrada da casa', { kind: 'numeric', targetValue: 45_000 });
  const project = api.addProject('Reformar a cozinha');
  const trip = api.addTravelTrip('Lisboa 2027', {
    startDay: '2027-03-03',
    endDay: '2027-03-09',
  });
  const place = api.addTravelPlace('Sintra', {
    city: 'Sintra',
    country: 'Portugal',
    kind: 'wish',
  });
  return { dream, goal, project, trip, place };
}

function setup(api: FakeApi, dreamId: string) {
  api.install();
  const onOpenChange = vi.fn();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <LinkDialog open onOpenChange={onOpenChange} dreamId={dreamId} />
      </MemoryRouter>
    </AppProviders>,
  );
  return { onOpenChange };
}

describe('ligar sonho a algo que já existe', () => {
  it('busca nos quatro tipos e liga à meta escolhida', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedTargets(api);
    const { onOpenChange } = setup(api, seeded.dream.id);

    const dialog = await screen.findByRole('dialog', { name: 'Ligar a…' });
    expect(await within(dialog).findByRole('region', { name: 'Metas' })).toBeVisible();
    expect(within(dialog).getByRole('region', { name: 'Projetos' })).toBeVisible();
    expect(within(dialog).getByRole('region', { name: 'Viagens' })).toBeVisible();
    expect(within(dialog).getByRole('region', { name: 'Lugares' })).toBeVisible();

    await user.click(within(dialog).getByRole('radio', { name: 'Juntar a entrada da casa' }));
    await user.click(within(dialog).getByRole('button', { name: 'Ligar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/links`).length).toBe(1);
    });
    expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/links`)[0]?.body).toEqual({
      targetType: 'goal',
      targetId: seeded.goal.id,
    });
    expect(await screen.findByText('Sonho ligado')).toBeVisible();
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
  });

  it('liga ao lugar de "Quero conhecer"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedTargets(api);
    setup(api, seeded.dream.id);

    await screen.findByRole('dialog', { name: 'Ligar a…' });
    await user.click(await screen.findByRole('radio', { name: 'Sintra' }));
    await user.click(screen.getByRole('button', { name: 'Ligar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/links`).length).toBe(1);
    });
    expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/links`)[0]?.body).toEqual({
      targetType: 'travel_place',
      targetId: seeded.place.id,
    });
  });

  it('filtra a busca pelos quatro tipos', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedTargets(api);
    setup(api, seeded.dream.id);

    const dialog = await screen.findByRole('dialog', { name: 'Ligar a…' });
    await within(dialog).findByRole('radio', { name: 'Lisboa 2027' });
    await user.type(within(dialog).getByLabelText('Buscar'), 'sintra');

    await waitFor(() => {
      expect(within(dialog).queryByRole('radio', { name: 'Lisboa 2027' })).toBeNull();
    });
    expect(within(dialog).getByRole('radio', { name: 'Sintra' })).toBeVisible();
    expect(within(dialog).queryByRole('region', { name: 'Metas' })).toBeNull();

    await user.clear(within(dialog).getByLabelText('Buscar'));
    expect(await within(dialog).findByRole('radio', { name: 'Lisboa 2027' })).toBeVisible();
  });

  it('não oferece o que já está ligado', async () => {
    const api = new FakeApi();
    const seeded = seedTargets(api);
    api.dreamLinks.push({
      id: api.id(),
      dreamId: seeded.dream.id,
      targetType: 'goal',
      targetId: seeded.goal.id,
      suggestionDismissedAt: null,
      revision: 1,
      deletedAt: null,
    });
    setup(api, seeded.dream.id);

    const dialog = await screen.findByRole('dialog', { name: 'Ligar a…' });
    expect(await within(dialog).findByRole('radio', { name: 'Reformar a cozinha' })).toBeVisible();
    expect(within(dialog).queryByRole('radio', { name: 'Juntar a entrada da casa' })).toBeNull();
  });
});
