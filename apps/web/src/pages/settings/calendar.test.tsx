import { act, screen, waitFor, within } from '@testing-library/react';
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

/**
 * Espera a tela terminar de montar sem relógio (REV-3-20): o mesmo módulo que o roteador
 * carrega por `lazy()` é aguardado aqui, e o `act` deixa o React commitar o Suspense e as
 * promessas do `FakeApi`. O `findBy*` padrão parava em 1 000 ms de parede e estourava na
 * suíte inteira em paralelo; nenhum `timeout` foi aumentado.
 */
async function settleApp(router: ReturnType<typeof renderApp>['router']): Promise<void> {
  await act(async () => {
    await import('./settings-page.tsx');
  });
  if (!router.state.initialized) {
    await act(async () => {
      await new Promise<void>((resolve) => {
        const unsubscribe = router.subscribe((state) => {
          if (!state.initialized) return;
          unsubscribe();
          resolve();
        });
      });
    });
  }
  await act(async () => {
    for (let turn = 0; turn < 10; turn += 1) {
      await Promise.resolve();
    }
  });
}

describe('configurações: calendário (QA-2-05)', () => {
  it('troca o início da semana pelo seletor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const { router } = renderApp('/configuracoes/calendario', { api });
    await settleApp(router);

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
    const { router } = renderApp('/configuracoes/calendario', { api });
    await settleApp(router);

    const select = await screen.findByLabelText('Fuso do usuário');
    await user.selectOptions(select, 'Europe/Lisbon');

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
        calendar: { timeZone: 'Europe/Lisbon' },
      });
    });
    expect(api.settings.calendar.timeZone).toBe('Europe/Lisbon');
  });

  it('escolhe o calendário padrão do evento novo (QA-3-05)', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const personal = api.addCalendar('Pessoal', { palette: 'blue' });
    const work = api.addCalendar('Trabalho', { palette: 'teal', origin: 'google' });
    const { router } = renderApp('/configuracoes/calendario', { api });
    await settleApp(router);

    const select = await screen.findByLabelText('Calendário padrão');
    // Nulo = primeiro da lista, como o contrato da fase 2 (3.6) define.
    expect(select).toHaveValue('');
    // O espelho vem marcado como do Google no texto da opção (a cor fica nos tokens do app).
    expect(await screen.findByRole('option', { name: 'Trabalho (Google)' })).toBeInTheDocument();
    await waitFor(() => {
      expect(select).toBeEnabled();
    });

    await user.selectOptions(select, work.id);

    await waitFor(() => {
      expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
        calendar: { defaultCalendarId: work.id },
      });
    });
    expect(await screen.findByText('Preferências salvas')).toBeInTheDocument();
    expect(api.settings.calendar.defaultCalendarId).toBe(work.id);
    expect(personal.id).not.toBe(work.id);
  });

  it('a seção aparece na navegação das configurações', async () => {
    const { router } = renderApp('/configuracoes', { api: new FakeApi() });
    await settleApp(router);
    const nav = screen.getByRole('navigation', { name: 'Seções das configurações' });
    expect(within(nav).getByRole('link', { name: 'Calendário' })).toBeInTheDocument();
  });
});
