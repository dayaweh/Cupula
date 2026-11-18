import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  apiCreate,
  apiGet,
  apiPut,
  ensureTestVault,
  isList,
  isRecord,
  listNotifications,
  localDayInput,
  signIn,
  unique,
} from './helpers.ts';

/**
 * Fluxo do critério de pronto de Finanças (contrato da fase 5, seção 1 e 9.5/F2, achados do QA
 * da fase 5): criar as contas "Nubank" (corrente, saldo inicial R$ 2.000,00), "Carteira"
 * (dinheiro), "Poupança" e o cartão "Visa" (fecha dia 3, vence dia 10); lançar a despesa de
 * R$ 45,90 em "Alimentação › Mercado" com o cupom anexado; transferir R$ 100,00 e ver os dois
 * saldos mudarem; comprar R$ 600,00 em 3× no cartão e ver cada parcela na fatura certa, pagando
 * a primeira pela corrente; criar a recorrência "Aluguel, R$ 1.500,00, todo dia 5" e ver o
 * vencimento no calendário e o aviso no sino; confirmar um pagamento previsto e desfazer um
 * lançamento; definir o orçamento de R$ 800,00 em Alimentação com a barra e o alerta de 80 %;
 * criar a assinatura "Netflix" e ver o custo anual; criar a meta "Reserva de emergência
 * R$ 10.000" ligada à poupança e vê-la mudar com um depósito; importar um OFX e um CSV com os
 * duplicados detectados; exportar CSV; e ver os seis painéis.
 *
 * O que é pré-requisito de outra prova entra pela API (`ensureAccounts`); o que o teste precisa
 * provar — o diálogo de conta, o lançamento rápido pela tecla `N`, o anexo, a transferência, as
 * parcelas, o pagamento da fatura, a recorrência, o orçamento, a meta e a prévia da importação —
 * é feito na tela, com os mesmos controles que a pessoa usa. As conferências de saldo, estado
 * de fatura e duplicidade consultam a API porque são afirmações sobre o servidor (2.2, 2.4, 2.6
 * e 2.9).
 *
 * Datas relativas ao dia de hoje (`localDayInput`), como em `metas-habitos.spec.ts`: o servidor
 * decide o status do lançamento pelo dia local (2.3), então um dia fixo no passado mudaria o
 * resultado. O que depende de mês é calculado a partir de hoje (fatura do cartão, dia 5).
 *
 * Os fluxos rodam no projeto `mobile` (o último da configuração), como `calendario.spec.ts` e
 * `metas-habitos.spec.ts`: eles criam contas, lançamentos e metas, e as baselines visuais de
 * `90` a `95` não podem vê-los. Os dois tamanhos (360 e 1280) rodam aqui, com `test.use`.
 */

type Viewport = 'desktop' | 'mobile';

const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const IMAGE_FIXTURE = path.join(FIXTURES, 'imagem-e2e.png');
const OFX_FIXTURE = path.join(FIXTURES, 'extrato-financas.ofx');
const CSV_FIXTURE = path.join(FIXTURES, 'extrato-financas.csv');

const CARD_CLOSING_DAY = 3;
const CARD_DUE_DAY = 10;
const CARD_LIMIT = '5.000,00';

/* ------------------------------------------------------------------------------------------------
 * Datas, dinheiro e texto
 * ---------------------------------------------------------------------------------------------- */

function addDays(day: string, amount: number): string {
  const parts = day.split('-');
  const date = new Date(
    Date.UTC(
      Number(parts[0] ?? '0'),
      Number(parts[1] ?? '1') - 1,
      Number(parts[2] ?? '1') + amount,
    ),
  );
  return date.toISOString().slice(0, 10);
}

/** Mês (`AAAA-MM`) de um dia. */
function monthOf(day: string): string {
  return day.slice(0, 7);
}

/** Soma meses a `AAAA-MM`, atravessando o ano. */
function shiftMonth(month: string, delta: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  const year = Math.floor(index / 12);
  const number = String((index % 12) + 1).padStart(2, '0');
  return `${String(year).padStart(4, '0')}-${number}`;
}

/** Fatura de uma compra: até o dia do fechamento cai na fatura do mês, depois na seguinte (2.4). */
function statementMonthFor(day: string, closingDay: number): string {
  const dayOfMonth = Number(day.slice(8, 10));
  return dayOfMonth <= closingDay ? monthOf(day) : shiftMonth(monthOf(day), 1);
}

/** O primeiro dia 5 que ainda não passou (`todo dia 5`, 2.5). */
function nextFifth(day: string): string {
  const thisMonth = `${monthOf(day)}-05`;
  return thisMonth >= day ? thisMonth : `${shiftMonth(monthOf(day), 1)}-05`;
}

/** `05/12/2026`, como `formatDate` das telas. */
function dayText(day: string): string {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
}

