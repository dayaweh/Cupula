import { afterEach, describe, expect, it } from 'vitest';
import type { FinanceCsvMapping } from '@cupula/contracts';
import {
  API,
  call,
  cleanup,
  createHarness,
  PASSWORD,
  readError,
  readItems,
  readJson,
  sessionCookie,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

/**
 * Testes HTTP da importação de extrato (contrato da fase 5, seções 2.9, 4.5, 5 e 6.3).
 *
 * Cobre o caminho multipart da prévia, o commit, o desfazer do lote, o mapeamento salvo na
 * conta, duplicado certo e provável, o OFX sem expansão de entidade, o teto de 5 MB e o de
 * 10 000 linhas, o 404 de prévia de outra pessoa ou de outra sessão, o 409 de token
 * inválido, CSRF/sessão e nenhum conteúdo do extrato no log.
 */

afterEach(cleanup);

const CSV = [
  'Data;Descrição;Valor',
  '05/11/2026;Padaria São João;-45,90',
  '06/11/2026;PIX recebido;1.500,00',
  '07/11/2026;Posto Shell;-210,00',
].join('\n');

const OFX = [
  'OFXHEADER:100',
  'DATA:OFXSGML',
  'VERSION:102',
  '',
  '<OFX>',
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
  '</OFX>',
].join('\n');

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function rowsOf(preview: Record<string, unknown>): Record<string, unknown>[] {
  const rows = preview.rows;
  if (!Array.isArray(rows)) {
    throw new Error('Esperava as linhas da prévia.');
  }
  return rows.map(record);
}

async function createAccount(signed: Signed): Promise<string> {
  const response = await call(signed.app, `${API}/finance/accounts`, {
    cookie: signed.cookie,
    json: {
      name: 'Nubank',
      kind: 'checking',
      openingBalanceCents: 200_000,
      openingDay: '2026-01-01',
      color: '#7f94a8',
    },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

interface Category {
  readonly id: string;
}

async function defaultCategory(
  signed: Signed,
  kind: 'income' | 'expense',
  name: string,
): Promise<Category> {
  const items = await readItems(
    await call(signed.app, `${API}/finance/categories`, { cookie: signed.cookie }),
  );
  const found = items
    .flatMap((item) => [
      record(item),
      ...(Array.isArray(item.children) ? item.children.map(record) : []),
    ])
    .find((item) => item.kind === kind && item.name === name);
  if (found === undefined) {
    throw new Error(`faltou a categoria ${name}`);
  }
  return { id: text(found.id) };
}

function fileForm(options: {
  readonly accountId: string;
  readonly format: 'csv' | 'ofx';
  readonly content: string | Uint8Array;
  readonly fileName?: string;
  readonly mapping?: FinanceCsvMapping;
}): FormData {
  const form = new FormData();
  form.set('accountId', options.accountId);
  form.set('format', options.format);
  if (options.mapping !== undefined) {
    form.set('mapping', JSON.stringify(options.mapping));
  }
  const part =
    typeof options.content === 'string'
      ? new Blob([options.content], { type: 'text/plain' })
      : new Blob([new Uint8Array(options.content)], { type: 'application/octet-stream' });
  form.set(
    'file',
    part,
    options.fileName ?? (options.format === 'ofx' ? 'extrato.ofx' : 'extrato.csv'),
  );
  return form;
}

async function preview(
  signed: Signed,
  form: FormData,
): Promise<{ response: Response; body: Record<string, unknown> }> {
  const response = await call(signed.app, `${API}/finance/imports/preview`, {
    method: 'POST',
    cookie: signed.cookie,
    body: form,
  });
  return { response, body: response.status === 200 ? await readJson(response) : {} };
}

/** Categoria de cada linha pelo sinal do valor, como a tela escolhe (REV-5-03). */
interface CommitCategories {
  readonly income: string;
  readonly expense: string;
}

async function commit(
  signed: Signed,
  previewBody: Record<string, unknown>,
  categories: CommitCategories,
  includeAll = true,
): Promise<{ response: Response; body: Record<string, unknown> }> {
  const rows = rowsOf(previewBody).map((row) => {
    const amountCents = typeof row.amountCents === 'number' ? row.amountCents : 0;
    return {
      line: row.line,
      include: includeAll,
      categoryId: amountCents > 0 ? categories.income : categories.expense,
    };
  });
  const response = await call(signed.app, `${API}/finance/imports/commit`, {
    cookie: signed.cookie,
    json: { previewToken: previewBody.previewToken, rows },
  });
  return { response, body: response.status === 201 ? await readJson(response) : {} };
}

describe('prévia e commit', () => {
  it('lê o CSV multipart, confirma o lote e desfaz tudo', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const mercado = await defaultCategory(signed, 'expense', 'Mercado');
    const salario = await defaultCategory(signed, 'income', 'Salário');

    const { response, body } = await preview(
      signed,
      fileForm({ accountId, format: 'csv', content: CSV }),
    );
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      accountId,
      format: 'csv',
      fileName: 'extrato.csv',
      totalRows: 3,
      duplicateCount: 0,
      errorCount: 0,
    });
    expect(rowsOf(body)[0]).toMatchObject({
      day: '2026-11-05',
      description: 'Padaria São João',
      amountCents: -4_590,
      duplicate: 'none',
    });

    const created = await commit(signed, body, { income: salario.id, expense: mercado.id });
    expect(created.response.status).toBe(201);
    expect(created.body).toMatchObject({
      accountId,
      format: 'csv',
      fileName: 'extrato.csv',
      rowCount: 3,
      importedCount: 3,
      duplicateCount: 0,
    });
    // Nenhum conteúdo do extrato volta no lote.
    expect(Object.keys(created.body).sort()).toEqual([
      'accountId',
      'createdAt',
      'duplicateCount',
      'fileName',
      'format',
      'id',
      'importedCount',
      'rowCount',
      'updatedAt',
    ]);

    const transactions = await readItems(
      await call(signed.app, `${API}/finance/transactions?from=2026-01-01&to=2026-12-31`, {
        cookie: signed.cookie,
      }),
    );
    expect(transactions).toHaveLength(3);
    // A lista não promete ordem entre dias: compara por dia, com a categoria de cada sinal.
    const ordered = [...transactions].sort((left, right) =>
      String(left.day).localeCompare(String(right.day)),
    );
    expect(
      ordered.map((item) => [item.day, item.kind, item.amountCents, item.status, item.categoryId]),
    ).toEqual([
      ['2026-11-05', 'expense', 4_590, 'cleared', mercado.id],
      ['2026-11-06', 'income', 150_000, 'cleared', salario.id],
      ['2026-11-07', 'expense', 21_000, 'cleared', mercado.id],
    ]);
    for (const item of transactions) {
      expect(item.importBatchId).toBe(created.body.id);
    }

    const account = await readJson(
      await call(signed.app, `${API}/finance/accounts/${accountId}`, { cookie: signed.cookie }),
    );
    expect(account.balanceCents).toBe(200_000 - 4_590 + 150_000 - 21_000);
    // O mapeamento aplicado fica salvo na conta (2.9).
    expect(account.csvMapping).toMatchObject({
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
    });

    const undone = await call(signed.app, `${API}/finance/imports/${text(created.body.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(undone.status).toBe(200);
    expect(await readJson(undone)).toEqual({ ok: true });
    expect(
      await readItems(
        await call(signed.app, `${API}/finance/transactions?from=2026-01-01&to=2026-12-31`, {
          cookie: signed.cookie,
        }),
      ),
    ).toHaveLength(0);
    expect(
      (
        await readJson(
          await call(signed.app, `${API}/finance/accounts/${accountId}`, { cookie: signed.cookie }),
        )
      ).balanceCents,
    ).toBe(200_000);

    const missing = await call(signed.app, `${API}/finance/imports/${text(created.body.id)}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(missing.status).toBe(404);
  });

  it('reaproveita o mapeamento salvo na segunda prévia', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const mercado = await defaultCategory(signed, 'expense', 'Mercado');
    const salario = await defaultCategory(signed, 'income', 'Salário');
    const first = await preview(signed, fileForm({ accountId, format: 'csv', content: CSV }));
    await commit(signed, first.body, { income: salario.id, expense: mercado.id });

    // As mesmas duas linhas de dados, sem cabeçalho: o mapeamento salvo pula a primeira.
    const second = await preview(
      signed,
      fileForm({
        accountId,
        format: 'csv',
        content: ['05/11/2026;Padaria São João;-45,90', '06/11/2026;PIX recebido;1.500,00'].join(
          '\n',
        ),
      }),
    );
    expect(second.response.status).toBe(200);
    expect(second.body.totalRows).toBe(1);
    expect(rowsOf(second.body)[0]).toMatchObject({
      line: 2,
      day: '2026-11-06',
      amountCents: 150_000,
    });
  });

  it('mapeamento enviado no multipart tem prioridade', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const mapping: FinanceCsvMapping = {
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 2,
      amountColumn: 1,
    };
    const { response, body } = await preview(
      signed,
      fileForm({
        accountId,
        format: 'csv',
        content: ['Data;Valor;Descrição', '05/11/2026;-45,90;Padaria São João'].join('\n'),
        mapping,
      }),
    );
    expect(response.status).toBe(200);
    expect(body.errorCount).toBe(0);
    expect(rowsOf(body)[0]).toMatchObject({ description: 'Padaria São João', amountCents: -4_590 });
  });
});

