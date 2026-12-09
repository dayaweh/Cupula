import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { FAKE_PASSWORD, FakeApi } from '../../test/fake-api.ts';
import { renderApp } from '../../test/render-app.tsx';

const TOKEN_PATTERN = /cmcp_[A-Za-z0-9_-]{43}/;

const BRIDGE = 'D:/Apps/cupula/scripts/mcp-ponte.ts';

function connectionApi(port = 5123): FakeApi {
  const api = new FakeApi();
  api.aiConnection = { port, bridgePath: BRIDGE };
  return api;
}

async function openDialog(api = connectionApi()) {
  const user = userEvent.setup();
  const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const view = renderApp('/configuracoes/ia', { api });
  const card = await screen.findByRole('group', { name: 'Clientes conectados' });
  await within(card).findByText('Nenhuma IA conectada');
  await user.click(
    within(card).getAllByRole('button', { name: 'Conectar uma IA' })[0] as HTMLElement,
  );
  const dialog = await screen.findByRole('dialog', { name: 'Conectar uma IA' });
  return { ...view, api, user, writeText, dialog };
}

async function createClient(
  ctx: Awaited<ReturnType<typeof openDialog>>,
  name = 'Claude Code do notebook',
  scope: 'read' | 'write' = 'read',
) {
  const { user, dialog } = ctx;
  await user.type(within(dialog).getByLabelText(/Nome do cliente/), name);
  if (scope === 'write') {
    await user.click(within(dialog).getByRole('radio', { name: 'Leitura e escrita' }));
  }
  await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
  await user.type(within(dialog).getByLabelText(/Senha mestra/), FAKE_PASSWORD);
  await user.click(within(dialog).getByRole('button', { name: 'Criar cliente' }));
  return within(dialog).findByLabelText('Token do cliente');
}

describe('diálogo "Conectar uma IA": passos 1 e 2', () => {
  it('abre no passo 1 com o nome e o escopo, que começa só com leitura', async () => {
    const { dialog } = await openDialog();

    expect(within(dialog).getByText('Passo 1 de 4')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Nome do cliente/)).toHaveValue('');
    expect(within(dialog).getByRole('radio', { name: 'Só leitura' })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: 'Leitura e escrita' })).not.toBeChecked();
  });

  it('pede o nome antes de seguir', async () => {
    const { user, dialog } = await openDialog();

    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    expect(await within(dialog).findByText('Dê um nome ao cliente.')).toBeInTheDocument();
    expect(within(dialog).getByText('Passo 1 de 4')).toBeInTheDocument();
  });

  it('no passo 2 pede a senha mestra e nada vai ao servidor antes dela', async () => {
    const { api, user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText(/Nome do cliente/), 'Claude Code');
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    expect(within(dialog).getByText('Passo 2 de 4')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Senha mestra/)).toBeInTheDocument();
    expect(api.callsTo('POST', '/ai/clients')).toHaveLength(0);

    await user.click(within(dialog).getByRole('button', { name: 'Criar cliente' }));
    expect(await within(dialog).findByText('Digite a senha mestra.')).toBeInTheDocument();
    expect(api.callsTo('POST', '/ai/clients')).toHaveLength(0);
  });

  it('senha errada fica no passo 2, limpa o campo e não mostra token', async () => {
    const { api, user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText(/Nome do cliente/), 'Claude Code');
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
    await user.type(within(dialog).getByLabelText(/Senha mestra/), 'senha errada qualquer');
    await user.click(within(dialog).getByRole('button', { name: 'Criar cliente' }));

    expect(await within(dialog).findByText('A senha não confere.')).toBeInTheDocument();
    expect(within(dialog).getByText('Passo 2 de 4')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Senha mestra/)).toHaveValue('');
    expect(within(dialog).queryByLabelText('Token do cliente')).not.toBeInTheDocument();
    expect(api.aiClients).toHaveLength(0);
  });

  it('o botão "Voltar" volta ao nome sem perder o que foi digitado', async () => {
    const { user, dialog } = await openDialog();

    await user.type(within(dialog).getByLabelText(/Nome do cliente/), 'Claude Code');
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
    await user.click(within(dialog).getByRole('button', { name: 'Voltar' }));

    expect(within(dialog).getByLabelText(/Nome do cliente/)).toHaveValue('Claude Code');
  });
});

