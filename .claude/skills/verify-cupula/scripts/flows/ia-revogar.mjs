import { expect } from '@playwright/test';
import { apiExpect, capture, ensureVault, saveApi } from './common.mjs';
import { CLIENT_NAME, callBridge, saveJsonMasked, toolCall } from './ia-comum.mjs';

export const name = 'ia-revogar';
export const description =
  'revoga o cliente pela tela: a ponte falha na autenticação, o pedido pendente vira recusado e sai do sino';

export async function run({ page, state, flowDir }) {
  const artifacts = [];
  await ensureVault(page, state);
  const before = await apiExpect(page, 'GET', '/api/v1/ai/approvals', 200);
  const pendingBefore = (before.body.items ?? []).filter((item) => item.status === 'pending');
  if (pendingBefore.length === 0)
    throw new Error('Nenhum pedido pendente para a prova da revogação.');
  const pendingId = pendingBefore[0].id;
  const notesBefore = await apiExpect(page, 'GET', '/api/v1/notifications', 200);
  artifacts.push(
    saveApi(flowDir, '01-api-antes', 'GET approvals + notifications', {
      approvals: before,
      notifications: notesBefore,
    }),
  );
  const bellBefore = await page
    .getByRole('button', { name: /^Notificações/u })
    .getAttribute('aria-label');

  await page.goto(`${state.url}/configuracoes/ia`, { waitUntil: 'domcontentloaded' });
  const revoke = page.getByRole('button', { name: `Revogar ${CLIENT_NAME}` });
  await expect(revoke).toBeVisible();
  await revoke.focus();
  await page.keyboard.press('Enter');
  const confirm = page.getByRole('alertdialog', { name: `Revogar ${CLIENT_NAME}?` });
  await expect(confirm).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '02-confirmar-revogar')));
  await confirm.getByRole('button', { name: 'Revogar' }).click();
  await expect(page.getByText('Cliente revogado').first()).toBeVisible();
  await expect(page.getByRole('button', { name: `Revogar ${CLIENT_NAME}` })).toHaveCount(0);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('switch', { name: 'IA conectada' })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '03-revogado')));

  const bridge = await callBridge(state, [toolCall(1, 'buscar', { texto: 'fermentação' })]);
  artifacts.push(saveJsonMasked(flowDir, '04-ponte-revogada', bridge));
  const bridgeError = bridge.responses[0]?.error ?? null;
  if (bridgeError === null) throw new Error('A ponte continuou funcionando depois de revogar.');

  const after = await apiExpect(page, 'GET', '/api/v1/ai/approvals', 200);
  const decided = (after.body.items ?? []).find((item) => item.id === pendingId);
  const notesAfter = await apiExpect(page, 'GET', '/api/v1/notifications', 200);
  artifacts.push(
    saveApi(flowDir, '05-api-depois', 'GET approvals + notifications', {
      approvals: after,
      notifications: notesAfter,
    }),
  );
  if (decided?.status !== 'rejected') {
    throw new Error(`O pedido pendente ficou ${String(decided?.status)}, esperava rejected.`);
  }
  const note = (notesAfter.body.items ?? []).find((item) => (item.link ?? '').includes(pendingId));
  if (note !== undefined && note.readAt === null)
    throw new Error('A notificação do pedido continua não lida.');

  await page.goto(`${state.url}/ia/pedidos`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: /^Histórico/u }).click();
  await expect(
    page
      .getByRole('list', { name: 'Pedidos decididos' })
      .getByRole('listitem')
      .filter({ hasText: 'Apagar a nota' }),
  ).toContainText('Recusado');
  const bellAfter = await page
    .getByRole('button', { name: /^Notificações/u })
    .getAttribute('aria-label');
  await page.getByRole('button', { name: /^Notificações/u }).click();
  await page.waitForTimeout(400);
  artifacts.push(...(await capture(page, flowDir, '06-historico-e-sino')));

  await page.goto(`${state.url}/ia/atividade`, { waitUntil: 'domcontentloaded' });
  await expect(
    page.getByLabel('Cliente').locator('option', { hasText: `${CLIENT_NAME} (revogado)` }),
  ).toHaveCount(1);
  artifacts.push(...(await capture(page, flowDir, '07-atividade-revogado')));

  return {
    artifacts,
    summary: { bellBefore, bellAfter, bridgeError, approvalStatus: decided.status },
  };
}
