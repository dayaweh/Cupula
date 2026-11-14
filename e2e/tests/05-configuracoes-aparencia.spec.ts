import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { patchSettings, signIn } from './helpers.ts';

/** Executa a troca e espera o PATCH das preferências que ela dispara terminar. */
async function saveChoice(page: Page, action: () => Promise<void>): Promise<void> {
  const saved = page.waitForResponse(
    (response) =>
      response.url().includes('/api/v1/settings') &&
      response.request().method() === 'PATCH' &&
      response.ok(),
  );
  await action();
  await saved;
}

test.describe('configurações de aparência', () => {
  test('tema e densidade persistem depois de recarregar', async ({ page }) => {
    await signIn(page);
    // Estado conhecido, mesmo que outro teste tenha mexido.
    await patchSettings(page, { theme: 'light', density: 'comfortable' });

    await page.goto('/configuracoes/aparencia');
    await expect(
      page.getByRole('heading', { level: 2, name: 'Aparência', exact: true }),
    ).toBeVisible();

    // A seção das Configurações; o cabeçalho também tem um alternador de tema.
    const section = page.locator('section[aria-labelledby="secao-titulo"]');
    const dark = section.getByRole('radio', { name: 'Escuro' });
    await expect(section.getByRole('radio', { name: 'Claro' })).toBeChecked();
    await saveChoice(page, () => dark.click());
    await expect(dark).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    await page.reload();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Aparência', exact: true }),
    ).toBeVisible();
    await expect(section.getByRole('radio', { name: 'Escuro' })).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Densidade: compacta aperta as medidas e continua depois do recarregamento.
    const compact = section.getByRole('radio', { name: 'Compacta' });
    await saveChoice(page, () => compact.click());
    await expect(compact).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');

    await page.reload();
    await expect(section.getByRole('radio', { name: 'Compacta' })).toBeChecked();
    await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Devolve o padrão para as próximas telas.
    await saveChoice(page, () => section.getByRole('radio', { name: 'Claro' }).click());
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await saveChoice(page, () => section.getByRole('radio', { name: 'Confortável' }).click());
    await expect(page.locator('html')).toHaveAttribute('data-density', 'comfortable');
  });
});
