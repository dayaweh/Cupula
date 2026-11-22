import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

describe('Ajustes: "Recursos online" (2.13)', () => {
  it('aparece na navegação dos Ajustes e abre no estado ligado com o texto do que desliga e do que fica', async () => {
    const api = new FakeApi();
    const { router } = renderApp('/configuracoes', { api });

    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    expect(within(nav).getByRole('link', { name: 'Recursos online' })).toBeInTheDocument();

    await router.navigate('/configuracoes/online');

    const card = await screen.findByRole('group', { name: 'Recursos online' });
    const toggle = within(card).getByRole('switch', { name: 'Recursos online' });
    expect(toggle).toBeChecked();
    expect(within(card).getByText('Recursos online: ligado')).toBeInTheDocument();
    expect(within(card).getByText(/globo detalhado/)).toBeInTheDocument();
    expect(within(card).getAllByText(/contornos dos países/).length).toBeGreaterThan(0);
    expect(within(card).getByText(/Abrir no mapa/)).toBeInTheDocument();
    expect(within(card).getByText(/par de moedas/)).toBeInTheDocument();
  });

  it('desliga de uma vez e grava settings.online', async () => {
    const api = new FakeApi();
    const user = userEvent.setup();
    renderApp('/configuracoes/online', { api });

    const card = await screen.findByRole('group', { name: 'Recursos online' });
    await user.click(within(card).getByRole('switch', { name: 'Recursos online' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')).toHaveLength(1);
    });
    expect(api.settings.online.enabled).toBe(false);
    expect(await within(card).findByText('Recursos online: desligado')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(card).getByRole('switch', { name: 'Recursos online' })).not.toBeChecked();
    });
  });
});
