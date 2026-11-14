import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { signIn, unique } from './helpers.ts';

async function createTag(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Nova tag', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Nova tag' });
  await dialog.getByLabel('Nome').fill(name);
  await dialog.getByRole('button', { name: 'Nova tag' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('list', { name: 'Tags' })).toContainText(name);
}

async function renameTag(page: Page, from: string, to: string): Promise<void> {
  await page.getByRole('button', { name: `Editar ${from}` }).click();
  const dialog = page.getByRole('dialog', { name: 'Editar tag' });
  await dialog.getByLabel('Nome').fill(to);
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('list', { name: 'Tags' })).toContainText(to);
}

async function createArea(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Nova área', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Nova área da vida' });
  await dialog.getByLabel('Nome').fill(name);
  await dialog.getByRole('button', { name: 'Nova área' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('list', { name: 'Áreas da vida' })).toContainText(name);
}

test.describe('tags e áreas da vida', () => {
  test('cria, renomeia e reordena; Atividades registra e o desfazer volta atrás', async ({
    page,
  }, testInfo) => {
    const project = testInfo.project.name;
    const tag = unique('Saúde', project);
    const renamed = unique('Saúde e corpo', project);
    const firstArea = unique('Trabalho', project);
    const secondArea = unique('Casa', project);

    await signIn(page);
    await page.goto('/configuracoes/tags');
    await expect(page.getByRole('heading', { level: 2, name: 'Tags' })).toBeVisible();

    await createTag(page, tag);
    await renameTag(page, tag, renamed);

    // Áreas da vida: criar duas e subir a segunda.
    await page.goto('/configuracoes/areas');
    await expect(page.getByRole('heading', { level: 2, name: 'Áreas da vida' })).toBeVisible();
    await createArea(page, firstArea);
    await createArea(page, secondArea);

    const areas = page.getByRole('list', { name: 'Áreas da vida' });
    await expect(areas.getByRole('listitem').last()).toContainText(secondArea);
    await page.getByRole('button', { name: `Subir ${secondArea}` }).click();
    await expect
      .poll(async () => (await areas.getByRole('listitem').allInnerTexts()).slice(-2))
      .toEqual([secondArea, firstArea]);

    // A ordem continua depois de recarregar (um único PUT com a lista inteira).
    await page.reload();
    await expect(page.getByRole('heading', { level: 2, name: 'Áreas da vida' })).toBeVisible();
    await expect
      .poll(async () =>
        (
          await page
            .getByRole('list', { name: 'Áreas da vida' })
            .getByRole('listitem')
            .allInnerTexts()
        ).slice(-2),
      )
      .toEqual([secondArea, firstArea]);

    // Atividades: as entradas aparecem, com o resumo de cada ação.
    await page.goto('/atividades');
    await expect(page.getByRole('heading', { level: 1, name: 'Atividades' })).toBeVisible();
    await expect(page.getByText('Tag criada', { exact: true })).toBeVisible();
    await expect(page.getByText('Tag alterada', { exact: true })).toBeVisible();
    await expect(page.getByText('Área criada', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Áreas reordenadas', { exact: true })).toBeVisible();

    // Desfazer a renomeação mais recente volta o nome antigo.
    const undoneRows = page.getByText('Alteração desfeita', { exact: true });
    const undoneBefore = await undoneRows.count();
    await page.getByRole('button', { name: 'Desfazer: Tag alterada' }).first().click();
    await expect(undoneRows).toHaveCount(undoneBefore + 1);

    await page.goto('/configuracoes/tags');
    await expect(page.getByRole('list', { name: 'Tags' })).toContainText(tag);
    await expect(page.getByRole('list', { name: 'Tags' })).not.toContainText(renamed);
  });

  test('desfazer fora de ordem mostra um conflito amigável e não perde a alteração nova', async ({
    page,
  }, testInfo) => {
    const project = testInfo.project.name;
    const original = unique('Rascunho', project);
    const middle = unique('Rascunho final', project);
    const latest = unique('Rascunho publicado', project);

    await signIn(page);
    await page.goto('/configuracoes/tags');
    await createTag(page, original);
    await renameTag(page, original, middle);
    await renameTag(page, middle, latest);

    await page.goto('/atividades');
    await expect(page.getByRole('heading', { level: 1, name: 'Atividades' })).toBeVisible();

    const undos = page.getByRole('button', { name: 'Desfazer: Tag alterada' });
    await expect(undos.first()).toBeVisible();
    expect(await undos.count()).toBeGreaterThanOrEqual(2);

    // A segunda mais recente é a renomeação do meio; o registro já está em "publicado".
    await undos.nth(1).click();
    await expect(
      page
        .getByText('Este item foi alterado depois. Desfaça primeiro a alteração mais recente.')
        .first(),
    ).toBeVisible();

    // Nada foi perdido: o nome continua o mais novo.
    await page.goto('/configuracoes/tags');
    await expect(page.getByRole('list', { name: 'Tags' })).toContainText(latest);

    // Desfazendo na ordem certa, cada passo funciona.
    await page.goto('/atividades');
    await expect(page.getByRole('heading', { level: 1, name: 'Atividades' })).toBeVisible();
    await expect(page.getByRole('listitem').first()).toBeVisible();
    const undoneRows = page.getByText('Alteração desfeita', { exact: true });
    const undoneBefore = await undoneRows.count();

    await page.getByRole('button', { name: 'Desfazer: Tag alterada' }).first().click();
    await expect(undoneRows).toHaveCount(undoneBefore + 1);
    await page.getByRole('button', { name: 'Desfazer: Tag alterada' }).first().click();
    await expect(undoneRows).toHaveCount(undoneBefore + 2);

    await page.goto('/configuracoes/tags');
    await expect(page.getByRole('list', { name: 'Tags' })).toContainText(original);
  });
});
