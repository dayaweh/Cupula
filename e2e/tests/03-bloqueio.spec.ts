import { expect, test } from './fixtures.ts';
import { chooseInUserMenu, expectHome, PASSWORD, signIn } from './helpers.ts';

test.describe('bloqueio da sessão', () => {
  test('bloqueia pelo menu do usuário e desbloqueia com a senha', async ({ page }) => {
    await signIn(page);
    await page.goto('/');
    await expectHome(page);

    await chooseInUserMenu(page, 'Bloquear agora');

    const lockScreen = page.getByRole('dialog', { name: 'Sessão bloqueada' });
    await expect(lockScreen).toBeVisible();
    await expect(
      lockScreen.getByRole('heading', { level: 1, name: 'Sessão bloqueada' }),
    ).toBeVisible();
    await expect(
      lockScreen.getByText('Digite a senha mestra para continuar de onde parou.'),
    ).toBeVisible();

    // Senha errada: a tela continua bloqueada e a mensagem é a genérica.
    await lockScreen.getByLabel('Senha mestra').fill('não é essa');
    await lockScreen.getByRole('button', { name: 'Desbloquear' }).click();
    await expect(lockScreen.getByRole('alert')).toHaveText(
      'Não foi possível autenticar. Confira a senha e tente de novo.',
    );
    await expect(lockScreen).toBeVisible();

    // A senha certa devolve o app exatamente onde estava.
    await lockScreen.getByLabel('Senha mestra').fill(PASSWORD);
    await lockScreen.getByRole('button', { name: 'Desbloquear' }).click();
    await expect(lockScreen).toBeHidden();
    await expectHome(page);
    await expect(page.getByRole('region', { name: 'Lembretes' })).toBeVisible();
  });
});
