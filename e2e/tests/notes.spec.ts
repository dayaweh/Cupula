import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { signIn, unique } from './helpers.ts';

const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const IMAGE_FIXTURE = path.join(FIXTURES, 'imagem-e2e.png');
const IMAGE_NAME = 'imagem-e2e.png';
const PDF_FIXTURE = path.join(FIXTURES, 'anexo-e2e.pdf');
const PDF_NAME = 'anexo-e2e.pdf';
const PDF_BASE64 = readFileSync(PDF_FIXTURE).toString('base64');

type Viewport = 'desktop' | 'mobile';

async function openTree(page: Page, viewport: Viewport): Promise<void> {
  if (viewport === 'mobile') {
    await page.getByRole('button', { name: 'Abrir a lista de páginas' }).click();
    await expect(page.getByRole('dialog', { name: 'Páginas' })).toBeVisible();
  }
  await expect(page.getByRole('button', { name: 'Nova página' }).first()).toBeVisible();
}

async function expectNotesHome(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: 'Anotações' })).toBeVisible();
}

async function createNoteFromHome(page: Page, title: string): Promise<Locator> {
  await page.goto('/anotacoes');
  await expectNotesHome(page);
  await page.getByRole('button', { name: 'Criar nota' }).first().click();
  const titleField = page.getByLabel('Título da nota');
  await expect(titleField).toBeVisible();
  await titleField.fill(title);
  await titleField.press('Enter');
  const editor = page.getByRole('textbox', { name: title });
  await expect(editor).toBeVisible();
  return editor;
}

function saveStatus(page: Page): Locator {
  return page.getByRole('status').filter({ hasText: /^(Salvo|Salvando…|Não salvo)$/ });
}

async function waitSaved(page: Page): Promise<void> {
  await expect(saveStatus(page)).toHaveText('Não salvo');
  await expect(saveStatus(page)).toHaveText('Salvo', { timeout: 20_000 });
}

async function openVersions(page: Page, viewport: Viewport): Promise<Locator> {
  if (viewport === 'mobile') {
    await page.getByRole('button', { name: 'Versões', exact: true }).click();
  }
  const versions = page.getByRole('region', { name: 'Versões da nota' });
  await expect(versions).toBeVisible();
  return versions;
}

async function openBacklinks(page: Page, viewport: Viewport): Promise<Locator> {
  if (viewport === 'mobile') {
    await page.getByRole('button', { name: 'Backlinks', exact: true }).click();
  } else {
    await page.getByRole('tab', { name: 'Backlinks' }).click();
  }
  const backlinks = page.getByRole('region', { name: 'Backlinks da nota' });
  await expect(backlinks).toBeVisible();
  return backlinks;
}

async function renameInTree(
  page: Page,
  viewport: Viewport,
  from: string,
  to: string,
): Promise<void> {
  await openTree(page, viewport);
  await page
    .getByRole('button', { name: `Mais opções de ${from}` })
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Renomear' }).click();
  const field = page.getByLabel('Novo título');
  await field.fill(to);
  await field.press('Enter');
  await expect(page.getByRole('treeitem', { name: to })).toBeVisible();
}

async function trashFromTree(page: Page, viewport: Viewport, title: string): Promise<void> {
  await openTree(page, viewport);
  await page
    .getByRole('button', { name: `Mais opções de ${title}` })
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Mover para a lixeira' }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Mover para a lixeira' }).click();
  await expect(page.getByText('Página movida para a lixeira').first()).toBeVisible();
}

interface DropPayload {
  readonly name: string;
  readonly mime: string;
  readonly base64: string;
}

async function dropAttachment(
  editor: Locator,
  name: string,
  mime: string,
  base64: string,
): Promise<void> {
  await editor.scrollIntoViewIfNeeded();
  await editor.evaluate(
    (element: HTMLElement, payload: DropPayload) => {
      const bytes = Uint8Array.from(atob(payload.base64), (character) => character.charCodeAt(0));
      const file = new File([bytes], payload.name, { type: payload.mime });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      const rect = element.getBoundingClientRect();
      const event = new DragEvent('drop', {
        bubbles: true,
        cancelable: true,
        dataTransfer: transfer,
        clientX: rect.left + 24,
        clientY: rect.top + 24,
      });
      element.dispatchEvent(event);
    },
    { name, mime, base64 },
  );
}

const VERSAO_TEXTO_ANTIGO = 'Texto original da versão.';
const VERSAO_TEXTO_NOVO = 'Texto novo depois da versão.';