/** `R$ 1.954,10`, como `formatCurrency` (centavos inteiros, espaço comum). */
function brl(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const whole = String(Math.trunc(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}R$ ${whole},${String(abs % 100).padStart(2, '0')}`;
}

/** `1.954,10`, como o formulário digita reais. */
function brlInput(cents: number): string {
  const whole = String(Math.trunc(cents / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${whole},${String(cents % 100).padStart(2, '0')}`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/* ------------------------------------------------------------------------------------------------
 * Leitura e semeadura pela API
 * ---------------------------------------------------------------------------------------------- */

interface AccountRow {
  readonly id: string;
  readonly name: string;
  readonly kind: string;
}

interface Accounts {
  readonly nubank: AccountRow;
  readonly carteira: AccountRow;
  readonly poupanca: AccountRow;
  readonly visa: AccountRow;
}

interface TransactionRow {
  readonly id: string;
  readonly description: string;
  readonly kind: string;
  readonly amountCents: number;
  readonly accountId: string;
  readonly statementMonth: string | null;
  readonly installmentIndex: number | null;
  readonly installmentCount: number | null;
  readonly attachmentCount: number;
  readonly status: string;
}

function accountRows(body: Record<string, unknown>): AccountRow[] {
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /finance/accounts sem lista de itens.');
  const rows: AccountRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    const name = item['name'];
    const kind = item['kind'];
    if (typeof id === 'string' && typeof name === 'string' && typeof kind === 'string') {
      rows.push({ id, name, kind });
    }
  }
  return rows;
}

function transactionRows(body: Record<string, unknown>): TransactionRow[] {
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /finance/transactions sem lista de itens.');
  const rows: TransactionRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    const description = item['description'];
    if (typeof id !== 'string' || typeof description !== 'string') continue;
    rows.push({
      id,
      description,
      kind: typeof item['kind'] === 'string' ? item['kind'] : '',
      amountCents: typeof item['amountCents'] === 'number' ? item['amountCents'] : 0,
      accountId: typeof item['accountId'] === 'string' ? item['accountId'] : '',
      statementMonth: typeof item['statementMonth'] === 'string' ? item['statementMonth'] : null,
      installmentIndex:
        typeof item['installmentIndex'] === 'number' ? item['installmentIndex'] : null,
      installmentCount:
        typeof item['installmentCount'] === 'number' ? item['installmentCount'] : null,
      attachmentCount: typeof item['attachmentCount'] === 'number' ? item['attachmentCount'] : 0,
      status: typeof item['status'] === 'string' ? item['status'] : '',
    });
  }
  return rows;
}

async function accountByName(page: Page, name: string): Promise<AccountRow> {
  const rows = accountRows(await apiGet(page, '/api/v1/finance/accounts?archived=true'));
  const found = rows.find((row) => row.name === name);
  if (found === undefined) throw new Error(`A conta "${name}" não apareceu na lista.`);
  return found;
}

async function accountBalance(page: Page, id: string): Promise<number> {
  const body = await apiGet(page, `/api/v1/finance/accounts/${id}`);
  const balance = body['balanceCents'];
  if (typeof balance !== 'number') throw new Error('GET /finance/accounts/:id sem saldo.');
  return balance;
}

/** Cria a conta pela API quando ela ainda não existe (pré-requisito de outra prova). */
async function ensureAccount(
  page: Page,
  name: string,
  input: Record<string, unknown>,
): Promise<AccountRow> {
  const rows = accountRows(await apiGet(page, '/api/v1/finance/accounts?archived=true'));
  const found = rows.find((row) => row.name === name);
  if (found !== undefined) return found;
  const created = await apiCreate(page, '/api/v1/finance/accounts', input);
  const id = created['id'];
  const kind = created['kind'];
  if (typeof id !== 'string' || typeof kind !== 'string') {
    throw new Error('POST /finance/accounts sem id ou tipo.');
  }
  return { id, name, kind };
}

/** As quatro contas do critério, criadas pela tela na primeira prova e encontradas depois. */
async function ensureAccounts(page: Page, viewport: Viewport): Promise<Accounts> {
  const today = localDayInput();
  const base = {
    openingDay: today,
    openingBalanceCents: 0,
  };
  return {
    nubank: await ensureAccount(page, unique('Nubank', viewport), {
      ...base,
      name: unique('Nubank', viewport),
      kind: 'checking',
      openingBalanceCents: 200_000,
    }),
    carteira: await ensureAccount(page, unique('Carteira', viewport), {
      ...base,
      name: unique('Carteira', viewport),
      kind: 'cash',
    }),
    poupanca: await ensureAccount(page, unique('Poupança', viewport), {
      ...base,
      name: unique('Poupança', viewport),
      kind: 'savings',
    }),
    visa: await ensureAccount(page, unique('Visa', viewport), {
      ...base,
      name: unique('Visa', viewport),
      kind: 'credit_card',
      closingDay: CARD_CLOSING_DAY,
      dueDay: CARD_DUE_DAY,
      creditLimitCents: 500_000,
    }),
  };
}

/** Categoria mãe (e, quando pedida, a subcategoria) de um tipo. */
async function categoryId(
  page: Page,
  kind: 'income' | 'expense',
  parentName: string,
  childName?: string,
): Promise<string> {
  const body = await apiGet(page, '/api/v1/finance/categories');
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /finance/categories sem lista de itens.');
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item['name'] !== parentName || item['kind'] !== kind) continue;
    if (childName === undefined) {
      const id = item['id'];
      if (typeof id === 'string') return id;
      break;
    }
    const children = item['children'];
    if (!isList(children)) break;
    for (const child of children) {
      if (!isRecord(child)) continue;
      if (child['name'] !== childName) continue;
      const id = child['id'];
      if (typeof id === 'string') return id;
    }
  }
  throw new Error(`Categoria "${parentName}" (${kind}) não encontrada.`);
}

/**
 * Janela larga para as leituras de conferência: a lista de lançamentos exige `from`/`to` (5), e
 * as provas espalham os lançamentos entre o passado (importação, junho de 2025) e o futuro
 * (previsto, dez dias à frente).
 */
