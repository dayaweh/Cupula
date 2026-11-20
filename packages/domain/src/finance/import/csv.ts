import type {
  FinanceCsvDateFormat,
  FinanceCsvDecimal,
  FinanceCsvMapping,
  FinanceCsvSeparator,
  FinanceImportRowError,
} from '@cupula/contracts';
import { LIMITS, parseBrl as parseBrlResult } from '@cupula/contracts';
import { parseDay } from '../../calendar-time.ts';
import { parseBrl } from '../money.ts';
import { ImportFileError } from './decode.ts';

export const CSV_MAX_DATA_ROWS = LIMITS.financeImportRows;
export const CSV_MAX_HEADER_ROWS = 20;
export const CSV_MAX_RECORDS = CSV_MAX_DATA_ROWS + CSV_MAX_HEADER_ROWS;

const MAX_COLUMNS = 256;
const SEPARATOR_SAMPLE_LINES = 50;
const DATE_SAMPLE_RECORDS = 50;

export interface CsvRecord {
  readonly line: number;
  readonly cells: readonly string[];
  readonly tooManyColumns: boolean;
}

export interface ParsedCsv {
  readonly separator: FinanceCsvSeparator;
  readonly decimal: FinanceCsvDecimal;
  readonly records: readonly CsvRecord[];
}

export interface MappedCsvRow {
  readonly line: number;
  readonly day: string | null;
  readonly description: string | null;
  readonly amountCents: number | null;
  readonly error: FinanceImportRowError | null;
}

export interface ParseCsvOptions {
  readonly separator?: FinanceCsvSeparator;
  readonly maxRecords?: number;
}

const BR_DATE = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const COMMA_DECIMAL = /^[+-]?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{1,2}$/;
const DOT_DECIMAL = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)\.\d{1,2}$/;
const DOT_INTEGER = /^[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)$/;

const DATE_WORDS = ['data', 'dia', 'dt', 'date'] as const;
const DESCRIPTION_WORDS = [
  'descricao',
  'historico',
  'lancamento',
  'detalhe',
  'memo',
  'estabelecimento',
  'titulo',
  'complemento',
  'description',
] as const;
const AMOUNT_WORDS = ['valor', 'vlr', 'montante', 'amount', 'value'] as const;
const DEBIT_WORDS = ['debito', 'debitos', 'saida', 'saidas', 'debit'] as const;
const CREDIT_WORDS = ['credito', 'creditos', 'entrada', 'entradas', 'credit'] as const;

function tooManyRows(): ImportFileError {
  return new ImportFileError('too_many_rows', 'O extrato tem linhas demais para importar.');
}

function stripBom(text: string): string {
  return text.startsWith('\uFEFF') ? text.slice(1) : text;
}

