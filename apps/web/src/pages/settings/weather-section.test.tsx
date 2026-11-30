import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

describe('Ajustes: clima (2.13)', () => {
  it('busca a cidade pelo Open-Meteo e grava a escolhida', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/clima', { api });

    const card = await screen.findByRole('group', { name: 'Clima' });
    expect(within(card).getByText('Nenhuma cidade escolhida')).toBeInTheDocument();
    await user.type(within(card).getByLabelText('Buscar cidade'), 'Lisboa');

    const option = await within(card).findByRole('button', { name: /Lisboa, Portugal/ });
    await user.click(option);

    await waitFor(() => {
      expect(api.settings.weather.city?.name).toBe('Lisboa');
    });
    expect(api.settings.weather.city).toEqual({
      name: 'Lisboa',
      admin: 'Lisboa',
      country: 'Portugal',
      latitude: 38.72,
      longitude: -9.14,
      timeZone: 'Europe/Lisbon',
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      weather: {
        city: {
          name: 'Lisboa',
          admin: 'Lisboa',
          country: 'Portugal',
          latitude: 38.72,
          longitude: -9.14,
          timeZone: 'Europe/Lisbon',
        },
      },
    });
    expect(within(card).getByText('Lisboa')).toBeInTheDocument();
  });

  it('limpa a cidade escolhida', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.weather.city = {
      name: 'Lisboa',
      admin: 'Lisboa',
      country: 'Portugal',
      latitude: 38.72,
      longitude: -9.14,
      timeZone: 'Europe/Lisbon',
    };
    renderApp('/configuracoes/clima', { api });

    const card = await screen.findByRole('group', { name: 'Clima' });
    await user.click(within(card).getByRole('button', { name: 'Limpar a cidade' }));

    await waitFor(() => {
      expect(api.settings.weather.city).toBeNull();
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({ weather: { city: null } });
    expect(await within(card).findByText('Nenhuma cidade escolhida')).toBeInTheDocument();
  });

  it('avisa e desliga a busca quando "Recursos online" está desligado', async () => {
    const api = new FakeApi();
    api.settings.online.enabled = false;
    renderApp('/configuracoes/clima', { api });

    const card = await screen.findByRole('group', { name: 'Clima' });
    expect(
      within(card).getByText(
        'Os recursos online estão desligados. Ligue para buscar a cidade e ver o clima.',
      ),
    ).toBeInTheDocument();
    expect(within(card).getByLabelText('Buscar cidade')).toBeDisabled();
  });
});
