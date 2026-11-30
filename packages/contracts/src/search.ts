import { z } from 'zod';
import { daySchema, entityTypeSchema, idSchema, LIMITS, timestampSchema } from './common.ts';

export const MAX_SEARCH_LIMIT = 50;
const MAX_ENTITY_TYPES = 20;

const entityTypesSchema = z
  .union([z.string().max(LIMITS.entityType * MAX_ENTITY_TYPES), z.array(z.string())])
  .transform((value) => (typeof value === 'string' ? value.split(',') : value))
  .pipe(z.array(entityTypeSchema).min(1).max(MAX_ENTITY_TYPES));

export const searchQuerySchema = z
  .strictObject({
    q: z.string().trim().min(1, 'Digite o que procurar.').max(LIMITS.searchQuery),
    limit: z.coerce.number().int().min(1).max(MAX_SEARCH_LIMIT).default(20),
    entityTypes: entityTypesSchema.optional(),
    lifeAreaId: idSchema.optional(),
    from: daySchema.optional(),
    to: daySchema.optional(),
    scope: z.union([z.literal('all'), z.literal('personal'), idSchema]).optional(),
  })
  .refine(
    (value) => value.from === undefined || value.to === undefined || value.from <= value.to,
    'A data inicial precisa vir antes da final.',
  );
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export const SEARCH_SPECIALS = ['journal', 'review'] as const;
export const searchSpecialSchema = z.enum(SEARCH_SPECIALS);
export type SearchSpecial = z.infer<typeof searchSpecialSchema>;

export const searchHitSchema = z.object({
  entityType: z.string(),
  entityId: z.string(),
  title: z.string(),
  snippet: z.string(),
  day: daySchema.nullable().default(null),
  tripId: z.string().nullable().optional(),
  special: searchSpecialSchema.nullable().default(null).optional(),
});
export type SearchHit = z.infer<typeof searchHitSchema>;

export const searchResultSchema = z.object({ items: z.array(searchHitSchema) });
export type SearchResult = z.infer<typeof searchResultSchema>;

export const searchRecentSchema = z.object({
  id: idSchema,
  query: z.string().min(1).max(LIMITS.searchQuery),
  usedAt: timestampSchema,
});
export type SearchRecent = z.infer<typeof searchRecentSchema>;

export const searchRecentCreateInputSchema = z.strictObject({
  query: z.string().trim().min(1, 'Digite o que procurar.').max(LIMITS.searchQuery),
});
export type SearchRecentCreateInput = z.infer<typeof searchRecentCreateInputSchema>;

export const searchRecentListSchema = z.object({
  items: z.array(searchRecentSchema).max(LIMITS.searchRecents),
});
export type SearchRecentList = z.infer<typeof searchRecentListSchema>;
