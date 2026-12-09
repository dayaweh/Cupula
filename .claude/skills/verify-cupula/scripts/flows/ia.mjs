import { expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { PASSWORD } from '../lib.mjs';
import { apiExpect, capture, ensureVault, saveApi } from './common.mjs';
import {
  CLIENT_NAME,
  NOTE_MARKER,
  NOTE_TITLE,
  TASK_A,
  TASK_B,
  captureMasked,
  focusInfo,
  saveJsonMasked,
  tokenFile,
} from './ia-comum.mjs';

export const name = 'ia';
export const description =
  'cofre, nota e tarefas fictícias, liga a IA conectada e cria um cliente de leitura e escrita';

function docOf(text) {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: crypto.randomUUID() },
        content: [{ type: 'text', text }],
      },
    ],
  };
}

export async function run({ page, state, flowDir }) {
  const artifacts = [];
  const focus = {};
  await ensureVault(page, state);
  await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { autoLockMinutes: 240 });

  const note = await apiExpect(page, 'POST', '/api/v1/pages', 201, {
    title: NOTE_TITLE,
    doc: docOf(`Farinha, água e sal, tudo fictício. Marcador ${NOTE_MARKER}.`),
  });
  const taskA = await apiExpect(page, 'POST', '/api/v1/tasks', 201, { title: TASK_A });
  const taskB = await apiExpect(page, 'POST', '/api/v1/tasks', 201, { title: TASK_B });
  artifacts.push(
    saveApi(flowDir, '00-api-semente', 'POST /api/v1/pages e POST /api/v1/tasks (x2)', {
      note: { id: note.body.id, title: note.body.title },
      tasks: [taskA.body, taskB.body].map((task) => ({ id: task.id, title: task.title })),
    }),
  );

  await page.goto(`${state.url}/configuracoes/ia`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Configurações' })).toBeVisible();
  const master = page.getByRole('switch', { name: 'IA conectada' });
  await expect(master).toBeVisible();
  await expect(master).toHaveAttribute('aria-checked', 'false');
  artifacts.push(...(await capture(page, flowDir, '01-ia-desligada')));

  await master.click();
  const confirm = page.getByRole('dialog', { name: 'Ligar a IA conectada' });
  await expect(confirm).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '02-senha-para-ligar')));
  await confirm.getByLabel('Senha mestra').fill(PASSWORD);
  await confirm.getByRole('button', { name: 'Ligar' }).click();
  await expect(confirm).toBeHidden();
  await expect(master).toHaveAttribute('aria-checked', 'true');
  artifacts.push(...(await capture(page, flowDir, '03-ia-ligada')));

  await page.getByRole('button', { name: 'Conectar uma IA' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Conectar uma IA' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Passo 1 de 4')).toBeVisible();
  focus.passo1 = await focusInfo(page);
  await page.keyboard.type(CLIENT_NAME);
  await page.keyboard.press('Tab');
  focus.radioAoTab = await focusInfo(page);
  await page.keyboard.down('ArrowDown');
  await page.waitForTimeout(80);
  await page.keyboard.up('ArrowDown');
  await expect(dialog.getByRole('radio', { name: 'Leitura e escrita' })).toBeChecked();
  artifacts.push(...(await capture(page, flowDir, '04-dialogo-nome')));
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  focus.antesDeContinuar = await focusInfo(page);
  await dialog.getByRole('button', { name: 'Continuar' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('Passo 2 de 4')).toBeVisible();
  focus.passo2 = await focusInfo(page);
  artifacts.push(...(await capture(page, flowDir, '05-dialogo-senha')));
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('Passo 3 de 4')).toBeVisible();
  focus.passo3 = await focusInfo(page);

  const tokenEl = dialog.getByLabel('Token do cliente');
  const token = ((await tokenEl.textContent()) ?? '').trim();
  if (!/^cmcp_[A-Za-z0-9_-]{43}$/u.test(token))
    throw new Error('O token não tem o formato esperado.');
  writeFileSync(tokenFile(), `${token}\n`, { encoding: 'utf8', mode: 0o600 });
  artifacts.push(...(await captureMasked(page, flowDir, '06-dialogo-token-mascarado', [token])));

  await page.keyboard.press('Escape');
  const closeConfirm = page.getByRole('alertdialog', {
    name: 'O token não vai aparecer de novo. Fechar mesmo assim?',
  });
  await expect(closeConfirm).toBeVisible();
  focus.confirmarFechar = await focusInfo(page);
  artifacts.push(...(await captureMasked(page, flowDir, '07-confirmar-fechar', [token])));
  await closeConfirm.getByRole('button', { name: 'Voltar' }).click();
  await expect(closeConfirm).toBeHidden();
  await expect(dialog.getByText('Passo 3 de 4')).toBeVisible();
  focus.depoisDeVoltar = await focusInfo(page);

  await dialog.getByRole('button', { name: 'Continuar' }).click();
  await expect(dialog.getByText('Passo 4 de 4')).toBeVisible();
  await expect(dialog.getByRole('article', { name: 'Claude Code' })).toBeVisible();
  focus.passo4 = await focusInfo(page);
  const recipeText =
    (await dialog.getByRole('article', { name: 'Claude Code' }).textContent()) ?? '';
  const portInRecipe = recipeText.includes(`http://127.0.0.1:${String(state.port)}/mcp`);
  artifacts.push(...(await captureMasked(page, flowDir, '08-dialogo-receitas-mascarado', [token])));

  await dialog.getByRole('button', { name: 'Concluir' }).click();
  await expect(dialog).toBeHidden();
  const clientRow = page.getByRole('list', { name: 'Clientes conectados' }).getByRole('listitem');
  await expect(clientRow.filter({ hasText: CLIENT_NAME })).toBeVisible();
  await expect(clientRow.filter({ hasText: CLIENT_NAME })).toContainText('Leitura e escrita');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(clientRow.filter({ hasText: CLIENT_NAME })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '09-cliente-na-lista')));

  const clients = await apiExpect(page, 'GET', '/api/v1/ai/clients', 200);
  const serialized = JSON.stringify(clients.body);
  const tokenInList = serialized.includes(token) || /cmcp_[A-Za-z0-9_-]{4,}/u.test(serialized);
  artifacts.push(saveJsonMasked(flowDir, '10-api-clientes', clients.body, [token]));

  return {
    artifacts,
    summary: {
      noteId: note.body.id,
      taskA: taskA.body.id,
      taskB: taskB.body.id,
      focus,
      portInRecipe,
      tokenInList,
    },
  };
}
