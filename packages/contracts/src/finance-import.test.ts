import { describe, expect, it } from 'vitest';
import {
  FINANCE_IMPORT_FORMATS,
  FINANCE_IMPORT_MAX_BYTES,
  FINANCE_IMPORT_MAX_ROWS,
  FINANCE_IMPORT_ROW_ERRORS,
  financeImportBatchSchema,
  financeImportCommitInputSchema,
  financeImportFormatSchema,
  financeImportPreviewInputSchema,
  financeImportPreviewRowSchema,
  financeImportPreviewSchema,
  financeImportPreviewTokenSchema,
  financeImportRowErrorSchema,
  LIMITS,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';
const TOKEN = 'abcDEF123_-xyzABC'; // scan-secrets: allow (token de prévia fictício)

const mapping = {
  separator: ';',
  decimal: 'comma',
  dateFormat: 'DD/MM/AAAA',
  headerRows: 1,
  dateColumn: 0,
  descriptionColumn: 1,
  amountColumn: 2,
};

const row = {
  line: 2,
  day: '2026-11-05',
  description: 'Mercado',
  amountCents: -4_590,
  duplicate: 'none',
  error: null,
};

describe('importação — listas e tetos (2.9 e 6.3)', () => {
  it('os formatos e os erros por linha são listas fechadas', () => {
    expect(FINANCE_IMPORT_FORMATS).toEqual(['csv', 'ofx']);
    expect(FINANCE_IMPORT_ROW_ERRORS).toEqual([
      'invalid_date',
      'invalid_amount',
      'missing_description',
      'too_many_columns',
      'invalid_line',
    ]);
    expect(financeImportFormatSchema.safeParse('xlsx').success).toBe(false);
    expect(financeImportRowErrorSchema.safeParse('invalid_date').success).toBe(true);
    expect(financeImportRowErrorSchema.safeParse('bad line').success).toBe(false);
  });

  it('o arquivo tem teto de 5 MB e o lote de 10 000 linhas', () => {
    expect(FINANCE_IMPORT_MAX_BYTES).toBe(5 * 1024 * 1024);
    expect(FINANCE_IMPORT_MAX_ROWS).toBe(LIMITS.financeImportRows);
    expect(FINANCE_IMPORT_MAX_ROWS).toBe(10_000);
  });
});

describe('importação — prévia (2.9)', () => {
  it('CSV aceita mapeamento opcional; OFX não aceita mapeamento', () => {
    expect(
      financeImportPreviewInputSchema.safeParse({ accountId: ID, format: 'csv' }).success,
    ).toBe(true);
    expect(
      financeImportPreviewInputSchema.safeParse({ accountId: ID, format: 'csv', mapping }).success,
    ).toBe(true);
    expect(
      financeImportPreviewInputSchema.safeParse({ accountId: ID, format: 'ofx' }).success,
    ).toBe(true);
    expect(
      financeImportPreviewInputSchema.safeParse({ accountId: ID, format: 'ofx', mapping }).success,
    ).toBe(false);
    expect(
      financeImportPreviewInputSchema.safeParse({ accountId: 'x', format: 'csv' }).success,
    ).toBe(false);
    expect(
      financeImportPreviewInputSchema.safeParse({ accountId: ID, format: 'csv', file: 'x' })
        .success,
    ).toBe(false);
  });

  it('linha válida tem dia, descrição, valor, duplicidade e erro nulo', () => {
    expect(financeImportPreviewRowSchema.safeParse(row).success).toBe(true);
    expect(
      financeImportPreviewRowSchema.safeParse({
        ...row,
        externalId: 'FITID-123',
        suggestedCategoryId: OTHER_ID,
        duplicate: 'certain',
      }).success,
    ).toBe(true);
    expect(
      financeImportPreviewRowSchema.safeParse({
        ...row,
        day: null,
        description: null,
        amountCents: null,
        error: 'invalid_date',
      }).success,
    ).toBe(true);
    expect(financeImportPreviewRowSchema.safeParse({ ...row, duplicate: 'maybe' }).success).toBe(
      false,
    );
    expect(
      financeImportPreviewRowSchema.safeParse({ ...row, error: 'linha 2: 05/11/2026' }).success,
    ).toBe(false);
    expect(
      financeImportPreviewRowSchema.safeParse({ ...row, description: 'a'.repeat(201) }).success,
    ).toBe(false);
  });

  it('o token da prévia é opaco, mas com forma segura', () => {
    expect(financeImportPreviewTokenSchema.safeParse(TOKEN).success).toBe(true);
    expect(financeImportPreviewTokenSchema.safeParse('curto').success).toBe(false);
    expect(financeImportPreviewTokenSchema.safeParse('abcdefgh ijklmnop').success).toBe(false);
    expect(financeImportPreviewTokenSchema.safeParse('/'.repeat(20)).success).toBe(false);
  });

  it('a saída da prévia soma linhas, duplicados e erros', () => {
    const preview = {
      previewToken: TOKEN,
      accountId: ID,
      format: 'csv',
      fileName: 'extrato.csv',
      mapping,
      rows: [row, { ...row, line: 3, duplicate: 'probable' }],
      totalRows: 2,
      duplicateCount: 1,
      errorCount: 0,
    };
    expect(financeImportPreviewSchema.safeParse(preview).success).toBe(true);
    // Item 3 da rodada: o mapeamento aplicado volta, nulo no OFX, e continua opcional
    // enquanto o `fake-api` da pista do front não o devolve.
    expect(financeImportPreviewSchema.safeParse({ ...preview, mapping: null }).success).toBe(true);
    expect(financeImportPreviewSchema.safeParse({ ...preview, mapping: undefined }).success).toBe(
      true,
    );
    const withoutMapping: Record<string, unknown> = { ...preview };
    delete withoutMapping['mapping'];
    expect(financeImportPreviewSchema.safeParse(withoutMapping).success).toBe(true);
    expect(
      financeImportPreviewSchema.safeParse({
        ...preview,
        mapping: { ...mapping, separator: '|' },
      }).success,
    ).toBe(false);
    expect(
      financeImportPreviewSchema.safeParse({
        ...preview,
        mapping: { ...mapping, amountColumn: 1 },
      }).success,
    ).toBe(false);
    expect(
      financeImportPreviewSchema.safeParse({
        ...preview,
        rows: Array.from({ length: FINANCE_IMPORT_MAX_ROWS + 1 }, () => row),
      }).success,
    ).toBe(false);
    expect(
      financeImportPreviewSchema.safeParse({ ...preview, fileName: 'a'.repeat(256) }).success,
    ).toBe(false);
  });
});

describe('importação — confirmação (2.9)', () => {
  it('cada linha entra uma vez, com categoria e descrição opcionais', () => {
    const commit = {
      previewToken: TOKEN,
      rows: [
        { line: 2, include: true, categoryId: OTHER_ID, description: 'Mercado do bairro' },
        { line: 3, include: false },
      ],
    };
    expect(financeImportCommitInputSchema.safeParse(commit).success).toBe(true);
    expect(
      financeImportCommitInputSchema.safeParse({
        ...commit,
        rows: [
          { line: 2, include: true },
          { line: 2, include: false },
        ],
      }).success,
    ).toBe(false);
    expect(financeImportCommitInputSchema.safeParse({ ...commit, rows: [] }).success).toBe(false);
    expect(
      financeImportCommitInputSchema.safeParse({
        ...commit,
        rows: Array.from({ length: FINANCE_IMPORT_MAX_ROWS + 1 }, (_, index) => ({
          line: index + 1,
          include: true,
        })),
      }).success,
    ).toBe(false);
    expect(
      financeImportCommitInputSchema.safeParse({
        ...commit,
        rows: [{ line: 2, include: true, description: '   ' }],
      }).success,
    ).toBe(false);
    expect(
      financeImportCommitInputSchema.safeParse({
        ...commit,
        rows: [{ line: 1, include: true, amountCents: 1 }],
      }).success,
    ).toBe(false);
  });

  it('o lote confirmado tem conta, contagens e nome seguro', () => {
    const batch = {
      id: ID,
      accountId: OTHER_ID,
      format: 'ofx',
      fileName: 'extrato.ofx',
      rowCount: 10,
      importedCount: 8,
      duplicateCount: 2,
      createdAt: 1,
      updatedAt: 1,
    };
    expect(financeImportBatchSchema.safeParse(batch).success).toBe(true);
    expect(financeImportBatchSchema.safeParse({ ...batch, format: 'csv' }).success).toBe(true);
    expect(financeImportBatchSchema.safeParse({ ...batch, format: 'xlsx' }).success).toBe(false);
    expect(financeImportBatchSchema.safeParse({ ...batch, importedCount: -1 }).success).toBe(false);
    expect(
      financeImportBatchSchema.safeParse({ ...batch, rowCount: FINANCE_IMPORT_MAX_ROWS + 1 })
        .success,
    ).toBe(false);
  });
});
