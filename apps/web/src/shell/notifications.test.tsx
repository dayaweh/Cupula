import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { renderApp } from '../test/render-app.tsx';
import { FIXED_NOW } from '../../../../test-support/clock.ts';

function seedRequest(api: FakeApi) {
  api.now = FIXED_NOW;
  const client = api.addAiClient('Claude Code do notebook', 'write');
  return api.addAiApproval({
    clientId: client.id,
    tool: 'apagar_tarefa',
    summary: 'Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
  });
}

describe('sino: pedido pendente da IA (2.10)', () => {
  it('mostra a notificação com o resumo, o cliente e a ação "Ver pedido"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedRequest(api);
    renderApp('/', { api });

    await user.click(await screen.findByRole('button', { name: 'Notificações, 1 não lida' }));

    const dialog = await screen.findByRole('dialog');
    const item = (
      await within(dialog).findByText('A IA pediu: Apagar a tarefa “Pagar IPTU” e 2 subtarefas')
    ).closest('li') as HTMLElement;
    expect(within(item).getByText('Claude Code do notebook')).toBeVisible();
    expect(within(item).getByText('Ver pedido')).toBeVisible();
    expect(within(item).getByRole('link').getAttribute('href')).toMatch(/^\/ia\/pedidos\?pedido=/);
  });

  it('clicar leva a /ia/pedidos e fecha o painel', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    seedRequest(api);
    const { router } = renderApp('/', { api });

    await user.click(await screen.findByRole('button', { name: 'Notificações, 1 não lida' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('link', { name: /A IA pediu/ }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/ia/pedidos');
    });
    expect(await screen.findByRole('tab', { name: 'Esperando (1)' })).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('notificação de outro assunto não ganha "Ver pedido"', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addNotification('Orçamento de Mercado: 80%');
    renderApp('/', { api });

    await user.click(await screen.findByRole('button', { name: 'Notificações, 1 não lida' }));
    const dialog = await screen.findByRole('dialog');

    expect(await within(dialog).findByText('Orçamento de Mercado: 80%')).toBeVisible();
    expect(within(dialog).queryByText('Ver pedido')).not.toBeInTheDocument();
  });
});
