/**
 * Projetos — membros com papel: a tela do dono lista os membros em leitura, com o papel de
 * cada um e o aviso de que o compartilhamento real chega na fase de multiusuário.
 *
 * Os membros `viewer`/`editor` foram semeados pelo domínio no mesmo banco (usuário sintético,
 * sem sessão), como os testes fazem; a matriz de 403/404 está em `papeis/papeis.json`.
 */
import { expect } from '@playwright/test';
import { apiExpect, capture, ensureVault } from './common.mjs';

export const name = 'projetos-papeis';
export const description = 'membros viewer/editor na tela do dono, com papel e aviso de leitura';

export async function run({ page, state, runId, flowDir }) {
  const suffix = runId.slice(-6);
  const cupolaName = `Casa QA ${suffix}`;
  const projectName = `Reforma da cozinha ${suffix}`;
  await ensureVault(page, state);

  const cupolas = await apiExpect(page, 'GET', '/api/v1/cupolas', 200);
  const cupola = (cupolas.body.items ?? []).find((item) => item.name === cupolaName);
  if (cupola === undefined) throw new Error(`A cúpula "${cupolaName}" não existe.`);
  const members = await apiExpect(page, 'GET', `/api/v1/cupolas/${cupola.id}/members`, 200);
  const roles = (members.body.items ?? []).map((item) => `${item.displayName}:${item.role}`);
  if (!roles.includes('Maria (leitora):viewer') || !roles.includes('Pedro (editor):editor')) {
    throw new Error(`Os membros semeados não estão na API: ${roles.join(', ')}`);
  }

  await page.goto(`${state.url}/projetos/cupulas`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: `Membros de ${cupolaName}` }).click();
  const dialog = page.getByRole('dialog', { name: `Membros de ${cupolaName}` });
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(500);
  await expect(dialog.getByText('Maria (leitora)', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Pedro (editor)', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Leitor', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Editor', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Dono', { exact: true }).first()).toBeVisible();
  await expect(dialog).toContainText('O compartilhamento real chega na fase de multiusuário.');
  const artifacts = await capture(page, flowDir, '47-membros-com-papeis');
  await page.keyboard.press('Escape');

  await page.goto(`${state.url}/projetos`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('combobox').first().selectOption({ label: cupolaName });
  await expect(page.getByRole('article', { name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '48-quadro-do-dono')));
  await page
    .getByRole('article', { name: projectName })
    .getByRole('link', { name: projectName })
    .click();
  await expect(page.getByRole('heading', { level: 1, name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '49-detalhe-do-dono')));
  return { artifacts, summary: { cupolaId: cupola.id, roles } };
}