describe('diálogo "Conectar uma IA": passo 3, o token uma vez só', () => {
  it('mostra o token com o aviso e "Copiar", e manda o corpo certo à API', async () => {
    const ctx = await openDialog();
    const { api, user, dialog, writeText } = ctx;

    const tokenBox = await createClient(ctx, 'Claude Code do notebook', 'write');

    expect(within(dialog).getByText('Passo 3 de 4')).toBeInTheDocument();
    const token = tokenBox.textContent;
    expect(token).toMatch(TOKEN_PATTERN);
    expect(within(dialog).getByText(/aparece uma vez só e não expira/)).toBeInTheDocument();
    expect(api.callsTo('POST', '/ai/clients')[0]?.body).toEqual({
      name: 'Claude Code do notebook',
      scope: 'write',
      password: FAKE_PASSWORD,
    });

    await user.click(within(dialog).getByRole('button', { name: 'Copiar' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(token);
    });
    const toast = await screen.findByText('Token copiado');
    expect(toast.closest('[role="status"], [role="alert"], li, div')?.textContent).not.toContain(
      token,
    );
  });

  it('não grava o token em localStorage, sessionStorage nem na URL', async () => {
    const ctx = await openDialog();
    const tokenBox = await createClient(ctx);
    const token = tokenBox.textContent;

    for (const storage of [localStorage, sessionStorage]) {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index) ?? '';
        expect(key).not.toContain(token);
        expect(storage.getItem(key) ?? '').not.toContain(token);
      }
    }
    expect(window.location.href).not.toContain(token);
  });
});

