/**
 * Anotações: cria uma nota pela tela, digita no editor, espera o autosave de verdade (lendo o
 * documento pela API) e prova a persistência recarregando a página e voltando pela lista.
 */
import { expect } from '@playwright/test';
import path from 'node:path';
import { apiExpect, capture, ensureVault, findItemBy, saveApi } from './common.mjs';

export const name = 'notas';
export const description =
  'cria nota pela tela de Anotações, digita, espera o autosave e confere depois de recarregar';

export async function run({ page, state, runId }) {
  const flowDir = path.join(state.evidenceRoot, 'notas');
  const title = `Nota de verificação ${runId}`;
  const marker = `Conteúdo escrito pela skill verify-cupula no run ${runId}.`;

  await ensureVault(page, state);
  await page.goto(`${state.url}/anotacoes`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Anotações' })).toBeVisible();
  const artifacts = await capture(page, flowDir, '01-area-de-anotacoes');

  await page.getByRole('button', { name: 'Criar nota' }).first().click();
  const titleField = page.getByLabel('Título da nota');
  await expect(titleField).toBeVisible();
  await titleField.fill(title);
  await titleField.press('Enter');

  const editor = page.getByRole('textbox', { name: title });
  await expect(editor).toBeVisible();
  await editor.click();
  await page.keyboard.type(marker);
  await expect(editor).toContainText(marker);
  artifacts.push(...(await capture(page, flowDir, '02-nota-preenchida')));

  // Persistência medida no documento salvo (o mesmo que a tela lê), não por tempo fixo.
  let pageId = null;
  let detail = null;
  await expect
    .poll(
      async () => {
        const recent = await apiExpect(page, 'GET', '/api/v1/pages/recent?limit=20', 200);
        const found = findItemBy(recent.body, 'title', title);
        if (found === null || typeof found.id !== 'string') return false;
        pageId = found.id;
        const response = await apiExpect(page, 'GET', `/api/v1/pages/${String(pageId)}`, 200);
        detail = response.body;
        return JSON.stringify(detail.doc).includes(marker);
      },
      { timeout: 20_000, message: `o autosave da nota "${title}" gravar o texto digitado` },
    )
    .toBe(true);

  const recent = await apiExpect(page, 'GET', '/api/v1/pages/recent?limit=20', 200);
  artifacts.push(
    saveApi(flowDir, '02-api-pages-recent', 'GET /api/v1/pages/recent?limit=20', recent),
  );
  const saved = await apiExpect(page, 'GET', `/api/v1/pages/${String(pageId)}`, 200);
  artifacts.push(
    saveApi(flowDir, '02-api-page-detail', `GET /api/v1/pages/${String(pageId)}`, saved),
  );

  // Prova de persistência: recarregar não pode depender de estado em memória.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(page.getByLabel('Título da nota')).toHaveValue(title);
  await expect(page.getByRole('textbox', { name: title })).toContainText(marker);
  artifacts.push(...(await capture(page, flowDir, '03-depois-de-recarregar')));

  // Segunda visão do mesmo dado: a nota aparece em Recentes na área.
  await page.goto(`${state.url}/anotacoes`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('region', { name: 'Recentes' })).toContainText(title);
  artifacts.push(...(await capture(page, flowDir, '04-recentes')));

  return { artifacts, summary: { pageId, title, marker } };
}