export function detectSeparator(text: string): FinanceCsvSeparator {
  let semicolon = 0;
  let comma = 0;
  let tab = 0;
  let inQuotes = false;
  let lines = 0;
  const body = stripBom(text);

  for (let index = 0; index < body.length && lines < SEPARATOR_SAMPLE_LINES; index += 1) {
    const char = body.charAt(index);
    if (inQuotes) {
      if (char === '"') {
        if (body.charAt(index + 1) === '"') {
          index += 1;
        } else {
          inQuotes = false;
        }
      } else if (char === '\n') {
        lines += 1;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      continue;
    }
    if (char === '\n') {
      lines += 1;
      continue;
    }
    if (char === ';') {
      semicolon += 1;
    } else if (char === ',') {
      comma += 1;
    } else if (char === '\t') {
      tab += 1;
    }
  }

  if (semicolon === 0 && comma === 0 && tab === 0) {
    return ',';
  }
  if (semicolon >= comma && semicolon >= tab) {
    return ';';
  }
  if (tab >= comma) {
    return '\t';
  }
  return ',';
}

export function detectDecimal(records: readonly CsvRecord[]): FinanceCsvDecimal {
  let comma = 0;
  let dot = 0;
  for (const record of records) {
    for (const cell of record.cells) {
      const text = cell.trim();
      if (COMMA_DECIMAL.test(text)) {
        comma += 1;
      } else if (DOT_DECIMAL.test(text)) {
        dot += 1;
      }
    }
  }
  return dot > comma ? 'dot' : 'comma';
}

interface ParserState {
  records: CsvRecord[];
  cells: string[];
  cell: string;
  inQuotes: boolean;
  started: boolean;
  overflow: boolean;
  line: number;
  recordLine: number;
}

function pushCell(state: ParserState): void {
  if (state.cells.length < MAX_COLUMNS) {
    state.cells.push(state.cell);
  } else {
    state.overflow = true;
  }
  state.cell = '';
}

function finishRecord(state: ParserState, maxRecords: number): void {
  const blank = !state.overflow && state.cells.every((value) => value.trim().length === 0);
  if (!blank) {
    state.records.push({
      line: state.recordLine,
      cells: state.cells,
      tooManyColumns: state.overflow,
    });
    if (state.records.length > maxRecords) {
      throw tooManyRows();
    }
  }
  state.cells = [];
  state.cell = '';
  state.started = false;
  state.overflow = false;
}

function startRecord(state: ParserState): void {
  if (!state.started) {
    state.started = true;
    state.recordLine = state.line;
  }
}

/**
 * Lê o texto em registros RFC 4180. Linhas totalmente vazias são ignoradas (extratos trazem
 * linhas em branco), mas a numeração física continua correta. Passar de `maxRecords`
 * registros recusa o arquivo na hora.
 */
export function parseCsv(text: string, options: ParseCsvOptions = {}): ParsedCsv {
  const body = stripBom(text);
  const separator = options.separator ?? detectSeparator(body);
  const maxRecords = options.maxRecords ?? CSV_MAX_RECORDS;
  const state: ParserState = {
    records: [],
    cells: [],
    cell: '',
    inQuotes: false,
    started: false,
    overflow: false,
    line: 1,
    recordLine: 1,
  };

  let index = 0;
  while (index < body.length) {
    const char = body.charAt(index);

    if (state.inQuotes) {
      if (char === '"') {
        if (body.charAt(index + 1) === '"') {
          state.cell += '"';
          index += 2;
          continue;
        }
        state.inQuotes = false;
        index += 1;
        continue;
      }
      if (char === '\r' || char === '\n') {
        if (char === '\r' && body.charAt(index + 1) === '\n') {
          index += 1;
        }
        state.cell += '\n';
        state.line += 1;
        index += 1;
        continue;
      }
      state.cell += char;
      index += 1;
      continue;
    }

    if (char === '"') {
      if (state.cell.length === 0) {
        state.inQuotes = true;
        startRecord(state);
        index += 1;
        continue;
      }
      // Aspa no meio de célula sem aspas: RFC não prevê, mas o extrato existe. Fica literal.
      state.cell += char;
      index += 1;
      continue;
    }

    if (char === separator) {
      startRecord(state);
      pushCell(state);
      index += 1;
      continue;
    }

    if (char === '\r' || char === '\n') {
      if (state.started || state.cells.length > 0 || state.cell.length > 0) {
        startRecord(state);
        pushCell(state);
        finishRecord(state, maxRecords);
      }
      if (char === '\r' && body.charAt(index + 1) === '\n') {
        index += 1;
      }
      state.line += 1;
      index += 1;
      continue;
    }

    startRecord(state);
    state.cell += char;
    index += 1;
  }

  if (state.started || state.cells.length > 0 || state.cell.length > 0) {
    startRecord(state);
    pushCell(state);
    finishRecord(state, maxRecords);
  }

  return {
    separator,
    decimal: detectDecimal(state.records),
    records: state.records,
  };
}

function normalizeWord(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function headerMatches(value: string, words: readonly string[]): boolean {
  const tokens = value.split(' ');
  return words.some((word) => tokens.includes(word));
}

function dateFormatOf(
  records: readonly CsvRecord[],
  headerRows: number,
  column: number,
): FinanceCsvDateFormat {
  let iso = 0;
  let br = 0;
  const end = Math.min(records.length, headerRows + DATE_SAMPLE_RECORDS);
  for (let index = headerRows; index < end; index += 1) {
    const record = records[index];
    const text = record?.cells[column]?.trim() ?? '';
    if (ISO_DATE.test(text)) {
      iso += 1;
    } else if (BR_DATE.test(text)) {
      br += 1;
    }
  }
  return iso > br ? 'AAAA-MM-DD' : 'DD/MM/AAAA';
}

function firstFreeColumn(used: ReadonlySet<number>, start = 0): number {
  let column = start;
  while (used.has(column)) {
    column += 1;
  }
  return column;
}

interface HeaderColumns {
  readonly headerRows: number;
  readonly dateColumn: number | null;
  readonly descriptionColumn: number | null;
  readonly amountColumn: number | null;
  readonly debitColumn: number | null;
  readonly creditColumn: number | null;
}

function readHeaderColumns(record: CsvRecord): HeaderColumns {
  let dateColumn: number | null = null;
  let descriptionColumn: number | null = null;
  let amountColumn: number | null = null;
  let debitColumn: number | null = null;
  let creditColumn: number | null = null;

  record.cells.forEach((cell, column) => {
    const value = normalizeWord(cell);
    if (value.length === 0) {
      return;
    }
    // Débito e crédito antes de "valor": "Valor Débito" é coluna de débito, não de valor.
    if (debitColumn === null && headerMatches(value, DEBIT_WORDS)) {
      debitColumn = column;
      return;
    }
    if (creditColumn === null && headerMatches(value, CREDIT_WORDS)) {
      creditColumn = column;
      return;
    }
    if (dateColumn === null && headerMatches(value, DATE_WORDS)) {
      dateColumn = column;
      return;
    }
    if (amountColumn === null && headerMatches(value, AMOUNT_WORDS)) {
      amountColumn = column;
      return;
    }
    if (descriptionColumn === null && headerMatches(value, DESCRIPTION_WORDS)) {
      descriptionColumn = column;
    }
  });

  return { headerRows: 0, dateColumn, descriptionColumn, amountColumn, debitColumn, creditColumn };
}

function looksLikeHeader(record: CsvRecord): boolean {
  let hasDate = false;
  let hasValue = false;
  for (const cell of record.cells) {
    const value = normalizeWord(cell);
    if (headerMatches(value, DATE_WORDS)) {
      hasDate = true;
    } else if (
      headerMatches(value, AMOUNT_WORDS) ||
      headerMatches(value, DEBIT_WORDS) ||
      headerMatches(value, CREDIT_WORDS)
    ) {
      hasValue = true;
    }
  }
  return hasDate && hasValue;
}

export function detectMapping(parsed: ParsedCsv): FinanceCsvMapping {
  const { records } = parsed;
  let headerRows = 0;
  let columns: HeaderColumns | null = null;

  const limit = Math.min(records.length, CSV_MAX_HEADER_ROWS);
  for (let index = 0; index < limit; index += 1) {
    const record = records[index];
    if (record !== undefined && looksLikeHeader(record)) {
      headerRows = index + 1;
      columns = readHeaderColumns(record);
      break;
    }
  }

  const foundDate = columns?.dateColumn ?? null;
  const foundDescription = columns?.descriptionColumn ?? null;
  const foundAmount = columns?.amountColumn ?? null;
  const foundDebit = columns?.debitColumn ?? null;
  const foundCredit = columns?.creditColumn ?? null;
  const pair = foundDebit !== null && foundCredit !== null;

  const used = new Set<number>();
  if (pair) {
    used.add(foundDebit);
    used.add(foundCredit);
  } else {
    if (foundDebit !== null) {
      used.add(foundDebit);
    }
    if (foundCredit !== null) {
      used.add(foundCredit);
    }
    if (foundAmount !== null) {
      used.add(foundAmount);
    }
  }
  if (foundDate !== null) {
    used.add(foundDate);
  }
  if (foundDescription !== null) {
    used.add(foundDescription);
  }

  const dateColumn = foundDate ?? firstFreeColumn(used);
  used.add(dateColumn);
  const descriptionColumn = foundDescription ?? firstFreeColumn(used);
  used.add(descriptionColumn);

  let amountColumn: number | null = null;
  if (!pair) {
    amountColumn = foundAmount ?? firstFreeColumn(used, 2);
  }

  return {
    separator: parsed.separator,
    decimal: parsed.decimal,
    dateFormat: dateFormatOf(records, headerRows, dateColumn),
    headerRows,
    dateColumn,
    descriptionColumn,
    amountColumn: pair ? null : amountColumn,
    debitColumn: pair ? foundDebit : null,
    creditColumn: pair ? foundCredit : null,
  };
}

function parseImportDay(text: string, format: FinanceCsvDateFormat): string | null {
  const match = (format === 'DD/MM/AAAA' ? BR_DATE : ISO_DATE).exec(text.trim());
  if (match === null) {
    return null;
  }
  const iso =
    format === 'DD/MM/AAAA'
      ? `${match[3] ?? ''}-${match[2] ?? ''}-${match[1] ?? ''}`
      : `${match[1] ?? ''}-${match[2] ?? ''}-${match[3] ?? ''}`;
  try {
    parseDay(iso);
    return iso;
  } catch {
    return null;
  }
}

function valueTextFor(text: string, decimal: FinanceCsvDecimal): string | null {
  if (decimal === 'comma') {
    return text;
  }
  const trimmed = text.trim();
  if (!DOT_DECIMAL.test(trimmed) && !DOT_INTEGER.test(trimmed)) {
    return null;
  }
  const withoutThousands = trimmed.replace(/,/g, '');
  return withoutThousands.replace('.', ',');
}

type CellAmount =
  | { readonly kind: 'empty' }
  | { readonly kind: 'invalid' }
  | { readonly kind: 'value'; readonly cents: number };

const EMPTY_AMOUNT: CellAmount = { kind: 'empty' };
const INVALID_AMOUNT: CellAmount = { kind: 'invalid' };

function readAmountCell(text: string, decimal: FinanceCsvDecimal): CellAmount {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return EMPTY_AMOUNT;
  }
  const valueText = valueTextFor(trimmed, decimal);
  if (valueText === null) {
    return INVALID_AMOUNT;
  }
  try {
    const cents = parseBrl(valueText);
    return { kind: 'value', cents };
  } catch {
    return INVALID_AMOUNT;
  }
}

/**
 * Célula de valor do par débito/crédito. Zero conta como célula vazia: extrato bancário
 * escreve `0,00` na coluna que não se aplica (2.9). A coluna de valor único continua
 * recusando zero, porque receita, despesa e ajuste nunca valem zero (2.1 e 2.3).
 */
function readPairAmountCell(text: string, decimal: FinanceCsvDecimal): CellAmount {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return EMPTY_AMOUNT;
  }
  const valueText = valueTextFor(trimmed, decimal);
  if (valueText === null) {
    return INVALID_AMOUNT;
  }
  const parsed = parseBrlResult(valueText, { allowNegative: true, allowZero: true });
  if (!parsed.ok) {
    return INVALID_AMOUNT;
  }
  return parsed.cents === 0 ? EMPTY_AMOUNT : { kind: 'value', cents: parsed.cents };
}

