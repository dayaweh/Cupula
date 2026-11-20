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

export type ImportStep = 'upload' | 'mapping' | 'preview';

export interface MappingForm {
  readonly separator: FinanceCsvSeparator;
  readonly decimal: FinanceCsvDecimal;
  readonly dateFormat: FinanceCsvDateFormat;
  readonly headerRows: number;
  readonly dateColumn: number;
  readonly descriptionColumn: number;
  readonly valueMode: 'single' | 'pair';
  readonly amountColumn: number;
  readonly debitColumn: number;
  readonly creditColumn: number;
}

export interface RowChoice {
  readonly include: boolean;
  readonly categoryId: string;
  readonly description: string;
}

export const FALLBACK_CSV_MAPPING: FinanceCsvMapping = {
  separator: ';',
  decimal: 'comma',
  dateFormat: 'DD/MM/AAAA',
  headerRows: 0,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
};

export const IMPORT_MAX_BYTES = FINANCE_IMPORT_MAX_BYTES;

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

export function mappingSignature(mapping: FinanceCsvMapping): string {
  return JSON.stringify(mapping);
}

export function formatFromFileName(name: string): FinanceImportFormat | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.ofx')) return 'ofx';
  return null;
}

export function fileNameOf(file: File): string {
  return file.name.split(/[\\/]/).pop() ?? file.name;
}

export function isFileTooLarge(file: File): boolean {
  return file.size > IMPORT_MAX_BYTES;
}

export type RowState = 'none' | 'probable' | 'certain' | 'error';

export function rowState(row: FinanceImportPreviewRow): RowState {
  if (row.error !== null) return 'error';
  if (row.duplicate === 'certain') return 'certain';
  if (row.duplicate === 'probable') return 'probable';
  return 'none';
}

export function isRowSelectable(row: FinanceImportPreviewRow): boolean {
  return rowState(row) === 'none' || rowState(row) === 'probable';
}

export function rowCategoryKind(row: FinanceImportPreviewRow): FinanceCategoryKind {
  return (row.amountCents ?? 0) < 0 ? 'expense' : 'income';
}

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