function wideWindow(): Record<string, string> {
  const today = localDayInput();
  return { from: addDays(today, -3_650), to: addDays(today, 365) };
}

/** Lançamentos de um filtro, conferidos em tempo de execução. */
async function listTransactions(
  page: Page,
  query: Record<string, string>,
): Promise<TransactionRow[]> {
  const params = new URLSearchParams({ ...wideWindow(), ...query });
  return transactionRows(await apiGet(page, `/api/v1/finance/transactions?${params.toString()}`));
}

async function transactionByDescription(page: Page, description: string): Promise<TransactionRow> {
  const rows = await listTransactions(page, { q: description, limit: '100' });
  const found = rows.find((row) => row.description === description);
  if (found === undefined) throw new Error(`O lançamento "${description}" não apareceu.`);
  return found;
}

/** Meta pelo título (a lista inclui arquivadas, para o caso de execuções antigas). */
async function goalIdByTitle(page: Page, title: string): Promise<string> {
  const body = await apiGet(page, '/api/v1/goals?archived=true');
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /goals sem lista de itens.');
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item['title'] === title && typeof item['id'] === 'string') return item['id'];
  }
  throw new Error(`A meta "${title}" não apareceu na lista.`);
}

/** Recorrência pelo título. */
async function recurrenceIdByDescription(page: Page, description: string): Promise<string> {
  const body = await apiGet(page, '/api/v1/finance/recurrences');
  const items = body['items'];
  if (!isList(items)) throw new Error('GET /finance/recurrences sem lista de itens.');
  for (const item of items) {
    if (!isRecord(item)) continue;
    if (item['description'] === description && typeof item['id'] === 'string') return item['id'];
  }
  throw new Error(`A recorrência "${description}" não apareceu na lista.`);
}

/* ------------------------------------------------------------------------------------------------
 * Diálogos e telas (o que o teste precisa provar)
 * ---------------------------------------------------------------------------------------------- */

interface AccountForm {
  readonly name: string;
  readonly kind: 'checking' | 'savings' | 'cash' | 'investment' | 'credit_card';
  readonly opening: string;
  readonly openingDay: string;
  readonly limit?: string;
}

