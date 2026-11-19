import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type {
  FinanceCsvMapping,
  FinanceImportCommitRow,
  FinanceImportFormat,
  FinanceImportPreview,
} from '@cupula/contracts';
import { MONEY_MAX_CENTS } from '@cupula/contracts';
import {
  activityLog,
  financeAccounts,
  financeImportBatches,
  financeTransactions,
} from '@cupula/db';
import type { DatabaseHandle, FinanceTransaction as FinanceTransactionRow } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import type { Logger } from '../ctx.ts';
import {
  ConflictError,
  InvalidStateError,
  NotFoundError,
  PayloadTooLargeError,
  ValidationError,
} from '../errors.ts';
import { createRegistry } from '../entities.ts';
import { SUM_OVERFLOW_MESSAGE } from '../finance/money.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createFinanceAccountsService } from './finance-accounts.ts';
import type { FinanceAccountsService } from './finance-accounts.ts';
import { createFinanceCategoriesService } from './finance-categories.ts';
import type { FinanceCategoriesService } from './finance-categories.ts';
import {
  createFinanceImportService,
  FINANCE_IMPORT_BATCH_EDIT_TYPE,
  FINANCE_IMPORT_PREVIEWS_PER_SESSION,
  FINANCE_IMPORT_PREVIEW_TTL_MS,
} from './finance-import.ts';
import type { FinanceImportCtx, FinanceImportService } from './finance-import.ts';
import { createFinanceTransactionsService } from './finance-transactions.ts';
import type { FinanceExpenseChange, FinanceTransactionsService } from './finance-transactions.ts';

/**
 * Importação de extrato (contrato da fase 5, seções 2.9, 4.5, 6.3 e 6.4): CSV e OFX sintéticos
 * ponta a ponta, mapeamento salvo reaproveitado, duplicado certo e provável, categoria
 * sugerida, prévia amarrada ao dono e à sessão, expiração, tetos, entidade não expandida,
 * desfazer do lote e nenhum conteúdo do extrato no log.
 */

const ACCOUNT_OPENING = '2026-01-01';
const FILE_NAME = 'extrato.csv';

interface LogLine {
  readonly level: string;
  readonly message: string;
  readonly fields: Readonly<Record<string, string | number | boolean>>;
}

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: FinanceImportCtx;
let accounts: FinanceAccountsService;
let categories: FinanceCategoriesService;
let transactions: FinanceTransactionsService;
let imports: FinanceImportService;
let activity: ActivityService;
let logs: LogLine[];

beforeEach(async () => {
  env = await openVault();
  handle = await rawHandle(env.dataDir);
  logs = [];
  const capture =
    (level: string): Logger['info'] =>
    (message, fields) => {
      logs.push({ level, message, fields: fields ?? {} });
    };
  const logger: Logger = { info: capture('info'), warn: capture('warn'), error: capture('error') };
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-import-teste')),
    filesKey: Buffer.alloc(32, 41),
    dbKey: Buffer.alloc(32, 42),
    logger,
    now: env.clock.now,
  });
  accounts = createFinanceAccountsService(core);
  categories = createFinanceCategoriesService(core);
  transactions = createFinanceTransactionsService(core);
  imports = createFinanceImportService(core);
  activity = createActivityService(core);
  ctx = { ...env.ctx, sessionId: 'sessao-a' };
  // Semeia a árvore padrão antes dos testes usarem os nomes dela.
  categories.list(env.ctx);
});

afterEach(() => {
  handle.close();
  cleanup();
});

const CSV_SIMPLE = [
  'Data;Descrição;Valor',
  '05/11/2026;Padaria São João;-45,90',
  '06/11/2026;PIX recebido;1.500,00',
  '07/11/2026;Posto Shell;-210,00',
].join('\r\n');

const OFX_SIMPLE = [
  'OFXHEADER:100',
  'DATA:OFXSGML',
  'VERSION:102',
  '',
  '<OFX>',
  '<BANKMSGSRSV1>',
  '<STMTTRNRS>',
  '<STMTRS>',
  '<BANKTRANLIST>',
  '<STMTTRN>',
  '<TRNTYPE>DEBIT',
  '<DTPOSTED>20261105',
  '<TRNAMT>-45.90',
  '<FITID>202611050001',
  '<NAME>Padaria Sao Joao',
  '</STMTTRN>',
  '<STMTTRN>',
  '<TRNTYPE>CREDIT',
  '<DTPOSTED>20261106',
  '<TRNAMT>1500.00',
  '<FITID>202611060002',
  '<NAME>Salario',
  '</STMTTRN>',
  '</BANKTRANLIST>',
  '</STMTRS>',
  '</STMTTRNRS>',
  '</BANKMSGSRSV1>',
  '</OFX>',
].join('\n');

