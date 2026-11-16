import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

/*
 * Seção Integrações das Configurações (contrato da fase 3, seções 7.1, 7.3, 7.5 e I18).
 *
 * A tela roda contra a `fake-api` da D1. O que está em teste: a seção entra na navegação, o
 * estado vem sempre de `GET …/status`, "sincronizar agora" muda o status sem recarregar, o
 * aviso do callback é um código fechado, a desconexão mostra a contagem que o servidor
 * devolveu e S28/S29 valem no DOM renderizado.
 */

function connectedApi(): FakeApi {
  const api = new FakeApi();
  api.now = Date.now();
  api.connectGoogle('dona@exemplo.com');
  return api;
}

describe('configurações: integrações', () => {
  it('aparece na navegação das configurações', async () => {
    renderApp('/configuracoes', { api: new FakeApi() });
    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    expect(within(nav).getByRole('link', { name: 'Integrações' })).toBeInTheDocument();
  });

  it('sem .env, explica o que falta e deixa o botão desligado', async () => {
    const api = new FakeApi();
    api.google.configured = false;
    renderApp('/configuracoes/integracoes', { api });

    expect(await screen.findByText(/GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET/)).toBeInTheDocument();
    expect(screen.getByText('README.md')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conectar Google' })).toBeDisabled();
    expect(api.callsTo('POST', '/integrations/google/connect')).toHaveLength(0);
  });

  it('desconectado: "Conectar Google" pede a URL de autorização ao servidor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    // A navegação do jsdom não sai da página; o teste confere a chamada, não a saída.
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      renderApp('/configuracoes/integracoes', { api });
      await user.click(await screen.findByRole('button', { name: 'Conectar Google' }));
      await waitFor(() => {
        expect(api.callsTo('POST', '/integrations/google/connect')).toHaveLength(1);
      });
      // Nenhum token chega ao front: o estado continua em `GET …/status`.
      expect(screen.queryByText(/access_token|refresh_token/)).toBeNull();
    } finally {
      errors.mockRestore();
    }
  });

  it('conectado: mostra a conta e sincroniza agora sem recarregar a tela (I18)', async () => {
    const user = userEvent.setup();
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isPrimary: true, isSelected: true, palette: 'teal' });
    renderApp('/configuracoes/integracoes', { api });

    expect(await screen.findByText('dona@exemplo.com')).toBeInTheDocument();
    expect(await screen.findByText('Pessoal')).toBeInTheDocument();
    expect(screen.getByText('Ainda não sincronizou')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sincronizar agora' }));
    expect(await screen.findByText('Sincronização concluída')).toBeInTheDocument();
    await waitFor(() => {
      expect(api.callsTo('POST', '/integrations/google/sync')).toHaveLength(1);
    });
    const live = await screen.findByRole('status', { name: 'Status da sincronização' });
    expect(live).toHaveTextContent('Última sincronização');
    expect(live).toHaveTextContent('agora mesmo');

    // S28: nada de endereço do Google no DOM; S29: nenhum link hostil.
    const text = document.body.textContent;
    expect(text).not.toContain('googleapis.com');
    expect(text).not.toContain('accounts.google.com');
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it('sem calendário escolhido, o app segue local com o estado vazio', async () => {
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: false });
    renderApp('/configuracoes/integracoes', { api });

    expect(
      await screen.findByRole('heading', {
        name: 'Escolha pelo menos um calendário para sincronizar',
      }),
    ).toBeInTheDocument();
  });

  it('erro de sincronização aparece traduzido e "tentar de novo" refaz a rodada', async () => {
    const user = userEvent.setup();
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    api.setGoogleError('rate_limited');
    renderApp('/configuracoes/integracoes', { api });

    expect(await screen.findByText('O Google pediu para esperar um pouco.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/integrations/google/sync')).toHaveLength(1);
    });
  });

  it('reconnect_required: faixa com o link de permissões e sem sincronizar', async () => {
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    api.requireGoogleReconnect('unauthorized');
    renderApp('/configuracoes/integracoes', { api });

    expect(
      await screen.findByText(/O acesso expirou ou foi revogado no Google/),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /myaccount.google.com\/permissions/ })).toHaveAttribute(
      'href',
      'https://myaccount.google.com/permissions',
    );
    expect(screen.getByRole('button', { name: 'Sincronizar agora' })).toBeDisabled();
  });

  it('desconectar mantém os eventos por padrão e avisa com a contagem do servidor', async () => {
    const user = userEvent.setup();
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    renderApp('/configuracoes/integracoes', { api });

    await user.click(await screen.findByRole('button', { name: 'Desconectar' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText('1 calendário escolhido')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Desconectar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/integrations/google/disconnect')[0]?.body).toEqual({
        keepEvents: true,
      });
    });
    expect(await screen.findByText('Nenhum evento importado para manter.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Conectar Google' })).toBeInTheDocument();
  });

  it('apagar é explícito e o aviso mostra a contagem devolvida pelo servidor', async () => {
    const user = userEvent.setup();
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    // O fake responde 0 eventos; a rota forçada prova que a tela usa o número do servidor.
    api.forced.set('POST /integrations/google/disconnect', {
      status: 200,
      body: { revoked: false, events: 412, kept: false },
    });
    renderApp('/configuracoes/integracoes', { api });

    await user.click(await screen.findByRole('button', { name: 'Desconectar' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(
      within(dialog).getByRole('checkbox', { name: 'Apagar também os eventos importados' }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Desconectar' }));

    await waitFor(() => {
      expect(api.callsTo('POST', '/integrations/google/disconnect')[0]?.body).toEqual({
        keepEvents: false,
      });
    });
    expect(await screen.findByText('412 eventos importados apagados.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /myaccount.google.com\/permissions/ }),
    ).toBeInTheDocument();
  });

  it('o retorno do Google vira um aviso de código fechado, traduzido', async () => {
    renderApp('/configuracoes/integracoes?google=recusado', { api: new FakeApi() });

    expect(
      await screen.findByText('Você não autorizou o acesso. Nada foi alterado.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Resultado da conexão' })).toBeInTheDocument();
  });

  it('teclado: Esc fecha o seletor e o foco volta ao botão que o abriu', async () => {
    const user = userEvent.setup();
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    renderApp('/configuracoes/integracoes', { api });

    const trigger = await screen.findByRole('button', { name: 'Escolher calendários' });
    await user.click(trigger);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    await waitFor(() => {
      expect(trigger).toHaveFocus();
    });
  });
});
