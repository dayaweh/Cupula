import { MCP_LIMITS } from '@cupula/contracts';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function newApi(): FakeApi {
  const api = new FakeApi();
  api.now = FIXED_NOW;
  return api;
}

function seedPending(api: FakeApi) {
  const client = api.addAiClient('Claude Code do notebook', 'write');
  const deleteTask = api.addAiApproval({
    clientId: client.id,
    tool: 'apagar_tarefa',
    summary: 'Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
    createdAt: api.now - HOUR,
  });
  const createEvent = api.addAiApproval({
    clientId: client.id,
    tool: 'criar_evento',
    summary: 'Criar evento no calendário Trabalho (Google)',
    createdAt: api.now - 15 * HOUR,
  });
  return { client, deleteTask, createEvent };
}

function openApprovals(api: FakeApi) {
  const user = userEvent.setup();
  const view = renderApp('/ia/pedidos', { api });
  return { ...view, api, user };
}

describe('Pedidos da IA: aba Esperando', () => {
  it('mostra o carregamento e depois o cabeçalho, as abas com contagem e a nota', async () => {
    const api = newApi();
    seedPending(api);
    const release = api.holdAiReads();
    const { router } = openApprovals(api);

    expect(
      await screen.findByRole('status', { name: 'Carregando os pedidos' }),
    ).toBeInTheDocument();
    release();
    expect(await screen.findByRole('heading', { level: 1, name: 'Pedidos da IA' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/ia/pedidos');
    expect(document.title).toContain('Pedidos da IA');
    expect(await screen.findByRole('tab', { name: 'Esperando (2)', selected: true })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Histórico (0)' })).toBeVisible();
    expect(screen.getByText(/Aprovar executa na hora, com o seu papel de agora/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Configurar a IA' })).toHaveAttribute(
      'href',
      '/configuracoes/ia',
    );
  });

  it('cada cartão traz resumo, tipo, cliente, quando foi pedido, prazo, detalhe e os dois botões', async () => {
    const api = newApi();
    seedPending(api);
    openApprovals(api);

    const list = await screen.findByRole('list', { name: 'Pedidos esperando' });
    const cards = within(list).getAllByRole('listitem');
    expect(cards).toHaveLength(2);

    const task = cards[0] as HTMLElement;
    expect(within(task).getByText('Apagar a tarefa “Pagar IPTU” e 2 subtarefas')).toBeVisible();
    expect(within(task).getByText('Apagar tarefa')).toBeVisible();
    expect(within(task).getByText('Claude Code do notebook')).toBeVisible();
    expect(within(task).getByText('Pedido há 1 hora')).toBeVisible();
    expect(within(task).getByText('expira em 23 h')).toBeVisible();
    expect(within(task).getByText(/A tarefa e as subtarefas vão para o Desfazer/)).toBeVisible();
    expect(within(task).getByText(/Aprovar apaga a tarefa e as subtarefas/)).toBeVisible();
    expect(within(task).getByRole('button', { name: /^Recusar/ })).toBeEnabled();
    expect(within(task).getByRole('button', { name: /^Aprovar/ })).toBeEnabled();

    const event = cards[1] as HTMLElement;
    expect(within(event).getByText('Mandar para fora')).toBeVisible();
    expect(within(event).getByText('Pedido há 15 horas')).toBeVisible();
    expect(within(event).getByText('expira em 9 h')).toBeVisible();
    expect(within(event).getByText(/só é criado no Google depois do seu sim/)).toBeVisible();
  });

  it('Aprovar é vermelho em pedido de apagar e verde em pedido que manda ao Google', async () => {
    const api = newApi();
    const client = api.addAiClient('Claude Code', 'write');
    for (const tool of ['apagar_nota', 'apagar_tarefa', 'apagar_evento'] as const) {
      api.addAiApproval({ clientId: client.id, tool, summary: `Resumo ${tool}` });
    }
    for (const tool of ['criar_evento', 'editar_evento'] as const) {
      api.addAiApproval({ clientId: client.id, tool, summary: `Resumo ${tool}` });
    }
    openApprovals(api);

    for (const tool of ['apagar_nota', 'apagar_tarefa', 'apagar_evento']) {
      const button = await screen.findByRole('button', { name: `Aprovar: Resumo ${tool}` });
      expect(button).toHaveClass('bg-danger');
      expect(button).not.toHaveClass('bg-action');
    }
    for (const tool of ['criar_evento', 'editar_evento']) {
      const button = screen.getByRole('button', { name: `Aprovar: Resumo ${tool}` });
      expect(button).toHaveClass('bg-action');
      expect(button).not.toHaveClass('bg-danger');
    }
  });

  it('aprovar executa, tira o cartão da aba, atualiza as contagens e mostra no histórico', async () => {
    const api = newApi();
    const { deleteTask } = seedPending(api);
    const { user } = openApprovals(api);

    await user.click(
      await screen.findByRole('button', {
        name: 'Aprovar: Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
      }),
    );

    expect(await screen.findByText('Pedido executado')).toBeInTheDocument();
    expect(api.callsTo('POST', `/ai/approvals/${deleteTask.id}/approve`)).toHaveLength(1);
    expect(await screen.findByRole('tab', { name: 'Esperando (1)' })).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Histórico (1)' })).toBeVisible();

    await user.click(screen.getByRole('tab', { name: 'Histórico (1)' }));
    const history = await screen.findByRole('list', { name: 'Pedidos decididos' });
    const row = within(history).getByRole('listitem');
    expect(within(row).getByText('Apagar a tarefa “Pagar IPTU” e 2 subtarefas')).toBeVisible();
    expect(within(row).getByText('Executado')).toBeVisible();
  });

  it('o botão fica desabilitado durante o envio e o clique duplo manda um pedido só', async () => {
    const api = newApi();
    const { deleteTask } = seedPending(api);
    const { user } = openApprovals(api);
    const button = await screen.findByRole('button', {
      name: 'Aprovar: Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
    });

    const realFetch = globalThis.fetch;
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let sent = 0;
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.endsWith(`/ai/approvals/${deleteTask.id}/approve`)) {
        sent += 1;
        await gate;
      }
      return realFetch(input, init);
    };

    try {
      await user.dblClick(button);

      expect(sent).toBe(1);
      expect(button).toBeDisabled();
      const card = button.closest('li') as HTMLElement;
      expect(within(card).getByRole('button', { name: /^Recusar/ })).toBeDisabled();

      await act(async () => {
        release();
        await gate;
      });
      expect(await screen.findByText('Pedido executado')).toBeInTheDocument();
      expect(sent).toBe(1);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it('erro do servidor aparece em toast e o cartão continua, com o botão liberado', async () => {
    const api = newApi();
    const { deleteTask } = seedPending(api);
    api.force(
      `POST /ai/approvals/${deleteTask.id}/approve`,
      500,
      'internal_error',
      'Falha simulada no servidor.',
    );
    const { user } = openApprovals(api);
    const button = await screen.findByRole('button', {
      name: 'Aprovar: Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
    });

    await user.click(button);

    expect(await screen.findByText('Não deu para decidir o pedido')).toBeInTheDocument();
    expect(button).toBeEnabled();
    expect(screen.getByRole('tab', { name: 'Esperando (2)' })).toBeVisible();
  });

  it('pedido cujo item mudou volta como "não executado" com o motivo no histórico', async () => {
    const api = newApi();
    const { deleteTask } = seedPending(api);
    api.aiApprovalEffects.set(deleteTask.id, () => ({
      ok: false,
      reason: 'O item mudou depois do pedido',
    }));
    const { user } = openApprovals(api);

    await user.click(
      await screen.findByRole('button', {
        name: 'Aprovar: Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
      }),
    );

    expect(await screen.findByText('O pedido não foi executado')).toBeInTheDocument();
    await user.click(await screen.findByRole('tab', { name: 'Histórico (1)' }));
    const row = within(await screen.findByRole('list', { name: 'Pedidos decididos' })).getByRole(
      'listitem',
    );
    expect(within(row).getByText('Não executado')).toBeVisible();
    expect(within(row).getByText('O item mudou depois do pedido')).toBeVisible();
  });

  it('recusar não executa e o pedido vai para o histórico como recusado', async () => {
    const api = newApi();
    const { createEvent } = seedPending(api);
    const { user } = openApprovals(api);

    await user.click(
      await screen.findByRole('button', {
        name: 'Recusar: Criar evento no calendário Trabalho (Google)',
      }),
    );

    expect(await screen.findByText('Pedido recusado')).toBeInTheDocument();
    expect(api.callsTo('POST', `/ai/approvals/${createEvent.id}/reject`)).toHaveLength(1);
    expect(api.callsTo('POST', `/ai/approvals/${createEvent.id}/approve`)).toHaveLength(0);
    await user.click(await screen.findByRole('tab', { name: 'Histórico (1)' }));
    expect(await screen.findByText('Recusado')).toBeVisible();
  });

  it('aprovar atualiza o sino: a notificação do pedido continua lá e o painel recarrega', async () => {
    const api = newApi();
    seedPending(api);
    const { user } = openApprovals(api);
    await screen.findByRole('tab', { name: 'Esperando (2)' });
    const before = api.callsTo('GET', '/notifications').length;

    await user.click(
      screen.getByRole('button', { name: 'Aprovar: Apagar a tarefa “Pagar IPTU” e 2 subtarefas' }),
    );

    await waitFor(() => {
      expect(api.callsTo('GET', '/notifications').length).toBeGreaterThan(before);
    });
  });

  it('aprovar e recusar marcam a notificação do próprio pedido como lida, e a dos outros não', async () => {
    const api = newApi();
    const { deleteTask, createEvent } = seedPending(api);
    const { user } = openApprovals(api);
    await screen.findByRole('tab', { name: 'Esperando (2)' });
    const unreadOf = (id: string) =>
      api.notifications.find((item) => item.link === `/ia/pedidos?pedido=${id}`)?.readAt;
    expect(unreadOf(deleteTask.id)).toBeNull();
    expect(unreadOf(createEvent.id)).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Aprovar: Apagar a tarefa “Pagar IPTU” e 2 subtarefas' }),
    );
    await screen.findByRole('tab', { name: 'Esperando (1)' });
    expect(unreadOf(deleteTask.id)).toBe(api.now);
    expect(unreadOf(createEvent.id)).toBeNull();

    await user.click(
      screen.getByRole('button', { name: 'Recusar: Criar evento no calendário Trabalho (Google)' }),
    );
    expect(await screen.findByText('Pedido recusado')).toBeInTheDocument();
    expect(unreadOf(createEvent.id)).toBe(api.now);
  });

  it('estado vazio da aba Esperando leva a configurar a IA', async () => {
    openApprovals(newApi());

    expect(await screen.findByRole('heading', { name: 'Nenhum pedido esperando' })).toBeVisible();
    expect(
      screen.getByText(/Quando a IA pedir para apagar algo ou mandar para fora/),
    ).toBeVisible();
  });

  it('mostra o erro de carregamento e tenta de novo', async () => {
    const api = newApi();
    seedPending(api);
    api.force('GET /ai/approvals', 500, 'internal_error', 'Falha simulada.');
    const { user } = openApprovals(api);

    expect(await screen.findByText('Não deu para carregar os pedidos')).toBeVisible();
    api.forced.delete('GET /ai/approvals');
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByRole('tab', { name: 'Esperando (2)' })).toBeVisible();
  });
});

describe('Pedidos da IA: prévia do evento', () => {
  it('o cartão de criar evento mostra a prévia inteira, com descrição em quebras de linha', async () => {
    const api = newApi();
    const client = api.addAiClient('Claude Code do notebook', 'write');
    const descricao = `Primeira linha da pauta.
Segunda linha.
${'Detalhe longo da pauta. '.repeat(12)}FIM`;
    api.addAiApproval({
      clientId: client.id,
      tool: 'criar_evento',
      summary: 'Criar o evento "Revisão" no calendário Trabalho (Google)',
      createdAt: api.now - HOUR,
      preview: {
        fields: [
          { key: 'titulo', value: 'Revisão' },
          { key: 'calendario', value: 'Trabalho (Google)' },
          { key: 'local', value: 'Sala 4' },
          { key: 'descricao', value: descricao },
          { key: 'lembretes', value: '10 min antes, 30 min antes' },
        ],
      },
    });
    openApprovals(api);

    const list = await screen.findByRole('list', { name: 'Pedidos esperando' });
    const card = within(list).getByRole('listitem');
    expect(within(card).getByText('Título')).toBeVisible();
    expect(within(card).getByText('Local')).toBeVisible();
    expect(within(card).getByText('Sala 4')).toBeVisible();
    expect(within(card).getByText('Descrição')).toBeVisible();
    expect(
      within(card).getByText(
        (_, element) => element?.textContent === descricao && element.children.length === 0,
      ),
    ).toBeVisible();
    expect(within(card).getByText('10 min antes, 30 min antes')).toBeVisible();
  });

  it('marca com "novo" só os campos que mudaram em relação ao evento atual', async () => {
    const api = newApi();
    const writer = api.addAiClient('Claude Code', 'write');
    api.addAiApproval({
      clientId: writer.id,
      tool: 'editar_evento',
      summary: 'Editar o evento "Consulta": local, calendário Pessoal → Trabalho (Google)',
      createdAt: api.now - HOUR,
      preview: {
        fields: [
          { key: 'titulo', value: 'Consulta' },
          { key: 'calendario', value: 'Pessoal → Trabalho (Google)', changed: true },
          { key: 'local', value: 'Sala 4', changed: true },
          { key: 'descricao', value: 'senha do portão 1234', changed: false },
        ],
      },
    });
    openApprovals(api);

    const list = await screen.findByRole('list', { name: 'Pedidos esperando' });
    const card = within(list).getByRole('listitem');
    expect(within(card).getAllByText('novo')).toHaveLength(2);
    expect(within(card).getByText('senha do portão 1234')).toBeVisible();
  });
});

describe('Pedidos da IA: aba Histórico', () => {
  function seedHistory(api: FakeApi) {
    const client = api.addAiClient('Claude Code do notebook', 'write');
    api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_nota',
      summary: 'Apagar a nota “Rascunho de domingo”',
      status: 'executed',
      createdAt: api.now - 2 * DAY,
      decidedAt: api.now - 2 * DAY + HOUR,
    });
    api.addAiApproval({
      clientId: client.id,
      tool: 'criar_evento',
      summary: 'Criar evento no calendário Pessoal (Google)',
      status: 'rejected',
      createdAt: api.now - 3 * DAY,
      decidedAt: api.now - 3 * DAY + HOUR,
    });
    api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_evento',
      summary: 'Apagar o evento “Consulta”',
      status: 'expired',
      createdAt: api.now - 5 * DAY,
      decidedAt: api.now - 4 * DAY,
    });
    api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_tarefa',
      summary: 'Apagar a tarefa “Ligar para o banco”',
      status: 'failed',
      result: { reason: 'O item mudou depois do pedido' },
      createdAt: api.now - 4 * DAY,
      decidedAt: api.now - 4 * DAY,
    });
  }

  it('mostra os quatro estados finais, o motivo da falha e a nota dos 90 dias', async () => {
    const api = newApi();
    seedHistory(api);
    const { user } = openApprovals(api);

    await user.click(await screen.findByRole('tab', { name: 'Histórico (4)' }));

    const list = await screen.findByRole('list', { name: 'Pedidos decididos' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(4);
    const byText = (text: string) =>
      rows.find((row) => within(row).queryByText(text)) as HTMLElement;
    expect(
      within(byText('Apagar a nota “Rascunho de domingo”')).getByText('Executado'),
    ).toBeVisible();
    expect(
      within(byText('Criar evento no calendário Pessoal (Google)')).getByText('Recusado'),
    ).toBeVisible();
    expect(within(byText('Apagar o evento “Consulta”')).getByText('Expirado')).toBeVisible();
    const failed = byText('Apagar a tarefa “Ligar para o banco”');
    expect(within(failed).getByText('Não executado')).toBeVisible();
    expect(within(failed).getByText('O item mudou depois do pedido')).toBeVisible();
    expect(
      within(failed).getByText(/Claude Code do notebook · não executado há 4 dias/),
    ).toBeVisible();
    expect(
      screen.getByText(
        'Pedidos finais são apagados 90 dias depois, junto com o registro de acesso.',
      ),
    ).toBeVisible();
    expect(screen.getByText(/Quatro estados finais/)).toBeVisible();
  });

  it('pedido pendente que passou do prazo aparece como expirado, não como esperando', async () => {
    const api = newApi();
    const client = api.addAiClient('Claude Code', 'write');
    api.addAiApproval({
      clientId: client.id,
      tool: 'apagar_nota',
      summary: 'Apagar a nota “Velha”',
      createdAt: api.now - MCP_LIMITS.approvalTtlMs - HOUR,
    });
    const { user } = openApprovals(api);

    expect(await screen.findByRole('tab', { name: 'Esperando (0)' })).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Histórico (1)' }));
    const row = within(await screen.findByRole('list', { name: 'Pedidos decididos' })).getByRole(
      'listitem',
    );
    expect(within(row).getByText('Expirado')).toBeVisible();
  });

  it('estado vazio do histórico', async () => {
    const { user } = openApprovals(newApi());

    await user.click(await screen.findByRole('tab', { name: 'Histórico (0)' }));

    expect(
      await screen.findByRole('heading', { name: 'Nenhum pedido no histórico' }),
    ).toBeVisible();
  });
});

