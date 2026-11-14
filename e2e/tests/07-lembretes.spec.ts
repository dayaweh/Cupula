import { expect, test } from './fixtures.ts';
import {
  countOpenReminders,
  expectHome,
  localDateTimeInput,
  seedReminders,
  signIn,
  unique,
} from './helpers.ts';

test.describe('lembretes', () => {
  test('cria na Tela Inicial, conclui e pagina com "Ver mais"', async ({ page }, testInfo) => {
    const project = testInfo.project.name;
    const first = unique('Consulta médica', project);
    const second = unique('Pagar a conta de luz', project);

    await signIn(page);
    await page.goto('/');
    await expectHome(page);

    const card = page.getByRole('region', { name: 'Lembretes' });
    const title = page.getByLabel('O que lembrar');
    const when = page.getByLabel('Quando');

    // O formulário recusa sem título e sem data.
    await page.getByRole('button', { name: 'Criar lembrete' }).click();
    await expect(page.getByText('Escreva o que você quer lembrar.')).toBeVisible();
    await expect(page.getByText('Escolha a data e a hora.')).toBeVisible();

    // Datas próximas (10 e 20 minutos), antes de tudo o que está na lista: aparecem no topo
    // mesmo com outros lembretes, e são concluídas antes de o agendador disparar.
    await title.fill(first);
    await when.fill(localDateTimeInput(10 * 60_000));
    await page.getByRole('button', { name: 'Criar lembrete' }).click();
    await expect(page.getByText('Lembrete criado').first()).toBeVisible();
    await expect(card.getByText(first)).toBeVisible();

    await title.fill(second);
    await when.fill(localDateTimeInput(20 * 60_000));
    await page.getByRole('button', { name: 'Criar lembrete' }).click();
    await expect(card.getByText(second)).toBeVisible();

    // Concluir tira o lembrete do cartão.
    await page.getByRole('button', { name: `Concluir: ${first}` }).click();
    await expect(card.getByText(first)).toBeHidden();
    await expect(card.getByText(second)).toBeVisible();
    await page.getByRole('button', { name: `Concluir: ${second}` }).click();
    await expect(card.getByText(second)).toBeHidden();

    // Paginação: garante mais de uma página, sem depender do que outra execução deixou.
    const total = await countOpenReminders(page);
    const missing = Math.max(0, 21 - total);
    if (missing > 0) {
      await seedReminders(page, missing, unique('Lembrete em lote', project));
    }
    const open = await countOpenReminders(page);
    expect(open).toBeGreaterThanOrEqual(21);

    await page.reload();
    await expectHome(page);

    const rows = card.getByRole('listitem');
    await expect(rows).toHaveCount(20);
    const more = card.getByRole('button', { name: 'Ver mais' });
    await expect(more).toBeVisible();

    // Cada clique carrega a próxima página até a lista terminar.
    for (let guard = 0; guard < 10 && (await more.isVisible()); guard += 1) {
      const before = await rows.count();
      await more.click();
      await expect
        .poll(async () => (await rows.count()) > before || !(await more.isVisible()))
        .toBe(true);
    }
    await expect(more).toBeHidden();
    await expect(rows).toHaveCount(open);
  });
});
