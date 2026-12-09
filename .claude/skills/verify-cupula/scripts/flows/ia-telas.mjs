import { expect } from '@playwright/test';
import { PASSWORD } from '../lib.mjs';
import { apiExpect, capture, ensureVault } from './common.mjs';
import { assertNoSideScroll, captureMasked } from './ia-comum.mjs';

export const name = 'ia-telas';
export const description =
  'IA conectada, diálogo, Pedidos e Atividade em 1280 e 360 px, claro e escuro, sem rolagem lateral';

const SIZES = [
  { label: '1280', width: 1280, height: 800 },
  { label: '360', width: 360, height: 800 },
];

async function settle(page) {
  await page.waitForTimeout(450);
}

export async function run({ page, state, flowDir }) {
  const artifacts = [];
  const sizes = {};
  await ensureVault(page, state);

  for (const theme of ['light', 'dark']) {
    await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { theme });
    for (const size of SIZES) {
      const tag = `${size.label}-${theme === 'light' ? 'claro' : 'escuro'}`;
      await page.setViewportSize({ width: size.width, height: size.height });

      await page.goto(`${state.url}/configuracoes/ia`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.getByRole('switch', { name: 'IA conectada' })).toBeVisible();
      await settle(page);
      sizes[`config-${tag}`] = await assertNoSideScroll(page, `IA conectada ${tag}`);
      artifacts.push(...(await capture(page, flowDir, `config-${tag}`)));

      await page.getByRole('button', { name: 'Conectar uma IA' }).first().click();
      const dialog = page.getByRole('dialog', { name: 'Conectar uma IA' });
      await expect(dialog).toBeVisible();
      await settle(page);
      sizes[`dialogo-${tag}`] = await assertNoSideScroll(page, `diálogo ${tag}`);
      artifacts.push(...(await captureMasked(page, flowDir, `dialogo-${tag}`)));
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();

      await page.goto(`${state.url}/ia/pedidos`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { level: 1, name: 'Pedidos da IA' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Pedidos esperando' })).toBeVisible();
      await settle(page);
      sizes[`pedidos-${tag}`] = await assertNoSideScroll(page, `Pedidos ${tag}`);
      artifacts.push(...(await capture(page, flowDir, `pedidos-${tag}`)));
      await page.getByRole('tab', { name: /^Histórico/u }).click();
      await expect(page.getByRole('list', { name: 'Pedidos decididos' })).toBeVisible();
      await page.waitForTimeout(900);
      artifacts.push(...(await capture(page, flowDir, `pedidos-historico-${tag}`)));

      await page.goto(`${state.url}/ia/atividade`, { waitUntil: 'domcontentloaded' });
      await expect(page.getByRole('heading', { level: 1, name: 'Atividade da IA' })).toBeVisible();
      await expect(page.getByRole('region').first()).toBeVisible();
      await settle(page);
      sizes[`atividade-${tag}`] = await assertNoSideScroll(page, `Atividade ${tag}`);
      artifacts.push(...(await capture(page, flowDir, `atividade-${tag}`)));
    }
  }

  await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { theme: 'light' });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`${state.url}/configuracoes/ia`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.getByRole('button', { name: 'Conectar uma IA' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Conectar uma IA' });
  await dialog.getByLabel('Nome do cliente').fill('Telas QA');
  await dialog.getByRole('button', { name: 'Continuar' }).click();
  await dialog.getByLabel('Senha mestra').fill(PASSWORD);
  await dialog.getByRole('button', { name: 'Criar cliente' }).click();
  await expect(dialog.getByText('Passo 3 de 4')).toBeVisible();
  const secret = ((await dialog.getByLabel('Token do cliente').textContent()) ?? '').trim();
  await settle(page);
  artifacts.push(...(await captureMasked(page, flowDir, 'dialogo-token-360-claro', [secret])));
  await dialog.getByRole('button', { name: 'Continuar' }).click();
  await expect(dialog.getByText('Passo 4 de 4')).toBeVisible();
  await settle(page);
  sizes['receitas-360-claro'] = await assertNoSideScroll(page, 'receitas 360');
  artifacts.push(...(await captureMasked(page, flowDir, 'dialogo-receitas-360-claro', [secret])));
  await page.setViewportSize({ width: 1280, height: 800 });
  await settle(page);
  artifacts.push(...(await captureMasked(page, flowDir, 'dialogo-receitas-1280-claro', [secret])));
  await dialog.getByRole('button', { name: 'Concluir' }).click();
  await expect(dialog).toBeHidden();

  return { artifacts, summary: { sizes } };
}
