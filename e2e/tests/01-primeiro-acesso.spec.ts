import { expect, test } from './fixtures.ts';
import { expectHome, PASSWORD, SHORT_PASSWORD } from './helpers.ts';

test.describe('primeiro acesso', () => {
  test('recusa senha fraca, exige confirmação e abre a Tela Inicial', async ({
    page,
  }, testInfo) => {
    // O cofre é criado uma vez só: o segundo projeto não encontra mais o primeiro acesso.
    test.skip(
      testInfo.project.name !== 'desktop',
      'o primeiro acesso só existe antes de o cofre ser criado',
    );

    await page.goto('/');

    await expect(page.getByRole('heading', { name: 'Boas-vindas à Cúpula' })).toBeVisible();
    await expect(page.getByText('Não existe recuperação de senha')).toBeVisible();

    const password = page.getByLabel('Senha mestra');
    const confirm = page.getByLabel('Repita a senha');
    const acknowledge = page.getByRole('checkbox', {
      name: 'Entendi que não há como recuperar a senha.',
    });

    // Política fraca: o botão não deixa seguir e a mensagem diz o mínimo.
    await password.fill(SHORT_PASSWORD);
    await confirm.fill(SHORT_PASSWORD);
    await acknowledge.check();
    await page.getByRole('button', { name: 'Criar senha e entrar' }).click();
    await expect(page.getByText('A senha precisa ter no mínimo 10 caracteres.')).toBeVisible();

    // Confirmação diferente da senha.
    await password.fill(PASSWORD);
    await confirm.fill('outra senha qualquer');
    await page.getByRole('button', { name: 'Criar senha e entrar' }).click();
    await expect(page.getByText('As duas senhas não são iguais.')).toBeVisible();

    // Caminho feliz: cria o cofre e entra na casca.
    await confirm.fill(PASSWORD);
    await page.getByRole('button', { name: 'Criar senha e entrar' }).click();

    await expectHome(page);
    await expect(page.getByRole('region', { name: 'Lembretes' })).toBeVisible();
    await expect(page.getByText('Nenhum lembrete pendente')).toBeVisible();
  });
});
