import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

describe('Ajustes: "Quadro dos Sonhos" (2.13 e 7.9)', () => {
  it('aparece na navegação e abre com o lembrete desligado por padrão', async () => {
    const api = new FakeApi();
    const { router } = renderApp('/configuracoes', { api });

    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    expect(within(nav).getByRole('link', { name: 'Quadro dos Sonhos' })).toBeInTheDocument();

    await router.navigate('/configuracoes/sonhos');

    const card = await screen.findByRole('group', { name: 'Quadro dos Sonhos' });
    expect(within(card).getByText('Lembrar de revisitar')).toBeInTheDocument();
    expect(within(card).getByRole('radio', { name: 'Desligado' })).toBeChecked();
    expect(within(card).getByRole('radio', { name: 'Todo mês' })).not.toBeChecked();
    expect(within(card).getByRole('radio', { name: 'A cada três meses' })).not.toBeChecked();
  });

  it('grava o lembrete mensal em settings.dreams.revisit', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/sonhos', { api });

    const card = await screen.findByRole('group', { name: 'Quadro dos Sonhos' });
    await user.click(within(card).getByRole('radio', { name: 'Todo mês' }));

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')).toHaveLength(1);
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      dreams: { revisit: 'monthly' },
    });
    expect(api.settings.dreams.revisit).toBe('monthly');
    await waitFor(() => {
      expect(within(card).getByRole('radio', { name: 'Todo mês' })).toBeChecked();
    });
  });

  it('grava o lembrete trimestral e volta a desligar', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.dreams.revisit = 'monthly';
    renderApp('/configuracoes/sonhos', { api });

    const card = await screen.findByRole('group', { name: 'Quadro dos Sonhos' });
    await user.click(within(card).getByRole('radio', { name: 'A cada três meses' }));
    await waitFor(() => {
      expect(api.settings.dreams.revisit).toBe('quarterly');
    });

    await user.click(within(card).getByRole('radio', { name: 'Desligado' }));
    await waitFor(() => {
      expect(api.settings.dreams.revisit).toBe('off');
    });
    expect(api.callsTo('PATCH', '/settings')).toHaveLength(2);
  });
});