describe('diálogo "Conectar uma IA": passo 4, as duas receitas', () => {
  it('sem os dados da conexão, mostra o erro em vez de uma receita errada', async () => {
    const api = connectionApi();
    api.force('GET /ai/connection', 500, 'internal_error', 'Falha simulada.');
    const ctx = await openDialog(api);
    await createClient(ctx);
    await ctx.user.click(within(ctx.dialog).getByRole('button', { name: 'Continuar' }));

    expect(
      await within(ctx.dialog).findByText('Não deu para montar as receitas'),
    ).toBeInTheDocument();
    expect(within(ctx.dialog).queryByRole('article', { name: 'Claude Code' })).toBeNull();
  });

  it('usa a porta 80 do servidor sem cair na 4317', async () => {
    const ctx = await openDialog(connectionApi(80));
    const token = (await createClient(ctx)).textContent;
    await ctx.user.click(within(ctx.dialog).getByRole('button', { name: 'Continuar' }));

    const recipe = within(ctx.dialog).getByRole('article', { name: 'Claude Code' });
    expect(
      within(recipe).getByText(
        `claude mcp add --transport http cupula http://127.0.0.1:80/mcp --header "Authorization: Bearer ${token}"`,
      ),
    ).toBeInTheDocument();
  });

  it('mostra o comando do Claude Code com o token e o aviso do histórico do terminal', async () => {
    const ctx = await openDialog();
    const { user, dialog, writeText } = ctx;
    const token = (await createClient(ctx)).textContent;

    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    expect(within(dialog).getByText('Passo 4 de 4')).toBeInTheDocument();
    const recipe = within(dialog).getByRole('article', { name: 'Claude Code' });
    const expected = `claude mcp add --transport http cupula http://127.0.0.1:5123/mcp --header "Authorization: Bearer ${token}"`;
    expect(within(recipe).getByText(expected)).toBeInTheDocument();
    expect(within(recipe).getByText(/fica no histórico do terminal/)).toBeInTheDocument();
    expect(within(recipe).getByText('HTTP')).toBeInTheDocument();

    await user.click(within(recipe).getByRole('button', { name: 'Copiar comando' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(expected);
    });
  });

  it('mostra o claude_desktop_config.json com node, a ponte e CUPULA_MCP_TOKEN, e a nota do arquivo', async () => {
    const ctx = await openDialog();
    const { user, dialog, writeText } = ctx;
    const token = (await createClient(ctx)).textContent;

    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    const recipe = within(dialog).getByRole('article', { name: 'Claude Desktop' });
    const block = recipe.querySelector('pre');
    const config: unknown = JSON.parse(block?.textContent ?? '');
    expect(config).toEqual({
      mcpServers: {
        cupula: {
          command: 'node',
          args: [BRIDGE],
          env: { CUPULA_MCP_TOKEN: token, CUPULA_MCP_URL: 'http://127.0.0.1:5123/mcp' },
        },
      },
    });
    expect(within(recipe).getByText('stdio')).toBeInTheDocument();
    expect(within(recipe).getByText('CUPULA_MCP_TOKEN_FILE')).toBeInTheDocument();
    expect(within(recipe).getByText(/em vez de deixá-lo no JSON/)).toBeInTheDocument();

    await user.click(within(recipe).getByRole('button', { name: 'Copiar trecho' }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(block?.textContent);
    });
  });

  it('o rodapé diz com que escopo o cliente aparece na lista', async () => {
    const ctx = await openDialog();
    await createClient(ctx, 'Claude Code', 'write');
    await ctx.user.click(within(ctx.dialog).getByRole('button', { name: 'Continuar' }));

    expect(
      within(ctx.dialog).getByText('O cliente aparece na lista como “Leitura e escrita”.'),
    ).toBeInTheDocument();
  });
});

describe('diálogo "Conectar uma IA": fechar apaga o token da tela', () => {
  it('"Concluir" fecha, o token some e a lista mostra o cliente novo', async () => {
    const ctx = await openDialog();
    const { user, dialog } = ctx;
    const token = (await createClient(ctx, 'Claude Code do notebook')).textContent;
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.body.textContent).not.toContain(token);
    const card = screen.getByRole('group', { name: 'Clientes conectados' });
    expect(await within(card).findByText('Claude Code do notebook')).toBeInTheDocument();
    expect(within(card).getByText('1 de 10 clientes')).toBeInTheDocument();
  });

  it('fechar no passo do token também apaga, e ao reabrir volta ao passo 1 sem token', async () => {
    const ctx = await openDialog();
    const { user, dialog } = ctx;
    const token = (await createClient(ctx)).textContent;

    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    await user.click(await screen.findByRole('button', { name: 'Fechar mesmo assim' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.body.textContent).not.toContain(token);

    const card = screen.getByRole('group', { name: 'Clientes conectados' });
    await user.click(await within(card).findByRole('button', { name: 'Conectar uma IA' }));
    const reopened = await screen.findByRole('dialog', { name: 'Conectar uma IA' });
    expect(within(reopened).getByText('Passo 1 de 4')).toBeInTheDocument();
    expect(within(reopened).getByLabelText(/Nome do cliente/)).toHaveValue('');
    expect(document.body.textContent).not.toContain(token);
  });
});

describe('diálogo "Conectar uma IA": confirmação ao fechar com o token na tela (achado 10)', () => {
  it('Esc, clique fora e o X pedem confirmação enquanto o token está na tela', async () => {
    const ctx = await openDialog();
    const { user, dialog } = ctx;
    const token = (await createClient(ctx)).textContent;

    await user.keyboard('{Escape}');
    const pergunta = await screen.findByRole('alertdialog');
    expect(
      within(pergunta).getByText('O token não vai aparecer de novo. Fechar mesmo assim?'),
    ).toBeVisible();
    expect(dialog).toBeInTheDocument();
    expect(document.body.textContent).toContain(token);

    await user.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(within(dialog).getByLabelText('Token do cliente')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Fechar' }));
    expect(await screen.findByRole('alertdialog')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Fechar mesmo assim' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(document.body.textContent).not.toContain(token);
  });

  it('"Concluir" fecha sem perguntar, porque o usuário já terminou', async () => {
    const ctx = await openDialog();
    const { user, dialog } = ctx;
    await createClient(ctx);
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));

    await user.click(within(dialog).getByRole('button', { name: 'Concluir' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});

describe('diálogo "Conectar uma IA": foco (QA-11-01 e QA-11-02)', () => {
  it('no passo 3, o foco vai para o botão "Copiar" do token', async () => {
    const ctx = await openDialog();
    await createClient(ctx);

    expect(within(ctx.dialog).getByRole('button', { name: 'Copiar' })).toHaveFocus();
  });

  it('no passo 4, o foco vai para o primeiro "Copiar comando"', async () => {
    const ctx = await openDialog();
    await createClient(ctx);
    await ctx.user.click(within(ctx.dialog).getByRole('button', { name: 'Continuar' }));

    const recipe = await within(ctx.dialog).findByRole('article', { name: 'Claude Code' });
    expect(within(recipe).getByRole('button', { name: 'Copiar comando' })).toHaveFocus();
  });

  it('depois de Esc e "Voltar", o foco volta para dentro do diálogo, no botão do passo', async () => {
    const ctx = await openDialog();
    await createClient(ctx);
    const copy = within(ctx.dialog).getByRole('button', { name: 'Copiar' });
    copy.blur();

    await ctx.user.keyboard('{Escape}');
    const pergunta = await screen.findByRole('alertdialog');
    await ctx.user.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    expect(copy).toHaveFocus();
  });

  it('depois de "Voltar" no passo 4, o foco volta ao primeiro "Copiar comando"', async () => {
    const ctx = await openDialog();
    await createClient(ctx);
    await ctx.user.click(within(ctx.dialog).getByRole('button', { name: 'Continuar' }));
    const recipe = await within(ctx.dialog).findByRole('article', { name: 'Claude Code' });
    const copy = within(recipe).getByRole('button', { name: 'Copiar comando' });
    copy.blur();

    await ctx.user.keyboard('{Escape}');
    const pergunta = await screen.findByRole('alertdialog');
    await ctx.user.click(within(pergunta).getByRole('button', { name: 'Voltar' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });

    expect(copy).toHaveFocus();
  });
});
