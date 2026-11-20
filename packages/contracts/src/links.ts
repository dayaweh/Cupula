import { z } from 'zod';
import {
  cursorSchema,
  entityTypeSchema,
  idSchema,
  LIMITS,
  pageLimitSchema,
  pageSchema,
  timestampSchema,
} from './common.ts';

export const relationSchema = z
  .string()
  .max(LIMITS.relation)
  .regex(/^[a-z][a-z0-9_]*$/, 'Relação inválida.');

type MetaValue = string | number | boolean | null;

const metaSchema = z
  .record(
    z.string().min(1).max(64),
    z.union([z.string().max(500), z.number(), z.boolean(), z.null()]),
  )
  .refine(
    (value: Record<string, MetaValue>) => JSON.stringify(value).length <= LIMITS.metaJsonBytes,
    'Metadados grandes demais.',
  );

/** `GET /links`: paginado por cursor, do mais antigo ao mais novo (`limit` padrão 50, teto 100). */
export const linkListQuerySchema = z.strictObject({
  entityType: entityTypeSchema,
  entityId: idSchema,
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});
export type LinkListQuery = z.infer<typeof linkListQuerySchema>;

export const linkCreateInputSchema = z.strictObject({
  sourceType: entityTypeSchema,
  sourceId: idSchema,
  targetType: entityTypeSchema,
  targetId: idSchema,
  relation: relationSchema.default('related'),
  meta: metaSchema.nullable().optional(),
});
export type LinkCreateInput = z.infer<typeof linkCreateInputSchema>;

export const linkSchema = z.object({
  id: idSchema,
  sourceType: z.string(),
  sourceId: z.string(),
  targetType: z.string(),
  /** Nulo em referência `[[ ]]` ainda não resolvida (seção 2.5). */
  targetId: idSchema.nullable(),
  relation: z.string(),
  meta: z.record(z.string(), z.unknown()).nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Link = z.infer<typeof linkSchema>;

export const linkReadSchema = linkSchema.extend({
  targetTitleKey: z.string().max(LIMITS.pageTitle).nullable().optional(),
});
export type LinkRead = z.infer<typeof linkReadSchema>;

export const linkListSchema = pageSchema(linkReadSchema);
export type LinkList = z.infer<typeof linkListSchema>;
