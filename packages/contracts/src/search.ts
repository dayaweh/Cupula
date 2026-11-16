import { z } from 'zod';
import { daySchema, entityTypeSchema, LIMITS } from './common.ts';

export const MAX_SEARCH_LIMIT = 50;
const MAX_ENTITY_TYPES = 20;

// Na query string os tipos chegam como `a,b`; em chamada direta, como lista.
const entityTypesSchema = z
  .union([z.string().max(LIMITS.entityType * MAX_ENTITY_TYPES), z.array(z.string())])
  .transform((value) => (typeof value === 'string' ? value.split(',') : value))
  .pipe(z.array(entityTypeSchema).min(1).max(MAX_ENTITY_TYPES));

export const searchQuerySchema = z.strictObject({
  q: z.string().trim().min(1, 'Digite o que procurar.').max(LIMITS.searchQuery),
  limit: z.coerce.number().int().min(1).max(MAX_SEARCH_LIMIT).default(20),
  entityTypes: entityTypesSchema.optional(),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

export const searchHitSchema = z.object({
  entityType: z.string(),
  entityId: z.string(),
  title: z.string(),
  snippet: z.string(),
  /**
   * Dia da próxima ocorrência do item (`AAAA-MM-DD` no fuso do usuário), quando o tipo tem
   * uma — evento e rotina (2.14 e QA-2-12/QA-2-18). Nulo para os tipos sem agenda: o destino
   * da paleta então não inventa data.
   */
  day: daySchema.nullable().default(null),
});
export type SearchHit = z.infer<typeof searchHitSchema>;

export const searchResultSchema = z.object({ items: z.array(searchHitSchema) });
export type SearchResult = z.infer<typeof searchResultSchema>;
