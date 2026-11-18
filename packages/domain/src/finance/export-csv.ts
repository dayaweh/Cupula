import type { FinanceStatus, FinanceTransactionKind } from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

/**
 * Exportação de lançamentos para CSV (contrato da fase 5, seções 2.9, 4.1 e 6.6).
 *
 * Módulo **puro**: recebe as linhas e devolve o texto pronto. Formato escolhido para abrir
 * no Excel em português: UTF-8 **com BOM**, separador `;`, decimal vírgula e fim de linha
 * CRLF.
 *
 * Proteção contra injeção de fórmula (2.9 e 6.6): toda célula de **texto do usuário**
 * (descrição, categoria, conta, nota) que começa com `=`, `+`, `-`, `@`, tab ou CR recebe um
 * apóstrofo na frente, e o Excel mostra a célula como texto. A coluna **Valor** é gerada por
 * este módulo a partir de centavos inteiros, não é texto do usuário e **não** é neutralizada:
 * `-45,90` continua `-45,90`, para a planilha somar a coluna em vez de tratar cada célula
 * como texto. Data, tipo e situação também são rótulos gerados aqui.
 */

/** Uma linha de lançamento pronta para exportar. */
export interface CsvExportRow {
  /** Dia local `AAAA-MM-DD` (2.3). */
  readonly day: string;
  readonly description: string;
  readonly category: string | null;
  readonly account: string;
  readonly kind: FinanceTransactionKind;
  /** Valor com sinal em centavos; despesa negativa, receita positiva. */
  readonly amountCents: number;
  readonly status: FinanceStatus;
  readonly note: string | null;
}

const SEPARATOR = ';';
const BOM = '\uFEFF';
const END_OF_LINE = '\r\n';
const HEADER = ['Data', 'Descrição', 'Categoria', 'Conta', 'Tipo', 'Valor', 'Situação', 'Nota'];

const KIND_LABELS: Readonly<Record<FinanceTransactionKind, string>> = {
  income: 'Receita',
  expense: 'Despesa',
  transfer: 'Transferência',
  adjustment: 'Ajuste',
};

const STATUS_LABELS: Readonly<Record<FinanceStatus, string>> = {
  cleared: 'Efetivado',
  planned: 'Previsto',
};

/** Caracteres que abrem fórmula no Excel/LibreOffice; tab e CR também são recusados (2.9). */
const DANGEROUS_FIRST = new Set(['=', '+', '-', '@', '\t', '\r']);

/**
 * Centavos para o texto da coluna Valor: sinal, milhar com ponto e decimal com vírgula,
 * sem `R$` (para o Excel reconhecer como número). `-4590` vira `-45,90`.
 */
export function formatExportCents(cents: number): string {
  if (!Number.isSafeInteger(cents)) {
    throw new ValidationError('Valor em centavos inválido.');
  }
  const sign = cents < 0 ? '-' : '';
  const magnitude = Math.abs(cents);
  const reais = Math.floor(magnitude / 100);
  const centavos = magnitude % 100;
  const digits = String(reais);
  let grouped = '';
  for (let index = 0; index < digits.length; index += 1) {
    if (index > 0 && (digits.length - index) % 3 === 0) {
      grouped += '.';
    }
    grouped += digits.charAt(index);
  }
  return `${sign}${grouped},${String(centavos).padStart(2, '0')}`;
}

function quoteCell(value: string): string {
  if (/[";\r\n\t]/.test(value) || value !== value.trim()) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** Célula de texto do usuário: neutraliza fórmula e depois aplica as aspas do RFC 4180. */
function textCell(value: string): string {
  const first = value.charAt(0);
  const guarded = DANGEROUS_FIRST.has(first) ? `'${value}` : value;
  return quoteCell(guarded);
}

/** Coluna de valor: gerada aqui, legível como número, sem o apóstrofo de texto. */
function amountCell(cents: number): string {
  return formatExportCents(cents);
}

function rowCells(row: CsvExportRow): string[] {
  return [
    textCell(row.day),
    textCell(row.description),
    textCell(row.category ?? ''),
    textCell(row.account),
    textCell(KIND_LABELS[row.kind]),
    amountCell(row.amountCents),
    textCell(STATUS_LABELS[row.status]),
    textCell(row.note ?? ''),
  ];
}

/**
 * Gera o CSV completo: BOM, cabeçalho e uma linha por lançamento, com CRLF no fim de cada
 * linha (inclusive a última).
 */
export function exportTransactionsCsv(rows: readonly CsvExportRow[]): string {
  const lines = [HEADER.join(SEPARATOR)];
  for (const row of rows) {
    lines.push(rowCells(row).join(SEPARATOR));
  }
  return `${BOM}${lines.join(END_OF_LINE)}${END_OF_LINE}`;
}
