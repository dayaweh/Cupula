import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { CSV_MAX_DATA_ROWS, applyMapping, detectMapping, parseCsv } from './import/csv.ts';
import type { CsvExportRow } from './export-csv.ts';
import { exportTransactionsCsv, formatExportCents } from './export-csv.ts';

/**
 * Tabela de casos da exportação CSV (contrato da fase 5, 2.9 e 6.6): BOM, `;`, decimal
 * vírgula, CRLF, aspas, proteção contra fórmula e ida e volta exportar → importar.
 */

const ROWS: readonly CsvExportRow[] = [
  {
    day: '2026-01-15',
    description: 'Mercado; Centro',
    category: 'Alimentação',
    account: 'Nubank',
    kind: 'expense',
    amountCents: -4_590,
    status: 'cleared',
    note: 'Compra do mês',
  },
  {
    day: '2026-01-16',
    description: '=HYPERLINK("x")',
    category: 'Outros',
    account: 'Carteira',
    kind: 'income',
    amountCents: 150_000,
    status: 'planned',
    note: '+55 11 99999-9999',
  },
];

describe('exportação CSV: formato', () => {
  it('começa com BOM, usa ; e termina cada linha com CRLF', () => {
    const csv = exportTransactionsCsv(ROWS);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv).not.toContain('\n\n');
    expect(csv.slice(1).split('\r\n')[0]).toBe(
      'Data;Descrição;Categoria;Conta;Tipo;Valor;Situação;Nota',
    );
  });

  it('escreve valor com vírgula decimal e milhar com ponto', () => {
    const csv = exportTransactionsCsv(ROWS);
    expect(csv).toContain(';-45,90;');
    expect(csv).toContain(';1.500,00;');
  });

  it('põe aspas quando o campo tem separador', () => {
    const csv = exportTransactionsCsv(ROWS);
    expect(csv).toContain('"Mercado; Centro"');
  });

  it('neutraliza fórmula na descrição do usuário', () => {
    const csv = exportTransactionsCsv(ROWS);
    expect(csv).toContain('"\'=HYPERLINK(""x"")"');
  });

  it('neutraliza célula que começa com sinal, arroba, tab ou CR', () => {
    const dangerous = ['+55 11 99999-9999', '-10', '@cmd', '\tstack', '\rquebra'];
    const rows: CsvExportRow[] = dangerous.map((note, index) => ({
      day: '2026-01-15',
      description: `Nota ${String(index)}`,
      category: null,
      account: 'Carteira',
      kind: 'expense',
      amountCents: -100,
      status: 'cleared',
      note,
    }));
    const csv = exportTransactionsCsv(rows);
    expect(csv).toContain("'+55 11 99999-9999");
    expect(csv).toContain("'-10");
    expect(csv).toContain("'@cmd");
    expect(csv).toContain("'\tstack");
    expect(csv).toContain("'\rquebra");
  });

  it('não neutraliza a coluna de valor gerada pelo código', () => {
    const csv = exportTransactionsCsv([
      {
        day: '2026-01-15',
        description: 'Mercado',
        category: null,
        account: 'Nubank',
        kind: 'expense',
        amountCents: -4_590,
        status: 'cleared',
        note: null,
      },
    ]);
    const dataLine = csv.slice(1).split('\r\n')[1] ?? '';
    expect(dataLine.split(';')[5]).toBe('-45,90');
  });

  it('põe aspas em nota com quebra de linha', () => {
    const csv = exportTransactionsCsv([
      {
        day: '2026-01-15',
        description: 'Mercado',
        category: null,
        account: 'Carteira',
        kind: 'expense',
        amountCents: -100,
        status: 'cleared',
        note: 'linha 1\nlinha 2',
      },
    ]);
    expect(csv).toContain('"linha 1\nlinha 2"');
  });

  it('exporta só o cabeçalho quando não há linhas', () => {
    expect(exportTransactionsCsv([])).toBe(
      '\uFEFFData;Descrição;Categoria;Conta;Tipo;Valor;Situação;Nota\r\n',
    );
  });
});

describe('exportação CSV: formatExportCents', () => {
  const cases: readonly {
    readonly name: string;
    readonly cents: number;
    readonly expected: string;
  }[] = [
    { name: 'zero', cents: 0, expected: '0,00' },
    { name: 'um centavo', cents: 1, expected: '0,01' },
    { name: 'despesa', cents: -4_590, expected: '-45,90' },
    { name: 'receita com milhar', cents: 150_000, expected: '1.500,00' },
    { name: 'milhão', cents: 123_456_789, expected: '1.234.567,89' },
    { name: 'teto negativo', cents: -99_999_999_999, expected: '-999.999.999,99' },
  ];

  it.each(cases)('$name', ({ cents, expected }) => {
    expect(formatExportCents(cents)).toBe(expected);
  });

  it('recusa valor fracionário', () => {
    expect(() => formatExportCents(1.5)).toThrow(ValidationError);
  });
});

describe('exportação CSV: ida e volta exportar → importar', () => {
  it('volta com o mesmo dia, descrição e valor usando o mapeamento detectado', () => {
    const rows: readonly CsvExportRow[] = [
      {
        day: '2026-01-15',
        description: 'Mercado São José',
        category: 'Alimentação',
        account: 'Nubank',
        kind: 'expense',
        amountCents: -4_590,
        status: 'cleared',
        note: 'Compra do mês',
      },
      {
        day: '2026-01-16',
        description: 'Salário',
        category: 'Salário',
        account: 'Nubank',
        kind: 'income',
        amountCents: 1_500_000,
        status: 'cleared',
        note: null,
      },
      {
        day: '2026-01-17',
        description: 'Transferência para a carteira',
        category: null,
        account: 'Nubank',
        kind: 'transfer',
        amountCents: -10_000,
        status: 'cleared',
        note: null,
      },
    ];

    const csv = exportTransactionsCsv(rows);
    const parsed = parseCsv(csv);
    expect(parsed.separator).toBe(';');
    expect(parsed.decimal).toBe('comma');

    const mapping = detectMapping(parsed);
    expect(mapping.headerRows).toBe(1);
    expect(mapping.dateColumn).toBe(0);
    expect(mapping.descriptionColumn).toBe(1);
    expect(mapping.amountColumn).toBe(5);
    expect(mapping.dateFormat).toBe('AAAA-MM-DD');

    const imported = applyMapping(parsed.records, mapping);
    expect(imported).toHaveLength(rows.length);
    expect(imported.map((row) => row.day)).toEqual(rows.map((row) => row.day));
    expect(imported.map((row) => row.description)).toEqual(rows.map((row) => row.description));
    expect(imported.map((row) => row.amountCents)).toEqual(rows.map((row) => row.amountCents));
    expect(imported.every((row) => row.error === null)).toBe(true);
  });

  it('ida e volta de 10 000 linhas fica dentro do teto', () => {
    const rows: CsvExportRow[] = [];
    for (let index = 0; index < CSV_MAX_DATA_ROWS; index += 1) {
      rows.push({
        day: '2026-01-15',
        description: `Lançamento ${String(index)}`,
        category: null,
        account: 'Nubank',
        kind: 'expense',
        amountCents: -100,
        status: 'cleared',
        note: null,
      });
    }
    const parsed = parseCsv(exportTransactionsCsv(rows));
    expect(applyMapping(parsed.records, detectMapping(parsed))).toHaveLength(CSV_MAX_DATA_ROWS);
  });
});
