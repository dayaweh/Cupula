import { expect, test } from './fixtures.ts';
import {
  chooseInUserMenu,
  expectHome,
  PASSWORD,
  resetPasswordThrottle,
  signIn,
} from './helpers.ts';

test.describe('entrar e sair', () => {
  test('sai pelo menu, recusa a senha errada com mensagem genérica e entra de novo', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/');
    await expectHome(page);

    await chooseInUserMenu(page, 'Sair');
    await expect(page.getByRole('heading', { name: 'Que bom ver você' })).toBeVisible();

    const password = page.getByLabel('Senha mestra');
    await password.fill('senha que não é a certa');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(
      page.getByRole('alert').filter({
        hasText: 'Não foi possível autenticar. Confira a senha e tente de novo.',
      }),
    ).toBeVisible();

    await password.fill(PASSWORD);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expectHome(page);
  });

  test('depois de cinco falhas seguidas, a sexta mostra a contagem e desabilita o botão', async ({
    page,
  }) => {
    resetPasswordThrottle();

    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Que bom ver você' })).toBeVisible();
    const password = page.getByLabel('Senha mestra');
    const submit = page.getByRole('button', { name: 'Entrar' });

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      await password.fill(`senha errada ${String(attempt)}`);
      await submit.click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Não foi possível autenticar.' }),
      ).toBeVisible();
    }

    await password.fill('senha errada 6');
    await submit.click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Muitas tentativas seguidas.' }),
    ).toBeVisible();
    const waiting = page.getByRole('button', { name: /^Aguarde \d:\d{2}$/ });
    await expect(waiting).toBeVisible();
    await expect(waiting).toBeDisabled();

    resetPasswordThrottle();
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Que bom ver você' })).toBeVisible();
    await page.getByLabel('Senha mestra').fill(PASSWORD);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expectHome(page);
  });
});
