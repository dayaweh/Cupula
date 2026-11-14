import { z } from 'zod';
import {
  colorSchema,
  entityTypeSchema,
  idSchema,
  LIMITS,
  singleLineText,
  timestampSchema,
} from './common.ts';

export const MAX_TAG_NAME_LENGTH = 64;

const tagNameSchema = singleLineText(MAX_TAG_NAME_LENGTH);

export const tagCreateInputSchema = z.strictObject({
  name: tagNameSchema,
  color: colorSchema.nullable().optional(),
});
export type TagCreateInput = z.infer<typeof tagCreateInputSchema>;

export const tagUpdateInputSchema = z
  .strictObject({
    name: tagNameSchema.optional(),
    color: colorSchema.nullable().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, 'Informe ao menos um campo.');
export type TagUpdateInput = z.infer<typeof tagUpdateInputSchema>;

export const tagSchema = z.object({
  id: idSchema,
  name: z.string(),
  color: z.string().nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Tag = z.infer<typeof tagSchema>;

/** `GET /tags`: todas as tags, sem paginação. Teto explícito: `LIMITS.tags` por usuário. */
export const tagListSchema = z.object({ items: z.array(tagSchema).max(LIMITS.tags) });
export type TagList = z.infer<typeof tagListSchema>;

/** `PUT /taggings`: substitui o conjunto de tags de uma entidade. */
export const setTaggingsInputSchema = z.strictObject({
  entityType: entityTypeSchema,
  entityId: idSchema,
  tagIds: z.array(idSchema).max(LIMITS.tagIdsPerEntity),
});
export type SetTaggingsInput = z.infer<typeof setTaggingsInputSchema>;

export const taggingsQuerySchema = z.strictObject({
  entityType: entityTypeSchema,
  entityId: idSchema,
});
export type TaggingsQuery = z.infer<typeof taggingsQuerySchema>;

export const taggingsSchema = z.object({
  entityType: z.string(),
  entityId: z.string(),
  tagIds: z.array(idSchema),
});
export type Taggings = z.infer<typeof taggingsSchema>;
