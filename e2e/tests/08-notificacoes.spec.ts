import { expect, test } from './fixtures.ts';
import { bellCount, callApi, expectHome, listNotifications, signIn, unique } from './helpers.ts';

test.describe('notificações', () => {
  test('o sino lista o aviso de um lembrete vencido e permite marcá-lo como lido', async ({
    page,
  }, testInfo) => {
    // O agendador dispara lembretes a cada minuto: o tempo limite cobre a espera.
    test.setTimeout(150_000);

    const project = testInfo.project.name;
    const title = unique('Já venceu', project);

    await signIn(page);
    await page.goto('/');
    await expectHome(page);

    // Lembrete no passado: o trabalho `reminders.fire` cria a notificação sozinho.
    const created = await callApi(page, 'POST', '/api/v1/reminders', {
      title,
      dueAt: Date.now() - 60_000,
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);

    await expect
      .poll(
        async () => {
          const items = await listNotifications(page, 100);
          return items.some((item) => item.title === title);
        },
        { timeout: 120_000, intervals: [1_000] },
      )
      .toBe(true);

    await page.reload();
    await expectHome(page);

    // O rótulo só ganha a contagem depois da consulta de não lidas: espera com retry.
    await expect(page.getByRole('button', { name: /^Notificações/ })).toHaveAccessibleName(
      /^Notificações, [1-9]\d* não lidas?$/,
    );
    const before = await bellCount(page);
    expect(before).toBeGreaterThanOrEqual(1);
    await page.getByRole('button', { name: /^Notificações/ }).click();

    const popover = page.getByRole('dialog');
    await expect(popover.getByRole('heading', { name: 'Notificações' })).toBeVisible();
    // A entrada começa com "Não lida: " na versão para leitor de tela.
    await expect(popover.getByText(title)).toBeVisible();

    await popover.getByRole('button', { name: `Marcar como lida: ${title}` }).click();
    await expect.poll(async () => bellCount(page)).toBe(before - 1);
  });
});