function checking(): { id: string } {
  return accounts.create(env.ctx, {
    name: 'Nubank',
    kind: 'checking',
    openingBalanceCents: 200_000,
    openingDay: ACCOUNT_OPENING,
    color: '#7f94a8',
  });
}

function card(): { id: string } {
  return accounts.create(env.ctx, {
    name: 'Visa',
    kind: 'credit_card',
    openingBalanceCents: 0,
    openingDay: ACCOUNT_OPENING,
    closingDay: 3,
    dueDay: 10,
    creditLimitCents: 500_000,
    color: '#8f9eb0',
  });
}

function categoryOf(name: string, kind: 'income' | 'expense' = 'expense'): { id: string } {
  const found = categories
    .list(env.ctx)
    .items.flatMap((item) => [item, ...item.children])
    .find((item) => item.kind === kind && item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return { id: found.id };
}

function bytesOf(text: string): Uint8Array {
  return new Uint8Array(Buffer.from(text, 'utf8'));
}

function preview(
  accountId: string,
  text: string,
  options: {
    readonly format?: FinanceImportFormat;
    readonly mapping?: FinanceCsvMapping;
    readonly fileName?: string;
    readonly previewCtx?: FinanceImportCtx;
  } = {},
): FinanceImportPreview {
  return imports.preview(options.previewCtx ?? ctx, {
    accountId,
    format: options.format ?? 'csv',
    bytes: bytesOf(text),
    fileName: options.fileName ?? FILE_NAME,
    ...(options.mapping === undefined ? {} : { mapping: options.mapping }),
  });
}

/** Categoria de cada linha pelo sinal do valor, como a tela escolhe (REV-5-03). */
interface CommitCategories {
  readonly income: string;
  readonly expense: string;
}

/** Marca todas as linhas válidas, com a categoria do tipo de cada uma (REV-5-03). */
function commitRows(
  result: FinanceImportPreview,
  categories: CommitCategories,
  include: (row: FinanceImportPreview['rows'][number]) => boolean = () => true,
): FinanceImportCommitRow[] {
  return result.rows.map((row) => ({
    line: row.line,
    include: include(row),
    categoryId: (row.amountCents ?? 0) > 0 ? categories.income : categories.expense,
  }));
}

function batchRows(batchId: string): FinanceTransactionRow[] {
  return core.db
    .select()
    .from(financeTransactions)
    .where(
      and(
        eq(financeTransactions.userId, env.ctx.userId),
        eq(financeTransactions.importBatchId, batchId),
      ),
    )
    .all();
}

function allTransactions(): FinanceTransactionRow[] {
  return core.db
    .select()
    .from(financeTransactions)
    .where(eq(financeTransactions.userId, env.ctx.userId))
    .all();
}

describe('CSV ponta a ponta', () => {
  it('prévia lê, sugere mapeamento e não grava nada; commit grava o lote e os lançamentos', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const result = preview(account.id, CSV_SIMPLE);

    expect(result).toMatchObject({
      accountId: account.id,
      format: 'csv',
      fileName: FILE_NAME,
      totalRows: 3,
      duplicateCount: 0,
      errorCount: 0,
    });
    expect(result.previewToken).toMatch(/^[A-Za-z0-9_-]{16,}$/u);
    // O mapeamento aplicado volta na prévia para a tela oferecer o ajuste (item 3).
    expect(result.mapping).toMatchObject({
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
    });
    expect(result.rows.map((row) => row.line)).toEqual([2, 3, 4]);
    expect(result.rows[0]).toMatchObject({
      day: '2026-11-05',
      description: 'Padaria São João',
      amountCents: -4_590,
      duplicate: 'none',
      error: null,
    });
    // A prévia não grava lançamento nem lote.
    expect(allTransactions()).toHaveLength(0);
    expect(core.db.select().from(financeImportBatches).all()).toHaveLength(0);

    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    expect(batch).toMatchObject({
      accountId: account.id,
      format: 'csv',
      fileName: FILE_NAME,
      rowCount: 3,
      importedCount: 3,
      duplicateCount: 0,
    });

    const rows = batchRows(batch.id);
    expect(rows).toHaveLength(3);
    // Valor sempre positivo; o sinal do extrato virou tipo (2.3).
    expect(rows.map((row) => [row.kind, row.amountCents, row.day, row.status])).toEqual([
      ['expense', 4_590, '2026-11-05', 'cleared'],
      ['income', 150_000, '2026-11-06', 'cleared'],
      ['expense', 21_000, '2026-11-07', 'cleared'],
    ]);
    // A categoria é por linha e precisa casar com o sinal do valor (2.9; REV-5-03).
    expect(rows.map((row) => row.categoryId)).toEqual([mercado.id, salario.id, mercado.id]);
    expect(accounts.get(env.ctx, account.id).balanceCents).toBe(200_000 - 4_590 + 150_000 - 21_000);
  });

  it('grava o mapeamento na conta e o reaproveita na prévia seguinte', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const first = preview(account.id, CSV_SIMPLE);
    imports.commit(ctx, {
      previewToken: first.previewToken,
      rows: commitRows(first, { income: salario.id, expense: mercado.id }),
    });

    const saved = accounts.get(env.ctx, account.id).csvMapping;
    expect(saved).toMatchObject({
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
    });

    // Mesmas duas linhas de dados, agora **sem** cabeçalho: a detecção proporia `headerRows: 0`,
    // mas o mapeamento salvo (1 linha de cabeçalho) pula a primeira linha.
    const withoutHeader = [
      '05/11/2026;Padaria São João;-45,90',
      '06/11/2026;PIX recebido;1.500,00',
    ].join('\n');
    const second = preview(account.id, withoutHeader);
    expect(second.totalRows).toBe(1);
    expect(second.rows[0]).toMatchObject({ line: 2, day: '2026-11-06', amountCents: 150_000 });
  });

  it('mapeamento enviado tem prioridade sobre o salvo', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const first = preview(account.id, CSV_SIMPLE);
    imports.commit(ctx, {
      previewToken: first.previewToken,
      rows: commitRows(first, { income: salario.id, expense: mercado.id }),
    });

    const swapped = ['Data;Valor;Descrição', '05/11/2026;-45,90;Padaria São João'].join('\n');
    const mapping: FinanceCsvMapping = {
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 2,
      amountColumn: 1,
    };
    const result = preview(account.id, swapped, { mapping });
    expect(result.errorCount).toBe(0);
    expect(result.rows[0]).toMatchObject({ description: 'Padaria São João', amountCents: -4_590 });
  });

  it('conta de cartão grava o mês da fatura', () => {
    const visa = card();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const result = preview(
      visa.id,
      ['Data;Descrição;Valor', '05/11/2026;Padaria;-45,90'].join('\n'),
    );
    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    const [row] = batchRows(batch.id);
    // Compra em 05/11 depois do fechamento (dia 3) cai na fatura que fecha em dezembro.
    expect(row?.statementMonth).toBe('2026-12');
  });
});

