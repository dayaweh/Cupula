import { z } from 'zod';
import { daySchema, idSchema, LIMITS, singleLineText, timestampSchema } from './common.ts';
import { centsSchema, financeCsvMappingSchema, financeDuplicateStateSchema } from './finance.ts';

/**
 * Importação de extrato (contrato da fase 5, seções 2.9, 5 e 6.3).
 *
 * O arquivo nunca é guardado: o `preview` lê, devolve as linhas e um `previewToken` opaco que
 * vale por 15 minutos na memória do servidor; o `commit` recebe só as linhas escolhidas. O
 * teto de 5 MB é conferido antes de ler tudo, e erro de linha é relatado por código — nunca
 * pelo conteúdo do arquivo (6.3).
 */

export const FINANCE_IMPORT_FORMATS = ['csv', 'ofx'] as const;
export const financeImportFormatSchema = z.enum(FINANCE_IMPORT_FORMATS);
export type FinanceImportFormat = z.infer<typeof financeImportFormatSchema>;

/** Teto do arquivo enviado, antes de qualquer leitura (2.9 e 6.3). */
export const FINANCE_IMPORT_MAX_BYTES = 5 * 1024 * 1024;

/** Teto de linhas da prévia e do lote confirmado (2.9 e 6.4). */
export const FINANCE_IMPORT_MAX_ROWS = LIMITS.financeImportRows;

/**
 * Códigos de erro por linha (6.3). Lista fechada de propósito: a mensagem não ecoa data,
 * descrição nem valor do extrato, e a tela traduz o código.
 */
export const FINANCE_IMPORT_ROW_ERRORS = [
  'invalid_date',
  'invalid_amount',
  'missing_description',
  'too_many_columns',
  'invalid_line',
] as const;
export const financeImportRowErrorSchema = z.enum(FINANCE_IMPORT_ROW_ERRORS);
export type FinanceImportRowError = z.infer<typeof financeImportRowErrorSchema>;

/**
 * `POST /finance/imports/preview` (multipart): conta, formato e, só no CSV, o mapeamento
 * detectado ou escolhido antes (2.9). No OFX não há mapeamento de colunas.
 */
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

/**
 * Uma linha lida do extrato. Quando `error` não é nulo, `day`, `description` e
 * `amountCents` vêm nulos: o conteúdo inválido não volta para a tela.
 */
export const financeImportPreviewRowSchema = z.object({
  /** Número da linha no arquivo, a partir de 1 (inclui as de cabeçalho). */
  line: z.int().min(1),
  day: daySchema.nullable(),
  description: z.string().max(LIMITS.financeDescription).nullable(),
  /** Valor com o sinal do extrato; o sinal vira tipo na confirmação. */
  amountCents: centsSchema.nullable(),
  /** `FITID` do OFX, quando existe; nulo no CSV e no OFX sem código (2.9). */
  externalId: z.string().max(200).nullable().optional(),
  duplicate: financeDuplicateStateSchema,
  /** Última categoria usada para a mesma descrição normalizada (2.9). */
  suggestedCategoryId: idSchema.nullable().optional(),
  error: financeImportRowErrorSchema.nullable(),
});
export type FinanceImportPreviewRow = z.infer<typeof financeImportPreviewRowSchema>;

/** Token opaco da prévia: a tela devolve no `commit`, o servidor não interpreta (4.5). */
export const financeImportPreviewTokenSchema = z
  .string()
  .min(16)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/, 'Token de prévia inválido.');

/** Saída de `POST /finance/imports/preview` (2.9). */
export const financeImportPreviewSchema = z.object({
  previewToken: financeImportPreviewTokenSchema,
  accountId: idSchema,
  format: financeImportFormatSchema,
  /** Nome seguro, sem caminho; só para a tela identificar o arquivo (6.3). */
  fileName: z.string().max(255),
  /**
   * Mapeamento de colunas aplicado na prévia (item 3 da rodada 2): o enviado, o salvo na
   * conta ou o detectado. Nulo no OFX, que não tem colunas. Opcional por enquanto para o
   * `fake-api` da pista do front não quebrar; o serviço real sempre devolve.
   */
  mapping: financeCsvMappingSchema.nullable().optional(),
  rows: z.array(financeImportPreviewRowSchema).max(FINANCE_IMPORT_MAX_ROWS),
  totalRows: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
  duplicateCount: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
  errorCount: z.int().min(0).max(FINANCE_IMPORT_MAX_ROWS),
});
export type FinanceImportPreview = z.infer<typeof financeImportPreviewSchema>;

/** Uma linha da confirmação: incluir ou não, categoria escolhida e descrição corrigida. */
export const financeImportCommitRowSchema = z.strictObject({
  line: z.int().min(1),
  include: z.boolean(),
  categoryId: idSchema.optional(),
  description: singleLineText(LIMITS.financeDescription).optional(),
});
export type FinanceImportCommitRow = z.infer<typeof financeImportCommitRowSchema>;

/** `POST /finance/imports/commit`: até 10 000 linhas, cada uma uma vez (2.9 e 6.4). */
export const financeImportCommitInputSchema = z.strictObject({
  previewToken: financeImportPreviewTokenSchema,
  rows: z
    .array(financeImportCommitRowSchema)
    .min(1)
    .max(FINANCE_IMPORT_MAX_ROWS)
    .refine((rows) => new Set(rows.map((row) => row.line)).size === rows.length, 'Linha repetida.'),
});
export type FinanceImportCommitInput = z.infer<typeof financeImportCommitInputSchema>;

/** Lote confirmado; é ele que o desfazer apaga inteiro (2.9). */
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
