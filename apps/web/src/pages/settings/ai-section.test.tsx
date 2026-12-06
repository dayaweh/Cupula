import { MCP_LIMITS } from '@cupula/contracts';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { FAKE_PASSWORD, FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';
import { FIXED_NOW } from '../../../../../test-support/clock.ts';

const MODULE_NAMES = [
  'Notas',
  'Tarefas e Projetos',
  'Agenda e lembretes',
  'Metas e Hábitos',
  'Viagens',
  'Quadro dos Sonhos',
  'Finanças',
  'Pessoas',
  'Diário/Revisão',
];

async function openSection(api = new FakeApi()) {
  const view = renderApp('/configuracoes/ia', { api });
  const general = await screen.findByRole('group', { name: 'Interruptor geral' });
  return { ...view, api, general };
}

function modulesCard() {
  return screen.getByRole('group', { name: 'O que a IA pode alcançar' });
}

function clientsCard() {
  return screen.getByRole('group', { name: 'Clientes conectados' });
}

describe('Configurações › IA conectada: a seção', () => {
  it('aparece ao lado de Recursos online na navegação e abre em /configuracoes/ia', async () => {
    const { router } = renderApp('/configuracoes/online', { api: new FakeApi() });

    const nav = await screen.findByRole('navigation', { name: 'Seções das configurações' });
    const names = within(nav)
      .getAllByRole('link')
      .map((link) => link.textContent);
    expect(names.indexOf('IA conectada')).toBe(names.indexOf('Recursos online') + 1);

    await router.navigate('/configuracoes/ia');
    expect(await screen.findByRole('heading', { level: 2, name: 'IA conectada' })).toBeVisible();
    expect(document.title).toContain('IA conectada');
  });

  it('traz no topo os links para Pedidos da IA e Atividade da IA', async () => {
    await openSection();

    const shortcuts = screen.getByRole('navigation', { name: 'Atalhos da IA conectada' });
    expect(within(shortcuts).getByRole('link', { name: 'Pedidos da IA' })).toHaveAttribute(
      'href',
      '/ia/pedidos',
    );
    expect(within(shortcuts).getByRole('link', { name: 'Atividade da IA' })).toHaveAttribute(
      'href',
      '/ia/atividade',
    );
  });
});

describe('Configurações › IA conectada: interruptor geral', () => {
  it('abre desligado, com as garantias e o aviso da senha', async () => {
    const { general } = await openSection();

    expect(within(general).getByRole('switch', { name: 'IA conectada' })).not.toBeChecked();
    expect(within(general).getByText('Desligada')).toBeInTheDocument();
    expect(within(general).getByText('Só com o cofre aberto')).toBeInTheDocument();
    expect(within(general).getByText('Só neste computador')).toBeInTheDocument();
    expect(within(general).getByText('Tudo no registro')).toBeInTheDocument();
    expect(within(general).getByText(/a Cúpula pede a senha mestra/)).toBeInTheDocument();
  });

  it('ligar abre o diálogo da senha; senha errada mantém desligada e mostra o erro', async () => {
    const user = userEvent.setup();
    const { api, general } = await openSection();

    await user.click(within(general).getByRole('switch', { name: 'IA conectada' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ligar a IA conectada' });
    await user.type(within(dialog).getByLabelText(/Senha mestra/), 'senha errada qualquer');
    await user.click(within(dialog).getByRole('button', { name: 'Ligar' }));

    expect(await within(dialog).findByText('A senha não confere.')).toBeInTheDocument();
    expect(api.settings.ai.enabled).toBe(false);
    expect(within(general).getByRole('switch', { hidden: true })).toHaveAttribute(
      'aria-checked',
      'false',
    );
  });

  it('com a senha certa liga, grava ai.enabled e libera os módulos', async () => {
    const user = userEvent.setup();
    const { api, general } = await openSection();

    await user.click(within(general).getByRole('switch', { name: 'IA conectada' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ligar a IA conectada' });
    await user.type(within(dialog).getByLabelText(/Senha mestra/), FAKE_PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Ligar' }));

    await waitFor(() => {
      expect(api.settings.ai.enabled).toBe(true);
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      ai: { enabled: true },
      password: FAKE_PASSWORD,
    });
    expect(await within(general).findByText('Ligada')).toBeInTheDocument();
    await waitFor(() => {
      expect(within(modulesCard()).getByRole('switch', { name: 'Notas' })).toBeEnabled();
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('desligar não pede senha', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.ai.enabled = true;
    const { general } = await openSection(api);

    await user.click(within(general).getByRole('switch', { name: 'IA conectada' }));

    await waitFor(() => {
      expect(api.settings.ai.enabled).toBe(false);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({ ai: { enabled: false } });
    expect(await within(general).findByText('Desligada')).toBeInTheDocument();
  });
});

describe('Configurações › IA conectada: os nove módulos', () => {
  it('lista os nove, com o escopo e o cadeado nos três que pedem senha', async () => {
    await openSection();
    const card = modulesCard();

    for (const name of MODULE_NAMES) {
      expect(within(card).getByRole('switch', { name })).toBeInTheDocument();
    }
    expect(within(card).getAllByText('Leitura e escrita')).toHaveLength(6);
    expect(within(card).getAllByText('Só leitura')).toHaveLength(3);
    expect(within(card).getAllByText('Pede senha')).toHaveLength(3);
    expect(within(card).getByText(/Ler, criar, acrescentar e renomear notas/)).toBeInTheDocument();
    expect(within(card).getByText('6 de 9 ligados')).toBeInTheDocument();
    expect(within(card).getByText('3 pedem a senha mestra para ligar')).toBeInTheDocument();
  });

  it('com o geral desligado os módulos aparecem desabilitados', async () => {
    await openSection();
    const card = modulesCard();

    for (const name of MODULE_NAMES) {
      expect(within(card).getByRole('switch', { name })).toBeDisabled();
    }
    expect(within(card).getByText('Ligue a IA conectada para liberar os módulos.')).toBeVisible();
  });

  it('desligar um módulo comum não pede senha e atualiza a contagem', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.ai.enabled = true;
    await openSection(api);

    await user.click(within(modulesCard()).getByRole('switch', { name: 'Notas' }));

    await waitFor(() => {
      expect(api.settings.ai.modules.notes).toBe(false);
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      ai: { modules: { notes: false } },
    });
    expect(await within(modulesCard()).findByText('5 de 9 ligados')).toBeInTheDocument();
  });

  it.each([
    ['Finanças', 'finance'],
    ['Pessoas', 'people'],
    ['Diário/Revisão', 'journal'],
  ] as const)('liberar %s pede a senha mestra', async (name, key) => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.ai.enabled = true;
    await openSection(api);

    await user.click(within(modulesCard()).getByRole('switch', { name }));
    const dialog = await screen.findByRole('dialog', { name: `Liberar ${name}` });
    expect(api.callsTo('PATCH', '/settings')).toHaveLength(0);
    await user.type(within(dialog).getByLabelText(/Senha mestra/), FAKE_PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Liberar' }));

    await waitFor(() => {
      expect(api.settings.ai.modules[key]).toBe(true);
    });
    expect(api.callsTo('PATCH', '/settings')[0]?.body).toEqual({
      ai: { modules: { [key]: true } },
      password: FAKE_PASSWORD,
    });
    expect(await within(modulesCard()).findByText('7 de 9 ligados')).toBeInTheDocument();
  });

  it('desligar um módulo sensível não pede senha', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.settings.ai.enabled = true;
    api.settings.ai.modules.finance = true;
    await openSection(api);

    await user.click(within(modulesCard()).getByRole('switch', { name: 'Finanças' }));

    await waitFor(() => {
      expect(api.settings.ai.modules.finance).toBe(false);
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('Configurações › IA conectada: clientes', () => {
  it('mostra carregando e, sem clientes, o estado vazio com o botão de conectar', async () => {
    await openSection();

    expect(await within(clientsCard()).findByText('Nenhuma IA conectada')).toBeInTheDocument();
    expect(
      within(clientsCard()).getAllByRole('button', { name: 'Conectar uma IA' }).length,
    ).toBeGreaterThan(0);
  });

  it('mostra o erro de carregamento e tenta de novo', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.force('GET /ai/clients', 500, 'internal_error', 'Falha simulada.');
    await openSection(api);

    expect(
      await within(clientsCard()).findByText('Não deu para carregar os clientes'),
    ).toBeVisible();
    api.forced.delete('GET /ai/clients');
    api.addAiClient('Claude Code');
    await user.click(within(clientsCard()).getByRole('button', { name: 'Tentar de novo' }));

    expect(await within(clientsCard()).findByText('Claude Code')).toBeInTheDocument();
  });

  it('lista nome, escopo, criado em e último uso, e conta os clientes ativos', async () => {
    const api = new FakeApi();
    const code = api.addAiClient('Claude Code do notebook', 'write');
    code.lastUsedAt = FIXED_NOW - 12 * 60_000;
    api.addAiClient('Claude Desktop da sala', 'read');
    const gone = api.addAiClient('Cliente antigo');
    gone.revokedAt = api.now;
    await openSection(api);
    const card = clientsCard();

    const list = await within(card).findByRole('list', { name: 'Clientes conectados' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    const first = rows.find((row) => within(row).queryByText('Claude Code do notebook'));
    expect(first).toBeDefined();
    if (first) {
      expect(within(first).getByText('Leitura e escrita')).toBeInTheDocument();
      expect(within(first).getByText(/Criado em 13\/11\/2026/)).toBeInTheDocument();
      expect(within(first).getByText(/Último uso há 12 minutos/)).toBeInTheDocument();
    }
    expect(within(card).getByText(/Ainda não usado/)).toBeInTheDocument();
    expect(within(card).getByText('2 de 10 clientes')).toBeInTheDocument();
    expect(within(card).queryByText('Cliente antigo')).not.toBeInTheDocument();
  });

  it('revogar pede confirmação, revoga na hora e tira o cliente da lista', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const client = api.addAiClient('Claude Code do notebook');
    api.addAiClient('Claude Desktop da sala');
    await openSection(api);
    const card = clientsCard();

    await user.click(
      await within(card).findByRole('button', { name: 'Revogar Claude Code do notebook' }),
    );
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Revogar Claude Code do notebook?',
    });
    expect(api.callsTo('POST', `/ai/clients/${client.id}/revoke`)).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: 'Revogar' }));

    await waitFor(() => {
      expect(api.aiClients[0]?.revokedAt).toBe(api.now);
    });
    await waitFor(() => {
      expect(within(card).queryByText('Claude Code do notebook')).not.toBeInTheDocument();
    });
    expect(within(card).getByText('1 de 10 clientes')).toBeInTheDocument();
    expect(await screen.findByText('Cliente revogado')).toBeInTheDocument();
  });

  it('cancelar a revogação não revoga', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    api.addAiClient('Claude Code do notebook');
    await openSection(api);

    await user.click(
      await within(clientsCard()).findByRole('button', { name: 'Revogar Claude Code do notebook' }),
    );
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));

    expect(api.aiClients[0]?.revokedAt).toBeNull();
  });

  it('mudar o escopo para escrita pede a senha; voltar para leitura não pede', async () => {
    const user = userEvent.setup();
    const api = new FakeApi();
    const client = api.addAiClient('Claude Desktop da sala', 'read');
    await openSection(api);
    const card = clientsCard();

    await user.click(
      await within(card).findByRole('button', {
        name: 'Permitir escrita para Claude Desktop da sala',
      }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Permitir escrita' });
    await user.type(within(dialog).getByLabelText(/Senha mestra/), FAKE_PASSWORD);
    await user.click(within(dialog).getByRole('button', { name: 'Permitir' }));

    await waitFor(() => {
      expect(api.aiClients[0]?.scope).toBe('write');
    });
    expect(api.callsTo('PATCH', `/ai/clients/${client.id}`)[0]?.body).toEqual({
      scope: 'write',
      password: FAKE_PASSWORD,
    });

    await user.click(
      await within(card).findByRole('button', {
        name: 'Deixar Claude Desktop da sala só com leitura',
      }),
    );
    await waitFor(() => {
      expect(api.aiClients[0]?.scope).toBe('read');
    });
    expect(api.callsTo('PATCH', `/ai/clients/${client.id}`)[1]?.body).toEqual({ scope: 'read' });
  });

  it('com 10 clientes ativos o botão de conectar avisa do limite', async () => {
    const api = new FakeApi();
    for (let index = 0; index < MCP_LIMITS.maxClients; index += 1) {
      api.addAiClient(`Cliente ${String(index)}`);
    }
    await openSection(api);
    const card = clientsCard();

    expect(await within(card).findByText('10 de 10 clientes')).toBeInTheDocument();
    expect(within(card).getByRole('button', { name: 'Conectar uma IA' })).toBeDisabled();
    expect(within(card).getByText(/limite de clientes/)).toBeInTheDocument();
  });
});