describe('OFX ponta a ponta', () => {
  it('lê STMTTRN com FITID e grava o external_id', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const result = preview(account.id, OFX_SIMPLE, { format: 'ofx', fileName: 'extrato.ofx' });
    expect(result.totalRows).toBe(2);
    // OFX não tem colunas: a prévia devolve `mapping` nulo, não ausente (item 3).
    expect(result.mapping).toBeNull();
    expect(result.rows[0]).toMatchObject({
      externalId: '202611050001',
      day: '2026-11-05',
      amountCents: -4_590,
      duplicate: 'none',
    });

    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    expect(batch.importedCount).toBe(2);
    expect(batchRows(batch.id).map((row) => row.externalId)).toEqual([
      '202611050001',
      '202611060002',
    ]);
    // O OFX não tem mapeamento de colunas para salvar na conta.
    expect(accounts.get(env.ctx, account.id).csvMapping).toBeNull();
  });

  it('OFX com <!ENTITY não expande a entidade externa', () => {
    const account = checking();
    const text = [
      'OFXHEADER:100',
      '<!DOCTYPE OFX [<!ENTITY xxe SYSTEM "file:///C:/Windows/win.ini">]>',
      '<OFX>',
      '<STMTTRN>',
      '<DTPOSTED>20261105',
      '<TRNAMT>-10.00',
      '<FITID>a1',
      '<NAME>&xxe;</NAME>',
      '</STMTTRN>',
      '</OFX>',
    ].join('\n');
    const result = preview(account.id, text, { format: 'ofx' });
    expect(result.rows[0]?.description).toBe('&xxe;');
    expect(JSON.stringify(result)).not.toContain('win.ini');
  });
});

