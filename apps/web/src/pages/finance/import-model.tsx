import {
  FINANCE_IMPORT_MAX_BYTES,
  financeCsvMappingSchema,
  type FinanceCategory,
  type FinanceCategoryKind,
  type FinanceCsvDateFormat,
  type FinanceCsvDecimal,
  type FinanceCsvMapping,
  type FinanceCsvSeparator,
  type FinanceImportCommitRow,
  type FinanceImportFormat,
  type FinanceImportPreview,
  type FinanceImportPreviewRow,
} from '@cupula/contracts';

/**
 * Regras puras da importação de extrato (contrato da fase 5, seções 2.9, 6.3 e 7.3).
 *
 * Nada aqui toca banco, rede ou relógio: o formato sai da extensão do arquivo escolhido, o
 * mapeamento do formulário vira o objeto do contrato (ou nulo quando as colunas se repetem),
 * e as escolhas da prévia começam com o que é seguro — linha nova marcada, provável duplicado
 * desmarcado, duplicado certo e erro travados. A tela só desenha o que sai daqui.
 */

/** Passos do fluxo; o mapeamento só existe no CSV (2.9). */
export type ImportStep = 'upload' | 'mapping' | 'preview';

/** Estado do formulário de mapeamento: sempre completo, com as duas formas de valor guardadas. */
export interface MappingForm {
  readonly separator: FinanceCsvSeparator;
  readonly decimal: FinanceCsvDecimal;
  readonly dateFormat: FinanceCsvDateFormat;
  readonly headerRows: number;
  /** Colunas em índice 0, como o contrato; a tela mostra 1. */
  readonly dateColumn: number;
  readonly descriptionColumn: number;
  readonly valueMode: 'single' | 'pair';
  readonly amountColumn: number;
  readonly debitColumn: number;
  readonly creditColumn: number;
}

/** Escolha da prévia por linha do arquivo (2.9). */
export interface RowChoice {
  readonly include: boolean;
  readonly categoryId: string;
  readonly description: string;
}

/**
 * Mapeamento usado quando a conta ainda não tem um salvo e o servidor não devolveu a detecção:
 * o layout mais comum de extrato brasileiro (data, descrição e valor, separados por `;`).
 * Assim que o servidor guardar o mapeamento da conta, é ele que manda.
 */
export const FALLBACK_CSV_MAPPING: FinanceCsvMapping = {
  separator: ';',
  decimal: 'comma',
  dateFormat: 'DD/MM/AAAA',
  headerRows: 0,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
};

/** Teto do arquivo, o mesmo do servidor (2.9 e 6.3). */
export const IMPORT_MAX_BYTES = FINANCE_IMPORT_MAX_BYTES;

/** Formulário a partir de um mapeamento do contrato. */
export function mappingFormFrom(mapping: FinanceCsvMapping): MappingForm {
  const pair = mapping.amountColumn === null || mapping.amountColumn === undefined;
  return {
    separator: mapping.separator,
    decimal: mapping.decimal,
    dateFormat: mapping.dateFormat,
    headerRows: mapping.headerRows,
    dateColumn: mapping.dateColumn,
    descriptionColumn: mapping.descriptionColumn,
    valueMode: pair ? 'pair' : 'single',
    amountColumn: mapping.amountColumn ?? 2,
    debitColumn: mapping.debitColumn ?? 3,
    creditColumn: mapping.creditColumn ?? 4,
  };
}

/**
 * Mapeamento do contrato a partir do formulário, ou `null` quando ele é inválido (colunas
 * repetidas, por exemplo). A validação é a do contrato, não uma cópia que pode divergir.
 */
