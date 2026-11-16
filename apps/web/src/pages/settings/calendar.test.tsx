import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

/*
 * Seção Calendário das Configurações (contrato da fase 2, seções 2.2 e 3.6, QA-2-05).
 *
 * A API já aceitava `calendar.weekStartsOn` e `calendar.timeZone`; o que faltava era a tela.
 * O fuso é a única forma de editar `users.timezone` (3.6), então a seção usa o mesmo seletor
 * IANA do diálogo de evento.
 */

describe('configurações: calendário (QA-2-05)', () => {
  it('troca o início da semana pelo seletor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/calendario', { api });

    const select = await screen.findByLabelText('A semana começa em');
    expect(select).toHaveValue('0');
    await user.selectOptions(select, '1');

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
        calendar: { weekStartsOn: 1 },
      });
    });
    expect(await screen.findByText('Preferências salvas')).toBeInTheDocument();
    expect(screen.getByLabelText('A semana começa em')).toHaveValue('1');
  });

  it('troca o fuso do usuário pelo seletor IANA', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    renderApp('/configuracoes/calendario', { api });

    const select = await screen.findByLabelText('Fuso do usuário');
    await user.selectOptions(select, 'Europe/Lisbon');

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
        calendar: { timeZone: 'Europe/Lisbon' },
      });
    });
    expect(api.settings.calendar.timeZone).toBe('Europe/Lisbon');
  });

  it('a seção aparece na navegação das configurações', async () => {
    renderApp('/configuracoes', { api: new FakeApi() });
    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    expect(within(nav).getByRole('link', { name: 'Calendário' })).toBeInTheDocument();
  });
});