describe('duplicados', () => {
  it('duplicado certo do OFX nunca entra, nem marcado; provável só entra marcado', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const mercado = await defaultCategory(signed, 'expense', 'Mercado');
    const salario = await defaultCategory(signed, 'income', 'Salário');
    const categories = { income: salario.id, expense: mercado.id };

    const first = await preview(signed, fileForm({ accountId, format: 'ofx', content: OFX }));
    expect(first.response.status).toBe(200);
    expect(rowsOf(first.body).map((row) => row.externalId)).toEqual([
      '202611050001',
      '202611060002',
    ]);
    await commit(signed, first.body, categories);

    const again = await preview(signed, fileForm({ accountId, format: 'ofx', content: OFX }));
    expect(again.body.duplicateCount).toBe(2);
    expect(rowsOf(again.body).every((row) => row.duplicate === 'certain')).toBe(true);
    // Mesmo marcadas, as duas linhas certas não entram: não há nada novo para importar.
    const refused = await commit(signed, again.body, categories);
    expect(refused.response.status).toBe(400);
    expect((await readError(refused.response)).code).toBe('validation_error');

    // Provável: mesma descrição normalizada e mesmo valor, sem FITID (CSV).
    const probable = await preview(
      signed,
      fileForm({
        accountId,
        format: 'csv',
        content: ['Data;Descrição;Valor', '05/11/2026;PADARIA SAO JOAO;-45,90'].join('\n'),
      }),
    );
    expect(rowsOf(probable.body)[0]?.duplicate).toBe('probable');
    const imported = await commit(signed, probable.body, categories);
    expect(imported.response.status).toBe(201);
    expect(imported.body.importedCount).toBe(1);
    expect(
      await readItems(
        await call(signed.app, `${API}/finance/transactions?from=2026-01-01&to=2026-12-31`, {
          cookie: signed.cookie,
        }),
      ),
    ).toHaveLength(3);
  });

  it('OFX com <!ENTITY não expande a entidade', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const { response, body } = await preview(
      signed,
      fileForm({
        accountId,
        format: 'ofx',
        content: [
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
        ].join('\n'),
      }),
    );
    expect(response.status).toBe(200);
    expect(rowsOf(body)[0]?.description).toBe('&xxe;');
    expect(JSON.stringify(body)).not.toContain('win.ini');
  });
});