/** Cria uma conta pelo diálogo "Nova conta" da tela de contas. */
async function createAccount(page: Page, form: AccountForm): Promise<void> {
  await page.getByRole('button', { name: 'Nova conta' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nova conta' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Nome', { exact: true }).fill(form.name);
  await dialog.getByLabel('Tipo', { exact: true }).selectOption(form.kind);
  await dialog.getByLabel('Saldo inicial', { exact: true }).fill(form.opening);
  await dialog.getByLabel('Data do saldo inicial', { exact: true }).fill(form.openingDay);
  if (form.kind === 'credit_card') {
    await dialog
      .getByLabel('Dia do fechamento', { exact: true })
      .selectOption(String(CARD_CLOSING_DAY));
    await dialog
      .getByLabel('Dia do vencimento', { exact: true })
      .selectOption(String(CARD_DUE_DAY));
    if (form.limit !== undefined) {
      await dialog.getByLabel('Limite do cartão', { exact: true }).fill(form.limit);
    }
  }
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Conta criada').first()).toBeVisible();
  await expect(dialog).toBeHidden();
}

interface TransactionForm {
  readonly kind?: 'expense' | 'income' | 'transfer';
  readonly amount: string;
  readonly account: string;
  readonly destination?: string;
  readonly category?: string;
  readonly day: string;
  readonly description: string;
  readonly installments?: string;
  readonly attachment?: string;
}

/** Abre o lançamento rápido com a tecla `N`, que é o caminho de teclado do contrato (7.2). */
async function openQuickForm(page: Page): Promise<Locator> {
  await page.goto('/financas/lancamentos');
  await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
  // A página de lançamentos é lazy: o cabeçalho é da casca e aparece antes do componente que
  // registra o atalho. O botão "Novo lançamento" garante que a tela já montou de fato.
  await expect(page.getByRole('button', { name: 'Novo lançamento', exact: true })).toBeVisible();
  // O atalho vive no documento e o foco está no corpo depois da navegação (7.2).
  await page.keyboard.press('n');
  const dialog = page.getByRole('dialog', { name: 'Novo lançamento' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Preenche o lançamento rápido; o valor entra primeiro, como no contrato (7.2). */
async function fillTransaction(editor: Locator, form: TransactionForm): Promise<void> {
  await editor.getByLabel('Valor', { exact: true }).fill(form.amount);
  if (form.kind !== undefined) {
    const label =
      form.kind === 'expense' ? 'Despesa' : form.kind === 'income' ? 'Receita' : 'Transferência';
    await editor.getByRole('button', { name: label, exact: true }).click();
  }
  await editor.getByLabel('Conta', { exact: true }).selectOption({ label: form.account });
  if (form.destination !== undefined) {
    await editor
      .getByLabel('Conta de destino', { exact: true })
      .selectOption({ label: form.destination });
  }
  if (form.category !== undefined) {
    await editor.getByLabel('Categoria', { exact: true }).selectOption({ label: form.category });
  }
  await editor.getByLabel('Data', { exact: true }).fill(form.day);
  await editor.getByLabel('Descrição', { exact: true }).fill(form.description);
  if (form.installments !== undefined || form.attachment !== undefined) {
    await editor.getByRole('button', { name: 'Mais opções' }).click();
  }
  if (form.installments !== undefined) {
    await editor.getByLabel('Parcelas', { exact: true }).fill(form.installments);
  }
  if (form.attachment !== undefined) {
    const page = editor.page();
    // O `input[type=file]` é `sr-only` e tem o mesmo nome acessível do botão: clicar pelo texto
    // do botão evita a ambiguidade e abre o seletor do sistema (é o caminho da pessoa, 7.2).
    const [chooser] = await Promise.all([
      page.waitForEvent('filechooser'),
      editor.getByText('Escolher arquivos').click(),
    ]);
    await chooser.setFiles(form.attachment);
    await expect(editor.getByText('Serão enviados ao salvar.')).toBeVisible();
  }
}

/** Salva e fecha o formulário (que fica aberto para o próximo, como o contrato pede). */
async function saveTransaction(page: Page, editor: Locator): Promise<void> {
  await editor.getByLabel('Valor', { exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Lançamento salvo').first()).toBeVisible();
  // "Cancelar" só fecha: salvar mantém o formulário aberto para o próximo lançamento (7.2). O
  // `Esc` não serve aqui porque o foco pode estar no aviso depois do salvamento.
  await editor.getByRole('button', { name: 'Cancelar' }).click();
  await expect(editor).toBeHidden();
}

/** A linha da lista de lançamentos com a descrição pedida. */
function transactionCard(page: Page, description: string): Locator {
  return page
    .getByRole('list', { name: 'Lançamentos do filtro' })
    .getByRole('listitem')
    .filter({ hasText: description })
    .first();
}

/* ------------------------------------------------------------------------------------------------
 * Fluxos
 * ---------------------------------------------------------------------------------------------- */

function defineFlows(viewport: Viewport): void {
  test.describe('Finanças', () => {
    test.beforeEach(async ({ page }) => {
      await ensureTestVault(page);
      await signIn(page);
    });

    test('cria as contas do critério e lança a despesa com anexo, por teclado', async ({
      page,
    }) => {
      const today = localDayInput();
      const nubank = unique('Nubank', viewport);
      const carteira = unique('Carteira', viewport);
      const poupanca = unique('Poupança', viewport);
      const visa = unique('Visa', viewport);

      await page.goto('/financas/contas');
      await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
      await createAccount(page, {
        name: nubank,
        kind: 'checking',
        opening: '2.000,00',
        openingDay: today,
      });
      await createAccount(page, {
        name: carteira,
        kind: 'cash',
        opening: '0,00',
        openingDay: today,
      });
      await createAccount(page, {
        name: poupanca,
        kind: 'savings',
        opening: '0,00',
        openingDay: today,
      });
      await createAccount(page, {
        name: visa,
        kind: 'credit_card',
        opening: '0,00',
        openingDay: today,
        limit: CARD_LIMIT,
      });

      // O cartão mostra o ciclo que o critério pede.
      const visaRow = page.getByRole('listitem').filter({ hasText: visa }).first();
      await expect(visaRow).toContainText('Fecha dia 3 · Vence dia 10');
      await expect(visaRow).toContainText(brl(500_000));

      const account = await accountByName(page, nubank);
      const editor = await openQuickForm(page);
      // Teclado: o atalho `N` abriu o formulário e o foco já está no valor (7.2).
      await page.keyboard.type('45,90');
      await editor.getByLabel('Conta', { exact: true }).selectOption({ label: nubank });
      await editor
        .getByLabel('Categoria', { exact: true })
        .selectOption({ label: 'Alimentação › Mercado' });
      await editor.getByLabel('Data', { exact: true }).fill(today);
      await editor.getByLabel('Descrição', { exact: true }).fill('Mercado');
      await editor.getByRole('button', { name: 'Mais opções' }).click();
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser'),
        editor.getByText('Escolher arquivos').click(),
      ]);
      await chooser.setFiles(IMAGE_FIXTURE);
      await expect(editor.getByText('Serão enviados ao salvar.')).toBeVisible();
      await saveTransaction(page, editor);

      const card = transactionCard(page, 'Mercado');
      await expect(card).toContainText(brl(4_590));
      await expect(card).toContainText('Alimentação › Mercado');
      await expect(card.getByLabel('Anexos de Mercado')).toBeVisible();

      // O anexo sobe depois de salvar (I7): o servidor conta a referência viva.
      await expect
        .poll(async () => (await transactionByDescription(page, 'Mercado')).attachmentCount)
        .toBe(1);
      await expect.poll(async () => accountBalance(page, account.id)).toBe(195_410);

      await page.goto(`/financas/contas/${account.id}`);
      await expect(page.getByRole('heading', { level: 1, name: nubank })).toBeVisible();
      await expect(page.getByText('Saldo atual').locator('..')).toContainText(brl(195_410));
    });

    test('transfere e vê os dois saldos mudarem', async ({ page }) => {
      const today = localDayInput();
      const accounts = await ensureAccounts(page, viewport);
      const beforeFrom = await accountBalance(page, accounts.nubank.id);
      const beforeTo = await accountBalance(page, accounts.carteira.id);

      const editor = await openQuickForm(page);
      await fillTransaction(editor, {
        kind: 'transfer',
        amount: '100,00',
        account: accounts.nubank.name,
        destination: accounts.carteira.name,
        day: today,
        description: 'Para a carteira',
      });
      await saveTransaction(page, editor);

      const card = transactionCard(page, 'Para a carteira');
      await expect(card).toContainText('Transferência');
      await expect(card).toContainText(`para ${accounts.carteira.name}`);

      // Uma linha só, com as duas pontas (2.3).
      await expect
        .poll(async () => accountBalance(page, accounts.nubank.id))
        .toBe(beforeFrom - 10_000);
      await expect
        .poll(async () => accountBalance(page, accounts.carteira.id))
        .toBe(beforeTo + 10_000);

      await page.goto('/financas');
      await expect(
        page.getByRole('region', { name: 'Saldos e patrimônio', exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole('link', { name: new RegExp(escapeRegExp(accounts.nubank.name)) }),
      ).toContainText(brl(beforeFrom - 10_000));
      await expect(
        page.getByRole('link', { name: new RegExp(escapeRegExp(accounts.carteira.name)) }),
      ).toContainText(brl(beforeTo + 10_000));
    });

    test('compra em 3×, confere as faturas e paga a fatura pela corrente', async ({ page }) => {
      const today = localDayInput();
      const accounts = await ensureAccounts(page, viewport);
      const firstMonth = statementMonthFor(today, CARD_CLOSING_DAY);
      const before = await accountBalance(page, accounts.nubank.id);

      const editor = await openQuickForm(page);
      await fillTransaction(editor, {
        amount: '600,00',
        account: accounts.visa.name,
        category: 'Compras',
        day: today,
        description: unique('Compra parcelada', viewport),
        installments: '3',
      });
      await saveTransaction(page, editor);

      const rows = await listTransactions(page, {
        q: unique('Compra parcelada', viewport),
        limit: '100',
      });
      expect(rows).toHaveLength(3);
      const ordered = [...rows].sort(
        (left, right) => (left.installmentIndex ?? 0) - (right.installmentIndex ?? 0),
      );
      for (const [index, row] of ordered.entries()) {
        expect(row.kind).toBe('expense');
        expect(row.amountCents).toBe(20_000);
        expect(row.installmentCount).toBe(3);
        expect(row.installmentIndex).toBe(index + 1);
        expect(row.statementMonth).toBe(shiftMonth(firstMonth, index));
      }

      // Cada parcela na fatura certa, pela tela do cartão (2.4).
      await page.goto(`/financas/contas/${accounts.visa.id}?mes=${firstMonth}`);
      await expect(page.getByText('1/3').first()).toBeVisible();
      await page.getByRole('button', { name: 'Próxima fatura' }).click();
      await expect(page.getByText('2/3').first()).toBeVisible();
      await page.getByRole('button', { name: 'Próxima fatura' }).click();
      await expect(page.getByText('3/3').first()).toBeVisible();

      // Pagar a fatura pela corrente é uma transferência para o cartão (2.4).
      await page.goto(`/financas/contas/${accounts.visa.id}?mes=${firstMonth}`);
      await page.getByRole('button', { name: 'Pagar fatura' }).click();
      const dialog = page.getByRole('dialog', { name: 'Pagar fatura' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(/^Falta pagar/u).locator('..')).toContainText(brl(20_000));
      await dialog.getByLabel('Conta pagadora').selectOption({ label: accounts.nubank.name });
      await dialog.getByLabel('Data do pagamento').fill(today);
      await dialog.getByRole('button', { name: 'Pagar', exact: true }).click();

      await expect(page.getByText('Fatura paga').first()).toBeVisible();
      // QA-5-02: o diálogo fecha no sucesso e não fica apontando para a fatura seguinte.
      await expect(dialog).toBeHidden();
      await expect(page.getByText('Paga').first()).toBeVisible();
      await expect(page.getByText('Falta pagar R$ 0,00')).toBeVisible();
      await expect.poll(async () => accountBalance(page, accounts.nubank.id)).toBe(before - 20_000);
    });

    test('cria o aluguel recorrente, vê o vencimento no calendário e o aviso no sino', async ({
      page,
    }) => {
      // O job de lembretes roda a cada minuto; a espera do sino precisa de folga (como em 08).
      test.setTimeout(150_000);
      const today = localDayInput();
      const occurrence = nextFifth(today);
      const accounts = await ensureAccounts(page, viewport);
      const description = unique('Aluguel', viewport);

      await page.goto('/financas/recorrencias');
      await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova recorrência' }).click();
      const dialog = page.getByRole('dialog', { name: 'Nova recorrência' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Descrição', { exact: true }).fill(description);
      await dialog.getByLabel('Valor', { exact: true }).fill('1.500,00');
      await dialog
        .getByLabel('Conta', { exact: true })
        .selectOption({ label: accounts.nubank.name });
      await dialog.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Moradia' });
      await dialog.getByLabel('Início', { exact: true }).fill(occurrence);
      await dialog.getByLabel('Avisar antes', { exact: true }).fill('2');
      await dialog.getByRole('button', { name: 'Criar recorrência' }).click();
      await expect(page.getByText('Recorrência criada').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      const item = page
        .getByRole('list', { name: 'Lista de recorrências' })
        .getByRole('listitem')
        .filter({ hasText: description });
      await expect(item).toContainText(brl(150_000));
      await expect(item).toContainText(`Próxima em ${dayText(occurrence)}`);

      // O vencimento aparece na Agenda (fonte "Finanças", I1 e decisão 15).
      await page.goto(`/calendario?view=agenda&data=${occurrence}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      const bill = page.getByRole('button', {
        name: new RegExp(`^dia inteiro, ${escapeRegExp(description)}, conta$`, 'u'),
      });
      await expect(bill).toBeVisible();
      // O item leva à recorrência, onde o pagamento é conferido.
      await page.getByRole('button', { name: `Pagar ${description}` }).click();
      await expect(page).toHaveURL(/\/financas\/recorrencias\?recorrencia=/u);
      const edit = page.getByRole('dialog', { name: 'Editar recorrência' });
      await expect(edit).toBeVisible();
      await expect(edit.getByLabel('Avisar antes', { exact: true })).toHaveValue('2');

      /*
       * O aviso do sino nasce do horizonte de lembretes (I2), que roda de hora em hora; o app
       * não tem rota para disparar o job e o e2e não pode esperar o dia 3 chegar. O spec cria o
       * lembrete que o horizonte criaria — mesmo título e vínculo com a recorrência — com o
       * `dueAt` já vencido, para o job de 60 s entregar a notificação dentro do teste. A data
       * do aviso (2 dias antes) é do horizonte e tem teste próprio em `reminder-horizon.test.ts`.
       */
      const recurrenceId = await recurrenceIdByDescription(page, description);
      await apiCreate(page, '/api/v1/reminders', {
        title: description,
        dueAt: Date.now() - 60_000,
        entityType: 'finance_recurrence',
        entityId: recurrenceId,
      });

      await expect
        .poll(
          async () => {
            const items = await listNotifications(page, 100);
            return items.some((notification) => notification.title === description);
          },
          { timeout: 120_000, intervals: [1_000] },
        )
        .toBe(true);

      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
      ).toBeVisible();
      await expect(page.getByRole('button', { name: /^Notificações/ })).toHaveAccessibleName(
        /^Notificações, [1-9]\d* não lidas?$/,
      );
      await page.getByRole('button', { name: /^Notificações/ }).click();
      const popover = page.getByRole('dialog');
      await expect(popover.getByRole('heading', { name: 'Notificações' })).toBeVisible();
      await expect(popover.getByText(description)).toBeVisible();
    });

    test('confirma um pagamento previsto e desfaz um lançamento', async ({ page }) => {
      /*
       * "Confirmar o pagamento" é o `POST /finance/transactions/:id/clear` sobre um previsto, o
       * mesmo caminho que o "Pagar" da Agenda usa na ocorrência que o job materializa (2.5 e
       * 4.7). O e2e não consegue disparar o job diário de materialização (o app não tem rota, e o
       * cofre só o roda na abertura e a cada 24 h), então o previsto é criado pela tela com data
       * futura — que é o status que o domínio dá a um lançamento agendado (2.3).
       */
      const today = localDayInput();
      const accounts = await ensureAccounts(page, viewport);
      const day = addDays(today, 10);
      const description = unique('Conta de água', viewport);

      const editor = await openQuickForm(page);
      await fillTransaction(editor, {
        amount: '88,20',
        account: accounts.nubank.name,
        category: 'Moradia',
        day,
        description,
      });
      await saveTransaction(page, editor);

      // Data futura nasce prevista (2.3); o filtro do endereço mostra só o dia dela.
      await page.goto(`/financas/lancamentos?from=${day}&to=${day}`);
      const card = transactionCard(page, description);
      await expect(card).toContainText('Previsto');
      await card.getByRole('button', { name: `Confirmar ${description}` }).click();
      await expect(page.getByText('Lançamento confirmado').first()).toBeVisible();
      await expect(card).not.toContainText('Previsto');
      expect((await transactionByDescription(page, description)).status).toBe('cleared');

      // Desfazer a exclusão pelo aviso (QA-5-01, I8).
      await card.getByRole('button', { name: `Apagar ${description}` }).click();
      const confirm = page.getByRole('alertdialog', { name: 'Apagar o lançamento?' });
      await confirm.getByRole('button', { name: 'Apagar lançamento' }).click();
      await expect(page.getByText('Lançamento apagado').first()).toBeVisible();
      await expect(card).toHaveCount(0);

      await page
        .getByRole('button', { name: /^Desfazer/ })
        .first()
        .click();
      await expect(page.getByText('Lançamento restaurado').first()).toBeVisible();
      await expect(card).toBeVisible();
      expect((await transactionByDescription(page, description)).status).toBe('cleared');
    });

    test('define o orçamento, vê a barra e o alerta de 80 %', async ({ page }) => {
      const today = localDayInput();
      const month = monthOf(today);
      const accounts = await ensureAccounts(page, viewport);
      const foodId = await categoryId(page, 'expense', 'Alimentação');

      // Padrão de R$ 800,00 valendo para todo mês a partir do mês corrente (2.6).
      await apiPut(page, `/api/v1/finance/budgets/default/${foodId}`, {
        amountCents: 80_000,
        startMonth: month,
      });

      // O que já foi gasto no mês é global (o outro tamanho de tela também lança): completa o
      // total até 80 % exatos quando ainda não chegou lá.
      const budget = await apiGet(page, `/api/v1/finance/budgets/${month}`);
      const budgetItems = budget['items'];
      if (!isList(budgetItems)) throw new Error('GET /finance/budgets sem lista de itens.');
      let spent = 0;
      for (const item of budgetItems) {
        if (
          isRecord(item) &&
          item['categoryId'] === foodId &&
          typeof item['spentCents'] === 'number'
        ) {
          spent = item['spentCents'];
        }
      }
      const missing = 64_000 - spent;
      if (missing > 0) {
        const editor = await openQuickForm(page);
        await fillTransaction(editor, {
          amount: brlInput(missing),
          account: accounts.nubank.name,
          category: 'Alimentação › Mercado',
          day: today,
          description: unique('Mercado do orçamento', viewport),
        });
        await saveTransaction(page, editor);
      }

      await page.goto('/financas/orcamento');
      await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();
      const row = page
        .getByRole('list', { name: 'Categoria' })
        .getByRole('listitem')
        .filter({ hasText: 'Alimentação' })
        .first();
      await expect(row).toContainText('Entre 80 % e 100 %');
      await expect(row.getByRole('progressbar')).toHaveAttribute(
        'aria-label',
        /^Orçamento de Alimentação: \d+% usado$/u,
      );
      await expect(row).toContainText('% do orçamento');

      // O alerta de 80 % nasce na escrita do lançamento (I10) e fica no sino.
      const notices = await listNotifications(page, 100);
      expect(notices.map((notice) => notice.title)).toContain('Orçamento de Alimentação: 80%');
    });

    test('cria a assinatura Netflix e vê o custo anual', async ({ page }) => {
      const today = localDayInput();
      const accounts = await ensureAccounts(page, viewport);
      const description = unique('Netflix', viewport);

      await page.goto('/financas/recorrencias');
      await page.getByRole('button', { name: 'Nova recorrência' }).click();
      const dialog = page.getByRole('dialog', { name: 'Nova recorrência' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Descrição', { exact: true }).fill(description);
      await dialog.getByLabel('Valor', { exact: true }).fill('39,90');
      await dialog
        .getByLabel('Conta', { exact: true })
        .selectOption({ label: accounts.nubank.name });
      await dialog.getByLabel('Categoria', { exact: true }).selectOption({ label: 'Assinaturas' });
      await dialog.getByLabel('Início', { exact: true }).fill(today);
      await dialog.getByRole('checkbox', { name: 'É assinatura' }).check();
      await dialog.getByRole('button', { name: 'Criar recorrência' }).click();
      await expect(page.getByText('Recorrência criada').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      await page.getByRole('tab', { name: 'Assinaturas' }).click();
      const item = page
        .getByRole('list', { name: 'Assinaturas' })
        .getByRole('listitem')
        .filter({ hasText: description });
      await expect(item).toBeVisible();
      await expect(item).toContainText('Custo mensal');
      await expect(item).toContainText('Custo anual');
      await expect(item).toContainText(brl(47_880));
      await expect(page.getByText('Custo anual total')).toBeVisible();
      await expect(page.getByText(/\d+ assinaturas? ativas?/).first()).toBeVisible();
    });

    test('cria a meta ligada à poupança e o percentual muda com o depósito', async ({ page }) => {
      const today = localDayInput();
      const accounts = await ensureAccounts(page, viewport);
      const title = unique('Reserva de emergência', viewport);

      await page.goto('/metas/metas');
      await expect(page.getByRole('heading', { level: 1, name: 'Metas e Hábitos' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova meta' }).click();
      const dialog = page.getByRole('dialog', { name: 'Nova meta' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Título', { exact: true }).fill(title);
      await dialog.getByLabel('Fonte do progresso', { exact: true }).selectOption('finance');
      await dialog.getByLabel('Valor alvo em reais', { exact: true }).fill('10.000,00');
      await dialog.getByLabel('O que contar', { exact: true }).selectOption('balance');
      await dialog
        .getByRole('checkbox', { name: new RegExp(`^${escapeRegExp(accounts.poupanca.name)}`) })
        .check();
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText('Meta criada').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      const goalId = await goalIdByTitle(page, title);
      await page.goto(`/metas/metas/${goalId}`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page.getByText('Contas da meta')).toBeVisible();
      await expect(page.getByText('0%').first()).toBeVisible();
      await expect(page.getByText(brl(0) + ' de ' + brl(1_000_000))).toBeVisible();

      // O depósito na poupança muda a meta sem tocar nela (I3).
      const editor = await openQuickForm(page);
      await fillTransaction(editor, {
        kind: 'transfer',
        amount: '500,00',
        account: accounts.nubank.name,
        destination: accounts.poupanca.name,
        day: today,
        description: unique('Depósito da reserva', viewport),
      });
      await saveTransaction(page, editor);

      await page.goto(`/metas/metas/${goalId}`);
      await expect(page.getByText(brl(50_000) + ' de ' + brl(1_000_000))).toBeVisible();
      await expect(page.getByText('5%').first()).toBeVisible();
      await expect(page.getByText(accounts.poupanca.name).first()).toBeVisible();
    });

    test('importa OFX e CSV com duplicados detectados e exporta CSV', async ({ page }) => {
      const accounts = await ensureAccounts(page, viewport);

      await page.goto('/financas/importar');
      await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();

      /** Envio do arquivo até a prévia (o mapeamento do CSV pede um passo a mais). */
      const upload = async (file: string, format: 'ofx' | 'csv'): Promise<void> => {
        await page.getByLabel('Conta do extrato').selectOption({ label: accounts.nubank.name });
        await page.getByLabel('Formato do arquivo').selectOption(format);
        const [chooser] = await Promise.all([
          page.waitForEvent('filechooser'),
          page.getByRole('button', { name: 'Escolher arquivo' }).click(),
        ]);
        await chooser.setFiles(file);
        await page.getByRole('button', { name: 'Enviar extrato' }).click();
        if (format === 'csv') {
          await expect(
            page.getByRole('heading', { name: 'Mapeamento', exact: true }),
          ).toBeVisible();
          await page.getByRole('button', { name: 'Continuar para a prévia' }).click();
        }
        await expect(page.getByRole('heading', { name: 'Prévia', exact: true })).toBeVisible();
      };

      /** Escolhe a categoria de todas as linhas marcadas (o servidor exige uma). */
      const chooseCategories = async (): Promise<void> => {
        const selects = page.getByLabel(/^Categoria da linha \d+$/u);
        const count = await selects.count();
        expect(count).toBeGreaterThan(0);
        for (let index = 0; index < count; index += 1) {
          const select = selects.nth(index);
          if (!(await select.isEnabled())) continue;
          // A primeira opção depois do "Sem categoria" é uma categoria do tipo da linha (o
          // seletor só lista receita para receita e despesa para despesa, 2.9).
          await select.selectOption({ index: 1 });
        }
      };

      // OFX: duas linhas novas, categorias escolhidas e confirmação.
      await upload(OFX_FIXTURE, 'ofx');
      await chooseCategories();
      await page.getByRole('button', { name: 'Importar 2 lançamentos' }).click();
      await expect(page.getByRole('heading', { name: 'Importação concluída' })).toBeVisible();
      await expect(
        page.getByText('2 lançamentos importados de extrato-financas.ofx.'),
      ).toBeVisible();
      // O resultado não oferece "importar outro" antes de desfazer; recarregar volta ao envio e
      // é o caminho de quem quer importar um segundo arquivo.
      await page.goto('/financas/importar');

      // De novo: o FITID já importado trava as linhas e nada entra (2.9).
      await upload(OFX_FIXTURE, 'ofx');
      await expect(page.getByText('Já importado', { exact: true })).toHaveCount(2);
      await expect(page.getByRole('button', { name: 'Importar 0 lançamentos' })).toBeDisabled();
      await page.goto('/financas/importar');

      // CSV: mapeamento detectado e uma importação; depois o mesmo dia, valor e descrição
      // aparecem como provável duplicado, desmarcados.
      await upload(CSV_FIXTURE, 'csv');
      await chooseCategories();
      await page.getByRole('button', { name: 'Importar 2 lançamentos' }).click();
      await expect(page.getByRole('heading', { name: 'Importação concluída' })).toBeVisible();
      await expect(
        page.getByText('2 lançamentos importados de extrato-financas.csv.'),
      ).toBeVisible();
      await page.goto('/financas/importar');

      await upload(CSV_FIXTURE, 'csv');
      await expect(page.getByText('Provável duplicado', { exact: true })).toHaveCount(2);
      await expect(page.getByText('2 linhas duplicadas ficaram de fora.')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Importar 0 lançamentos' })).toBeDisabled();

      // Exportar CSV: o arquivo é do servidor, com BOM, ponto e vírgula e vírgula decimal.
      const filters = page.getByRole('group', { name: 'Filtros da exportação' });
      await filters.getByLabel('De').fill('2025-06-01');
      await filters.getByLabel('Até').fill('2025-06-30');
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('link', { name: 'Exportar CSV' }).click(),
      ]);
      const downloaded = await download.path();
      const bytes = readFileSync(downloaded);
      expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const text = bytes.toString('utf8');
      expect(text).toContain(';');
      expect(text).toContain('Feira do bairro');
      expect(text).toContain('Padaria do bairro');
      expect(text).toContain('-32,50');
    });

    test('vê os seis painéis e nenhum erro de console nem de CSP', async ({ page, pageHealth }) => {
      await page.goto('/financas/relatorios');
      await expect(page.getByRole('heading', { level: 1, name: 'Finanças' })).toBeVisible();

      for (const name of [
        'Gastos por categoria',
        'Receita × despesa',
        'Evolução do patrimônio',
        'Projeção do mês',
        'Maiores gastos',
        'Fluxo de caixa futuro',
      ]) {
        const panel = page.getByRole('region', { name, exact: true });
        await expect(panel).toBeVisible();
        await expect(panel.getByRole('button', { name: 'Ver como tabela' })).toBeVisible();
      }

      // Cada painel tem a tabela equivalente (7.2); a de categorias é a que está desenhada.
      const categories = page.getByRole('region', { name: 'Gastos por categoria', exact: true });
      await categories.getByRole('button', { name: 'Ver como tabela' }).click();
      await expect(categories.getByRole('table').first()).toBeVisible();
      await categories.getByRole('button', { name: 'Ver como gráfico' }).click();
      // A tabela equivalente do gráfico sai; a de subcategorias, que é da tela, fica.
      await expect(categories.getByRole('table')).toHaveCount(1);

      expect(pageHealth.cspViolations, 'violação de CSP em Relatórios').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros de console em Relatórios').toEqual([]);
    });
  });
}

// O projeto `mobile` é o último da configuração: os fluxos rodam nele para não mexer no cofre
// que as capturas visuais veem (as baselines de `90` a `95` são do projeto `desktop`).
test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    'os fluxos criam contas, lançamentos, recorrências e metas que mudariam as capturas ' +
      'visuais; a visão de computador roda aqui com viewport próprio.',
  );
});

test.describe('no celular (360 px)', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineFlows('mobile');
});

test.describe('no computador', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  defineFlows('desktop');
});
