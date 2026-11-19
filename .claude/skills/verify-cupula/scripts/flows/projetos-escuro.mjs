/**
 * Detalhe do projeto em 1280 no tema escuro, depois de a tela carregar (a captura do fluxo
 * principal pegou o esqueleto de carregamento).
 */
import { expect } from '@playwright/test';
import { apiExpect, capture, ensureVault } from './common.mjs';

export const name = 'projetos-escuro';
export const description = 'detalhe do projeto em 1280 px no tema escuro, já carregado';

export async function run({ page, state, runId, flowDir }) {
  const suffix = runId.slice(-6);
  await ensureVault(page, state);
  const cupolas = await apiExpect(page, 'GET', '/api/v1/cupolas', 200);
  const cupola = (cupolas.body.items ?? []).find((item) => item.name === `Casa QA ${suffix}`);
  if (cupola === undefined) throw new Error('A cúpula da prova não existe.');
  const list = await apiExpect(
    page,
    'GET',
    `/api/v1/projects?cupolaId=${encodeURIComponent(cupola.id)}&view=list`,
    200,
  );
  const project = (list.body.items ?? []).find(
    (item) => item.name === `Reforma da cozinha ${suffix}`,
  );
  if (project === undefined) throw new Error('O projeto da prova não existe.');

  await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { theme: 'dark' });
  await page.goto(`${state.url}/projetos/${project.id}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Tarefas' })).toBeVisible();
  await page.waitForTimeout(300);
  const artifacts = await capture(page, flowDir, '54-detalhe-escuro-1280');
  await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { theme: 'light' });
  return { artifacts, summary: { projectId: project.id } };
}