describe('duplicados', () => {
  it('duplicado certo (FITID) nunca entra, nem marcado', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const first = preview(account.id, OFX_SIMPLE, { format: 'ofx' });
    imports.commit(ctx, {
      previewToken: first.previewToken,
      rows: commitRows(first, { income: salario.id, expense: mercado.id }),
    });

    const second = preview(account.id, OFX_SIMPLE, { format: 'ofx' });
    expect(second.duplicateCount).toBe(2);
    expect(second.rows.every((row) => row.duplicate === 'certain')).toBe(true);

    // Só uma linha nova entra; as duas certas continuam fora, mesmo marcadas.
    const withNew = OFX_SIMPLE.replace(
      '</BANKTRANLIST>',
      [
        '<STMTTRN>',
        '<DTPOSTED>20261107',
        '<TRNAMT>-21.00',
        '<FITID>202611070003',
        '<NAME>Posto Shell',
        '</STMTTRN>',
        '</BANKTRANLIST>',
      ].join('\n'),
    );
    const third = preview(account.id, withNew, { format: 'ofx' });
    const batch = imports.commit(ctx, {
      previewToken: third.previewToken,
      rows: commitRows(third, { income: salario.id, expense: mercado.id }),
    });
    expect(batch.importedCount).toBe(1);
    expect(batch.duplicateCount).toBe(2);
    expect(batchRows(batch.id).map((row) => row.externalId)).toEqual(['202611070003']);
    expect(allTransactions()).toHaveLength(3);
  });

  it('FITID repetido dentro do próprio arquivo entra uma vez', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const text = OFX_SIMPLE.replace('202611060002', '202611050001');
    const result = preview(account.id, text, { format: 'ofx' });
    expect(result.rows.map((row) => row.duplicate)).toEqual(['none', 'certain']);
    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    expect(batch.importedCount).toBe(1);
    expect(batch.duplicateCount).toBe(1);
    expect(allTransactions()).toHaveLength(1);
  });

  it('transferência recebida entra como candidata na conta de destino, com o sinal de entrada', () => {
    const origin = checking();
    const savings = accounts.create(env.ctx, {
      name: 'Poupança',
      kind: 'savings',
      openingBalanceCents: 0,
      openingDay: ACCOUNT_OPENING,
      color: '#7f94a8',
    });
    transactions.create(env.ctx, {
      kind: 'transfer',
      day: '2026-11-10',
      amountCents: 50_000,
      accountId: origin.id,
      transferAccountId: savings.id,
      description: 'Transferência para poupança',
      status: 'cleared',
    });

    // Extrato da conta de destino: a entrada de R$ 500 é a transferência já gravada (2.9).
    const received = preview(
      savings.id,
      ['Data;Descrição;Valor', '10/11/2026;Transferência para poupança;500,00'].join('\n'),
    );
    expect(received.rows.map((row) => row.duplicate)).toEqual(['probable']);
    expect(received.duplicateCount).toBe(1);

    // Saída na conta de origem continua casando pelo valor negativo do extrato.
    const sent = preview(
      origin.id,
      ['Data;Descrição;Valor', '10/11/2026;Transferência para poupança;-500,00'].join('\n'),
    );
    expect(sent.rows.map((row) => row.duplicate)).toEqual(['probable']);

    // O sinal da entrada é positivo: um débito de mesmo dia e descrição não casa.
    const wrongSign = preview(
      savings.id,
      ['Data;Descrição;Valor', '10/11/2026;Transferência para poupança;-500,00'].join('\n'),
    );
    expect(wrongSign.rows.map((row) => row.duplicate)).toEqual(['none']);
  });

  it('duplicado provável só entra quando marcado', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    transactions.create(env.ctx, {
      kind: 'expense',
      day: '2026-11-05',
      amountCents: 4_590,
      accountId: account.id,
      categoryId: mercado.id,
      description: 'Padaria São João',
      status: 'cleared',
    });

    const text = [
      'Data;Descrição;Valor',
      '05/11/2026;PADARIA SAO JOAO;-45,90',
      '07/11/2026;Posto Shell;-210,00',
    ].join('\n');
    const result = preview(account.id, text);
    expect(result.rows.map((row) => row.duplicate)).toEqual(['probable', 'none']);

    // Desmarcado (padrão), o provável fica de fora.
    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(
        result,
        { income: salario.id, expense: mercado.id },
        (row) => row.duplicate === 'none',
      ),
    });
    expect(batch.importedCount).toBe(1);
    expect(batch.duplicateCount).toBe(1);
    expect(allTransactions()).toHaveLength(2);

    // Marcado explicitamente, ele entra, como manda 2.9.
    const again = preview(account.id, text);
    const second = imports.commit(ctx, {
      previewToken: again.previewToken,
      rows: commitRows(again, { income: salario.id, expense: mercado.id }),
    });
    expect(second.importedCount).toBe(2);
    expect(allTransactions()).toHaveLength(4);
  });
});

