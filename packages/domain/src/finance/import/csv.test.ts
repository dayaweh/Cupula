import type { FinanceCsvMapping } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import {
  applyMapping,
  CSV_MAX_DATA_ROWS,
  detectDecimal,
  detectMapping,
  detectSeparator,
  parseCsv,
} from './csv.ts';
import { decodeImportText, ImportFileError } from './decode.ts';

/**
 * Tabela de casos do leitor CSV e do mapeamento (contrato da fase 5, 2.9 e 6.3): separador,
 * decimal, aspas, quebra de linha em campo, débito/crédito, datas, erros por linha e tetos.
 */

function lines(...value: readonly string[]): string {
  return value.join('\r\n');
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

describe('importação CSV: leitura e detecção de formato', () => {
  it('lê CSV com ponto e vírgula e vírgula decimal', () => {
    const parsed = parseCsv(
      lines('Data;Descrição;Valor', '15/01/2026;Mercado;-45,90', '16/01/2026;Salário;1.500,00'),
    );
    expect(parsed.separator).toBe(';');
    expect(parsed.decimal).toBe('comma');
    expect(parsed.records).toHaveLength(3);
    expect(parsed.records[0]?.cells).toEqual(['Data', 'Descrição', 'Valor']);
    expect(parsed.records[1]?.line).toBe(2);
  });

  it('detecta tab como separador', () => {
    const text = lines('Data\tDescrição\tValor', '15/01/2026\tMercado\t-45,90');
    expect(detectSeparator(text)).toBe('\t');
    expect(parseCsv(text).separator).toBe('\t');
  });

  it('ignora separador dentro de aspas na detecção', () => {
    const text = lines('Data,Descrição,Valor', '2026-01-15,"Mercado; Centro; fim",-45.90');
    expect(detectSeparator(text)).toBe(',');
  });

  it('usa vírgula quando não há separador nenhum', () => {
    expect(detectSeparator('linha única sem separador')).toBe(',');
  });

  it('detecta decimal vírgula e decimal ponto', () => {
    const comma = parseCsv(lines('Data;Descrição;Valor', '15/01/2026;Mercado;1.500,00'));
    expect(comma.decimal).toBe('comma');

    const dot = parseCsv(lines('Data;Descrição;Valor', '15/01/2026;Mercado;1,500.00'));
    expect(dot.decimal).toBe('dot');

    const commaSeparator = parseCsv(lines('Data,Descrição,Valor', '2026-01-15,Mercado,-45.90'));
    expect(commaSeparator.separator).toBe(',');
    expect(commaSeparator.decimal).toBe('dot');
  });

  it('detecta decimal com a função isolada', () => {
    const parsed = parseCsv(lines('Data;Valor', '15/01/2026;-45,90'));
    expect(detectDecimal(parsed.records)).toBe('comma');
    expect(detectDecimal([])).toBe('comma');
  });

  it('detecta vírgula decimal em campo com aspas mesmo com vírgula de separador', () => {
    const parsed = parseCsv('Data,Descrição,Valor\n2026-01-15,Mercado,"1.500,00"');
    expect(parsed.separator).toBe(',');
    expect(parsed.decimal).toBe('comma');
  });

  it('lê aspas duplicadas e remove as aspas externas', () => {
    const parsed = parseCsv(lines('Data;Descrição;Valor', '15/01/2026;"Loja ""Centro""";-10,00'));
    expect(parsed.records[1]?.cells[1]).toBe('Loja "Centro"');
  });

  it('lê quebra de linha dentro de aspas e mantém a numeração das linhas', () => {
    const text = lines(
      'Data;Descrição;Valor',
      '15/01/2026;"Mercado; filial',
      'Centro";-10,00',
      '16/01/2026;Padaria;-5,00',
    );
    const parsed = parseCsv(text);
    expect(parsed.records).toHaveLength(3);
    expect(parsed.records[1]?.cells[1]).toBe('Mercado; filial\nCentro');
    expect(parsed.records[1]?.line).toBe(2);
    expect(parsed.records[2]?.line).toBe(4);
  });

  it('aceita LF e ignora linhas em branco sem perder a linha física', () => {
    const text = 'Data;Descrição;Valor\n\n15/01/2026;Mercado;-45,90\n';
    const parsed = parseCsv(text);
    expect(parsed.records).toHaveLength(2);
    expect(parsed.records[1]?.line).toBe(3);
  });

  it('não cria registro com a quebra de linha final', () => {
    const parsed = parseCsv(lines('Data;Descrição;Valor', '15/01/2026;Mercado;-45,90'));
    expect(parsed.records).toHaveLength(2);
  });

  it('descarta o BOM do texto recebido direto', () => {
    const parsed = parseCsv('\uFEFFData;Descrição;Valor\n15/01/2026;Mercado;-45,90');
    expect(parsed.records[0]?.cells[0]).toBe('Data');
  });

  it('lê extrato Windows-1252 com acento depois da decodificação', () => {
    const latin1 = 'Data;Descrição;Valor\r\n15/01/2026;Padaria São João;-4,50';
    const bytes = Uint8Array.from(Array.from(latin1, (char) => char.charCodeAt(0)));
    const parsed = parseCsv(decodeImportText(bytes));
    expect(parsed.decimal).toBe('comma');
    expect(applyMapping(parsed.records, detectMapping(parsed))).toEqual([
      {
        line: 2,
        day: '2026-01-15',
        description: 'Padaria São João',
        amountCents: -450,
        error: null,
      },
    ]);
  });
});

describe('importação CSV: detectMapping', () => {
  it('propõe as colunas pelo cabeçalho em português', () => {
    const parsed = parseCsv(lines('Data;Descrição;Valor', '15/01/2026;Mercado;-45,90'));
    expect(detectMapping(parsed)).toEqual({
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
      debitColumn: null,
      creditColumn: null,
    });
  });

  it('propõe o par débito e crédito quando as duas colunas existem', () => {
    const parsed = parseCsv(
      lines(
        'Data;Histórico;Débito;Crédito',
        '15/01/2026;Mercado;45,90;',
        '16/01/2026;Salário;;1.500,00',
      ),
    );
    expect(detectMapping(parsed)).toEqual({
      separator: ';',
      decimal: 'comma',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: null,
      debitColumn: 2,
      creditColumn: 3,
    });
  });

  it('pula o preâmbulo do banco até achar o cabeçalho', () => {
    const parsed = parseCsv(
      lines(
        'Extrato da conta',
        'Período: 01/01/2026 a 31/01/2026',
        'Data;Histórico;Valor (R$)',
        '15/01/2026;Mercado;-45,90',
      ),
    );
    const mapping = detectMapping(parsed);
    expect(mapping.headerRows).toBe(3);
    expect(mapping.dateColumn).toBe(0);
    expect(mapping.descriptionColumn).toBe(1);
    expect(mapping.amountColumn).toBe(2);
  });

  it('detecta data no formato ISO', () => {
    const parsed = parseCsv(lines('Data,Descrição,Valor', '2026-01-15,Mercado,-45.90'));
    expect(detectMapping(parsed).dateFormat).toBe('AAAA-MM-DD');
  });

  it('cai nas três primeiras colunas quando não há cabeçalho', () => {
    const parsed = parseCsv('15/01/2026;Mercado;-45,90');
    const mapping = detectMapping(parsed);
    expect(mapping.headerRows).toBe(0);
    expect(mapping.dateColumn).toBe(0);
    expect(mapping.descriptionColumn).toBe(1);
    expect(mapping.amountColumn).toBe(2);
  });

  it('não usa uma coluna só de débito como coluna de valor', () => {
    const parsed = parseCsv(lines('Data;Histórico;Débito', '15/01/2026;Mercado;45,90'));
    const mapping = detectMapping(parsed);
    expect(mapping.debitColumn).toBeNull();
    expect(mapping.creditColumn).toBeNull();
    expect(mapping.amountColumn).toBe(3);
    expect(applyMapping(parsed.records, mapping)[0]?.error).toBe('invalid_line');
  });
});

describe('importação CSV: applyMapping', () => {
  it('converte dia, descrição e valor com sinal', () => {
    const parsed = parseCsv(
      lines('Data;Descrição;Valor', '15/01/2026;Mercado;-45,90', '16/01/2026;Salário;1.500,00'),
    );
    expect(applyMapping(parsed.records, detectMapping(parsed))).toEqual([
      { line: 2, day: '2026-01-15', description: 'Mercado', amountCents: -4_590, error: null },
      { line: 3, day: '2026-01-16', description: 'Salário', amountCents: 150_000, error: null },
    ]);
  });

  it('aplica débito negativo e crédito positivo', () => {
    const parsed = parseCsv(
      lines(
        'Data;Histórico;Débito;Crédito',
        '15/01/2026;Mercado;45,90;',
        '16/01/2026;Salário;;1.500,00',
      ),
    );
    const rows = applyMapping(parsed.records, detectMapping(parsed));
    expect(rows.map((row) => row.amountCents)).toEqual([-4_590, 150_000]);
  });

  it('conta zero na coluna do par débito/crédito como célula vazia', () => {
    // Extrato bancário escreve `0,00` na coluna que não se aplica (2.9); zero não é valor.
    const parsed = parseCsv(
      lines(
        'Data;Histórico;Débito;Crédito',
        '15/01/2026;Mercado;45,90;0,00',
        '16/01/2026;Salário;0,00;1.500,00',
        '17/01/2026;Feira;0;0',
        '18/01/2026;Farmácia;-0,00;-0,00',
      ),
    );
    const rows = applyMapping(parsed.records, detectMapping(parsed));
    expect(rows.map((row) => row.amountCents)).toEqual([-4_590, 150_000, null, null]);
    expect(rows.map((row) => row.error)).toEqual([null, null, 'invalid_amount', 'invalid_amount']);

    // No dialeto de ponto, `0.00` (com ou sem sinal) também é célula vazia.
    const dot: FinanceCsvMapping = {
      separator: ';',
      decimal: 'dot',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: null,
      debitColumn: 2,
      creditColumn: 3,
    };
    const dotRows = applyMapping(
      parseCsv(
        lines(
          'Data;Histórico;Débito;Crédito',
          '15/01/2026;Mercado;45.90;0.00',
          '16/01/2026;Salário;-0.00;1,500.00',
        ),
      ).records,
      dot,
    );
    expect(dotRows.map((row) => row.amountCents)).toEqual([-4_590, 150_000]);
    expect(dotRows.map((row) => row.error)).toEqual([null, null]);
  });

  it('aceita ponto decimal quando o mapeamento diz ponto', () => {
    const parsed = parseCsv(lines('Data;Descrição;Valor', '15/01/2026;Mercado;-45.90'));
    const mapping: FinanceCsvMapping = { ...detectMapping(parsed), decimal: 'dot' };
    expect(applyMapping(parsed.records, mapping)[0]?.amountCents).toBe(-4_590);
  });

  it('no decimal ponto, a vírgula só vale como milhar com grupos de três dígitos', () => {
    const mapping: FinanceCsvMapping = {
      separator: ';',
      decimal: 'dot',
      dateFormat: 'DD/MM/AAAA',
      headerRows: 1,
      dateColumn: 0,
      descriptionColumn: 1,
      amountColumn: 2,
    };
    const valid = parseCsv(
      lines(
        'Data;Descrição;Valor',
        '15/01/2026;Mercado;-1,234.56',
        '16/01/2026;Salário;12,345',
        '17/01/2026;Padaria;45.90',
      ),
    );
    expect(applyMapping(valid.records, mapping).map((row) => row.amountCents)).toEqual([
      -123_456, 1_234_500, 4_590,
    ]);

    // Vírgula fora de grupo de milhar é recusada (2.9), como no modo vírgula.
    const invalid = parseCsv(
      lines(
        'Data;Descrição;Valor',
        '15/01/2026;Mercado;12,5',
        '16/01/2026;Padaria;1,50',
        '17/01/2026;Feira;1,2345.00',
      ),
    );
    expect(applyMapping(invalid.records, mapping).map((row) => row.error)).toEqual([
      'invalid_amount',
      'invalid_amount',
      'invalid_amount',
    ]);
  });

  it('junta a descrição quebrada em uma linha e corta no teto', () => {
    const parsed = parseCsv(
      lines('Data;Descrição;Valor', '15/01/2026;"Mercado;   filial\nCentro";-10,00'),
    );
    expect(applyMapping(parsed.records, detectMapping(parsed))[0]?.description).toBe(
      'Mercado; filial Centro',
    );
  });

  it('recusa data impossível pelo número da linha', () => {
    const parsed = parseCsv(
      lines('Data;Descrição;Valor', '31/02/2026;Mercado;-45,90', '15/01/2026;Padaria;-5,00'),
    );
    const rows = applyMapping(parsed.records, detectMapping(parsed));
    expect(rows[0]).toEqual({
      line: 2,
      day: null,
      description: null,
      amountCents: null,
      error: 'invalid_date',
    });
    expect(rows[1]?.error).toBeNull();
  });

  it('recusa data fora do formato', () => {
    const parsed = parseCsv(lines('Data;Descrição;Valor', '2026-01-15;Mercado;-45,90'));
    const mapping = detectMapping(parsed);
    const rows = applyMapping(parsed.records, {
      ...mapping,
      dateFormat: 'DD/MM/AAAA',
    });
    expect(rows[0]?.error).toBe('invalid_date');
  });

  it('recusa valor inválido, zero e as duas colunas de débito e crédito cheias', () => {
    const parsed = parseCsv(
      lines(
        'Data;Descrição;Valor',
        '15/01/2026;Mercado;abc',
        '16/01/2026;Padaria;0,00',
        '17/01/2026;Feira;',
      ),
    );
    const rows = applyMapping(parsed.records, detectMapping(parsed));
    expect(rows.map((row) => row.error)).toEqual([
      'invalid_amount',
      'invalid_amount',
      'invalid_amount',
    ]);

    const pair = parseCsv(
      lines(
        'Data;Histórico;Débito;Crédito',
        '15/01/2026;Mercado;10,00;20,00',
        '16/01/2026;Padaria;;',
      ),
    );
    expect(applyMapping(pair.records, detectMapping(pair)).map((row) => row.error)).toEqual([
      'invalid_amount',
      'invalid_amount',
    ]);
  });

  it('recusa descrição vazia', () => {
    const parsed = parseCsv(lines('Data;Descrição;Valor', '15/01/2026;"";-45,90'));
    expect(applyMapping(parsed.records, detectMapping(parsed))[0]?.error).toBe(
      'missing_description',
    );
  });

  it('recusa linha com coluna mapeada ausente', () => {
    const parsed = parseCsv(lines('Data;Descrição;Valor', '15/01/2026;Mercado'));
    expect(applyMapping(parsed.records, detectMapping(parsed))[0]?.error).toBe('invalid_line');
  });

  it('marca linha com colunas demais', () => {
    const parsed = parseCsv(
      lines('Data;Descrição;Valor', `15/01/2026;Mercado;${';'.repeat(300)}-45,90`),
    );
    expect(parsed.records[1]?.tooManyColumns).toBe(true);
    expect(applyMapping(parsed.records, detectMapping(parsed))[0]?.error).toBe('too_many_columns');
  });
});

describe('importação CSV: tetos', () => {
  it('aceita exatamente 10 000 linhas de dados', () => {
    const body = ['Data;Descrição;Valor'];
    for (let index = 0; index < CSV_MAX_DATA_ROWS; index += 1) {
      body.push('15/01/2026;Mercado;-45,90');
    }
    const parsed = parseCsv(lines(...body));
    expect(applyMapping(parsed.records, detectMapping(parsed))).toHaveLength(CSV_MAX_DATA_ROWS);
  });

  it('recusa 10 001 linhas de dados no mapeamento', () => {
    const body = ['Data;Descrição;Valor'];
    for (let index = 0; index <= CSV_MAX_DATA_ROWS; index += 1) {
      body.push('15/01/2026;Mercado;-45,90');
    }
    const parsed = parseCsv(lines(...body));
    expectTooManyRows(() => applyMapping(parsed.records, detectMapping(parsed)));
  });

  it('recusa arquivo muito maior durante a leitura, sem varrer tudo', () => {
    const body: string[] = [];
    for (let index = 0; index < 30_000; index += 1) {
      body.push('15/01/2026;Mercado;-45,90');
    }
    expectTooManyRows(() => parseCsv(body.join('\n')));
  });

  it('recusa já na leitura quando o teto é menor que o arquivo', () => {
    expectTooManyRows(() => parseCsv('a;b\nc;d\ne;f', { maxRecords: 2 }));
  });
});
