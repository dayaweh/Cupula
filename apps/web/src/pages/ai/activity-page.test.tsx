import { formatTime } from '@cupula/i18n';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function newApi(): FakeApi {
  const api = new FakeApi();
  api.now = FIXED_NOW;
  return api;
}

function seed(api: FakeApi) {
  const code = api.addAiClient('Claude Code do notebook', 'write');
  const desktop = api.addAiClient('Claude Desktop da sala');
  const write = api.addAiWrite({
    clientId: code.id,
    summary: 'Criou a tarefa “Revisar o contrato”',
    entityType: 'task',
    createdAt: api.now - 5 * MINUTE,
  });
  const read = api.addAiRead({
    clientId: code.id,
    tool: 'listar_tarefas',
    entityType: 'task',
    createdAt: api.now - 10 * MINUTE,
  });
  const approval = api.addAiApproval({
    clientId: code.id,
    tool: 'apagar_tarefa',
    summary: 'Apagar a tarefa “Pagar IPTU” e 2 subtarefas',
    createdAt: api.now - 2 * HOUR,
  });
  const yesterdayRead = api.addAiRead({
    clientId: desktop.id,
    tool: 'listar_notas',
    entityType: 'page',
    createdAt: api.now - 26 * HOUR,
  });
  return { code, desktop, write, read, approval, yesterdayRead };
}

function openActivity(api: FakeApi, path = '/ia/atividade') {
  const user = userEvent.setup();
  const view = renderApp(path, { api });
  return { ...view, api, user };
}

