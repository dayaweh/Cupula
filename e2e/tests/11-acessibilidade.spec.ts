import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { expectHome, signIn } from './helpers.ts';

/** Contorno de foco do elemento ativo (o CSS global usa 2px sólido em `:focus-visible`). */
async function activeOutline(page: Page): Promise<{
  width: string;
  style: string;
}> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement)) return { width: '0px', style: 'none' };
    const style = getComputedStyle(element);
    return { width: style.outlineWidth, style: style.outlineStyle };
  });
}

test.describe('acessibilidade básica', () => {
  test('login: Tab chega aos controles e o foco fica visível', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Que bom ver você' })).toBeVisible();

    // O campo de senha recebe o foco ao abrir.
    await expect(page.getByLabel('Senha mestra')).toBeFocused();

    await page.keyboard.press('Tab');
    const visibility = page.getByRole('button', { name: 'Mostrar senha' });
    await expect(visibility).toBeFocused();
    const outline = await activeOutline(page);
    expect(outline.style).toBe('solid');
    expect(outline.width).not.toBe('0px');

    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Entrar' })).toBeFocused();
  });

  test('casca: link de pular, navegação por teclado e foco no conteúdo novo', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expectHome(page);

    // Nada focado: o primeiro Tab é o "Pular para o conteúdo", que aparece ao receber foco.
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Pular para o conteúdo' });
    await expect(skip).toBeFocused();
    const box = await skip.boundingBox();
    const focusState = await skip.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        focusVisible: element.matches(':focus-visible'),
        translate: style.translate,
        outlineWidth: style.outlineWidth,
      };
    });
    expect(box).not.toBeNull();
    expect(focusState, JSON.stringify(focusState)).toMatchObject({
      focusVisible: true,
      outlineWidth: '2px',
    });
    // O link sai de cima da tela e desliza para dentro ao receber foco.
    await expect
      .poll(async () => (await skip.boundingBox())?.y ?? -1, { timeout: 5_000 })
      .toBeGreaterThanOrEqual(0);

    // Próximos controles também mostram contorno de foco.
    await page.keyboard.press('Tab');
    const next = await page.evaluate(() => {
      const element = document.activeElement;
      if (!(element instanceof HTMLElement)) return { label: '', outlineWidth: '0px' };
      return {
        label: element.getAttribute('aria-label') ?? element.textContent.trim(),
        outlineWidth: getComputedStyle(element).outlineWidth,
      };
    });
    expect(next.label).not.toBe('');
    expect(next.outlineWidth).not.toBe('0px');

    // Trocar de tela pela paleta leva o foco para o conteúdo novo.
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
    await expect(palette).toBeVisible();
    await palette.getByPlaceholder('Para onde vamos?').fill('atividades');
    await palette.getByRole('option', { name: 'Atividades', exact: true }).click();
    await expect(page).toHaveURL(/\/atividades$/);
    await expect(page.locator('#conteudo')).toBeFocused();
  });
});