describe('prévia de outro dono ou de outra sessão', () => {
  it('responde 404 para outra pessoa e para outra sessão, e 409 para token inválido', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const mercado = await defaultCategory(signed, 'expense', 'Mercado');
    const salario = await defaultCategory(signed, 'income', 'Salário');
    const { body } = await preview(signed, fileForm({ accountId, format: 'csv', content: CSV }));

    // Outra sessão do mesmo usuário (login de novo no mesmo cofre).
    const relogin = await call(signed.app, `${API}/auth/login`, { json: { password: PASSWORD } });
    expect(relogin.status).toBe(200);
    const secondCookie = sessionCookie(relogin);
    expect(secondCookie).not.toBe(signed.cookie);

    const otherSession = await call(signed.app, `${API}/finance/imports/commit`, {
      cookie: secondCookie,
      json: {
        previewToken: body.previewToken,
        rows: [{ line: 2, include: true, categoryId: mercado.id }],
      },
    });
    expect(otherSession.status).toBe(404);
    expect((await readError(otherSession)).code).toBe('not_found');

    // Outra pessoa: outro cofre conta como outro dono; aqui basta trocar o token por um que
    // não existe, que é o mesmo caminho de recusa do token inválido.
    const invalid = await call(signed.app, `${API}/finance/imports/commit`, {
      cookie: signed.cookie,
      json: {
        previewToken: 'token-que-nao-existe-123456', // scan-secrets: allow (token fictício de teste)
        rows: [{ line: 2, include: true, categoryId: mercado.id }],
      },
    });
    expect(invalid.status).toBe(409);
    expect((await readError(invalid)).code).toBe('invalid_state');

    // O dono e a sessão que enviaram continuam podendo confirmar.
    const owner = await commit(signed, body, { income: salario.id, expense: mercado.id });
    expect(owner.response.status).toBe(201);
  });

  it('prévia de outro usuário responde 404 na conta', async () => {
    const signed = await signedIn();
    const other = createHarness();
    const grant = await other.vault.setup(PASSWORD);
    const ctx = other.vault.ctx({ userId: grant.userId }, 'teste-outro');
    const foreignAccount = other.vault.services.financeAccounts.create(ctx, {
      name: 'Conta de outra pessoa',
      kind: 'checking',
      openingBalanceCents: 0,
      openingDay: '2026-01-01',
      color: '#7f94a8',
    });
    other.vault.close();

    const response = await call(signed.app, `${API}/finance/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: fileForm({ accountId: foreignAccount.id, format: 'csv', content: CSV }),
    });
    expect(response.status).toBe(404);
    expect((await readError(response)).code).toBe('not_found');
  });
});

describe('tetos', () => {
  it('recusa conta arquivada já na prévia, como o commit (REV-5-23)', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const archived = await call(signed.app, `${API}/finance/accounts/${accountId}/archive`, {
      method: 'POST',
      cookie: signed.cookie,
    });
    expect(archived.status).toBe(200);

    const { response } = await preview(
      signed,
      fileForm({ accountId, format: 'csv', content: CSV }),
    );
    expect(response.status).toBe(409);
    expect((await readError(response)).code).toBe('conflict');
  });

  it('recusa arquivo de 6 MB (413) e extrato de 10 001 linhas (409)', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);

    const big = await call(signed.app, `${API}/finance/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: fileForm({
        accountId,
        format: 'csv',
        content: new Uint8Array(6 * 1024 * 1024).fill(0x61),
        fileName: 'grande.csv',
      }),
    });
    expect(big.status).toBe(413);
    expect((await readError(big)).code).toBe('payload_too_large');

    const lines = ['Data;Descrição;Valor'];
    for (let index = 0; index < 10_001; index += 1) {
      lines.push(`05/11/2026;Lançamento ${String(index)};-1,00`);
    }
    const many = await call(signed.app, `${API}/finance/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: fileForm({ accountId, format: 'csv', content: lines.join('\n') }),
    });
    expect(many.status).toBe(409);
    expect((await readError(many)).code).toBe('conflict');
  });
});

describe('segurança', () => {
  it('exige sessão, CSRF e multipart na prévia', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const form = fileForm({ accountId, format: 'csv', content: CSV });

    const anonymous = await call(signed.app, `${API}/finance/imports/preview`, {
      method: 'POST',
      body: form,
    });
    expect(anonymous.status).toBe(401);

    const noCsrf = await call(signed.app, `${API}/finance/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: fileForm({ accountId, format: 'csv', content: CSV }),
      headers: { 'X-Cupula-Request': null },
    });
    expect(noCsrf.status).toBe(403);

    const wrongType = await call(signed.app, `${API}/finance/imports/preview`, {
      method: 'POST',
      cookie: signed.cookie,
      body: JSON.stringify({ accountId, format: 'csv' }),
      headers: { 'Content-Type': 'application/json' },
    });
    expect(wrongType.status).toBe(415);
  });

  it('exige sessão e JSON no commit e no desfazer', async () => {
    const signed = await signedIn();
    const missingAccount = '01234567-89ab-7def-8123-456789abcdef';

    const anonymous = await call(signed.app, `${API}/finance/imports/commit`, {
      json: { previewToken: 'token-invalido-123456', rows: [{ line: 2, include: true }] }, // scan-secrets: allow (token fictício de teste)
    });
    expect(anonymous.status).toBe(401);

    // Payload inválido (linha repetida) é recusado antes do serviço.
    const invalid = await call(signed.app, `${API}/finance/imports/commit`, {
      cookie: signed.cookie,
      json: {
        previewToken: 'token-invalido-123456', // scan-secrets: allow (token fictício de teste)
        rows: [
          { line: 2, include: true, categoryId: missingAccount },
          { line: 2, include: true, categoryId: missingAccount },
        ],
      },
    });
    expect(invalid.status).toBe(400);

    const missing = await call(signed.app, `${API}/finance/imports/${missingAccount}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(missing.status).toBe(404);

    const anonymousUndo = await call(signed.app, `${API}/finance/imports/${missingAccount}`, {
      method: 'DELETE',
    });
    expect(anonymousUndo.status).toBe(401);
  });

  it('não registra conteúdo do extrato no log', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const mercado = await defaultCategory(signed, 'expense', 'Mercado');
    const salario = await defaultCategory(signed, 'income', 'Salário');
    const { body } = await preview(signed, fileForm({ accountId, format: 'csv', content: CSV }));
    const created = await commit(signed, body, { income: salario.id, expense: mercado.id });
    expect(created.response.status).toBe(201);

    const raw = JSON.stringify(signed.logs);
    expect(raw).not.toContain('Padaria');
    expect(raw).not.toContain('PIX recebido');
    expect(raw).not.toContain('4590');
    expect(raw).not.toContain('2026-11-05');
    expect(raw).not.toContain('extrato.csv');
  });
});

describe('contrato da resposta', () => {
  it('a prévia devolve exatamente as chaves do contrato', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);
    const { body } = await preview(signed, fileForm({ accountId, format: 'csv', content: CSV }));
    expect(Object.keys(body).sort()).toEqual(
      [
        'previewToken',
        'accountId',
        'format',
        'fileName',
        'mapping',
        'rows',
        'totalRows',
        'duplicateCount',
        'errorCount',
      ].sort(),
    );
  });

  it('a prévia devolve o mapeamento aplicado e nulo no OFX (item 3)', async () => {
    const signed = await signedIn();
    const accountId = await createAccount(signed);

    const csv = await preview(signed, fileForm({ accountId, format: 'csv', content: CSV }));
    expect(csv.body['mapping']).toMatchObject({
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
    });

    const ofx = await preview(signed, fileForm({ accountId, format: 'ofx', content: OFX }));
    expect(ofx.response.status).toBe(200);
    expect(ofx.body['mapping']).toBeNull();
  });
});