describe('Atividade da IA: linha do tempo', () => {
  it('mostra carregando, depois o cabeçalho e o atalho para os pedidos', async () => {
    const api = newApi();
    seed(api);
    const release = api.holdAiReads();
    const { router } = openActivity(api);

    expect(
      await screen.findByRole('status', { name: 'Carregando a atividade da IA' }),
    ).toBeVisible();
    release();
    expect(await screen.findByRole('heading', { level: 1, name: 'Atividade da IA' })).toBeVisible();
    expect(router.state.location.pathname).toBe('/ia/atividade');
    expect(document.title).toContain('Atividade da IA');
    expect(screen.getByRole('link', { name: 'Pedidos da IA' })).toHaveAttribute(
      'href',
      '/ia/pedidos',
    );
    expect(
      await screen.findByText(
        'O registro é guardado por 90 dias e mostra sempre o cliente e a hora.',
      ),
    ).toBeVisible();
  });

  it('agrupa por dia (Hoje, Ontem) com o cliente e a hora em cada linha', async () => {
    const api = newApi();
    const { write } = seed(api);
    openActivity(api);

    const today = await screen.findByRole('region', { name: /^Hoje/ });
    const rows = within(today).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    const writeRow = rows.find((row) =>
      within(row).queryByText(/Criou a tarefa “Revisar o contrato”/),
    ) as HTMLElement;
    expect(within(writeRow).getByText('Claude Code do notebook')).toBeVisible();
    expect(within(writeRow).getByText(formatTime(write.createdAt))).toBeVisible();

    const yesterday = screen.getByRole('region', { name: /^Ontem/ });
    expect(within(yesterday).getAllByRole('listitem')).toHaveLength(1);
    expect(within(yesterday).getByText('Claude Desktop da sala')).toBeVisible();
  });

  it('escrita: etiqueta, link para o item e Desfazer, que usa o desfazer que já existe', async () => {
    const api = newApi();
    const { write } = seed(api);
    const { user } = openActivity(api);

    const row = (await screen.findByText(/Criou a tarefa “Revisar o contrato”/)).closest(
      'li',
    ) as HTMLElement;
    expect(within(row).getByText('Escrita')).toBeVisible();
    expect(within(row).getByRole('link', { name: /^Ver tarefa/ })).toHaveAttribute(
      'href',
      `/projetos/tarefas?tarefa=${write.entityId}`,
    );

    await user.click(within(row).getByRole('button', { name: /^Desfazer/ }));

    expect(await screen.findByText('Ação desfeita')).toBeInTheDocument();
    expect(api.callsTo('POST', `/activity/${write.id}/undo`)).toHaveLength(1);
    await waitFor(() => {
      expect(within(row).queryByRole('button', { name: /^Desfazer/ })).not.toBeInTheDocument();
    });
  });

  it('escrita que não dá mais para desfazer não mostra o botão', async () => {
    const api = newApi();
    const code = api.addAiClient('Claude Code', 'write');
    api.addAiWrite({
      clientId: code.id,
      summary: 'Renomeou a nota “Lista”',
      entityType: 'page',
      undoable: false,
    });
    openActivity(api);

    const row = (await screen.findByText(/Renomeou a nota/)).closest('li') as HTMLElement;
    expect(within(row).getByRole('link', { name: /^Ver nota/ })).toBeVisible();
    expect(within(row).queryByRole('button', { name: /Desfazer/ })).not.toBeInTheDocument();
  });

  it('conflito ao desfazer avisa que o item mudou', async () => {
    const api = newApi();
    const { write } = seed(api);
    api.force(`POST /activity/${write.id}/undo`, 409, 'conflict', 'Conflito simulado.');
    const { user } = openActivity(api);

    const row = (await screen.findByText(/Criou a tarefa/)).closest('li') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: /^Desfazer/ }));

    expect(await screen.findByText(/O item mudou depois da escrita/)).toBeInTheDocument();
  });

  it('leitura: só o que foi lido, sem conteúdo', async () => {
    const api = newApi();
    seed(api);
    openActivity(api);

    const row = (await screen.findByText('Leu tarefas')).closest('li') as HTMLElement;
    expect(within(row).getByText('Leitura')).toBeVisible();
    expect(within(row).getByText(/sem conteúdo guardado/)).toBeVisible();
    expect(within(row).queryByRole('button')).not.toBeInTheDocument();
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
  });

  it('leitura negada ou com erro aparece como recusa ou falha, nunca como "Leu"', async () => {
    const api = newApi();
    const code = api.addAiClient('Claude Code');
    api.addAiRead({
      clientId: code.id,
      tool: 'ler_diario',
      entityType: 'journal_day',
      outcome: 'denied',
    });
    api.addAiRead({
      clientId: code.id,
      tool: 'ler_pessoa',
      entityType: 'person',
      outcome: 'error',
    });
    openActivity(api);

    expect(await screen.findByText('Recusado · ler_diario')).toBeVisible();
    expect(screen.getByText('Falhou · ler_pessoa')).toBeVisible();
    expect(screen.getByText('Recusa')).toBeVisible();
    expect(screen.getByText('Falha')).toBeVisible();
    expect(screen.queryByText('Leu o diário')).not.toBeInTheDocument();
    expect(screen.queryByText('Leu pessoas')).not.toBeInTheDocument();
  });

  it('recusa de escrita aparece como "Recusado · ferramenta", nunca como "Leitura · leu"', async () => {
    const api = newApi();
    const code = api.addAiClient('Claude Code');
    api.addAiRead({
      clientId: code.id,
      tool: 'criar_tarefa',
      entityType: 'task',
      outcome: 'denied',
    });
    openActivity(api);

    const row = (await screen.findByText('Recusado · criar_tarefa')).closest('li') as HTMLElement;
    expect(within(row).getByText('Recusa')).toBeVisible();
    expect(within(row).queryByText('Leitura')).not.toBeInTheDocument();
    expect(within(row).queryByText(/Leu tarefas/)).not.toBeInTheDocument();
  });

  it('falha de escrita aparece como "Falhou · ferramenta"', async () => {
    const api = newApi();
    const code = api.addAiClient('Claude Code');
    api.addAiRead({
      clientId: code.id,
      tool: 'editar_nota',
      entityType: 'page',
      outcome: 'error',
    });
    openActivity(api);

    expect(await screen.findByText('Falhou · editar_nota')).toBeVisible();
    expect(screen.getByText('Falha')).toBeVisible();
  });

  it('pedido: o estado e o link para o pedido', async () => {
    const api = newApi();
    const { approval, code } = seed(api);
    api.addAiApproval({
      clientId: code.id,
      tool: 'criar_evento',
      summary: 'Criar o evento “Reunião de planejamento” no calendário Trabalho (Google)',
      status: 'executed',
      createdAt: api.now - 3 * HOUR,
    });
    openActivity(api);

    const waiting = (await screen.findByText(/Pediu para apagar a tarefa “Pagar IPTU”/)).closest(
      'li',
    ) as HTMLElement;
    expect(within(waiting).getByText('Pedido')).toBeVisible();
    expect(within(waiting).getByText('Esperando você')).toBeVisible();
    expect(within(waiting).getByRole('link', { name: /^Ver pedido/ })).toHaveAttribute(
      'href',
      '/ia/pedidos',
    );
    expect(approval.status).toBe('pending');

    const done = screen
      .getByText(/Pediu para criar o evento “Reunião de planejamento”/)
      .closest('li') as HTMLElement;
    expect(within(done).getByText('Executado')).toBeVisible();
  });
});