function readMappingAmount(cells: readonly string[], mapping: FinanceCsvMapping): number | null {
  if (mapping.amountColumn !== null && mapping.amountColumn !== undefined) {
    const cell = readAmountCell(cells[mapping.amountColumn] ?? '', mapping.decimal);
    return cell.kind === 'value' ? cell.cents : null;
  }
  if (
    mapping.debitColumn !== null &&
    mapping.debitColumn !== undefined &&
    mapping.creditColumn !== null &&
    mapping.creditColumn !== undefined
  ) {
    const debit = readPairAmountCell(cells[mapping.debitColumn] ?? '', mapping.decimal);
    const credit = readPairAmountCell(cells[mapping.creditColumn] ?? '', mapping.decimal);
    if (debit.kind === 'invalid' || credit.kind === 'invalid') {
      return null;
    }
    const hasDebit = debit.kind === 'value';
    const hasCredit = credit.kind === 'value';
    if (hasDebit === hasCredit) {
      return null;
    }
    if (debit.kind === 'value') {
      return -Math.abs(debit.cents);
    }
    if (credit.kind === 'value') {
      return Math.abs(credit.cents);
    }
  }
  return null;
}

function normalizeDescriptionCell(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, LIMITS.financeDescription);
}

function failedRow(line: number, error: FinanceImportRowError): MappedCsvRow {
  return { line, day: null, description: null, amountCents: null, error };
}