describe('categoria sugerida e nome do arquivo', () => {
  it('sugere a última categoria da mesma descrição normalizada e usa no commit', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const transporte = categoryOf('Transporte');
    transactions.create(env.ctx, {
      kind: 'expense',
      day: '2026-10-01',
      amountCents: 3_000,
      accountId: account.id,
      categoryId: transporte.id,
      description: 'PADARIA SAO JOAO',
      status: 'cleared',
    });
    transactions.create(env.ctx, {
      kind: 'expense',
      day: '2026-10-20',
      amountCents: 4_500,
      accountId: account.id,
      categoryId: mercado.id,
      description: 'Padaria São João',
      status: 'cleared',
    });

    const result = preview(
      account.id,
      ['Data;Descrição;Valor', '20/11/2026;Padaria São Joao;-45,90'].join('\n'),
    );
    expect(result.rows[0]?.suggestedCategoryId).toBe(mercado.id);

    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: result.rows.map((row) => ({ line: row.line, include: true })),
    });
    expect(batchRows(batch.id)[0]?.categoryId).toBe(mercado.id);
  });

  it('não sugere categoria de outro tipo para a linha', () => {
    const account = checking();
    const salario = categoryOf('Salário', 'income');
    transactions.create(env.ctx, {
      kind: 'income',
      day: '2026-10-05',
      amountCents: 100_000,
      accountId: account.id,
      categoryId: salario.id,
      description: 'Padaria São João',
      status: 'cleared',
    });
    const result = preview(
      account.id,
      ['Data;Descrição;Valor', '20/11/2026;PADARIA SAO JOAO;-45,90'].join('\n'),
    );
    expect(result.rows[0]?.suggestedCategoryId ?? null).toBeNull();
  });

  it('o nome do arquivo perde o caminho e os caracteres de controle', () => {
    const account = checking();
    const result = preview(account.id, CSV_SIMPLE, {
      fileName: 'C:\\Users\\alguem\\Downloads\\extrato\u0000\u0007.csv',
    });
    expect(result.fileName).toBe('extrato.csv');
  });
});

describe('prévia na memória', () => {
  it('prévia de outra sessão ou de outro usuário responde 404', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const categories = { income: salario.id, expense: mercado.id };
    const result = preview(account.id, CSV_SIMPLE);

    const otherSession: FinanceImportCtx = { ...ctx, sessionId: 'sessao-b' };
    expect(() =>
      imports.commit(otherSession, {
        previewToken: result.previewToken,
        rows: commitRows(result, categories),
      }),
    ).toThrow(NotFoundError);

    const otherUser: FinanceImportCtx = { ...ctx, userId: 'outro-usuario' };
    expect(() =>
      imports.commit(otherUser, {
        previewToken: result.previewToken,
        rows: commitRows(result, categories),
      }),
    ).toThrow(NotFoundError);

    // A prévia continua valendo para quem a criou.
    expect(() =>
      imports.commit(ctx, {
        previewToken: result.previewToken,
        rows: commitRows(result, categories),
      }),
    ).not.toThrow();
  });

  it('prévia expirada e token inválido respondem invalid_state', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const result = preview(account.id, CSV_SIMPLE);
    const before = ctx.now();
    env.clock.advance(FINANCE_IMPORT_PREVIEW_TTL_MS + 1);
    expect(ctx.now()).toBe(before + FINANCE_IMPORT_PREVIEW_TTL_MS + 1);
    expect(() =>
      imports.commit(ctx, {
        previewToken: result.previewToken,
        rows: commitRows(result, { income: salario.id, expense: mercado.id }),
      }),
    ).toThrow(InvalidStateError);

    expect(() =>
      imports.commit(ctx, {
        previewToken: 'token-que-nao-existe-123456', // scan-secrets: allow (token fictício de teste)
        rows: [{ line: 2, include: true, categoryId: mercado.id }],
      }),
    ).toThrow(InvalidStateError);
  });

  it('mantém no máximo o teto de prévias por sessão', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const categories = { income: salario.id, expense: mercado.id };
    const previews = Array.from({ length: FINANCE_IMPORT_PREVIEWS_PER_SESSION + 1 }, () =>
      preview(account.id, CSV_SIMPLE),
    );
    const oldest = previews[0];
    const newest = previews.at(-1);
    if (oldest === undefined || newest === undefined) {
      throw new Error('faltou prévia');
    }
    expect(() =>
      imports.commit(ctx, {
        previewToken: oldest.previewToken,
        rows: commitRows(oldest, categories),
      }),
    ).toThrow(InvalidStateError);
    expect(() =>
      imports.commit(ctx, {
        previewToken: newest.previewToken,
        rows: commitRows(newest, categories),
      }),
    ).not.toThrow();
  });
});

