import { expect } from '@playwright/test';
import path from 'node:path';
import { PASSWORD, assert } from '../lib.mjs';
import { capture, saveApi } from './common.mjs';

export const name = 'acesso';
export const description =
  'primeiro acesso pela tela (senha fraca recusada, cofre criado) e ciclo sair/entrar';

// O Chrome registra toda resposta 4xx como erro de console, inclusive o 401 da senha errada.
export const allowedConsoleErrors = ['status of 401'];

export async function run({ page, state, api, apiExpect }) {
  const flowDir = path.join(state.evidenceRoot, 'acesso');
  await page.goto(`${state.url}/`, { waitUntil: 'domcontentloaded' });

  const status = await apiExpect(page, 'GET', '/api/v1/status', 200);
  assert(
    status.body.state === 'uninitialized',
    `O cofre desta instância já está "${String(status.body.state)}". O fluxo de primeiro ` +
      'acesso exige uma instância recém-subida: rode `launch.mjs` de novo e use o novo --run.',
  );

  await expect(page.getByRole('heading', { name: 'Boas-vindas à Cúpula' })).toBeVisible();
  await expect(page.getByText('Não existe recuperação de senha')).toBeVisible();
  const artifacts = await capture(page, flowDir, '01-boas-vindas');

  const password = page.getByLabel('Senha mestra');
  const confirm = page.getByLabel('Repita a senha');
  const acknowledge = page.getByRole('checkbox', {
    name: 'Entendi que não há como recuperar a senha.',
  });

  await password.fill('curta');
  await confirm.fill('curta');
  await acknowledge.check();
  await page.getByRole('button', { name: 'Criar senha e entrar' }).click();
  await expect(page.getByText('A senha precisa ter no mínimo 10 caracteres.')).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '02-senha-fraca-recusada')));

  await password.fill(PASSWORD);
  await confirm.fill(PASSWORD);
  await page.getByRole('button', { name: 'Criar senha e entrar' }).click();
  await expect(
    page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/u }),
  ).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/^Hoje é /u)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Lembretes' })).toBeVisible();
  await expect(page.getByText('Nenhum lembrete pendente')).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '03-inicio-depois-do-primeiro-acesso')));

  const authenticated = await apiExpect(page, 'GET', '/api/v1/status', 200);
  assert(authenticated.body.authenticated === true, 'O status não confirma a sessão recém-criada.');
  artifacts.push(saveApi(flowDir, '03-status-autenticado', 'GET /api/v1/status', authenticated));

  await page.getByRole('button', { name: 'Sessão' }).click();
  await page.getByRole('menuitem', { name: 'Sair' }).click();
  await expect(page.getByRole('heading', { name: 'Que bom ver você' })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '04-depois-de-sair')));

  await page.getByLabel('Senha mestra').fill('senha que não é a certa');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(
    page.getByRole('alert').filter({
      hasText: 'Não foi possível autenticar. Confira a senha e tente de novo.',
    }),
  ).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '05-senha-errada')));

  await page.getByLabel('Senha mestra').fill(PASSWORD);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(
    page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/u }),
  ).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '06-entrou-de-novo')));

  const finalStatus = await api(page, 'GET', '/api/v1/status');
  artifacts.push(saveApi(flowDir, '06-status-final', 'GET /api/v1/status', finalStatus));

  return { artifacts, summary: { cofreCriado: true, saiuEVoltou: true } };
}
