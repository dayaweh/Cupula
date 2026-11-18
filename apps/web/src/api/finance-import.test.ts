import { describe, expect, it } from 'vitest';
import { FakeApi } from '../test/fake-api.ts';
import { commitFinanceImport, previewFinanceImport, undoFinanceImport } from './finance-import.ts';
import { isApiError } from './client.ts';

/*
 * Cliente da importação de extrato (contrato da fase 5, seções 2.9 e 6.3).
 *
 * O que está em teste: o envio **multipart** da prévia (conta, formato, mapeamento e arquivo),
 * a leitura de CSV e OFX pelo fake com duplicados, a confirmação do lote e o desfazer dele.
 * O arquivo nunca é lido pelo cliente; as linhas chegam prontas do servidor.
 */

const DAY = '2026-11-05';

const CSV_MAPPING = {
  separator: ';',
  decimal: 'comma',
  dateFormat: 'DD/MM/AAAA',
  headerRows: 1,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
} as const;

const CSV_TEXT = [
  'Data;Descrição;Valor',
  '05/11/2026;Mercado;-45,90',
  '06/11/2026;Salário;1.500,00',
].join('\n');

const OFX_TEXT = [
  '<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>',
  '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261105120000[-3:BRT]<TRNAMT>-45.90<FITID>abc123<NAME>Mercado</STMTTRN>',
  '</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>',
].join('\n');

function failureOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => null,
    (reason: unknown) => reason,
  );
}

describe('prévia da importação: multipart (2.9)', () => {
  it('envia conta, formato, mapeamento e arquivo no FormData', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const file = new File([CSV_TEXT], 'extrato.csv', { type: 'text/csv' });

    const preview = await previewFinanceImport({
      accountId: account.id,
      format: 'csv',
      file,
      mapping: CSV_MAPPING,
    });

    expect(preview.accountId).toBe(account.id);
    expect(preview.format).toBe('csv');
    expect(preview.fileName).toBe('extrato.csv');
    expect(preview.totalRows).toBe(2);
    expect(preview.errorCount).toBe(0);
    expect(preview.rows[0]).toMatchObject({
      line: 2,
      day: DAY,
      description: 'Mercado',
      amountCents: -4_590,
      duplicate: 'none',
    });
    expect(preview.rows[1]?.amountCents).toBe(150_000);

    const call = api.callsTo('POST', '/finance/imports/preview')[0];
    const form = call?.form ?? null;
    expect(form).not.toBeNull();
    expect(form?.get('accountId')).toBe(account.id);
    expect(form?.get('format')).toBe('csv');
    const mappingValue = form?.get('mapping');
    if (typeof mappingValue !== 'string') throw new Error('Mapeamento não foi enviado.');
    expect(JSON.parse(mappingValue)).toEqual(CSV_MAPPING);
    expect(form?.get('file')).toBeInstanceOf(File);
    expect(call?.headers.get('X-Cupula-Request')).toBe('1');
    // O `Content-Type` do multipart tem o boundary; o cliente não o define à mão.
    expect(call?.headers.get('Content-Type')).toBeNull();
    // O mapeamento **não** é gravado na conta pela prévia: como no servidor (2.9), ele só fica
    // salvo no commit do lote. Até lá a conta continua com o mapeamento que tinha.
    expect(api.financeAccounts[0]?.csvMapping).toBeNull();

    await commitFinanceImport({
      previewToken: preview.previewToken,
      rows: [
        { line: 2, include: true },
        { line: 3, include: false },
      ],
    });
    // Confirmado o lote, o mapeamento aplicado fica na conta para o próximo extrato (2.9).
    expect(api.financeAccounts[0]?.csvMapping).toEqual(CSV_MAPPING);
  });

  it('marca como provável duplicado o mesmo dia, valor e descrição', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      day: DAY,
      amountCents: 4_590,
      kind: 'expense',
    });

    const preview = await previewFinanceImport({
      accountId: account.id,
      format: 'csv',
      file: new File([CSV_TEXT], 'extrato.csv', { type: 'text/csv' }),
      mapping: CSV_MAPPING,
    });

    expect(preview.duplicateCount).toBe(1);
    expect(preview.rows[0]?.duplicate).toBe('probable');
    expect(preview.rows[1]?.duplicate).toBe('none');
  });

  it('OFX com o mesmo FITID é duplicado certo (2.9)', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    api.addFinanceTransaction('Mercado', {
      accountId: account.id,
      day: DAY,
      amountCents: 4_590,
      kind: 'expense',
      externalId: 'abc123',
    });

    const preview = await previewFinanceImport({
      accountId: account.id,
      format: 'ofx',
      file: new File([OFX_TEXT], 'extrato.ofx', { type: 'application/x-ofx' }),
    });

    expect(preview.rows[0]?.externalId).toBe('abc123');
    expect(preview.rows[0]?.duplicate).toBe('certain');
    expect(preview.rows[0]?.amountCents).toBe(-4_590);
  });

  it('recusa linha sem data e linha sem valor sem ecoar o conteúdo (6.3)', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const text = ['Data;Descrição;Valor', '31/02/2026;Feira;-10,00', '05/11/2026;Loja;--'].join(
      '\n',
    );

    const preview = await previewFinanceImport({
      accountId: account.id,
      format: 'csv',
      file: new File([text], 'quebrado.csv', { type: 'text/csv' }),
      mapping: CSV_MAPPING,
    });

    expect(preview.errorCount).toBe(2);
    expect(preview.rows[0]?.error).toBe('invalid_date');
    expect(preview.rows[0]?.day).toBeNull();
    expect(preview.rows[1]?.error).toBe('invalid_amount');
    expect(preview.rows[1]?.amountCents).toBeNull();
  });

  it('arquivo que não é do formulário responde 400', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const form = new FormData();
    form.set('accountId', account.id);
    form.set('format', 'csv');
    const response = async (): Promise<Response> =>
      fetch('/api/v1/finance/imports/preview', {
        method: 'POST',
        headers: { 'X-Cupula-Request': '1' },
        body: form,
      });

    const reply = await response();
    expect(reply.status).toBe(400);
  });
});

