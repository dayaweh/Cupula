import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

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

function connectedApi(): FakeApi {
  const api = new FakeApi();
  api.now = FIXED_NOW;
  api.connectGoogle('dona@exemplo.com');
  return api;
}

describe('configurações: integrações', () => {
  it('aparece na navegação das configurações', async () => {
    const { router } = renderApp('/configuracoes', { api: new FakeApi() });
    await settleApp(router);
    const nav = screen.getByRole('navigation', { name: 'Seções das configurações' });
    expect(within(nav).getByRole('link', { name: 'Integrações' })).toBeInTheDocument();
  });

  it('sem .env, explica o que falta e deixa o botão desligado', async () => {
    const api = new FakeApi();
    api.google.configured = false;
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

    expect(await screen.findByText(/GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET/)).toBeInTheDocument();
    expect(screen.getByText('README.md')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Conectar Google' })).toBeDisabled();
    expect(api.callsTo('POST', '/integrations/google/connect')).toHaveLength(0);
  });

  it('desconectado: "Conectar Google" pede a URL de autorização ao servidor', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const { router } = renderApp('/configuracoes/integracoes', { api });
      await settleApp(router);
      await user.click(await screen.findByRole('button', { name: 'Conectar Google' }));
      await waitFor(() => {
        expect(api.callsTo('POST', '/integrations/google/connect')).toHaveLength(1);
      });
      expect(screen.queryByText(/access_token|refresh_token/)).toBeNull();
    } finally {
      errors.mockRestore();
    }
  });

  it('conectado: mostra a conta e sincroniza agora sem recarregar a tela (I18)', async () => {
    const user = userEvent.setup();
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isPrimary: true, isSelected: true, palette: 'teal' });
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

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

    const text = document.body.textContent;
    expect(text).not.toContain('googleapis.com');
    expect(text).not.toContain('accounts.google.com');
    expect(document.querySelector('a[href^="javascript:"]')).toBeNull();
  });

  it('sem calendário escolhido, o app segue local com o estado vazio', async () => {
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: false });
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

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
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

    expect(await screen.findByText('O Google pediu para esperar um pouco.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => {
      expect(api.callsTo('POST', '/integrations/google/sync')).toHaveLength(1);
    });
  });

  it('o 502 do Google chega como código fechado e a tela traduz (REV-3-09)', async () => {
    const user = userEvent.setup();
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    api.forced.set('POST /integrations/google/sync', {
      status: 502,
      body: { error: { code: 'server_error', message: 'detalhe-interno-do-google' } },
    });
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

    await user.click(await screen.findByRole('button', { name: 'Sincronizar agora' }));

    expect(
      await screen.findByText('O Google teve um problema. Tente de novo em instantes.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/detalhe-interno-do-google/)).toBeNull();
  });

  it('reconnect_required: faixa com o link de permissões e sem sincronizar', async () => {
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    api.requireGoogleReconnect('unauthorized');
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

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
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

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
    api.forced.set('POST /integrations/google/disconnect', {
      status: 200,
      body: { revoked: false, events: 412, kept: false },
    });
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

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
    const { router } = renderApp('/configuracoes/integracoes?google=recusado', {
      api: new FakeApi(),
    });
    await settleApp(router);

    expect(
      await screen.findByText('Você não autorizou o acesso. Nada foi alterado.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Resultado da conexão' })).toBeInTheDocument();
  });

  it('teclado: Esc fecha o seletor e o foco volta ao botão que o abriu', async () => {
    const user = userEvent.setup();
    const api = connectedApi();
    api.addGoogleCalendar('Pessoal', { isSelected: true });
    const { router } = renderApp('/configuracoes/integracoes', { api });
    await settleApp(router);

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
