import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { PASSWORD, callApi, patchSettings, signIn, unique } from './helpers.ts';

const ACCEPT = 'application/json, text/event-stream';
const TOKEN_PATTERN = /^cmcp_[A-Za-z0-9_-]{43}$/;

async function mcpCall(
  page: Page,
  token: string,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const response = await page.request.post('/mcp', {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: ACCEPT,
    },
    data: {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    },
  });
  expect(response.status(), `POST /mcp falhou (${response.status()})`).toBe(200);
  const body = (await response.json()) as unknown;
  const result: unknown =
    typeof body === 'object' && body !== null ? Reflect.get(body, 'result') : null;
  const content: unknown =
    typeof result === 'object' && result !== null ? Reflect.get(result, 'content') : null;
  const first: unknown = Array.isArray(content) ? content[0] : null;
  const text: unknown =
    typeof first === 'object' && first !== null ? Reflect.get(first, 'text') : null;
  expect(typeof text, `resposta sem texto: ${JSON.stringify(body)}`).toBe('string');
  const data: unknown = JSON.parse(String(text));
  expect(typeof data).toBe('object');
  return data as Record<string, unknown>;
}

test.describe('IA conectada: do token ao pedido aprovado', () => {
  test('liga com a senha, cria um cliente de escrita, pede para apagar uma tarefa e aprova na tela', async ({
    page,
  }, testInfo) => {
    test.setTimeout(120_000);

    const project = testInfo.project.name;
    const clientName = unique('Claude Code do e2e', project);
    const taskTitle = unique('Pagar IPTU do e2e', project);

    await signIn(page);
    await patchSettings(page, { ai: { enabled: false } });
    const created = await callApi(page, 'POST', '/api/v1/tasks', { title: taskTitle });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const taskId = String((created.body as Record<string, unknown>)['id']);

    await page.goto('/configuracoes/ia');
    await expect(
      page.getByRole('heading', { level: 2, name: 'IA conectada', exact: true }),
    ).toBeVisible();
    const general = page.getByRole('group', { name: 'Interruptor geral' });
    await expect(general.getByText('Desligada')).toBeVisible();

    await general.getByRole('switch', { name: 'IA conectada' }).click();
    const passwordDialog = page.getByRole('dialog', { name: 'Ligar a IA conectada' });
    await passwordDialog.getByLabel(/Senha mestra/).fill(PASSWORD);
    await passwordDialog.getByRole('button', { name: 'Ligar' }).click();
    await expect(general.getByText('Ligada', { exact: true })).toBeVisible();
    await expect(passwordDialog).toBeHidden();

    await page
      .getByRole('group', { name: 'Clientes conectados' })
      .getByRole('button', { name: 'Conectar uma IA' })
      .first()
      .click();
    const connect = page.getByRole('dialog', { name: 'Conectar uma IA' });
    await connect.getByLabel(/Nome do cliente/).fill(clientName);
    await connect.getByRole('radio', { name: 'Leitura e escrita' }).click();
    await connect.getByRole('button', { name: 'Continuar' }).click();
    await connect.getByLabel(/Senha mestra/).fill(PASSWORD);
    await connect.getByRole('button', { name: 'Criar cliente' }).click();

    const tokenBox = connect.getByLabel('Token do cliente');
    await expect(tokenBox).toBeVisible();
    const token = (await tokenBox.textContent()) ?? '';
    expect(token).toMatch(TOKEN_PATTERN);
    await expect(connect.getByText(/aparece uma vez só e não expira/)).toBeVisible();

    await connect.getByRole('button', { name: 'Continuar' }).click();
    await expect(
      connect.getByRole('article', { name: 'Claude Code' }).getByText(`Bearer ${token}`, {
        exact: false,
      }),
    ).toBeVisible();
    await connect.getByRole('button', { name: 'Concluir' }).click();
    await expect(connect).toBeHidden();

    await expect(page.locator('body')).not.toContainText(token);
    expect(page.url()).not.toContain(token);
    const stored = await page.evaluate(
      () =>
        JSON.stringify(Object.entries(localStorage)) +
        JSON.stringify(Object.entries(sessionStorage)),
    );
    expect(stored).not.toContain(token);
    await expect(
      page.getByRole('group', { name: 'Clientes conectados' }).getByText(clientName),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByRole('group', { name: 'Clientes conectados' })).toBeVisible();
    await expect(page.locator('body')).not.toContainText(token);

    const requested = await mcpCall(page, token, 'apagar_tarefa', { id: taskId });
    const pedido = requested['pedido'] as Record<string, unknown>;
    expect(pedido['status']).toBe('pending');
    const pedidoId = String(pedido['id']);

    await page.reload();
    await expect(
      page.getByRole('button', { name: /^Notificações, [1-9]\d* não lidas?$/ }),
    ).toBeVisible();
    await page.getByRole('button', { name: /^Notificações/ }).click();
    const bell = page.getByRole('dialog');
    const notification = bell.getByRole('link', { name: new RegExp(`A IA pediu: .*${taskTitle}`) });
    await expect(notification).toBeVisible();
    await expect(notification.getByText('Ver pedido')).toBeVisible();
    await notification.click();

    await expect(page).toHaveURL(new RegExp(`/ia/pedidos\\?pedido=${pedidoId}$`));
    await expect(page.getByRole('heading', { level: 1, name: 'Pedidos da IA' })).toBeVisible();
    const approve = page.getByRole('button', {
      name: new RegExp(`^Aprovar: Apagar a tarefa .*${taskTitle}`),
    });
    await expect(approve).toBeVisible();
    await expect(page.getByText(clientName).first()).toBeVisible();
    await approve.click();
    await expect(page.getByText('Pedido executado', { exact: true })).toBeVisible();

    const gone = await page.request.get(`/api/v1/tasks/${taskId}`);
    expect(gone.status()).toBe(404);

    await page.getByRole('tab', { name: /^Histórico \([1-9]\d*\)$/ }).click();
    const history = page.getByRole('list', { name: 'Pedidos decididos' });
    const row = history.getByRole('listitem').filter({ hasText: taskTitle });
    await expect(row).toBeVisible();
    await expect(row.getByText('Executado', { exact: true })).toBeVisible();
  });
});
