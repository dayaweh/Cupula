import { z } from 'zod';
import { idSchema, timestampSchema } from './common.ts';

/** Limite padrão por arquivo: 50 MiB (anexos são cifrados inteiros na memória). */
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
/** Teto de anexos por página (seção 6.4). */
export const MAX_ATTACHMENTS_PER_PAGE = 200;
/** Imagem acima disto é recusada no upload, sem decodificar (seção 2.10). */
export const MAX_IMAGE_MEGAPIXELS = 40;
/** Tipos aceitos como capa de página (seção 6.3). */
export const COVER_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/avif'] as const;
/** Teto do nome original guardado no banco. */
export const MAX_ORIGINAL_NAME_LENGTH = 512;
/** Teto do nome saneado que vai para `Content-Disposition`. */
export const MAX_SAFE_NAME_LENGTH = 200;

/** Tipos servidos `inline`; todo o resto vai como `attachment`. */
export const INLINE_SAFE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
  'application/pdf',
  'text/plain',
] as const;
/** Prefixos de tipo servidos `inline` (áudio e vídeo). */
export const INLINE_SAFE_MIME_PREFIXES = ['audio/', 'video/'] as const;

export const dispositionSchema = z.enum(['inline', 'attachment']);
export type Disposition = z.infer<typeof dispositionSchema>;

/**
 * Campos de texto do multipart; o arquivo em si vai no campo `file`.
 *
 * `pageId` prende o arquivo como anexo da nota: o domínio confere que a nota é do usuário
 * e aplica o teto de 200 anexos por página (seção 6.4). `transactionId` faz o mesmo para o
 * comprovante de um lançamento de Finanças (`finance_transaction`, fase 5/I7), com o teto de
 * 5 anexos por lançamento. Um envio aponta para **uma** entidade; os dois campos juntos
 * deixariam o vínculo ambíguo e são recusados. Sem nenhum, o arquivo é avulso.
 */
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
  /** Nome como foi enviado (só para exibição; nunca usar em cabeçalho ou caminho). */
  originalName: z.string(),
  /** Nome saneado, seguro para `Content-Disposition`. */
  safeName: z.string(),
  disposition: dispositionSchema,
  width: z.int().nullable(),
  height: z.int().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type FileMeta = z.infer<typeof fileMetaSchema>;
