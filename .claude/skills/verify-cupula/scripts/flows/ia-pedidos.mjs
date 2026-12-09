import { expect } from '@playwright/test';
import { apiExpect, capture, ensureVault, saveApi } from './common.mjs';
import { TASK_A, TASK_B, findTask } from './ia-comum.mjs';

export const name = 'ia-pedidos';
export const description =
  'sino com o pedido da IA, Ver pedido, aprovar pelo teclado (tarefa some) e recusar o segundo';

export async function run({ page, state, flowDir, api }) {
  const artifacts = [];
  await ensureVault(page, state);
  const taskA = await findTask(api, page, TASK_A);
  const taskB = await findTask(api, page, TASK_B);
  if (taskA === null || taskB === null) throw new Error('As tarefas semeadas não existem.');

  const pending = await apiExpect(page, 'GET', '/api/v1/ai/approvals', 200);
  artifacts.push(saveApi(flowDir, '00-api-pedidos-antes', 'GET /api/v1/ai/approvals', pending));

  const bell = page.getByRole('button', { name: /^Notificações/u });
  await expect(bell).toBeVisible();
  const bellLabel = await bell.getAttribute('aria-label');
  await bell.click();
  const viewLinks = page.getByRole('link').filter({ hasText: 'Ver pedido' });
  await expect(viewLinks.first()).toBeVisible();
  const linkCount = await viewLinks.count();
  const linkA = viewLinks.filter({ hasText: TASK_A });
  artifacts.push(...(await capture(page, flowDir, '01-sino-com-pedido')));
  const target = (await linkA.count()) > 0 ? linkA.first() : viewLinks.first();
  await target.click();
  await expect(page).toHaveURL(/\/ia\/pedidos(\?pedido=[0-9a-f-]+)?$/u);
  const urlAfterBell =
    new URL(page.url()).pathname + new URL(page.url()).search.replace(/=.*/u, '=<id>');
  await expect(page.getByRole('heading', { level: 1, name: 'Pedidos da IA' })).toBeVisible();

  const waiting = page.getByRole('list', { name: 'Pedidos esperando' });
  const cardA = waiting.getByRole('listitem').filter({ hasText: TASK_A });
  const cardB = waiting.getByRole('listitem').filter({ hasText: TASK_B });
  await expect(cardA).toBeVisible();
  await expect(cardB).toBeVisible();
  await expect(cardA).toContainText('Apagar tarefa');
  await expect(cardA).toContainText('Aprovar apaga a tarefa');
  artifacts.push(...(await capture(page, flowDir, '02-pedidos-esperando')));

  const approveA = cardA.getByRole('button', { name: /^Aprovar: /u });
  await approveA.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Pedido executado').first()).toBeVisible();
  await expect(cardA).toHaveCount(0);
  artifacts.push(...(await capture(page, flowDir, '03-aprovado')));

  const afterA = await apiExpect(page, 'GET', '/api/v1/tasks?limit=100', 200);
  artifacts.push(saveApi(flowDir, '04-api-tarefas-depois', 'GET /api/v1/tasks?limit=100', afterA));
  if ((afterA.body.items ?? []).some((item) => item.id === taskA.id)) {
    throw new Error('A tarefa aprovada ainda aparece na lista.');
  }

  await page.goto(`${state.url}/projetos/tarefas`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
  await expect(page.getByText(TASK_B).first()).toBeVisible();
  await expect(page.getByText(TASK_A)).toHaveCount(0);
  artifacts.push(...(await capture(page, flowDir, '05-tarefas-sem-a-apagada')));

  await page.goto(`${state.url}/ia/pedidos`, { waitUntil: 'domcontentloaded' });
  await expect(cardB).toBeVisible();
  const rejectB = cardB.getByRole('button', { name: /^Recusar: /u });
  await rejectB.focus();
  await page.keyboard.press('Space');
  await expect(page.getByText('Pedido recusado').first()).toBeVisible();
  await expect(cardB).toHaveCount(0);
  if ((await findTask(api, page, TASK_B)) === null) throw new Error('A tarefa recusada sumiu.');

  const historyTab = page.getByRole('tab', { name: /^Histórico/u });
  await historyTab.focus();
  await page.keyboard.press('Enter');
  const history = page.getByRole('list', { name: 'Pedidos decididos' });
  await expect(history).toBeVisible();
  await expect(history.getByRole('listitem').filter({ hasText: TASK_A })).toContainText(
    'Executado',
  );
  await expect(history.getByRole('listitem').filter({ hasText: TASK_B })).toContainText('Recusado');
  artifacts.push(...(await capture(page, flowDir, '06-historico')));

  const decided = await apiExpect(page, 'GET', '/api/v1/ai/approvals', 200);
  artifacts.push(saveApi(flowDir, '07-api-pedidos-depois', 'GET /api/v1/ai/approvals', decided));
  const notifications = await apiExpect(page, 'GET', '/api/v1/notifications', 200);
  artifacts.push(
    saveApi(flowDir, '08-api-notificacoes', 'GET /api/v1/notifications', notifications),
  );

  return {
    artifacts,
    summary: { bellLabel, linkCount, urlAfterBell },
  };
}
