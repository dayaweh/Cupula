import { z } from 'zod';
import { passwordInputSchema } from './auth.ts';
import { idSchema, timestampSchema } from './common.ts';

export const BACKUP_KINDS = ['auto', 'manual', 'pre_migration'] as const;
export const backupKindSchema = z.enum(BACKUP_KINDS);
export type BackupKind = z.infer<typeof backupKindSchema>;

export const backupCreateInputSchema = z.strictObject({});
export type BackupCreateInput = z.infer<typeof backupCreateInputSchema>;

export const backupSchema = z.object({
  id: idSchema,
  kind: backupKindSchema,
  path: z.string(),
  size: z.int().min(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  verifiedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
});
export type Backup = z.infer<typeof backupSchema>;

export const backupListSchema = z.object({ items: z.array(backupSchema) });
export type BackupList = z.infer<typeof backupListSchema>;

export const backupVerifyResultSchema = z.object({
  id: idSchema,
  ok: z.boolean(),
  problems: z.array(z.string()),
  verifiedAt: timestampSchema.nullable(),
});
export type BackupVerifyResult = z.infer<typeof backupVerifyResultSchema>;

export const exportInputSchema = z.strictObject({ password: passwordInputSchema });
export type ExportInput = z.infer<typeof exportInputSchema>;

export const exportResultSchema = z.object({
  path: z.string(),
  tables: z.int().min(0),
  rows: z.int().min(0),
  files: z.int().min(0),
});
export type ExportResult = z.infer<typeof exportResultSchema>;
