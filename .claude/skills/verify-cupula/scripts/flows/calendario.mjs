/**
 * Calendário: cria um evento de uma hora pelo diálogo da visão de agenda, vê o item no feed,
 * confere a mesma ocorrência pela API da agenda e recarrega para provar que ficou gravada.
 */
import { expect } from '@playwright/test';
import path from 'node:path';
import { dateTimeInput, escapeRegExp, instantOf, localDayInput } from '../lib.mjs';
import { apiExpect, capture, ensureVault, findItemBy, saveApi } from './common.mjs';

export const name = 'calendario';
export const description =
  'cria evento pela agenda do Calendário, confere no feed (tela e API) e recarrega';

export async function run({ page, state, runId }) {
  const flowDir = path.join(state.evidenceRoot, 'calendario');
  const today = localDayInput();
  const title = `Evento de verificação ${runId}`;

  await ensureVault(page, state);
  await page.goto(`${state.url}/calendario?view=agenda&data=${today}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Agenda' })).toBeVisible();
  const artifacts = await capture(page, flowDir, '01-agenda-antes');

  // A tela tem o botão do cabeçalho e o da agenda; qualquer um abre o mesmo diálogo.
  await page.getByRole('button', { name: 'Novo evento' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Novo evento' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Título').fill(title);
  await dialog.getByLabel('Início', { exact: true }).fill(dateTimeInput(today, '14:00'));
  await dialog.getByLabel('Fim', { exact: true }).fill(dateTimeInput(today, '15:00'));
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Evento criado').first()).toBeVisible();
  await expect(dialog).toBeHidden();

  const item = page.getByRole('button', { name: new RegExp(escapeRegExp(title)) }).first();
  await expect(item).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '02-evento-na-agenda')));

  // A mesma ocorrência pela rota que a tela lê, não por um atalho de teste.
  const from = instantOf(today, '00:00');
  const to = from + 24 * 60 * 60_000;
  const feed = await apiExpect(
    page,
    'GET',
    `/api/v1/agenda/feed?from=${String(from)}&to=${String(to)}&sources=events&limit=100`,
    200,
  );
  const found = findItemBy(feed.body, 'title', title);
  expect(found, `o evento "${title}" deveria estar no feed de hoje`).not.toBeNull();
  artifacts.push(
    saveApi(
      flowDir,
      '02-api-agenda-feed',
      `GET /api/v1/agenda/feed?from=${String(from)}&to=${String(to)}&sources=events&limit=100`,
      feed,
    ),
  );

  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(
    page.getByRole('button', { name: new RegExp(escapeRegExp(title)) }).first(),
  ).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '03-depois-de-recarregar')));

  return { artifacts, summary: { today, title, feedItemId: found.id ?? null } };
}
