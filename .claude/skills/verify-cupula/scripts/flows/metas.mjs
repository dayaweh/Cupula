/**
 * Metas e Hábitos: cria um hábito de caixa pela lista, marca o dia pela Início e confere a
 * sequência no detalhe e nas estatísticas da API.
 */
import { expect } from '@playwright/test';
import path from 'node:path';
import { assert, localDayInput } from '../lib.mjs';
import { apiExpect, capture, ensureVault, findItemBy, saveApi } from './common.mjs';

export const name = 'metas';
export const description =
  'cria hábito pela tela, marca como feito na Início e confere a sequência de 1 dia';

export async function run({ page, state, runId }) {
  const flowDir = path.join(state.evidenceRoot, 'metas');
  const today = localDayInput();
  const title = `Hábito de verificação ${runId}`;

  await ensureVault(page, state);
  await page.goto(`${state.url}/metas/habitos`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Metas e Hábitos' })).toBeVisible();
  const artifacts = await capture(page, flowDir, '01-lista-de-habitos');

  await page.getByRole('button', { name: 'Novo hábito' }).click();
  const dialog = page.getByRole('dialog', { name: 'Novo hábito' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Nome').fill(title);
  await dialog.getByLabel('Tipo').selectOption('check');
  await dialog.getByLabel('Frequência').selectOption('daily');
  await dialog.getByLabel('Começa em').fill(today);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Hábito criado').first()).toBeVisible();
  await expect(dialog).toBeHidden();
  artifacts.push(...(await capture(page, flowDir, '02-habito-criado')));

  const list = await apiExpect(page, 'GET', '/api/v1/habits?archived=true', 200);
  const habit = findItemBy(list.body, 'title', title);
  assert(
    habit !== null && typeof habit.id === 'string',
    `O hábito "${title}" não apareceu na API.`,
  );
  artifacts.push(saveApi(flowDir, '02-api-habits', 'GET /api/v1/habits?archived=true', list));

  // Marcar pela Início é o caminho da pessoa; o cartão usa `data-habit` como handle estável.
  await page.goto(`${state.url}/`, { waitUntil: 'domcontentloaded' });
  const card = page.getByRole('region', { name: 'Hábitos de hoje' });
  const item = card.locator(`[data-habit="${String(habit.id)}"]`);
  await expect(item).toBeVisible();
  await item.getByRole('checkbox', { name: `Marcar ${title} como feito` }).check();
  await expect(page.getByText(`Hábito cumprido: ${title}`).first()).toBeVisible();
  await expect(item).toContainText('Cumprido');
  artifacts.push(...(await capture(page, flowDir, '03-marcado-na-inicio')));

  const todayApi = await apiExpect(page, 'GET', `/api/v1/habits/today?day=${today}`, 200);
  artifacts.push(
    saveApi(flowDir, '03-api-habits-today', `GET /api/v1/habits/today?day=${today}`, todayApi),
  );

  const from = localDayInput(-7 * 24 * 60 * 60_000);
  const stats = await apiExpect(
    page,
    'GET',
    `/api/v1/habits/${String(habit.id)}/stats?from=${from}&to=${today}&bucket=day`,
    200,
  );
  assert(
    stats.body.streak !== null &&
      typeof stats.body.streak === 'object' &&
      stats.body.streak.current === 1,
    `A sequência atual deveria ser 1 dia, veio ${JSON.stringify(stats.body.streak)}.`,
  );
  artifacts.push(
    saveApi(
      flowDir,
      '03-api-habit-stats',
      `GET /api/v1/habits/${String(habit.id)}/stats?from=${from}&to=${today}&bucket=day`,
      stats,
    ),
  );

  await page.goto(`${state.url}/metas/habitos/${String(habit.id)}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
  await expect(page.getByText('Sequência atual').locator('..')).toContainText('1 dia');
  artifacts.push(...(await capture(page, flowDir, '04-detalhe-com-sequencia')));

  return { artifacts, summary: { habitId: habit.id, title, today, streakDias: 1 } };
}
