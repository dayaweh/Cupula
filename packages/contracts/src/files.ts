import { z } from 'zod';
import { idSchema, timestampSchema } from './common.ts';

export const MAX_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_PAGE = 200;
export const MAX_IMAGE_MEGAPIXELS = 40;
export const COVER_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'] as const;
export const MAX_ORIGINAL_NAME_LENGTH = 512;
export const MAX_SAFE_NAME_LENGTH = 200;

export const INLINE_SAFE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'application/pdf',
  'text/plain',
] as const;
export const INLINE_SAFE_MIME_PREFIXES = ['audio/', 'video/'] as const;

export const dispositionSchema = z.enum(['inline', 'attachment']);
export type Disposition = z.infer<typeof dispositionSchema>;

export const fileUploadFieldsSchema = z
  .strictObject({
    originalName: z.string().max(4_096).optional(),
    pageId: idSchema.optional(),
    transactionId: idSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.pageId !== undefined && value.transactionId !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['transactionId'],
        message: 'O arquivo entra em uma nota ou em um lançamento, não nos dois.',
      });
    }
  });
export type FileUploadFields = z.infer<typeof fileUploadFieldsSchema>;

export const fileMetaSchema = z.object({
  id: idSchema,
  mime: z.string(),
  size: z.int().min(0),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  originalName: z.string(),
  safeName: z.string(),
  disposition: dispositionSchema,
  width: z.int().nullable(),
  height: z.int().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type FileMeta = z.infer<typeof fileMetaSchema>;