describe('tetos e validação', () => {
  it('recusa 6 MB de arquivo sem decodificar (413)', () => {
    const account = checking();
    const big = new Uint8Array(6 * 1024 * 1024).fill(0x61);
    expect(() =>
      imports.preview(ctx, {
        accountId: account.id,
        format: 'csv',
        bytes: big,
        fileName: 'grande.csv',
      }),
    ).toThrow(PayloadTooLargeError);
    expect(allTransactions()).toHaveLength(0);
  });

  it('recusa 10 001 linhas (409)', () => {
    const account = checking();
    const lines = ['Data;Descrição;Valor'];
    for (let index = 0; index < 10_001; index += 1) {
      lines.push(`05/11/2026;Lançamento ${String(index)};-1,00`);
    }
    expect(() => preview(account.id, lines.join('\n'))).toThrow(ConflictError);
  });

  it('recusa linha de outra prévia, conta arquivada e lote sem linha nova', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const result = preview(account.id, CSV_SIMPLE);
    expect(() =>
      imports.commit(ctx, {
        previewToken: result.previewToken,
        rows: [{ line: 99, include: true, categoryId: mercado.id }],
      }),
    ).toThrow(ValidationError);

    accounts.archive(env.ctx, account.id);
    expect(() =>
      imports.commit(ctx, {
        previewToken: result.previewToken,
        rows: commitRows(result, { income: salario.id, expense: mercado.id }),
      }),
    ).toThrow(ConflictError);
    accounts.unarchive(env.ctx, account.id);

    const empty = preview(account.id, CSV_SIMPLE);
    expect(() =>
      imports.commit(ctx, {
        previewToken: empty.previewToken,
        rows: empty.rows.map((row) => ({ line: row.line, include: false })),
      }),
    ).toThrow(ValidationError);
  });

  it('recusa conta arquivada já na prévia, como o commit (REV-5-23)', () => {
    const account = checking();
    accounts.archive(env.ctx, account.id);
    expect(() => preview(account.id, CSV_SIMPLE)).toThrow(ConflictError);
    expect(() => preview(account.id, CSV_SIMPLE)).toThrow(
      'A conta está arquivada. Desarquive antes de importar o extrato.',
    );
    // Nada foi lido nem guardado: a recusa é a primeira coisa da prévia.
    expect(allTransactions()).toHaveLength(0);
  });

  it('exige categoria do mesmo tipo do valor', () => {
    const account = checking();
    const salario = categoryOf('Salário', 'income');
    const result = preview(
      account.id,
      ['Data;Descrição;Valor', '05/11/2026;Padaria;-45,90'].join('\n'),
    );
    expect(() =>
      imports.commit(ctx, {
        previewToken: result.previewToken,
        rows: [{ line: 2, include: true, categoryId: salario.id }],
      }),
    ).toThrow(ValidationError);
  });
});

describe('desfazer', () => {
  it('apaga o lote e os lançamentos e a atividade desfaz de volta', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const result = preview(account.id, CSV_SIMPLE);
    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    expect(allTransactions()).toHaveLength(3);

    imports.undoBatch(env.ctx, batch.id);
    expect(batchRows(batch.id).filter((row) => row.deletedAt === null)).toHaveLength(0);
    expect(
      core.db.select().from(financeImportBatches).where(eq(financeImportBatches.id, batch.id)).get()
        ?.deletedAt,
    ).not.toBeNull();
    expect(accounts.get(env.ctx, account.id).balanceCents).toBe(200_000);

    expect(() => {
      imports.undoBatch(env.ctx, batch.id);
    }).toThrow(NotFoundError);

    // A entrada de Atividades do lote é desfazível e devolve lote e lançamentos.
    const entry = core.db
      .select()
      .from(activityLog)
      .where(
        and(
          eq(activityLog.userId, env.ctx.userId),
          eq(activityLog.entityType, FINANCE_IMPORT_BATCH_EDIT_TYPE),
          eq(activityLog.action, 'delete'),
        ),
      )
      .get();
    if (entry === undefined) {
      throw new Error('faltou a entrada de atividade da importação');
    }
    activity.undo(env.ctx, entry.id);
    expect(batchRows(batch.id).filter((row) => row.deletedAt === null)).toHaveLength(3);
    expect(accounts.get(env.ctx, account.id).balanceCents).toBe(200_000 - 4_590 + 150_000 - 21_000);
  });
});