function mapRecord(record: CsvRecord, mapping: FinanceCsvMapping): MappedCsvRow {
  if (record.tooManyColumns) {
    return failedRow(record.line, 'too_many_columns');
  }

  const valueColumns = [mapping.amountColumn, mapping.debitColumn, mapping.creditColumn].filter(
    (column): column is number => column !== null && column !== undefined,
  );
  const needed = [mapping.dateColumn, mapping.descriptionColumn, ...valueColumns];
  if (needed.some((column) => column >= record.cells.length)) {
    return failedRow(record.line, 'invalid_line');
  }

  const day = parseImportDay(record.cells[mapping.dateColumn] ?? '', mapping.dateFormat);
  if (day === null) {
    return failedRow(record.line, 'invalid_date');
  }

  const amountCents = readMappingAmount(record.cells, mapping);
  if (amountCents === null) {
    return failedRow(record.line, 'invalid_amount');
  }

  const description = normalizeDescriptionCell(record.cells[mapping.descriptionColumn] ?? '');
  if (description.length === 0) {
    return failedRow(record.line, 'missing_description');
  }

  return { line: record.line, day, description, amountCents, error: null };
}

export function applyMapping(
  records: readonly CsvRecord[],
  mapping: FinanceCsvMapping,
): MappedCsvRow[] {
  const data = records.slice(mapping.headerRows);
  if (data.length > CSV_MAX_DATA_ROWS) {
    throw tooManyRows();
  }
  return data.map((record) => mapRecord(record, mapping));
}
