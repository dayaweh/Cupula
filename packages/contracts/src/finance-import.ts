import { z } from 'zod';
import { daySchema, idSchema, LIMITS, singleLineText, timestampSchema } from './common.ts';
import { centsSchema, financeCsvMappingSchema, financeDuplicateStateSchema } from './finance.ts';

export const FINANCE_IMPORT_FORMATS = ['csv', 'ofx'] as const;
export const financeImportFormatSchema = z.enum(FINANCE_IMPORT_FORMATS);
export type FinanceImportFormat = z.infer<typeof financeImportFormatSchema>;

export const FINANCE_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

export const FINANCE_IMPORT_MAX_ROWS = LIMITS.financeImportRows;

export const FINANCE_IMPORT_ROW_ERRORS = [
  'invalid_date',
  'invalid_amount',
  'missing_description',
  'too_many_columns',
  'invalid_line',
] as const;
export const financeImportRowErrorSchema = z.enum(FINANCE_IMPORT_ROW_ERRORS);
export type FinanceImportRowError = z.infer<typeof financeImportRowErrorSchema>;

export const financeImportPreviewInputSchema = z
  .strictObject({
    accountId: idSchema,
    format: financeImportFormatSchema,
    mapping: financeCsvMappingSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.mapping !== undefined && value.format !== 'csv') {
      ctx.addIssue({
        code: 'custom',
        path: ['mapping'],
        message: 'O mapeamento de colunas só vale para CSV.',
      });
    }
  });
export type FinanceImportPreviewInput = z.infer<typeof financeImportPreviewInputSchema>;

export const financeImportPreviewRowSchema = z.object({
  line: z.int().min(1),
  day: daySchema.nullable(),
  description: z.string().max(LIMITS.financeDescription).nullable(),
  amountCents: centsSchema.nullable(),
  externalId: z.string().max(200).nullable().optional(),
  duplicate: financeDuplicateStateSchema,
  suggestedCategoryId: idSchema.nullable().optional(),
  error: financeImportRowErrorSchema.nullable(),
});
export type FinanceImportPreviewRow = z.infer<typeof financeImportPreviewRowSchema>;

export const financeImportPreviewTokenSchema = z
  .string()
  .min(16)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/, 'Token de prévia inválido.');

export const financeImportPreviewSchema = z.object({
  previewToken: financeImportPreviewTokenSchema,
  accountId: idSchema,
  format: financeImportFormatSchema,
  fileName: z.string().max(255),
  mapping: financeCsvMappingSchema.nullable(),
  rows: z.array(financeImportPreviewRowSchema).max(FINANCE_IMPORT_MAX_ROWS),
  totalRows: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
  duplicateCount: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
  errorCount: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
});
export type FinanceImportPreview = z.infer<typeof financeImportPreviewSchema>;

export const financeImportCommitRowSchema = z.strictObject({
  line: z.int().min(1),
  include: z.boolean(),
  categoryId: idSchema.optional(),
  description: singleLineText(LIMITS.financeDescription).optional(),
});
export type FinanceImportCommitRow = z.infer<typeof financeImportCommitRowSchema>;

export const financeImportCommitInputSchema = z.strictObject({
  previewToken: financeImportPreviewTokenSchema,
  rows: z
    .array(financeImportCommitRowSchema)
    .min(1)
    .max(FINANCE_IMPORT_MAX_ROWS)
    .refine((rows) => new Set(rows.map((row) => row.line)).size === rows.length, 'Linha repetida.'),
});
export type FinanceImportCommitInput = z.infer<typeof financeImportCommitInputSchema>;

export const financeImportBatchSchema = z.object({
  id: idSchema,
  accountId: idSchema,
  format: financeImportFormatSchema,
  fileName: z.string().max(255),
  rowCount: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
  importedCount: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
  duplicateCount: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type FinanceImportBatch = z.infer<typeof financeImportBatchSchema>;