describe('log', () => {
  it('não registra conteúdo do extrato', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const result = preview(account.id, CSV_SIMPLE);
    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    imports.undoBatch(env.ctx, batch.id);

    const text = JSON.stringify(logs);
    expect(text).not.toContain('Padaria');
    expect(text).not.toContain('PIX recebido');
    expect(text).not.toContain('4590');
    expect(text).not.toContain('2026-11-05');
    expect(text).not.toContain(FILE_NAME);
    // Nenhuma linha de log foi produzida pelo serviço de importação.
    expect(logs).toHaveLength(0);
  });
});

describe('desfazer a exclusão do lote pela atividade', () => {
  it('devolve o lote e os lançamentos com o retrato próprio', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const result = preview(account.id, CSV_SIMPLE);
    const batch = imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    const entry = core.db
      .select()
      .from(activityLog)
      .where(
        and(
          eq(activityLog.userId, env.ctx.userId),
          eq(activityLog.entityType, FINANCE_IMPORT_BATCH_EDIT_TYPE),
          eq(activityLog.action, 'create'),
        ),
      )
      .get();
    if (entry === undefined) {
      throw new Error('faltou a entrada de atividade da importação');
    }
    expect(entry.undoable).toBe(true);
    activity.undo(env.ctx, entry.id);
    expect(allTransactions().filter((row) => row.deletedAt === null)).toHaveLength(0);

    // Desfazer a entrada de exclusão criada pelo desfazer devolve tudo de novo.
    const undoEntry = core.db
      .select()
      .from(activityLog)
      .where(and(eq(activityLog.userId, env.ctx.userId), eq(activityLog.undoOfId, entry.id)))
      .get();
    if (undoEntry === undefined) {
      throw new Error('faltou a entrada do desfazer');
    }
    activity.undo(env.ctx, undoEntry.id);
    expect(allTransactions().filter((row) => row.deletedAt === null)).toHaveLength(3);
    expect(
      core.db.select().from(financeImportBatches).where(eq(financeImportBatches.id, batch.id)).get()
        ?.deletedAt,
    ).toBeNull();
  });
});

describe('alerta de orçamento (REV-5-07)', () => {
  it('chama o gancho uma vez por categoria × mês das despesas, depois da transação', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const calls: { change: FinanceExpenseChange; rowsWritten: number }[] = [];
    imports = createFinanceImportService(core, {
      onExpenseChanged: (_ctx, change) => {
        calls.push({ change, rowsWritten: allTransactions().length });
      },
    });
    const text = [
      'Data;Descrição;Valor',
      '05/11/2026;Padaria;-45,90',
      '06/11/2026;PIX recebido;1.500,00',
      '10/11/2026;Posto Shell;-210,00',
      '05/12/2026;Mercado de dezembro;-100,00',
    ].join('\n');
    const result = preview(account.id, text);
    imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });

    // Duas despesas em novembro valem um aviso só; dezembro é outro par (2.6).
    expect(calls.map((call) => call.change)).toEqual([
      { categoryId: mercado.id, month: '2026-11' },
      { categoryId: mercado.id, month: '2026-12' },
    ]);
    // O gancho roda depois da transação: as quatro linhas já estão gravadas.
    expect(calls.every((call) => call.rowsWritten === 4)).toBe(true);
  });

  it('não chama o gancho quando o lote só tem receita', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    let calls = 0;
    imports = createFinanceImportService(core, {
      onExpenseChanged: () => {
        calls += 1;
      },
    });
    const result = preview(
      account.id,
      ['Data;Descrição;Valor', '06/11/2026;PIX recebido;1.500,00'].join('\n'),
    );
    imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    expect(calls).toBe(0);
  });

  it('usa o mês da fatura para despesa de cartão', () => {
    const visa = card();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    const months: string[] = [];
    imports = createFinanceImportService(core, {
      onExpenseChanged: (_ctx, change) => {
        months.push(change.month);
      },
    });
    const result = preview(
      visa.id,
      ['Data;Descrição;Valor', '05/11/2026;Padaria;-45,90'].join('\n'),
    );
    imports.commit(ctx, {
      previewToken: result.previewToken,
      rows: commitRows(result, { income: salario.id, expense: mercado.id }),
    });
    // Compra em 05/11 depois do fechamento (dia 3) entra na fatura de dezembro (2.4).
    expect(months).toEqual(['2026-12']);
  });
});

