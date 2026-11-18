import { describe, expect, it } from 'vitest';
import { ImportFileError } from './decode.ts';
import { parseOfx } from './ofx.ts';

/**
 * Tabela de casos do leitor OFX (contrato da fase 5, 2.9 e 6.3): SGML 1.x, XML 2.x,
 * `DTPOSTED` com hora e fuso, entidades, DTD ignorada e teto de linhas.
 */

const SGML = [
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
  '<DTPOSTED>20260115',
  '<TRNAMT>-45.90',
  '<FITID>202601150001',
  '<NAME>MERCADO CENTRAL',
  '<MEMO>Compra no débito',
  '</STMTTRN>',
  '<STMTTRN>',
  '<TRNTYPE>CREDIT',
  '<DTPOSTED>20260116',
  '<TRNAMT>1500.00',
  '<FITID>202601160002',
  '<NAME>SALARIO',
  '</STMTTRN>',
  '</BANKTRANLIST>',
  '</STMTRS>',
  '</STMTTRNRS>',
  '</BANKMSGSRSV1>',
  '</OFX>',
].join('\n');

function xmlTransaction(fields: Readonly<Record<string, string>>): string {
  const body = Object.entries(fields)
    .map(([name, value]) => `      <${name}>${value}</${name}>`)
    .join('\n');
  return `    <STMTTRN>\n${body}\n    </STMTTRN>`;
}

const VALID_FIELDS: Readonly<Record<string, string>> = {
  TRNTYPE: 'DEBIT',
  DTPOSTED: '20260115',
  TRNAMT: '-45.90',
  FITID: 'X1',
  NAME: 'MERCADO',
  MEMO: 'Compra',
};

function xmlFile(transaction: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<OFX>',
    '  <BANKMSGSRSV1>',
    '    <STMTTRNRS>',
    '      <STMTRS>',
    '        <BANKTRANLIST>',
    transaction,
    '        </BANKTRANLIST>',
    '      </STMTRS>',
    '    </STMTTRNRS>',
    '  </BANKMSGSRSV1>',
    '</OFX>',
  ].join('\n');
}

function lineOf(text: string, tag: string): number {
  return text.split('\n').indexOf(tag) + 1;
}

function expectTooManyRows(run: () => unknown): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ImportFileError);
    if (error instanceof ImportFileError) {
      expect(error.reason).toBe('too_many_rows');
      return;
    }
  }
  throw new Error('Era esperado ImportFileError de linhas demais.');
}

describe('importação OFX: leitura', () => {
  it('lê OFX 1.x (SGML) com as duas transações', () => {
    const rows = parseOfx(SGML);
    expect(rows).toEqual([
      {
        line: lineOf(SGML, '<STMTTRN>'),
        day: '2026-01-15',
        description: 'MERCADO CENTRAL',
        amountCents: -4_590,
        externalId: '202601150001',
        error: null,
      },
      {
        line: lineOf(SGML, '<STMTTRN>') + 8,
        day: '2026-01-16',
        description: 'SALARIO',
        amountCents: 150_000,
        externalId: '202601160002',
        error: null,
      },
    ]);
  });

  it('lê OFX 2.x (XML) com fechamento de tags e hora com fuso', () => {
    const text = xmlFile(
      xmlTransaction({
        TRNTYPE: 'DEBIT',
        DTPOSTED: '20260115120000.000[-3:BRT]',
        TRNAMT: '-45.90',
        FITID: 'X1',
        NAME: 'MERCADO &amp; CIA',
        MEMO: 'Compra',
      }),
    );
    const rows = parseOfx(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.day).toBe('2026-01-15');
    expect(rows[0]?.description).toBe('MERCADO & CIA');
    expect(rows[0]?.amountCents).toBe(-4_590);
    expect(rows[0]?.externalId).toBe('X1');
    expect(rows[0]?.line).toBe(lineOf(text, '    <STMTTRN>'));
  });

  it('encerra SGML sem </STMTTRN> na transação seguinte', () => {
    const text = [
      '<OFX>',
      '<STMTTRN>',
      '<DTPOSTED>20260115',
      '<TRNAMT>-1.00',
      '<NAME>UM',
      '<STMTTRN>',
      '<DTPOSTED>20260116',
      '<TRNAMT>2.00',
      '<NAME>DOIS',
      '</OFX>',
    ].join('\n');
    const rows = parseOfx(text);
    expect(rows.map((row) => row.description)).toEqual(['UM', 'DOIS']);
    expect(rows.map((row) => row.amountCents)).toEqual([-100, 200]);
  });

  it('usa MEMO quando NAME não vem', () => {
    const rows = parseOfx(
      xmlFile(
        xmlTransaction({
          DTPOSTED: '20260115',
          TRNAMT: '-10.00',
          MEMO: 'PIX enviado',
        }),
      ),
    );
    expect(rows[0]?.description).toBe('PIX enviado');
    expect(rows[0]?.externalId).toBeNull();
  });

  it('não devolve transação quando o arquivo não tem STMTTRN', () => {
    expect(parseOfx('<OFX><SIGNONMSGSRSV1></SIGNONMSGSRSV1></OFX>')).toEqual([]);
  });
});