export function mappingFromForm(form: MappingForm): FinanceCsvMapping | null {
  const candidate =
    form.valueMode === 'single'
      ? {
          separator: form.separator,
          decimal: form.decimal,
          dateFormat: form.dateFormat,
          headerRows: form.headerRows,
          dateColumn: form.dateColumn,
          descriptionColumn: form.descriptionColumn,
          amountColumn: form.amountColumn,
        }
      : {
          separator: form.separator,
          decimal: form.decimal,
          dateFormat: form.dateFormat,
          headerRows: form.headerRows,
          dateColumn: form.dateColumn,
          descriptionColumn: form.descriptionColumn,
          amountColumn: null,
          debitColumn: form.debitColumn,
          creditColumn: form.creditColumn,
        };
  const parsed = financeCsvMappingSchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

/** Identidade do mapeamento para saber se a prévia precisa ser refeita. */
export function mappingSignature(mapping: FinanceCsvMapping): string {
  return JSON.stringify(mapping);
}

/** Formato pela extensão; `null` quando a extensão não é de extrato (troca manual). */
export function formatFromFileName(name: string): FinanceImportFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.ofx')) return 'ofx';
  return null;
}

/** Nome seguro para a tela: sem diretório, como o servidor devolve (6.3). */
export function fileNameOf(file: File): string {
  return file.name.split(/[\\/]/).pop() ?? file.name;
}

/** Teto de 5 MB conferido na tela antes de enviar (2.9). */
export function isFileTooLarge(file: File): boolean {
  return file.size > IMPORT_MAX_BYTES;
}

/** Estado de uma linha na prévia: erro manda mais que duplicado (2.9 e 6.3). */
export type RowState = 'none' | 'probable' | 'certain' | 'error';

export function rowState(row: FinanceImportPreviewRow): RowState {
  if (row.error !== null) return 'error';
  if (row.duplicate === 'certain') return 'certain';
  if (row.duplicate === 'probable') return 'probable';
  return 'none';
}

/** Linha que pode entrar: nem erro, nem duplicado certo (2.9). */
export function isRowSelectable(row: FinanceImportPreviewRow): boolean {
  return rowState(row) === 'none' || rowState(row) === 'probable';
}

/** Receita ou despesa pelo sinal do extrato. */
export function rowCategoryKind(row: FinanceImportPreviewRow): FinanceCategoryKind {
  return (row.amountCents ?? 0) < 0 ? 'expense' : 'income';
}

/** Escolhas iniciais: nova marcada, provável duplicado desmarcado, o resto travado (2.9). */
export function initialChoices(preview: FinanceImportPreview): Record<number, RowChoice> {
  const choices: Record<number, RowChoice> = {};
  for (const row of preview.rows) {
    choices[row.line] = {
      include: rowState(row) === 'none',
      categoryId: row.suggestedCategoryId ?? '',
      description: row.description ?? '',
    };
  }
  return choices;
}

/** Opções de categoria do tipo da linha, com a mãe na frente e a subcategoria depois (2.3). */
export function categoryOptions(
  categories: readonly FinanceCategory[],
  kind: FinanceCategoryKind,
): readonly { readonly id: string; readonly label: string }[] {
  const options: { id: string; label: string }[] = [];
  for (const parent of categories) {
    if (parent.parentId !== null || parent.kind !== kind) continue;
    options.push({ id: parent.id, label: parent.name });
    for (const child of categories) {
      if (child.parentId !== parent.id) continue;
      options.push({ id: child.id, label: `${parent.name} › ${child.name}` });
    }
  }
  return options;
}

/**
 * Linhas da confirmação: **todas** as linhas da prévia, cada uma uma vez, com `include` falso
 * no que está travado. A descrição só vai quando foi editada e continua válida (1 a 200).
 */
export function commitRows(
  preview: FinanceImportPreview,
  choices: Readonly<Record<number, RowChoice>>,
): readonly FinanceImportCommitRow[] {
  return preview.rows.map((row) => {
    const choice = choices[row.line];
    const include = isRowSelectable(row) && choice?.include === true;
    const categoryId = choice?.categoryId ?? '';
    const description = (choice?.description ?? '').trim();
    const edited = description.length > 0 && description !== (row.description ?? '');
    return {
      line: row.line,
      include,
      ...(include && categoryId.length > 0 ? { categoryId } : {}),
      ...(include && edited ? { description } : {}),
    };
  });
}
