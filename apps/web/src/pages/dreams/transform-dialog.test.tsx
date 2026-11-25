import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app.tsx';
import { FakeApi } from '../../test/fake-api.ts';
import { TransformDialog } from './transform-dialog.tsx';

function seedDream(api: FakeApi, cupolaId: string | null = null) {
  const lar = api.addLifeArea('Lar');
  const dream = api.addDream('Casa de pedra com vista para o mar', {
    lifeAreaId: lar.id,
    horizon: { kind: 'year', year: 2027 },
    cupolaId,
  });
  return { lar, dream };
}

function setup(api: FakeApi, dreamId: string) {
  api.install();
  const onOpenChange = vi.fn();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <TransformDialog open onOpenChange={onOpenChange} dreamId={dreamId} />
      </MemoryRouter>
    </AppProviders>,
  );
  return { onOpenChange };
}

describe('transformar sonho', () => {
  it('transforma em meta com tipo, unidade, valores e prazo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDream(api);
    const { onOpenChange } = setup(api, seeded.dream.id);

    const dialog = await screen.findByRole('dialog', { name: 'Transformar em…' });
    await user.selectOptions(screen.getByLabelText('Transformar em'), 'goal');
    await user.selectOptions(screen.getByLabelText('Tipo de meta'), 'numeric');
    await user.type(screen.getByLabelText('Unidade'), 'R$');
    await user.type(screen.getByLabelText('Valor alvo'), '45000');
    await user.type(screen.getByLabelText('Prazo'), '2027-12-31');
    await user.click(screen.getByRole('button', { name: 'Transformar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`).length).toBe(1);
    });
    expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`)[0]?.body).toEqual({
      target: 'goal',
      fields: { kind: 'numeric', unit: 'R$', targetValue: 45_000, dueDay: '2027-12-31' },
    });
    expect(await screen.findByText('Sonho transformado')).toBeVisible();
    await waitFor(() => {
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });
    expect(dialog).toBeVisible();
  });

  it('transforma em projeto sem campos extras', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDream(api);
    setup(api, seeded.dream.id);

    await screen.findByRole('dialog', { name: 'Transformar em…' });
    await user.selectOptions(screen.getByLabelText('Transformar em'), 'project');
    expect(
      screen.getByText('O projeto nasce na cúpula do sonho, com título e área herdados.'),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Transformar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`).length).toBe(1);
    });
    expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`)[0]?.body).toEqual({
      target: 'project',
      fields: {},
    });
  });

  it('transforma em viagem sonho com as datas', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDream(api);
    setup(api, seeded.dream.id);

    await screen.findByRole('dialog', { name: 'Transformar em…' });
    await user.selectOptions(screen.getByLabelText('Transformar em'), 'travel_trip');
    await user.type(screen.getByLabelText('Ida'), '2027-03-03');
    await user.type(screen.getByLabelText('Volta'), '2027-03-09');
    await user.click(screen.getByRole('button', { name: 'Transformar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`).length).toBe(1);
    });
    expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`)[0]?.body).toEqual({
      target: 'travel_trip',
      fields: { startDay: '2027-03-03', endDay: '2027-03-09' },
    });
  });

  it('transforma em lugar "Quero conhecer" exigindo cidade e país', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const seeded = seedDream(api);
    setup(api, seeded.dream.id);

    await screen.findByRole('dialog', { name: 'Transformar em…' });
    await user.selectOptions(screen.getByLabelText('Transformar em'), 'travel_place');
    await user.click(screen.getByRole('button', { name: 'Transformar' }));
    expect(await screen.findByText('Informe a cidade e o país.')).toBeVisible();
    expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`).length).toBe(0);

    await user.type(screen.getByLabelText('Cidade'), 'Sintra');
    await user.type(screen.getByLabelText('País'), 'Portugal');
    await user.click(screen.getByRole('button', { name: 'Transformar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`).length).toBe(1);
    });
    expect(api.callsTo('POST', `/dreams/${seeded.dream.id}/transform`)[0]?.body).toEqual({
      target: 'travel_place',
      fields: { city: 'Sintra', country: 'Portugal' },
    });
  });

  it('avisa que meta e lugar ficam pessoais no sonho de cúpula', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const cupola = api.addCupola('Casa');
    const seeded = seedDream(api, cupola.id);
    setup(api, seeded.dream.id);

    await screen.findByRole('dialog', { name: 'Transformar em…' });
    await user.selectOptions(screen.getByLabelText('Transformar em'), 'goal');
    expect(
      screen.getByText('Neste sonho de cúpula, a meta e o lugar ficam pessoais: só você os vê.'),
    ).toBeVisible();
    await user.selectOptions(screen.getByLabelText('Transformar em'), 'travel_place');
    expect(
      screen.getByText('Neste sonho de cúpula, a meta e o lugar ficam pessoais: só você os vê.'),
    ).toBeVisible();
  });
});