describe('importação OFX: DTD, entidade e comentário', () => {
  it('ignora DOCTYPE e ENTITY sem expandir entidade', () => {
    const text = [
      '<!DOCTYPE OFX [',
      '  <!ENTITY xxe SYSTEM "file:///etc/passwd">',
      ']>',
      '<OFX>',
      xmlTransaction({
        DTPOSTED: '20260115',
        TRNAMT: '-10.00',
        FITID: 'X9',
        NAME: '&xxe; &amp; seguro',
      }),
      '</OFX>',
    ].join('\n');
    const rows = parseOfx(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.description).toBe('&xxe; & seguro');
    expect(rows[0]?.description).not.toContain('root:');
  });

  it('expande só as cinco entidades do XML e uma vez só', () => {
    const rows = parseOfx(
      xmlFile(
        xmlTransaction({
          DTPOSTED: '20260115',
          TRNAMT: '-10.00',
          NAME: '&lt;A&gt; &amp;lt; &quot;x&quot; &apos;y&apos; &#60;',
        }),
      ),
    );
    expect(rows[0]?.description).toBe('<A> &lt; "x" \'y\' &#60;');
  });

  it('ignora transação falsa dentro de comentário e de instrução', () => {
    const text = [
      '<?OFX OFXHEADER="200"?>',
      '<!-- <STMTTRN><DTPOSTED>20260115<TRNAMT>-99.00<NAME>FALSO</STMTTRN> -->',
      '<OFX>',
      xmlTransaction({
        DTPOSTED: '20260116',
        TRNAMT: '-10.00',
        NAME: 'VERDADEIRO',
      }),
      '</OFX>',
    ].join('\n');
    const rows = parseOfx(text);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.description).toBe('VERDADEIRO');
  });
});

describe('importação OFX: campos e erros por linha', () => {
  const dates: readonly {
    readonly name: string;
    readonly value: string;
    readonly expected: string | null;
  }[] = [
    { name: 'só o dia', value: '20260115', expected: '2026-01-15' },
    { name: 'com hora', value: '20260115120000', expected: '2026-01-15' },
    {
      name: 'com milissegundos e fuso',
      value: '20260115120000.000[-3:BRT]',
      expected: '2026-01-15',
    },
    { name: 'dia impossível', value: '20260231', expected: null },
    { name: 'mês impossível', value: '20261301', expected: null },
    { name: 'texto', value: 'ontem', expected: null },
  ];

  it.each(dates)('DTPOSTED $name', ({ value, expected }) => {
    const rows = parseOfx(xmlFile(xmlTransaction({ ...VALID_FIELDS, DTPOSTED: value })));
    expect(rows[0]?.day).toBe(expected);
    if (expected === null) {
      expect(rows[0]?.error).toBe('invalid_date');
      expect(rows[0]?.description).toBeNull();
      expect(rows[0]?.amountCents).toBeNull();
      expect(rows[0]?.externalId).toBe('X1');
    }
  });

  const amounts: readonly {
    readonly name: string;
    readonly value: string;
    readonly expected: number | null;
  }[] = [
    { name: 'duas casas', value: '-45.90', expected: -4_590 },
    { name: 'uma casa', value: '-45.9', expected: -4_590 },
    { name: 'zeros extras', value: '-45.9000', expected: -4_590 },
    { name: 'positivo com sinal', value: '+7.25', expected: 725 },
    { name: 'fração significativa além de centavos', value: '-45.999', expected: null },
    { name: 'texto', value: 'abc', expected: null },
    { name: 'zero', value: '0.00', expected: null },
  ];

  it.each(amounts)('TRNAMT $name', ({ value, expected }) => {
    const rows = parseOfx(xmlFile(xmlTransaction({ ...VALID_FIELDS, TRNAMT: value })));
    expect(rows[0]?.amountCents).toBe(expected);
    if (expected === null) {
      expect(rows[0]?.error).toBe('invalid_amount');
    }
  });

  it('recusa transação sem NAME nem MEMO', () => {
    const rows = parseOfx(xmlFile(xmlTransaction({ DTPOSTED: '20260115', TRNAMT: '-10.00' })));
    expect(rows[0]?.error).toBe('missing_description');
  });

  it('corta FITID e descrição nos tetos do contrato', () => {
    const rows = parseOfx(
      xmlFile(
        xmlTransaction({
          DTPOSTED: '20260115',
          TRNAMT: '-10.00',
          FITID: 'F'.repeat(300),
          NAME: 'N'.repeat(300),
        }),
      ),
    );
    expect(rows[0]?.externalId).toHaveLength(200);
    expect(rows[0]?.description).toHaveLength(200);
  });
});

describe('importação OFX: teto de linhas', () => {
  it('recusa acima de 10 000 transações', () => {
    const parts = ['<OFX>', '<BANKTRANLIST>'];
    for (let index = 0; index <= 10_000; index += 1) {
      parts.push(xmlTransaction({ ...VALID_FIELDS, FITID: `X${String(index)}` }));
    }
    parts.push('</BANKTRANLIST>', '</OFX>');
    expectTooManyRows(() => parseOfx(parts.join('\n')));
  });
});