function defineFlows(viewport: Viewport): void {
  test.describe('Anotações', () => {
    test.beforeEach(async ({ page }) => {
      await signIn(page);
    });

    test('cria pela captura rápida e pela árvore, renomeia e aparece em Recentes', async ({
      page,
    }) => {
      const capture = unique('Ideia capturada', viewport);
      const captureRenamed = unique('Ideia organizada', viewport);
      const treeNote = unique('Nota da árvore', viewport);

      await page.goto('/anotacoes');
      await expectNotesHome(page);

      const captureField = page.getByRole('textbox', { name: 'Captura rápida' });
      await captureField.fill(capture);
      await captureField.press('Enter');
      await expect(page.getByText('Captura salva na Caixa de Entrada').first()).toBeVisible();

      const inbox = page.getByRole('region', { name: 'Caixa de Entrada' });
      const recent = page.getByRole('region', { name: 'Recentes' });
      await expect(inbox.getByRole('link', { name: capture })).toBeVisible();
      await expect(recent.getByRole('link', { name: capture })).toBeVisible();

      await inbox.getByRole('link', { name: capture }).click();
      const titleField = page.getByLabel('Título da nota');
      await expect(titleField).toHaveValue(capture);
      await titleField.fill(captureRenamed);
      await titleField.press('Enter');

      await page.goto('/anotacoes');
      await expectNotesHome(page);
      await expect(inbox.getByRole('link', { name: captureRenamed })).toBeVisible();
      await expect(recent.getByRole('link', { name: captureRenamed })).toBeVisible();

      await openTree(page, viewport);
      await page.getByRole('button', { name: 'Nova página' }).first().click();
      await expect(page.getByLabel('Título da nota')).toBeVisible();
      await renameInTree(page, viewport, 'Sem título', treeNote);

      await page.goto('/anotacoes');
      await expectNotesHome(page);
      await expect(page.getByRole('region', { name: 'Recentes' })).toContainText(treeNote);
      await openTree(page, viewport);
      await expect(page.getByRole('treeitem', { name: treeNote })).toBeVisible();
    });

    test('edita com markdown ao digitar e o texto continua depois de recarregar', async ({
      page,
    }) => {
      const title = unique('Editor com markdown', viewport);
      const editor = await createNoteFromHome(page, title);

      await editor.click();
      await page.keyboard.type('# ');
      await page.keyboard.type('Título da seção');
      await page.keyboard.press('Enter');
      await page.keyboard.type('- ');
      await page.keyboard.type('Primeiro item');
      await page.keyboard.press('Enter');
      await page.keyboard.type('Segundo item');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await page.keyboard.type('[] ');
      await page.keyboard.type('Tarefa da checklist');

      await expect(page.getByRole('heading', { level: 2, name: 'Título da seção' })).toBeVisible();
      await expect(page.getByText('Primeiro item', { exact: true })).toBeVisible();
      const checklist = page.getByRole('checkbox', { name: /Tarefa da checklist/ });
      await expect(checklist).not.toBeChecked();

      await waitSaved(page);
      await page.reload();

      await expect(page.getByLabel('Título da nota')).toHaveValue(title);
      await expect(page.getByRole('heading', { level: 2, name: 'Título da seção' })).toBeVisible();
      await expect(page.getByText('Primeiro item', { exact: true })).toBeVisible();
      await expect(page.getByText('Segundo item', { exact: true })).toBeVisible();
      await expect(page.getByRole('checkbox', { name: /Tarefa da checklist/ })).not.toBeChecked();
    });

    test('sobe imagem pelo comando e PDF arrastado, com prévia em moldura', async ({ page }) => {
      const title = unique('Nota com anexos', viewport);
      const editor = await createNoteFromHome(page, title);

      await editor.click();
      await page.keyboard.type('/');
      await page.keyboard.type('imagem');
      const menu = page.getByRole('listbox', { name: 'Menu de blocos' });
      await expect(menu).toBeVisible();
      const imageOption = page.getByRole('option', { name: /^Imagem/ });
      const [chooser] = await Promise.all([page.waitForEvent('filechooser'), imageOption.click()]);
      await chooser.setFiles(IMAGE_FIXTURE);

      await expect(page.getByRole('group', { name: 'Imagem' })).toBeVisible();
      await expect(page.getByRole('img', { name: IMAGE_NAME })).toBeVisible();
      await waitSaved(page);

      await page.reload();
      await expect(page.getByRole('img', { name: IMAGE_NAME })).toBeVisible();

      const reloadedEditor = page.getByRole('textbox', { name: title });
      await expect(reloadedEditor).toBeVisible();
      await dropAttachment(reloadedEditor, PDF_NAME, 'application/pdf', PDF_BASE64);

      const frame = page.getByTitle(`Arquivo: ${PDF_NAME}`);
      await expect(frame).toBeVisible();
      expect(await frame.getAttribute('sandbox')).toBeNull();
      await expect(frame).toHaveAttribute('src', /^\/api\/v1\/files\/[0-9a-f-]{36}$/u);
      await expect(page.getByRole('link', { name: `Baixar ${PDF_NAME}` })).toBeVisible();
      await waitSaved(page);
    });

    test('linka outra nota com [[ ]] e oferece criar a que não existe', async ({ page }) => {
      const target = unique('Destino do link', viewport);
      const source = unique('Nota que menciona', viewport);
      const missing = unique('Nota que ainda não existe', viewport);

      await createNoteFromHome(page, target);
      const editor = await createNoteFromHome(page, source);

      await editor.click();
      await page.keyboard.type(`Veja [[${target}`);
      const suggestions = page.getByRole('listbox', { name: 'Sugestões de notas' });
      await expect(suggestions).toBeVisible();
      const targetOption = page.getByRole('option', { name: target, exact: true });
      await expect(targetOption).toBeVisible();
      await page.keyboard.press('Enter');

      const resolved = page.getByRole('link', { name: `Abrir a nota "${target}"` });
      await expect(resolved).toBeVisible();
      await page.keyboard.type(' e continue.');
      await waitSaved(page);

      await resolved.click();
      await expect(page.getByLabel('Título da nota')).toHaveValue(target);
      const backlinks = await openBacklinks(page, viewport);
      await expect(
        backlinks.getByRole('link', { name: `Abrir a nota que menciona: ${source}` }),
      ).toBeVisible();

      await page.goBack();
      const sourceEditor = page.getByRole('textbox', { name: source });
      await expect(sourceEditor).toBeVisible();
      await sourceEditor.click();
      await page.keyboard.press('Control+A');
      await page.keyboard.type(`[[${missing}`);
      const createOption = page.getByRole('option', { name: `Criar a nota "${missing}"` });
      await expect(createOption).toBeVisible();
      await page.keyboard.press('Enter');

      const create = page.getByRole('button', { name: `Criar a nota "${missing}"` });
      await expect(create).toBeVisible();
      await create.click();
      await expect(page.getByLabel('Título da nota')).toHaveValue(missing);
    });

    test('salva versão, edita, restaura com confirmação e volta o texto antigo', async ({
      page,
    }) => {
      const title = unique('Nota com versões', viewport);
      const editor = await createNoteFromHome(page, title);

      await editor.click();
      await page.keyboard.type(VERSAO_TEXTO_ANTIGO);
      await waitSaved(page);

      const versions = await openVersions(page, viewport);
      await versions.getByRole('button', { name: 'Salvar versão agora' }).click();
      await expect(page.getByText('Versão salva').first()).toBeVisible();

      const savedVersion = versions.getByRole('button', { name: /Manual/ }).first();
      await expect(savedVersion).toBeVisible();
      await savedVersion.click();
      await expect(versions.getByRole('textbox', { name: 'Prévia da versão' })).toContainText(
        VERSAO_TEXTO_ANTIGO,
      );

      if (viewport === 'mobile') {
        await page
          .getByRole('dialog', { name: 'Histórico de versões' })
          .getByRole('button', { name: 'Fechar' })
          .click();
      }
      await editor.click();
      await page.keyboard.press('Control+A');
      await page.keyboard.type(VERSAO_TEXTO_NOVO);
      await waitSaved(page);
      await expect(editor).toContainText(VERSAO_TEXTO_NOVO);

      const versionsAgain = await openVersions(page, viewport);
      const savedVersionAgain = versionsAgain.getByRole('button', { name: /Manual/ }).first();
      await savedVersionAgain.click();
      await versionsAgain.getByRole('button', { name: 'Restaurar esta versão' }).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Restaurar', exact: true }).click();
      await expect(page.getByText('Versão restaurada').first()).toBeVisible();
      if (viewport === 'mobile') {
        await page
          .getByRole('dialog', { name: 'Histórico de versões' })
          .getByRole('button', { name: 'Fechar' })
          .click();
      }

      await expect(editor).toContainText(VERSAO_TEXTO_ANTIGO);
      await expect(editor).not.toContainText(VERSAO_TEXTO_NOVO);

      await page.reload();
      await expect(page.getByRole('textbox', { name: title })).toContainText(VERSAO_TEXTO_ANTIGO);
    });

    test('manda para a lixeira, restaura, manda de novo e exclui de vez', async ({ page }) => {
      const title = unique('Nota da lixeira', viewport);
      await createNoteFromHome(page, title);

      await page.goto('/anotacoes');
      await expectNotesHome(page);
      await trashFromTree(page, viewport, title);

      await page.goto('/anotacoes/lixeira');
      await expect(page.getByRole('heading', { level: 1, name: 'Lixeira' })).toBeVisible();
      const trashedRow = page.getByRole('listitem').filter({ hasText: title });
      await expect(trashedRow).toBeVisible();

      await page.getByRole('button', { name: `Restaurar ${title}` }).click();
      await expect(page.getByText('Nota restaurada').first()).toBeVisible();
      await expect(trashedRow).toHaveCount(0);

      await page.goto('/anotacoes');
      await expectNotesHome(page);
      await trashFromTree(page, viewport, title);

      await page.goto('/anotacoes/lixeira');
      await page.getByRole('button', { name: `Excluir de vez ${title}` }).click();
      const dialog = page.getByRole('alertdialog');
      await expect(dialog).toBeVisible();
      await expect(dialog).toContainText('Backups antigos ainda guardam uma cópia');
      await dialog.getByRole('button', { name: 'Excluir de vez', exact: true }).click();
      await expect(page.getByText('Nota excluída de vez').first()).toBeVisible();
      await expect(page.getByRole('listitem').filter({ hasText: title })).toHaveCount(0);
    });

    test('cria nota a partir de um modelo embutido', async ({ page }) => {
      await page.goto('/anotacoes/modelos');
      await expect(page.getByRole('heading', { level: 1, name: 'Modelos' })).toBeVisible();
      await expect(page.getByRole('heading', { level: 2, name: 'Embutidos' })).toBeVisible();

      const meeting = page.getByRole('listitem', { name: 'Reunião' });
      await expect(meeting).toBeVisible();
      await meeting.getByRole('button', { name: 'Usar modelo' }).click();

      await expect(page.getByLabel('Título da nota')).toHaveValue('Reunião');
      await expect(page.getByRole('heading', { level: 2, name: 'Pauta' })).toBeVisible();
      await expect(page.getByText('Enviar a ata', { exact: true })).toBeVisible();
      await expect(page.getByRole('checkbox', { name: /Enviar a ata/ })).not.toBeChecked();
    });

    test('duas abas na mesma nota mostram a barra de conflito', async ({ page }) => {
      const title = unique('Nota em conflito', viewport);
      const editor = await createNoteFromHome(page, title);
      await editor.click();
      await page.keyboard.type('Versão inicial.');
      await waitSaved(page);

      const second = await page.context().newPage();
      try {
        await second.goto(page.url());
        const secondEditor = second.getByRole('textbox', { name: title });
        await expect(secondEditor).toBeVisible();

        await editor.click();
        await page.keyboard.press('Control+A');
        await page.keyboard.type('Texto da primeira aba.');
        await waitSaved(page);

        await secondEditor.click();
        await second.keyboard.press('Control+A');
        await second.keyboard.type('Texto da segunda aba.');
        const conflict = second.getByRole('alert', { name: 'A nota mudou em outra aba' });
        await expect(conflict).toBeVisible({ timeout: 20_000 });
        await expect(conflict.getByRole('button', { name: 'Manter a minha' })).toBeVisible();
        await expect(
          conflict.getByRole('button', { name: 'Usar a do servidor', exact: true }),
        ).toBeVisible();
        await expect(secondEditor).toContainText('Texto da segunda aba.');
      } finally {
        await second.close();
      }
    });

    test('todas as telas de Anotações sem violação de CSP e sem <style> no DOM', async ({
      page,
      pageHealth,
    }) => {
      const title = unique('Nota da CSP', viewport);
      const screens = [
        { path: '/anotacoes', heading: 'Anotações' },
        { path: '/anotacoes/lixeira', heading: 'Lixeira' },
        { path: '/anotacoes/modelos', heading: 'Modelos' },
        { path: '/anotacoes/grafo', heading: 'Grafo de links' },
      ] as const;

      for (const screen of screens) {
        await page.goto(screen.path);
        await expect(page.getByRole('heading', { level: 1, name: screen.heading })).toBeVisible();
        expect(
          await page.evaluate(() => document.querySelectorAll('style').length),
          `elementos <style> em ${screen.path}`,
        ).toBe(0);
        expect(pageHealth.cspViolations, `violações de CSP em ${screen.path}`).toEqual([]);
      }

      await createNoteFromHome(page, title);
      expect(
        await page.evaluate(() => document.querySelectorAll('style').length),
        'elementos <style> na nota aberta',
      ).toBe(0);
      expect(pageHealth.cspViolations, 'violações de CSP na nota aberta').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console nas telas de Anotações').toEqual([]);
    });
  });
}

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    'os fluxos criam entradas em Atividades, que mudariam as capturas visuais de Atividades ' +
      'do projeto seguinte; a visão de computador roda aqui com viewport próprio.',
  );
});

test.describe('no celular', () => {
  defineFlows('mobile');
});

test.describe('no computador', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  defineFlows('desktop');
});
