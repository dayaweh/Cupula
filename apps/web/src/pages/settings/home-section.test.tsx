import { DEFAULT_SETTINGS } from '@cupula/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

describe('Ajustes: Início (2.1 e 7.2)', () => {
  it('aparece na navegação e abre com o atalho "Editar Início"', async () => {
    const api = new FakeApi();
    renderApp('/configuracoes/inicio', { api });

    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    expect(within(nav).getByRole('link', { name: 'Início' })).toHaveAttribute(
      'href',
      '/configuracoes/inicio',
    );

    const card = await screen.findByRole('group', { name: 'Início' });
    expect(within(card).getByRole('link', { name: 'Editar Início' })).toHaveAttribute(
      'href',
      '/?editar=inicio',
    );
  });

  it('"Restaurar padrão" volta à ordem e à visibilidade do contrato', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.home = {
      cards: [
        { id: 'capture', visible: false },
        { id: 'quote', visible: true },
        { id: 'reminders', visible: true },
      ],
    };
    renderApp('/configuracoes/inicio', { api });

    const card = await screen.findByRole('group', { name: 'Início' });
    await user.click(within(card).getByRole('button', { name: 'Restaurar padrão' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')).toHaveLength(1);
    });
    expect(api.settings.home.cards).toEqual(DEFAULT_SETTINGS.home.cards);
    expect(api.settings.home.cards[0]).toEqual({ id: 'capture', visible: true });
    expect(api.settings.home.cards).toHaveLength(15);
    expect(await screen.findByText('Início restaurado')).toBeInTheDocument();
  });
});