describe('conta', () => {
  it('conta de outro dono responde 404 na prévia', () => {
    const account = checking();
    expect(() =>
      preview(account.id, CSV_SIMPLE, { previewCtx: { ...ctx, userId: 'outro' } }),
    ).toThrow(NotFoundError);
    expect(core.db.select().from(financeAccounts).all()).toHaveLength(1);
  });
});

describe('mapeamento salvo (item 2) e soma segura (SEG-5-09)', () => {
  it('recusa na prévia o mapeamento salvo na conta fora do schema', () => {
    const account = checking();
    // JSON estruturalmente aceitável, mas com valor e descrição na mesma coluna: o schema
    // fechado recusa, e a prévia não pode confiar no que veio do banco.
    core.db
      .update(financeAccounts)
      .set({
        csvMapping: {
          separator: ';',
          decimal: 'comma',
          dateFormat: 'DD/MM/AAAA',
          headerRows: 1,
          dateColumn: 0,
          descriptionColumn: 1,
          amountColumn: 1,
        },
      })
      .where(and(eq(financeAccounts.userId, env.ctx.userId), eq(financeAccounts.id, account.id)))
      .run();

    expect(() => preview(account.id, CSV_SIMPLE)).toThrow(ValidationError);
    expect(() => preview(account.id, CSV_SIMPLE)).toThrow(/mapeamento salvo/i);
    // Nada foi gravado e nenhuma prévia ficou viva.
    expect(allTransactions()).toHaveLength(0);
  });

  it('recusa o lote que levaria o saldo da conta acima do inteiro seguro', () => {
    const account = checking();
    const mercado = categoryOf('Mercado');
    const salario = categoryOf('Salário', 'income');
    // O saldo fica exatamente no inteiro seguro: qualquer receita nova estoura. A carga entra
    // de uma vez, como um histórico longo de verdade (SEG-5-09).
    handle.sqlite.pragma('synchronous = OFF');
    const perRow = MONEY_MAX_CENTS;
    const count = Math.floor((Number.MAX_SAFE_INTEGER - 200_000) / perRow);
    const rest = Number.MAX_SAFE_INTEGER - 200_000 - count * perRow;
    const insert = handle.sqlite.prepare(
      `WITH RECURSIVE n(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM n WHERE x < ?)
       INSERT INTO finance_transactions
         (id, user_id, created_at, updated_at, kind, day, amount_cents, account_id, category_id,
          description, status, auto_clear, revision)
       SELECT ? || printf('%06d', x), ?, ?, ?, 'income', '2026-01-02', ?, ?, ?,
              'Carga', 'cleared', 0, 1
         FROM n`,
    );
    const now = env.clock.now();
    insert.run(count, 'seg509-', env.ctx.userId, now, now, perRow, account.id, salario.id);
    if (rest > 0) {
      insert.run(1, 'seg509-rest-', env.ctx.userId, now, now, rest, account.id, salario.id);
    }

    const result = preview(account.id, CSV_SIMPLE);
    expect(result.mapping).toMatchObject({ separator: ';' });
    expect(() =>
      imports.commit(ctx, {
        previewToken: result.previewToken,
        rows: commitRows(result, { income: salario.id, expense: mercado.id }),
      }),
    ).toThrow(SUM_OVERFLOW_MESSAGE);
    // A transação voltou inteira: nenhum lote e nenhum lançamento importado.
    expect(core.db.select().from(financeImportBatches).all()).toHaveLength(0);
    expect(
      core.db
        .select()
        .from(financeTransactions)
        .where(
          and(
            eq(financeTransactions.userId, env.ctx.userId),
            eq(financeTransactions.accountId, account.id),
          ),
        )
        .all()
        .filter((row) => row.importBatchId !== null),
    ).toHaveLength(0);
  });
});