describe('Atividade da IA: filtros e paginação', () => {
  it('filtra por cliente e por tipo, conta os registros e limpa', async () => {
    const api = newApi();
    const { desktop } = seed(api);
    const { user } = openActivity(api);
    await screen.findByText('Leu tarefas');
    const filters = screen.getByRole('group', { name: 'Filtrar a atividade' });
    expect(within(filters).getByText('4 registros')).toBeVisible();

    await user.selectOptions(within(filters).getByLabelText('Cliente'), desktop.id);
    expect(await within(filters).findByText('1 registro')).toBeVisible();
    expect(api.callsTo('GET', '/ai/activity').at(-1)?.query.get('clientId')).toBe(desktop.id);
    expect(screen.queryByText('Leu tarefas')).not.toBeInTheDocument();
    expect(screen.getByText('Leu notas')).toBeVisible();

    await user.click(within(filters).getByRole('button', { name: 'Limpar' }));
    expect(await within(filters).findByText('4 registros')).toBeVisible();
    expect(within(filters).getByLabelText('Cliente')).toHaveValue('');
    expect(within(filters).getByLabelText('Tipo')).toHaveValue('');

    await user.selectOptions(within(filters).getByLabelText('Tipo'), 'read');
    expect(await within(filters).findByText('2 registros')).toBeVisible();
    expect(api.callsTo('GET', '/ai/activity').at(-1)?.query.get('kind')).toBe('read');
    expect(screen.queryByText(/Criou a tarefa/)).not.toBeInTheDocument();
  });

  it('os tipos oferecidos são escrita, leitura e pedido', async () => {
    const api = newApi();
    seed(api);
    openActivity(api);
    const select = await screen.findByLabelText('Tipo');

    const options = within(select)
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(options).toEqual(['Tudo', 'Escrita', 'Leitura', 'Pedido']);
  });

  it('o filtro de cliente lista também os revogados, marcados', async () => {
    const api = newApi();
    seed(api);
    const old = api.addAiClient('Cliente antigo');
    old.revokedAt = api.now;
    openActivity(api);
    const select = await screen.findByLabelText('Cliente');

    await waitFor(() => {
      const options = within(select)
        .getAllByRole('option')
        .map((option) => option.textContent);
      expect(options).toContain('Todos os clientes');
      expect(options).toContain('Cliente antigo (revogado)');
    });
  });

  it('pagina por cursor com "Carregar mais" e some quando acabam as páginas', async () => {
    const api = newApi();
    seed(api);
    api.aiActivityPageSize = 3;
    const { user } = openActivity(api);

    const more = await screen.findByRole('button', { name: 'Carregar mais' });
    expect(screen.getByText('3+ registros')).toBeVisible();
    await user.click(more);

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Carregar mais' })).not.toBeInTheDocument();
    });
    expect(api.callsTo('GET', '/ai/activity').at(-1)?.query.get('cursor')).toBe('3');
    expect(screen.getByText('4 registros')).toBeVisible();
    expect(screen.getByText('Leu notas')).toBeVisible();
  });
});

