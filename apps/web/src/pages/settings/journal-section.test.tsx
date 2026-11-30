import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

describe('Ajustes: lembrete do diário (2.12)', () => {
  it('vem desligado, às 21h, com a explicação de quando aparece', async () => {
    const api = new FakeApi();
    renderApp('/configuracoes/diario', { api });

    const card = await screen.findByRole('group', { name: 'Diário' });
    expect(
      within(card).getByRole('switch', { name: 'Lembrete "Como foi o dia?"' }),
    ).not.toBeChecked();
    expect(within(card).getByLabelText('Horário do lembrete')).toHaveValue('21:00');
    expect(
      within(card).getByText('Só aparece se o dia ainda não tem nota nem humor.'),
    ).toBeInTheDocument();
  });

  it('liga e desliga o lembrete em settings.journal.reminder', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/diario', { api });

    const card = await screen.findByRole('group', { name: 'Diário' });
    const toggle = within(card).getByRole('switch', { name: 'Lembrete "Como foi o dia?"' });
    await user.click(toggle);

    await waitFor(() => {
      expect(api.settings.journal.reminder.enabled).toBe(true);
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      journal: { reminder: { enabled: true, time: '21:00' } },
    });

    await user.click(toggle);
    await waitFor(() => {
      expect(api.settings.journal.reminder.enabled).toBe(false);
    });
  });

  it('muda o horário do lembrete', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.journal.reminder.enabled = true;
    renderApp('/configuracoes/diario', { api });

    const card = await screen.findByRole('group', { name: 'Diário' });
    const time = within(card).getByLabelText('Horário do lembrete');
    fireEvent.change(time, { target: { value: '20:30' } });

    await waitFor(() => {
      expect(api.settings.journal.reminder.time).toBe('20:30');
    });
  });
});
