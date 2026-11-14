import { expect, test } from './fixtures.ts';
import { expectHome, signIn } from './helpers.ts';

test.describe('paleta de comandos', () => {
  test('Ctrl+K abre a paleta, busca "config" e vai para Configurações', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expectHome(page);

    await page.keyboard.press('Control+k');

    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await expect(palette).toBeVisible();
    const search = palette.getByPlaceholder('Para onde vamos?');
    await expect(search).toBeFocused();

    await search.fill('config');
    const settings = palette.getByRole('option', { name: 'Configurações' });
    await expect(settings).toBeVisible();

    // Enter escolhe o item em destaque: teclado funciona sem tocar no mouse.
    await search.press('Enter');
    await expect(page).toHaveURL(/\/configuracoes$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Aparência' })).toBeVisible();
  });
});