describe('Atividade da IA: estados', () => {
  it('estado vazio sem filtros leva a configurar a IA', async () => {
    openActivity(newApi());

    expect(await screen.findByRole('heading', { name: 'A IA ainda não fez nada' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'Configurar a IA' })).toHaveAttribute(
      'href',
      '/configuracoes/ia',
    );
  });

  it('com filtro sem resultado mostra o vazio do filtro e "Limpar" volta à lista', async () => {
    const api = newApi();
    const { code } = seed(api);
    const idle = api.addAiClient('Cliente parado');
    const { user } = openActivity(api);
    await screen.findByText('Leu tarefas');

    await user.selectOptions(screen.getByLabelText('Cliente'), idle.id);

    expect(
      await screen.findByRole('heading', { name: 'Nenhum registro com esses filtros' }),
    ).toBeVisible();
    await user.click(screen.getAllByRole('button', { name: 'Limpar' })[0] as HTMLElement);
    expect(await screen.findByText('Leu tarefas')).toBeVisible();
    expect(code.name).toBe('Claude Code do notebook');
  });

  it('erro de carregamento tem "Tentar de novo"', async () => {
    const api = newApi();
    seed(api);
    api.force('GET /ai/activity', 500, 'internal_error', 'Falha simulada.');
    const { user } = openActivity(api);

    expect(await screen.findByText('Não deu para carregar a atividade da IA')).toBeVisible();
    api.forced.delete('GET /ai/activity');
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));

    expect(await screen.findByText('Leu tarefas')).toBeVisible();
  });
});

describe('Atividade da IA: escritas com o título do item (QA-11-04)', () => {
  it('a criação mostra o título e os botões têm nomes acessíveis distintos', async () => {
    const api = newApi();
    const code = api.addAiClient('Claude Code', 'write');
    api.addAiWrite({
      clientId: code.id,
      summary: 'Página criada',
      entityType: 'page',
      title: 'Lista de compras',
    });
    api.addAiWrite({
      clientId: code.id,
      summary: 'Página criada',
      entityType: 'page',
      title: 'Ideias para o fim de semana',
      createdAt: api.now - MINUTE,
    });
    openActivity(api);

    expect(await screen.findByText('Página criada: “Lista de compras”')).toBeVisible();
    expect(screen.getByText('Página criada: “Ideias para o fim de semana”')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Desfazer: Página criada: “Lista de compras”' }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', {
        name: 'Desfazer: Página criada: “Ideias para o fim de semana”',
      }),
    ).toBeVisible();
    expect(
      screen.getByRole('link', { name: 'Ver nota: Página criada: “Lista de compras”' }),
    ).toBeVisible();
    expect(screen.getAllByRole('link', { name: /^Ver nota/ })).toHaveLength(2);
  });

  it('item que foi para a lixeira ou já foi desfeito não tem "Ver nota"', async () => {
    const api = newApi();
    const code = api.addAiClient('Claude Code', 'write');
    api.addAiWrite({
      clientId: code.id,
      summary: 'Página criada',
      entityType: 'page',
      title: 'Rascunho',
      linkable: false,
    });
    openActivity(api);

    const row = (await screen.findByText('Página criada: “Rascunho”')).closest('li') as HTMLElement;
    expect(within(row).queryByRole('link', { name: /Ver nota/ })).not.toBeInTheDocument();
  });

  it('escrita sem título no registro continua com o texto de antes', async () => {
    const api = newApi();
    const code = api.addAiClient('Claude Code', 'write');
    api.addAiWrite({ clientId: code.id, summary: 'Página criada', entityType: 'page' });
    openActivity(api);

    const row = (await screen.findByText('Página criada')).closest('li') as HTMLElement;
    expect(within(row).getByRole('link', { name: 'Ver nota: Página criada' })).toBeVisible();
  });
});