describe('Pedidos: atualização sozinha (achado 9)', () => {
  it('o relógio anda a cada 30 s: um pedido que chega ao prazo sai de Esperando', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(FIXED_NOW);
    try {
      const api = newApi();
      const client = api.addAiClient('Claude Code', 'write');
      api.addAiApproval({
        clientId: client.id,
        tool: 'apagar_nota',
        summary: 'Apagar a nota “Quase vencida”',
        createdAt: FIXED_NOW - MCP_LIMITS.approvalTtlMs + 45_000,
      });
      renderApp('/ia/pedidos', { api });

      expect(await screen.findByRole('tab', { name: 'Esperando (1)' })).toBeVisible();
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(await screen.findByRole('tab', { name: 'Esperando (0)' })).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it('busca os pedidos de novo a cada 30 s com a aba visível', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(FIXED_NOW);
    try {
      const api = newApi();
      const client = api.addAiClient('Claude Code', 'write');
      renderApp('/ia/pedidos', { api });

      expect(await screen.findByRole('tab', { name: 'Esperando (0)' })).toBeVisible();
      api.addAiApproval({
        clientId: client.id,
        tool: 'apagar_nota',
        summary: 'Apagar a nota “Chegou depois”',
        createdAt: FIXED_NOW,
      });
      act(() => {
        vi.advanceTimersByTime(30_000);
      });
      expect(await screen.findByRole('tab', { name: 'Esperando (1)' })).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });
});
