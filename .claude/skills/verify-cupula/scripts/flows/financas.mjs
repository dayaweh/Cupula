/**
 * Finanças: cria uma conta pela tela, lança uma despesa pelo diálogo de lançamento e confere o
 * mesmo dado na lista, na API de lançamentos e no saldo da conta.
 */
import { expect } from '@playwright/test';
import path from 'node:path';
import { assert, brl, localDayInput } from '../lib.mjs';
import { apiExpect, capture, ensureVault, findItemBy, saveApi } from './common.mjs';

export const name = 'financas';
export const description =
  'cria conta, lança uma despesa pela tela e confere lista, API e saldo da conta';

export async function run({ page, state, runId }) {
  const flowDir = path.join(state.evidenceRoot, 'financas');
  const today = localDayInput();
  const accountName = `Conta de verificação ${runId}`;
  const description = `Despesa de verificação ${runId}`;

  await ensureVault(page, state);
  await page.goto(`${state.url}/financas/contas`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
  const artifacts = await capture(page, flowDir, '01-contas-antes');

  await page.getByRole('button', { name: 'Nova conta' }).click();
  const accountDialog = page.getByRole('dialog', { name: 'Nova conta' });
  await expect(accountDialog).toBeVisible();
  await accountDialog.getByLabel('Nome', { exact: true }).fill(accountName);
  await accountDialog.getByLabel('Tipo', { exact: true }).selectOption('checking');
  await accountDialog.getByLabel('Saldo inicial', { exact: true }).fill('1.000,00');
  await accountDialog.getByLabel('Data do saldo inicial', { exact: true }).fill(today);
  await accountDialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Conta criada').first()).toBeVisible();
  await expect(accountDialog).toBeHidden();
  artifacts.push(...(await capture(page, flowDir, '02-conta-criada')));

  const accounts = await apiExpect(page, 'GET', '/api/v1/finance/accounts', 200);
  const account = findItemBy(accounts.body, 'name', accountName);
  assert(
    account !== null && typeof account.id === 'string',
    `A conta "${accountName}" não apareceu na API.`,
  );
  artifacts.push(saveApi(flowDir, '02-api-accounts', 'GET /api/v1/finance/accounts', accounts));

  // Lançamento rápido: valor primeiro, depois tipo, conta, categoria, data e descrição.
  await page.goto(`${state.url}/financas/lancamentos`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo lançamento', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Novo lançamento', exact: true }).click();
  const editor = page.getByRole('dialog', { name: 'Novo lançamento' });
  await expect(editor).toBeVisible();
  await editor.getByLabel('Valor', { exact: true }).fill('25,50');
  await editor.getByRole('button', { name: 'Despesa', exact: true }).click();
  await editor.getByLabel('Conta', { exact: true }).selectOption({ label: accountName });
  await editor.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Alimentação' });
  await editor.getByLabel('Data', { exact: true }).fill(today);
  await editor.getByLabel('Descrição', { exact: true }).fill(description);
  artifacts.push(...(await capture(page, flowDir, '03-formulario-preenchido')));

  await editor.getByLabel('Valor', { exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Lançamento salvo').first()).toBeVisible();
  await editor.getByRole('button', { name: 'Cancelar' }).click();
  await expect(editor).toBeHidden();

  const card = page
    .getByRole('list', { name: 'Lançamentos do filtro' })
    .getByRole('listitem')
    .filter({ hasText: description })
    .first();
  await expect(card).toBeVisible();
  await expect(card).toContainText('25,50');
  artifacts.push(...(await capture(page, flowDir, '04-lancamento-na-lista')));

  // Leitura pela API: a mesma linha, centavos e tipo, e o saldo que a despesa mudou.
  const transactions = await apiExpect(
    page,
    'GET',
    `/api/v1/finance/transactions?from=${today}&to=${today}&limit=50`,
    200,
  );
  const transaction = findItemBy(transactions.body, 'description', description);
  assert(transaction !== null, `O lançamento "${description}" não apareceu na API.`);
  assert(
    transaction.amountCents === 2_550,
    `O lançamento deveria ter 2550 centavos, veio ${String(transaction.amountCents)}.`,
  );
  assert(
    transaction.kind === 'expense',
    `O lançamento deveria ser despesa, veio "${String(transaction.kind)}".`,
  );
  artifacts.push(
    saveApi(
      flowDir,
      '04-api-transactions',
      `GET /api/v1/finance/transactions?from=${today}&to=${today}&limit=50`,
      transactions,
    ),
  );

  const detail = await apiExpect(
    page,
    'GET',
    `/api/v1/finance/accounts/${String(account.id)}`,
    200,
  );
  assert(
    detail.body.balanceCents === 97_450,
    `O saldo deveria ser 97450 centavos, veio ${String(detail.body.balanceCents)}.`,
  );
  artifacts.push(
    saveApi(
      flowDir,
      '04-api-account-detail',
      `GET /api/v1/finance/accounts/${String(account.id)}`,
      detail,
    ),
  );

  // Segunda visão, depois de recarregar: o lançamento continua e o saldo fecha.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await expect(
    page
      .getByRole('list', { name: 'Lançamentos do filtro' })
      .getByRole('listitem')
      .filter({ hasText: description })
      .first(),
  ).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '05-depois-de-recarregar')));

  await page.goto(`${state.url}/financas/contas/${String(account.id)}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('heading', { level: 1, name: accountName })).toBeVisible();
  await expect(page.getByText('Saldo atual').locator('..')).toContainText(brl(97_450));
  artifacts.push(...(await capture(page, flowDir, '06-saldo-da-conta')));

  return {
    artifacts,
    summary: {
      accountId: account.id,
      accountName,
      transactionId: transaction.id ?? null,
      saldoCents: 97_450,
      today,
    },
  };
}
