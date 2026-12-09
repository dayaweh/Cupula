import { expect } from '@playwright/test';
import { PASSWORD } from '../lib.mjs';
import { capture, ensureVault } from './common.mjs';
import { callBridge, saveJsonMasked, toolCall } from './ia-comum.mjs';

export const name = 'ia-bloqueio';
export const description =
  'Bloquear agora pela tela: a ponte responde -32002; desbloquear devolve o acesso';

export async function run({ page, state, flowDir, api }) {
  const artifacts = [];
  await page.goto(`${state.url}/`, { waitUntil: 'domcontentloaded' });
  const status = await api(page, 'GET', '/api/v1/status');
  if (status.body?.locked === true) {
    await api(page, 'POST', '/api/v1/auth/unlock', { password: PASSWORD });
  }
  await ensureVault(page, state);
  const before = await callBridge(state, [toolCall(1, 'buscar', { texto: 'fermentação' })]);
  artifacts.push(saveJsonMasked(flowDir, '01-ponte-antes', before));
  if (before.responses[0]?.error !== undefined)
    throw new Error('A ponte já falhava antes do bloqueio.');

  await page.getByRole('button', { name: 'Sessão' }).click();
  await page.getByRole('menuitem', { name: 'Bloquear agora' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sessão bloqueada' })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '02-sessao-bloqueada')));

  const locked = await callBridge(state, [toolCall(2, 'buscar', { texto: 'fermentação' })]);
  artifacts.push(saveJsonMasked(flowDir, '03-ponte-bloqueada', locked));
  const lockedError = locked.responses[0]?.error ?? null;
  if (lockedError?.code !== -32002) {
    throw new Error(`Esperava -32002 com o app bloqueado: ${JSON.stringify(locked.responses)}`);
  }

  await page.getByLabel('Senha mestra').fill(PASSWORD);
  await page.getByRole('button', { name: 'Desbloquear' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Sessão bloqueada' })).toBeHidden();
  const after = await callBridge(state, [toolCall(3, 'buscar', { texto: 'fermentação' })]);
  artifacts.push(saveJsonMasked(flowDir, '04-ponte-desbloqueada', after));
  if (after.responses[0]?.error !== undefined)
    throw new Error('A ponte não voltou depois de desbloquear.');

  return { artifacts, summary: { lockedError } };
}
