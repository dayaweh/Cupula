import { expect } from '@playwright/test';
import { capture, ensureVault } from './common.mjs';

export const name = 'ia-ctrlk';
export const description = 'Ctrl+K com os atalhos Pedidos da IA e Atividade da IA, pelo teclado';

async function openPalette(page) {
  await page.keyboard.press('Control+k');
  const input = page.getByRole('combobox').first();
  await expect(input).toBeFocused();
  return input;
}

export async function run({ page, state, flowDir }) {
  const artifacts = [];
  await ensureVault(page, state);

  let input = await openPalette(page);
  await page.keyboard.type('MCP');
  const approvals = page.getByRole('option', { name: /Pedidos da IA/u });
  const activity = page.getByRole('option', { name: /Atividade da IA/u });
  await expect(approvals).toBeVisible();
  await expect(activity).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '01-ctrlk-mcp')));
  await input.fill('Pedidos da IA');
  await expect(approvals.first()).toBeVisible();
  await approvals.first().click();
  await expect(page).toHaveURL(/\/ia\/pedidos$/u);
  await expect(page.getByRole('heading', { level: 1, name: 'Pedidos da IA' })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '02-ctrlk-pedidos')));

  input = await openPalette(page);
  await page.keyboard.type('Atividade da IA');
  await expect(activity.first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/ia\/atividade$/u);
  await expect(page.getByRole('heading', { level: 1, name: 'Atividade da IA' })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '03-ctrlk-atividade')));
  return { artifacts, summary: { ok: true } };
}