describe('confirmação e desfazer do lote (2.9 e I8)', () => {
  it('confirma as linhas escolhidas numa transação com import_batch_id', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const category = api.addFinanceCategory('Alimentação', 'expense');
    const preview = await previewFinanceImport({
      accountId: account.id,
      format: 'csv',
      file: new File([CSV_TEXT], 'extrato.csv', { type: 'text/csv' }),
      mapping: CSV_MAPPING,
    });

    const batch = await commitFinanceImport({
      previewToken: preview.previewToken,
      rows: [
        { line: 2, include: true, categoryId: category.id },
        { line: 3, include: false },
      ],
    });

    expect(batch.accountId).toBe(account.id);
    expect(batch.rowCount).toBe(2);
    expect(batch.importedCount).toBe(1);
    expect(batch.duplicateCount).toBe(0);

    const imported = api.financeTransactions.filter(
      (item) => item.importBatchId === batch.id && item.deletedAt === null,
    );
    expect(imported).toHaveLength(1);
    expect(imported[0]?.kind).toBe('expense');
    expect(imported[0]?.amountCents).toBe(4_590);
    expect(imported[0]?.categoryId).toBe(category.id);
    expect(api.callsTo('POST', '/finance/imports/commit')[0]?.headers.get('Content-Type')).toBe(
      'application/json',
    );
  });

  it('desfazer apaga o lote inteiro e devolve a confirmação', async () => {
    const api = new FakeApi().install();
    const account = api.addFinanceAccount('Nubank', 'checking');
    const preview = await previewFinanceImport({
      accountId: account.id,
      format: 'csv',
      file: new File([CSV_TEXT], 'extrato.csv', { type: 'text/csv' }),
      mapping: CSV_MAPPING,
    });
    const batch = await commitFinanceImport({
      previewToken: preview.previewToken,
      rows: [
        { line: 2, include: true },
        { line: 3, include: true },
      ],
    });
    expect(api.financeTransactions.filter((item) => item.importBatchId === batch.id)).toHaveLength(
      2,
    );

    expect(await undoFinanceImport(batch.id)).toEqual({ ok: true });
    expect(
      api.financeTransactions.filter(
        (item) => item.importBatchId === batch.id && item.deletedAt === null,
      ),
    ).toHaveLength(0);
    expect(api.callsTo('DELETE', `/finance/imports/${batch.id}`)).toHaveLength(1);
  });

  it('token de prévia expirado responde 409', async () => {
    new FakeApi().install();
    const error = await failureOf(
      commitFinanceImport({
        previewToken: 'preview_desconhecido_0001', // scan-secrets: allow (token de prévia fictício)
        rows: [{ line: 1, include: true }],
      }),
    );
    expect(isApiError(error) && error.status === 409).toBe(true);
  });
});
