import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from './fixtures.ts';
import { countBackups, dataDir, PASSWORD, signIn } from './helpers.ts';

function newestFolder(root: string): string | null {
  if (!existsSync(root)) return null;
  const folders = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(root, entry.name))
    .sort();
  return folders.at(-1) ?? null;
}

test.describe('backup e exportação', () => {
  test('backup manual, verificação e exportação em claro a partir das Configurações', async ({
    page,
  }) => {
    await signIn(page);
    await page.goto('/configuracoes/backup');
    await expect(
      page.getByRole('heading', { level: 2, name: 'Backup', exact: true }),
    ).toBeVisible();

    // Backup manual: conclui, entra na lista e existe no disco.
    const backups = page.getByRole('list', { name: 'Backups feitos' });
    const existing = await countBackups(page);
    await page.getByRole('button', { name: 'Fazer backup agora' }).click();
    await expect(page.getByText('Backup concluído').first()).toBeVisible();
    await expect(backups.getByRole('listitem')).toHaveCount(existing + 1);

    const backupFolder = newestFolder(path.join(dataDir(), 'backups'));
    expect(backupFolder, 'pasta do backup no disco temporário').not.toBeNull();
    if (backupFolder !== null) {
      expect(existsSync(path.join(backupFolder, 'manifest.json'))).toBe(true);
      expect(existsSync(path.join(backupFolder, 'cupula.db'))).toBe(true);
      expect(existsSync(path.join(backupFolder, 'keystore.json'))).toBe(true);
    }

    // Verificação de integridade.
    await page
      .getByRole('button', { name: /^Verificar o backup de / })
      .first()
      .click();
    await expect(page.getByText('Backup íntegro').first()).toBeVisible();
    await expect(backups.getByText('Íntegro').first()).toBeVisible();

    // Exportação: pede a senha mestra e avisa que sai sem criptografia.
    await page.goto('/configuracoes/exportar');
    await expect(page.getByRole('heading', { level: 2, name: 'Exportar dados' })).toBeVisible();
    await page.getByRole('button', { name: 'Exportar dados' }).click();

    const dialog = page.getByRole('dialog', { name: 'Exportar sem criptografia?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('A exportação sai em claro, sem criptografia')).toBeVisible();

    // Senha errada não exporta.
    await dialog.getByLabel('Senha mestra').fill('senha errada');
    await dialog.getByRole('button', { name: 'Exportar em claro' }).click();
    await expect(dialog.getByText('A senha não confere.')).toBeVisible();

    await dialog.getByLabel('Senha mestra').fill(PASSWORD);
    await dialog.getByRole('button', { name: 'Exportar em claro' }).click();
    await expect(dialog).toBeHidden();

    const result = page.getByRole('status').filter({ hasText: 'Exportação pronta' });
    await expect(result).toBeVisible();
    await expect(result).toContainText('sem criptografia');

    const exportFolder = newestFolder(path.join(dataDir(), 'exports'));
    expect(exportFolder, 'pasta da exportação no disco temporário').not.toBeNull();
    if (exportFolder !== null) {
      expect(path.basename(exportFolder)).not.toContain('.partial');
      const dataFile = path.join(exportFolder, 'data.json');
      expect(existsSync(dataFile)).toBe(true);
      const parsed: unknown = JSON.parse(readFileSync(dataFile, 'utf8'));
      expect(parsed).toMatchObject({ format: 'cupula-export', version: 1 });
    }
  });
});
